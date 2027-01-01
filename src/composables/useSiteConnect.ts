import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useCredentialStore } from '@/composables/useCredentialStore'
import { domainOf } from '@/composables/useSiteList'
import { useSites } from '@/composables/useSites'
import { useXmpp } from '@/composables/useXmpp'

export const bareJid = (full: string): string => full.split('/')[0]!

// The login that is being connected from a page, without leaving it.
const connecting = ref('')

// Connecting from a page, with the saved password. The app holds one connection, so the one before ends. Without a saved password the login
// screen asks for it. It comes back to the page that was open.
export function useSiteConnect() {
  const router = useRouter()
  const { status, jid, errorMessage, connect, disconnect } = useXmpp()
  const { ensureSite } = useSites()
  const { getPassword } = useCredentialStore()

  const failed = computed(() => (status.value === 'error' ? { jid: bareJid(jid.value), message: errorMessage.value || 'Could not connect.' } : null))

  // The login screen only opens without a connection. Disconnecting also clears a failed attempt.
  function toLogin(query: Record<string, string>): void {
    const back = router.currentRoute.value.fullPath
    disconnect()
    void router.push({ name: 'login', query: { ...query, back } })
  }
  const askPassword = (login: string): void => toLogin({ connect: login })
  const addLogin = (domain: string): void => toLogin({ site: domain })

  async function connectTo(login: string): Promise<void> {
    if (connecting.value) return
    connecting.value = login
    try {
      const password = await getPassword(login)
      if (!password) return askPassword(login)
      disconnect()
      // The site file may name the address of the server.
      await ensureSite(domainOf(login))
      await connect(login, password)
    } catch {
      // See `failed`.
    } finally {
      connecting.value = ''
    }
  }

  return { connecting, failed, connectTo, askPassword, addLogin }
}
