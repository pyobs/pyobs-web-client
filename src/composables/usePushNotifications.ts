import { ref, shallowRef, computed, watch } from 'vue'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { Strophe } from 'strophe.js'
import {
  PushNotifications,
  type Token,
  type PushNotificationSchema,
  type ActionPerformed,
} from '@capacitor/push-notifications'
import { domainOf } from '@/composables/useSiteList'
import { useXmpp } from '@/composables/useXmpp'
import { phoneOn, siteOn, sitesOff } from '@/features/notifications/switches'
import type { CommandSchema } from '@/pyobs-codec'

// Native-only (Android/iOS) — push notifications need a real device
// registration (FCM/APNs), no meaningful web equivalent for this app; a
// no-op everywhere else. This is the feasibility spike itself
// (specs/design/native-app-shell-capacitor.md's "Push notifications"
// section, phase 3, "Test this early"), not the full alerting feature —
// there is no server/relay yet that sends anything meaningful to the token
// this obtains. What this proves: permission prompts work, a real FCM/APNs
// token comes back, and a manually-sent test push (e.g. from the Firebase
// console) is received and logged.
//
// Registration is deliberately independent of XMPP login state — a device
// token is a property of the device/app install, not of which pyobs account
// happens to be logged in at the moment; associating a token with an
// account server-side is a later, not-yet-designed step.

const token = ref<string | null>(null)
const registrationError = ref<string | null>(null)
// The notification the user tapped last. Who sent it decides where it leads (features/notifications/usePortalNotifications.ts).
const tapped = shallowRef<PushNotificationSchema | null>(null)

// Firebase deletes the old token in the background and doesn't say when it is done. Asked too early it gives the old one again.
const RENEW_WAIT_MS = 5_000
let renewing: Promise<void> | null = null

// A new token for this device. Messages to the old one don't arrive any more, and the senders are told that it is gone.
function renewToken(): Promise<void> {
  if (!token.value) return Promise.resolve()
  renewing ??= (async () => {
    try {
      noteTokenGone()
      await PushNotifications.unregister()
      await new Promise((resolve) => setTimeout(resolve, RENEW_WAIT_MS))
    } finally {
      // The new token comes to the 'registration' listener.
      if (phoneOn.value) await PushNotifications.register()
    }
  })()
    .catch(() => {})
    .finally(() => {
      renewing = null
    })
  return renewing
}

export const PUSH_NOT_ON_IOS = 'Not available on iOS yet'
let initialized = false
// Firebase is set up and the listeners are there. Without a google-services.json any call to the plugin would end the app.
let ready = false
let turning: Promise<void> = Promise.resolve()

async function obtainToken(): Promise<void> {
  let permission = await PushNotifications.checkPermissions()
  if (permission.receive === 'prompt' || permission.receive === 'prompt-with-rationale') {
    permission = await PushNotifications.requestPermissions()
  }
  if (permission.receive !== 'granted') registrationError.value = `Push permission ${permission.receive}`
  else if (phoneOn.value) await PushNotifications.register()
}

// Follows the switch for the whole phone. Off deletes the token: nothing arrives any more, whoever still has it, also from a PushNotifier that
// can't be told without a connection. Deleting needs the internet and doesn't say whether it worked, so it is repeated; without a token it does
// nothing.
function followSwitch(): Promise<void> {
  if (!ready) return Promise.resolve()
  if (!phoneOn.value) {
    noteTokenGone()
    token.value = null
    registrationError.value = null
  }
  turning = turning
    .then(async () => {
      await renewing
      if (phoneOn.value) {
        if (!token.value) await obtainToken()
        return
      }
      await PushNotifications.unregister()
      // On again at once would give the old token, see RENEW_WAIT_MS.
      await new Promise((resolve) => setTimeout(resolve, RENEW_WAIT_MS))
    })
    .catch((e: unknown) => {
      if (phoneOn.value) registrationError.value = String(e)
    })
  return turning
}
watch(phoneOn, () => void followSwitch())

