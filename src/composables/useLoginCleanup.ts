import { Strophe } from 'strophe.js'
import { useCredentialStore } from '@/composables/useCredentialStore'
import { clearVfsConfig } from '@/composables/useVfsConfig'
import { clearPushPreferences } from '@/composables/usePushNotifications'

// What goes with a removed XMPP login (specs/design/xmpp-login-and-sites.md, question 6): its saved
// password, VFS endpoints and tokens, and the cached push selection. The site, its linked apps and
// the per-domain server settings stay.
export async function forgetLoginData(jid: string): Promise<void> {
  const bareJid = Strophe.getBareJidFromJid(jid) ?? jid
  await Promise.all([useCredentialStore().removePassword(bareJid), clearVfsConfig(bareJid)])
  clearPushPreferences(bareJid)
}
