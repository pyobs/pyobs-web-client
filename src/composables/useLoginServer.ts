import { computed, ref } from 'vue'
import { useSiteList } from '@/composables/useSiteList'
import { useSites, SITE_MAX_AGE_MS } from '@/composables/useSites'
import { fetchLoginServerFile, isValidIssuer, parseLoginServer } from '@/utils/loginServer'
import { migrateLoginServer } from '@/composables/loginServerMigration'

// The one login server (Keycloak) this install signs in at, chosen by the user at the first sign-in, and
// the cached copy of its pyobs.json. No secrets in either.
const SERVER_KEY = 'pyobs_login_server'
const TRUST_KEY = 'pyobs_login_trust'

export type ChosenServer = { issuer: string; clientId: string; name?: string; acceptedFrom: string; acceptedAt: number }
// `raw` is the file as received, checked again on every read. null: the server said it has none.
type Trust = { issuer: string; raw: unknown; fetchedAt: number }

export type LoginCandidate = { issuer: string; sites: { domain: string; name: string }[] }

function read(key: string): Record<string, unknown> | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : null
  } catch {
    return null
  }
}

function readServer(): ChosenServer | null {
  const raw = read(SERVER_KEY)
  return raw && typeof raw.issuer === 'string' && isValidIssuer(raw.issuer) && typeof raw.clientId === 'string' && raw.clientId
    ? (raw as ChosenServer)
    : null
}

function readTrust(): Trust | null {
  const raw = read(TRUST_KEY)
  return raw && typeof raw.issuer === 'string' && typeof raw.fetchedAt === 'number' ? (raw as Trust) : null
}

// Before the first read: an install that has signed in before keeps its login server.
migrateLoginServer(SERVER_KEY, TRUST_KEY)

const chosen = ref<ChosenServer | null>(readServer())
const trust = ref<Trust | null>(readTrust())

const listed = computed(() => {
  const server = chosen.value
  if (!server || trust.value?.issuer !== server.issuer) return undefined
  return parseLoginServer(trust.value.raw, server.issuer).server
})

function saveServer(next: ChosenServer | null): void {
  chosen.value = next
  if (next) localStorage.setItem(SERVER_KEY, JSON.stringify(next))
  else localStorage.removeItem(SERVER_KEY)
}

function saveTrust(next: Trust | null): void {
  trust.value = next
  if (next) localStorage.setItem(TRUST_KEY, JSON.stringify(next))
  else localStorage.removeItem(TRUST_KEY)
}

// The domains that may get a token. None without a chosen server or its list.
export function tokenDomains(): string[] {
  return listed.value?.tokenDomains ?? []
}

// The server answered, and its answer allows no site at all.
const listsNothing = computed(
  () => chosen.value !== null && trust.value?.issuer === chosen.value.issuer && !listed.value?.tokenDomains.length,
)

// The login servers named by the saved sites, each with the sites naming it.
function candidates(): LoginCandidate[] {
  const { sites } = useSiteList()
  const { getSite } = useSites()
  const found = new Map<string, LoginCandidate>()
  for (const domain of new Set(sites.value.map((s) => s.domain).filter(Boolean))) {
    const site = getSite(domain).site
    const issuer = site?.keycloak?.issuer
    if (!issuer) continue
    const entry = found.get(issuer) ?? { issuer, sites: [] }
    entry.sites.push({ domain, name: site.name ?? domain })
    found.set(issuer, entry)
  }
  return [...found.values()]
}

// The user confirmed this login server. Its file has to be there, or nothing is stored. Returns why not.
async function accept(issuer: string, acceptedFrom: string): Promise<string | null> {
  const result = await fetchLoginServerFile(issuer)
  if (result.kind === 'unreachable') return 'The login server can\'t be reached.'
  const parsed = result.kind === 'file' ? parseLoginServer(result.raw, issuer) : undefined
  if (result.kind !== 'file' || !parsed?.server) {
    return parsed?.warnings[0] ?? 'This login server is not set up for the app (no pyobs.json).'
  }
  const { clientId, name } = parsed.server
  saveTrust({ issuer, raw: result.raw, fetchedAt: Date.now() })
  saveServer({ issuer, clientId, ...(name ? { name } : {}), acceptedFrom, acceptedAt: Date.now() })
  return null
}

let running: Promise<void> | null = null

// Reads the chosen server's file again. Gone or unusable: no site gets a token. Not reached: the cached
// list stays.
function refresh(): Promise<void> {
  const server = chosen.value
  if (!server) return Promise.resolve()
  running ??= fetchLoginServerFile(server.issuer)
    .then((result) => {
      // Changed while the answer was on its way.
      if (chosen.value?.issuer !== server.issuer || result.kind === 'unreachable') return
      saveTrust({ issuer: server.issuer, raw: result.kind === 'file' ? result.raw : null, fetchedAt: Date.now() })
    })
    .finally(() => {
      running = null
    })
  return running
}

function refreshStale(maxAgeMs = SITE_MAX_AGE_MS): Promise<void> {
  const at = trust.value && trust.value.issuer === chosen.value?.issuer ? trust.value.fetchedAt : 0
  return Date.now() - at < maxAgeMs ? Promise.resolve() : refresh()
}

// Before a new sign-in: a changed client ID in the file takes effect now, while there is no login to lose.
async function refreshForSignin(): Promise<void> {
  await refresh()
  const server = chosen.value
  if (server && listed.value && listed.value.clientId !== server.clientId) {
    saveServer({ ...server, clientId: listed.value.clientId })
  }
}

function forget(): void {
  saveServer(null)
  saveTrust(null)
}

export function useLoginServer() {
  return { chosen, listed, listsNothing, candidates, accept, refresh, refreshStale, refreshForSignin, forget }
}
