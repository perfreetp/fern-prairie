import { createRouter, createWebHashHistory } from 'vue-router'
import { store } from '@portal/shared'
import { loadedRemotes } from './remote-runtime.js'

/**
 * 路由表本身不含任何对远程模块的静态 import ——
 * 远程组件由 RemoteHost 在进入路由后通过 runtime.loadRemote 按需拉取，
 * 因此未访问的子系统不会被提前下载。
 */
const routes = [
  { path: '/login', name: 'login', component: () => import('./views/LoginView.vue'), meta: { public: true } },
  {
    path: '/',
    component: () => import('./PortalLayout.vue'),
    children: [
      { path: '', name: 'home', component: () => import('./views/HomeView.vue') },
      {
        path: 'leaderboard/:seasonId?',
        name: 'leaderboard',
        component: () => import('./views/RemoteHost.vue'),
        props: { remote: 'leaderboard' },
      },
      {
        path: 'team',
        name: 'team',
        component: () => import('./views/RemoteHost.vue'),
        props: { remote: 'team' },
      },
      {
        path: 'activities',
        name: 'activities',
        component: () => import('./views/RemoteHost.vue'),
        props: { remote: 'activities' },
      },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
})

router.beforeEach((to) => {
  if (!to.meta.public && !store.isLoggedIn.value) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  if (to.name === 'login' && store.isLoggedIn.value) return { name: 'home' }
  return true
})

export { loadedRemotes }
