import { computed, readonly, ref } from 'vue'
import { Strophe } from 'strophe.js'

// Profiles: what this user does with a site (specs/design/integrated-site-services.md,
// "Profiles"). Never holds secrets. Passwords, server, VFS and linked-app settings stay in their
// own per-JID or per-domain stores.
export type Profile = {
  id: string
  label?: string
  domain: string
  xmpp?: { jid: string }
  services: Record<string, boolean>
  site?: Record<string, unknown> // filled by discovery later
}

export type XmppProfile = Profile & { xmpp: { jid: string } }

const PROFILES_KEY = 'pyobs_profiles'
const ACTIVE_KEY = 'pyobs_active_profile'
// The list from before profiles. Migrated once, then kept up to date for one release, so that a
// downgrade still finds the saved logins.
const LEGACY_KEY = 'pyobs_recent_logins'

type LegacyLogin = { jid: string; label?: string }

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readList(key: string): unknown[] | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return Array.isArray(raw) ? raw : null
  } catch {
    return null
  }
}

// Not crypto.randomUUID(): that needs a secure context, and the web build may be served over http.
function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function xmppProfile(jid: string, label?: string): XmppProfile {
  return {
    id: newId(),
    ...(label ? { label } : {}),
    domain: Strophe.getDomainFromJid(jid) ?? '',
    xmpp: { jid },
    services: {},
  }
}

function parseProfile(value: unknown): Profile | null {
  if (!isObject(value) || typeof value.id !== 'string' || typeof value.domain !== 'string') return null
  const xmpp = isObject(value.xmpp) && typeof value.xmpp.jid === 'string' ? { jid: value.xmpp.jid } : undefined
  return {
    id: value.id,
    ...(typeof value.label === 'string' && value.label ? { label: value.label } : {}),
    domain: value.domain,
    ...(xmpp ? { xmpp } : {}),
    services: isObject(value.services) ? (value.services as Record<string, boolean>) : {},
    ...(isObject(value.site) ? { site: value.site } : {}),
  }
}

// The oldest format of the legacy list stored a plain JID string per entry.
function parseLegacy(value: unknown): LegacyLogin | null {
  if (typeof value === 'string') return { jid: value }
  if (!isObject(value) || typeof value.jid !== 'string') return null
  return { jid: value.jid, ...(typeof value.label === 'string' && value.label ? { label: value.label } : {}) }
}

function write(next: Profile[]): void {
  localStorage.setItem(PROFILES_KEY, JSON.stringify(next))
  const legacy: LegacyLogin[] = next.flatMap((p) =>
    p.xmpp ? [{ jid: p.xmpp.jid, ...(p.label ? { label: p.label } : {}) }] : [],
  )
  localStorage.setItem(LEGACY_KEY, JSON.stringify(legacy))
}

function load(): Profile[] {
  const stored = readList(PROFILES_KEY)
  if (stored) return stored.map(parseProfile).filter((p): p is Profile => p !== null)

  const migrated = (readList(LEGACY_KEY) ?? [])
    .map(parseLegacy)
    .filter((l): l is LegacyLogin => l !== null)
    .map((l) => xmppProfile(l.jid, l.label))
  if (migrated.length) write(migrated)
  return migrated
}

// Most recently used first.
const profiles = ref<Profile[]>(load())
const activeId = ref(localStorage.getItem(ACTIVE_KEY) ?? '')

const xmppProfiles = computed(() => profiles.value.filter((p): p is XmppProfile => p.xmpp !== undefined))
const activeProfile = computed(() => profiles.value.find((p) => p.id === activeId.value))

function persist(next: Profile[]): void {
  profiles.value = next
  write(next)
}

function findByJid(jid: string): XmppProfile | undefined {
  return xmppProfiles.value.find((p) => p.xmpp.jid === jid)
}

// Creates the profile for this JID, or moves the existing one to the front. An existing label is
// kept unless a new one is given.
function saveXmppProfile(jid: string, label?: string): XmppProfile {
  const existing = findByJid(jid)
  const profile = existing ? { ...existing, ...(label ? { label } : {}) } : xmppProfile(jid, label)
  persist([profile, ...profiles.value.filter((p) => p.id !== profile.id)])
  return profile
}

// After a successful XMPP login.
function activateXmppProfile(jid: string): void {
  activeId.value = saveXmppProfile(jid).id
  localStorage.setItem(ACTIVE_KEY, activeId.value)
}

function setProfileLabel(jid: string, label: string | undefined): void {
  persist(
    profiles.value.map((p) => {
      if (p.xmpp?.jid !== jid) return p
      const { label: _old, ...rest } = p
      return { ...rest, ...(label ? { label } : {}) }
    }),
  )
}

function removeProfile(jid: string): void {
  persist(profiles.value.filter((p) => p.xmpp?.jid !== jid))
}

export function useProfiles() {
  return {
    profiles: readonly(profiles),
    xmppProfiles,
    activeProfile,
    findByJid,
    saveXmppProfile,
    activateXmppProfile,
    setProfileLabel,
    removeProfile,
  }
}
