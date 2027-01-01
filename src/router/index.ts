import { createRouter, createWebHistory, type RouteLocationRaw } from 'vue-router'
import { useXmpp } from '@/composables/useXmpp'
import { useKeycloak } from '@/composables/useKeycloak'
import DashboardView from '@/views/DashboardView.vue'
import ShellView from '@/views/ShellView.vue'
import ModulePageView from '@/views/ModulePageView.vue'
import LoggingView from '@/views/LoggingView.vue'
import EventsView from '@/views/EventsView.vue'
import SettingsView from '@/views/SettingsView.vue'
import MoreView from '@/views/MoreView.vue'
import LoginView from '@/views/LoginView.vue'
import { guardRoute, shellRedirect } from './guard'
import { startsOnHub } from '@/features/hub/useHubSites'
import { inSiteShell, shellSite, type SiteTab } from '@/features/hub/siteNav'
import { appFeatures } from '@/features/hub/appOnly'
import { trackHistory } from '@/utils/historyPaths'

// A page behind the list of a service, its child route (SiteSplit.vue). It inherits the list's `meta`; without `siteTab`, or phones would show the bar.
const behind = (siteSection: SiteTab) => ({ siteTab: undefined, siteSection })

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: LoginView,
    },
    {
      path: '/',
      name: 'dashboard',
      component: DashboardView,
      meta: { needs: ['xmpp'] },
    },
    {
      path: '/shell',
      name: 'shell',
      component: ShellView,
      meta: { needs: ['xmpp'] },
    },
    {
      path: '/module/:jid/:tab?',
      name: 'module',
      component: ModulePageView,
      meta: { needs: ['xmpp'] },
    },
    // The 7 routes below are what /module/:jid/:tab replaces — see
    // specs/plans/module-page-rework.md. Kept as redirects, not deleted outright, so existing
    // bookmarks/links keep working: with a :jid, straight to that module's matching tab; without
    // one (the old "pick a module for me" case), to Dashboard instead of guessing — Dashboard is
    // already "go pick a module".
    ...(
      [
        ['roof', 'roof'],
        ['mode', 'mode'],
        ['weather', 'weather'],
        ['autofocus', 'autofocus'],
        ['autoguiding', 'autoguiding'],
        ['acquisition', 'acquisition'],
        ['camera', 'camera'],
      ] as const
    ).map(([routeName, tab]) => ({
      path: `/${routeName}/:jid?`,
      name: routeName,
      redirect: (to: { params: { jid?: string } }): RouteLocationRaw =>
        to.params.jid ? { name: 'module', params: { jid: to.params.jid, tab } } : { name: 'dashboard' },
    })),
    {
      path: '/logging',
      name: 'logging',
      component: LoggingView,
      meta: { needs: ['xmpp'] },
    },
    {
      path: '/events',
      name: 'events',
      component: EventsView,
      meta: { needs: ['xmpp'] },
    },
    {
      path: '/settings',
      name: 'settings',
      component: SettingsView,
      meta: { needs: ['xmpp'] },
    },
    {
      path: '/more',
      name: 'more',
      component: MoreView,
      meta: { needs: ['xmpp'] },
    },
    // standalone: App.vue shows these without XMPP.
    // The settings of a site, from the hub, and those of an XMPP login, also while it is connected.
    {
      path: '/edit-site/:domain',
      name: 'edit-site',
      component: () => import('@/views/EditSitePageView.vue'),
      meta: { standalone: true, appOnly: true },
    },
    {
      path: '/edit-login/:jid',
      name: 'edit-login',
      component: () => import('@/views/EditLoginView.vue'),
      meta: { standalone: true },
    },
    {
      path: '/account',
      name: 'account',
      component: () => import('@/views/AccountView.vue'),
      meta: { standalone: true },
    },
    // Admin screens of a site's web-admin: a Keycloak login, no XMPP, so standalone. For the web version, the pages of a site in the app
    // have them in Modules (shellRedirect in guard.ts).
    {
      path: '/admin/:domain',
      name: 'admin',
      component: () => import('@/views/AdminListView.vue'),
      meta: { needs: ['keycloak'], standalone: true },
    },
    {
      path: '/admin/:domain/logs',
      redirect: (to): RouteLocationRaw => ({ name: 'site-logs', params: { domain: to.params.domain } }),
    },
    // The logs of a site, from web-admin or XMPP (specs/plans/2026-12-27-modules-in-site-shell.md). Either login may be enough.
    {
      path: '/logs/:domain',
      name: 'site-logs',
      component: () => import('@/views/SiteLogsView.vue'),
      meta: { siteTab: 'logs', standalone: true },
    },
    {
      path: '/admin/:domain/:host/:module',
      name: 'admin-module',
      component: () => import('@/views/AdminModuleView.vue'),
      meta: { needs: ['keycloak'], standalone: true },
    },
    // The webcams of a site (specs/plans/2026-12-24-webcams-in-app.md): public, no login.
    {
      path: '/webcams/:domain',
      name: 'webcams',
      component: () => import('@/views/WebcamsView.vue'),
      meta: { siteTab: 'webcams', standalone: true },
    },
    // The weather of a site from its pyobs-weather (specs/plans/2026-12-25-site-weather-in-app.md): public, no login.
    // `/weather/:jid?` above is a module's tab.
    {
      path: '/site-weather/:domain',
      name: 'site-weather',
      component: () => import('@/views/SiteWeatherView.vue'),
      meta: { siteTab: 'weather', standalone: true },
    },
    // The portal's tasks (specs/plans/2026-12-10-portal-task-editor-mobile.md): a Keycloak login, app only.
    {
      path: '/portal/:domain',
      name: 'portal-tasks',
      component: () => import('@/views/SiteTasksLayout.vue'),
      meta: { siteTab: 'tasks', needs: ['keycloak'], standalone: true, appOnly: true },
      children: [
        { path: 'tasks/new', name: 'portal-new-task', component: () => import('@/views/PortalNewTaskView.vue'), meta: behind('tasks') },
        { path: 'tasks/:task', name: 'portal-task', component: () => import('@/views/PortalTaskView.vue'), meta: behind('tasks') },
      ],
    },
    // The schedule of a night (specs/plans/2026-12-24-portal-schedule-in-app.md).
    {
      path: '/portal/:domain/schedule',
      name: 'portal-schedule',
      component: () => import('@/views/PortalScheduleView.vue'),
      meta: { siteTab: 'schedule', needs: ['keycloak'], standalone: true, appOnly: true },
    },
    // What was observed last, and its frames in the archive (specs/plans/2026-12-25-archive-frames-in-app.md).
    // The reservations of a telescope, only at sites that have them (specs/plans/2026-12-31-reservations-in-app.md). App only.
    {
      path: '/reservations/:domain',
      name: 'reservations',
      component: () => import('@/views/ReservationsView.vue'),
      meta: { siteTab: 'reservations', needs: ['keycloak'], standalone: true, appOnly: true },
    },
    {
      path: '/portal/:domain/observations',
      name: 'portal-observations',
      component: () => import('@/views/SiteArchiveLayout.vue'),
      meta: { siteTab: 'archive', needs: ['keycloak'], standalone: true, appOnly: true },
      children: [
        { path: ':id(\\d+)/frames', name: 'observation-frames', component: () => import('@/views/ObservationFramesView.vue'), meta: behind('archive') },
      ],
    },
    // The nights reduced by the site's pyobs-pipeline (specs/plans/2026-12-27-reduction-in-app.md).
    {
      path: '/reduction/:domain',
      name: 'reduction',
      component: () => import('@/views/SiteReductionLayout.vue'),
      meta: { siteTab: 'reduction', needs: ['keycloak'], standalone: true, appOnly: true },
      children: [{ path: ':id(\\d+)', name: 'reduction-night', component: () => import('@/views/ReductionNightView.vue'), meta: behind('reduction') }],
    },
    // The events of a site's modules, and commands to them (XMPP). Without a connection they offer to connect. App only, the web version has
    // `/events` and `/shell`.
    {
      path: '/events/:domain',
      name: 'site-events',
      component: EventsView,
      meta: { siteTab: 'events', standalone: true, appOnly: true },
    },
    {
      path: '/shell/:domain',
      name: 'site-shell',
      component: ShellView,
      meta: { siteTab: 'shell', standalone: true, appOnly: true },
    },
    // One site: how it is, and the bar with its services (specs/plans/2026-12-25-site-overview.md). App only.
    {
      path: '/site/:domain',
      name: 'site-overview',
      component: () => import('@/views/SiteOverviewView.vue'),
      meta: { siteTab: 'overview', needs: ['keycloak'], standalone: true, appOnly: true },
    },
    // The way to a site's modules: connect, disconnect (specs/plans/2026-12-27-modules-page.md). Needs no login itself. App only.
    {
      path: '/xmpp/:domain',
      name: 'site-modules',
      component: () => import('@/views/SiteModulesLayout.vue'),
      meta: { siteTab: 'xmpp', standalone: true, appOnly: true },
      // One module of a site: its controls (XMPP) and its process (web-admin), specs/plans/2026-12-27-modules-and-admin.md. The second
      // address is for a module that web-admin doesn't know, or that was opened by its XMPP account.
      children: (
        [
          ['process/:host/:module', 'site-process'],
          ['account/:user', 'site-account'],
        ] as const
      ).map(([path, name]) => ({
        path: `${path}/:tab?`,
        name,
        component: () => import('@/views/SiteModuleView.vue'),
        meta: behind('xmpp'),
      })),
    },
    // What the portals and the modules of the sites send notifications about (specs/plans/2027-01-01-app-for-observers.md). The modules need no
    // Keycloak login, so the page asks for it itself. App only.
    {
      path: '/notifications',
      name: 'notifications',
      component: () => import('@/views/NotificationsView.vue'),
      meta: { standalone: true, appOnly: true },
    },
    // The start screen of someone with a pyobs account: one card per site. It asks for the login itself, and sites can be added without one. App only.
    {
      path: '/hub',
      name: 'hub',
      component: () => import('@/views/HubView.vue'),
      meta: { standalone: true, appOnly: true },
    },
    {
      path: '/auth/callback',
      name: 'auth-callback',
      component: () => import('@/views/AuthCallbackView.vue'),
      meta: { standalone: true },
    },
  ],
})

router.beforeEach((to) => {
  const keycloak = useKeycloak()
  return shellRedirect(to, inSiteShell) ?? guardRoute(to, useXmpp().status.value, keycloak.status.value, startsOnHub(), appFeatures(), shellSite())
})

trackHistory(router)

export default router