// Associates this device's token with a server-side IPushNotifications module
// (PushNotifier, pyobs-core#902/specs/design/push-notification-module.md),
// once both exist. Same "implements-it-or-not" conditional pattern as every
// other optional interface in this app (e.g. IDataSequence) — no module
// advertising IPushNotifications in the connected roster means this never
// fires, no error, no assumption the module exists. Registration is
// idempotent server-side (upserted, keyed by caller JID + token), so
// re-firing on every reconnect is harmless; registeredWith dedupes it anyway
// to avoid redundant RPCs. A failed attempt is evicted so a later reconnect
// (the next time `modules` changes) retries it — no dedicated retry loop,
// matching the "small addition" scope this was designed as.
//
// PushNotifier sends to devices of the platform "android" only, and a device that registers again replaces its entry. So another name stops them
// for this phone, without changing the choice of the account, which counts for other phones too. There is no call to remove a device.
const PLATFORM_OFF = 'off'
// What was sent last, by account and module.
const registeredWith = new Map<string, string>()
const { modules: pushModules, executeMethod: pushExecuteMethod, jid: xmppJid } = useXmpp()
const bareJid = computed(() => (xmppJid.value ? (Strophe.getBareJidFromJid(xmppJid.value) ?? '') : ''))

// How the PushNotifiers know this phone, per account, to say where errors still come from a site that was switched off without a connection.
const MODULE_DEVICES_KEY = 'pyobs_push_modules'
type ModuleDevice = { token: string; on: boolean }
function loadModuleDevices(): Record<string, ModuleDevice> {
  try {
    const raw = JSON.parse(localStorage.getItem(MODULE_DEVICES_KEY) ?? '{}')
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}
const moduleDevices = ref(loadModuleDevices())
function noteModuleDevice(account: string, t: string, on: boolean): void {
  if (!account) return
  moduleDevices.value = { ...moduleDevices.value, [account]: { token: t, on } }
  localStorage.setItem(MODULE_DEVICES_KEY, JSON.stringify(moduleDevices.value))
}
watch(
  [pushModules, token, xmppJid, sitesOff],
  ([mods, t]) => {
    if (!t) return
    for (const mod of mods) {
      const schema = mod.interfaces['IPushNotifications']?.commands['register_push_device'] as CommandSchema | undefined
      if (!schema) continue
      const on = siteOn(domainOf(mod.jid))
      const platform = !on ? PLATFORM_OFF : Capacitor.getPlatform() === 'ios' ? 'ios' : 'android'
      const account = bareJid.value
      const key = `${account} ${mod.jid}`
      const sent = `${t} ${platform}`
      if (registeredWith.get(key) === sent) continue
      registeredWith.set(key, sent)
      const values: Record<string, unknown> = { token: t, platform }
      const params = schema.params.map((p) => values[p.name] ?? null)
      void pushExecuteMethod(mod.fullJid, 'register_push_device', params, schema).then((result) => {
        if (result.success) noteModuleDevice(account, t, on)
        else if (registeredWith.get(key) === sent) registeredWith.delete(key)
      })
    }
  },
  { immediate: true },
)

// ── per-user notification-type preferences (pyobs-web-client#57) ─────────────
//
// Filtering has to happen server-side (pyobs-core's PushNotifier,
// specs/design/push-notification-module.md §6) — the app runs no code while
// closed, so the system tray shows whatever FCM delivered regardless of what
// this composable thinks. This side reads the account's selection on connect
// and writes it on toggle. Keyed by bare JID: one account's preference applies
// to every device it registered, so reading get_push_preferences on connect is
// what keeps a second device in sync (a local-only copy could not see it).

const PUSH_PREFS_KEY = 'pyobs_push_preferences'

// localStorage cache of the last-known selection, per account — only a seed, so the toggles
// don't flash all-on while the getter round-trip is in flight. The authoritative value always
// comes from get_push_preferences.
type PushPrefsStore = Record<string, string[]>

function loadPrefsStore(): PushPrefsStore {
  try {
    const raw = JSON.parse(localStorage.getItem(PUSH_PREFS_KEY) ?? '{}')
    return raw && typeof raw === 'object' ? raw : {}
  } catch {
    return {}
  }
}

const prefsStore = ref<PushPrefsStore>(loadPrefsStore())

// Full set of kinds the connected PushNotifier advertises, or [] when there's no v2 module
// (a v1 module has register_push_device but no preference commands / enum).
const notificationTypes = computed<string[]>(() => {
  for (const mod of pushModules.value) {
    const iface = mod.interfaces['IPushNotifications']
    if (!iface?.commands['set_push_preferences']) continue
    const types = iface.enums['PushNotificationType']
    if (types?.length) return [...types] // copy: `modules` is DeepReadonly
  }
  return []
})

// A v2 module exposing get_push_preferences, or undefined when none is connected yet.
const pushPrefsModule = computed(() =>
  pushModules.value.find((m) => m.interfaces['IPushNotifications']?.commands['get_push_preferences']),
)

// The selection read back from the server (or set optimistically on toggle) for the current
// account. null until either happens; `preferences` then falls back to the cache, then all-on.
const fetchedPreferences = ref<string[] | null>(null)
watch(bareJid, () => {
  fetchedPreferences.value = null // a different account's value comes from its own getter
})

const preferences = computed<string[]>(() => {
  if (fetchedPreferences.value !== null) return fetchedPreferences.value
  const cached = bareJid.value ? prefsStore.value[bareJid.value] : undefined
  return cached ?? notificationTypes.value
})

// The sites whose modules send notifications, as far as this device knows: the connected one, and those where a selection was read before.
const moduleSites = computed<string[]>(() => {
  const jids = [...(notificationTypes.value.length > 0 ? [bareJid.value] : []), ...Object.keys(prefsStore.value)]
  return [...new Set(jids.map(domainOf).filter(Boolean))]
})

// Whether the PushNotifier sends to this phone for an account. Without a note (from before there were any), a known selection means that it was
// registered. An old token is worth nothing.
function moduleSends(account: string): boolean {
  const noted = moduleDevices.value[account]
  return noted ? noted.on && noted.token !== '' && (!token.value || noted.token === token.value) : account in prefsStore.value
}

// The token is about to be deleted. Accounts without a note were registered with it, or with one before.
function noteTokenGone(): void {
  for (const account of Object.keys(prefsStore.value)) if (!moduleDevices.value[account]) noteModuleDevice(account, '', true)
}

// Removing a saved XMPP login also forgets the locally cached selection (design question 6). The
// authoritative value lives on the server, tied to the registered device, and is not touched here.
export function clearPushPreferences(jid: string): void {
  const { [jid]: _gone, ...rest } = prefsStore.value
  prefsStore.value = rest
  localStorage.setItem(PUSH_PREFS_KEY, JSON.stringify(rest))
}

function cachePreferences(jid: string, types: string[]): void {
  prefsStore.value = { ...prefsStore.value, [jid]: types }
  localStorage.setItem(PUSH_PREFS_KEY, JSON.stringify(prefsStore.value))
}

// Read the account's current selection. Guarded so a reply that lands after an account switch
// can't write into the wrong account's state. Takes the RPC pieces rather than the module
// because `modules` is DeepReadonly (see useXmpp); the schema is cast the same way the
// register watcher above does.
async function refreshPreferences(fullJid: string, schema: CommandSchema): Promise<void> {
  const jid = bareJid.value
  if (!jid) return
  const result = await pushExecuteMethod(fullJid, 'get_push_preferences', [], schema)
  if (!result.success || !Array.isArray(result.value) || jid !== bareJid.value) return
  const list = result.value as string[]
  fetchedPreferences.value = list
  cachePreferences(jid, list)
}

// Read on connect (and whenever the account changes) — deliberately never a write, so a fresh
// launch can't clobber a preference another device of the same account set.
watch(
  [pushPrefsModule, bareJid],
  ([mod]) => {
    const schema = mod?.interfaces['IPushNotifications']?.commands['get_push_preferences'] as
      | CommandSchema
      | undefined
    if (mod && schema) void refreshPreferences(mod.fullJid, schema)
  },
  { immediate: true },
)

// Write on toggle. Only ever called from the UI, so unlike register_push_device's watcher there
// is nothing to dedupe against module-list churn.
function setTypeEnabled(type: string, enabled: boolean): void {
  const mod = pushPrefsModule.value
  const schema = mod?.interfaces['IPushNotifications']?.commands['set_push_preferences'] as
    | CommandSchema
    | undefined
  const jid = bareJid.value
  if (!mod || !schema || !jid) return

  const current = new Set(preferences.value)
  if (enabled) current.add(type)
  else current.delete(type)
  const next = notificationTypes.value.filter((t) => current.has(t)) // preserve advertised order

  fetchedPreferences.value = next // optimistic
  cachePreferences(jid, next)

  // schema.params[0].type is array<enum(PushNotificationType)>; params = [next]
  void pushExecuteMethod(mod.fullJid, 'set_push_preferences', [next], schema).then((result) => {
    // A failed write must not leave the UI claiming a selection the server never took.
    if (result.success) return
    const getSchema = mod.interfaces['IPushNotifications']?.commands['get_push_preferences'] as
      | CommandSchema
      | undefined
    if (getSchema) void refreshPreferences(mod.fullJid, getSchema)
  })
}

export function usePushNotifications() {
  async function initialize(): Promise<void> {
    if (initialized || !Capacitor.isNativePlatform()) return
    initialized = true

    // Nothing can arrive on iOS yet (specs/plans/2027-01-02-ios-app.md, step 3). iOS asks for the permission only once, so not before it is of use.
    if (Capacitor.getPlatform() === 'ios') {
      registrationError.value = PUSH_NOT_ON_IOS
      return
    }

    // PushNotifications.register() calls FirebaseMessaging.getInstance()
    // natively (Android) — without a real google-services.json, that's an
    // uncaught IllegalStateException on a Capacitor plugin thread that
    // crashes the whole app, not something a JS try/catch can reach.
    // Confirmed live on-device. Skip the whole flow (permission prompt
    // included — nothing it would unlock yet) until Firebase is actually
    // configured; see vite.config.ts's __PUSH_NOTIFICATIONS_CONFIGURED__.
    if (!__PUSH_NOTIFICATIONS_CONFIGURED__) {
      registrationError.value = 'Not configured yet (google-services.json missing) — see specs/design/native-app-shell-capacitor.md'
      return
    }

    try {
      PushNotifications.addListener('registration', (t: Token) => {
        // Switched off while it was on its way.
        if (!phoneOn.value) return void followSwitch()
        token.value = t.value
        registrationError.value = null
      })
      PushNotifications.addListener('registrationError', (err) => {
        registrationError.value = err.error || 'Push registration failed'
      })
      // While the app is open the system shows them too (presentationOptions in capacitor.config.ts).
      PushNotifications.addListener('pushNotificationActionPerformed', (action: ActionPerformed) => {
        tapped.value = action.notification
      })

      ready = true
      const repeatOff = () => void (phoneOn.value || followSwitch())
      void App.addListener('appStateChange', ({ isActive }) => void (isActive && repeatOff()))
      window.addEventListener('online', repeatOff)
      await followSwitch()
    } catch (e) {
      registrationError.value = String(e)
    }
  }

  return { token, registrationError, tapped, renewToken, initialize, notificationTypes, preferences, setTypeEnabled, moduleSites, moduleSends, savedPreferences: prefsStore }
}
