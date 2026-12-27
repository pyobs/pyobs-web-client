import type { MergedModule } from '@/features/modules/mergeModules'

// The page of one module (SiteModuleView.vue): by its process if web-admin knows it, else by its XMPP account.
export function modulePage(domain: string, m: Pick<MergedModule, 'process' | 'user'>) {
  return m.process
    ? { name: 'site-process', params: { domain, host: m.process.host, module: m.process.name } }
    : { name: 'site-account', params: { domain, user: m.user ?? '' } }
}
