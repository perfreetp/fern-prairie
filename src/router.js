import { createRouter, createWebHistory } from 'vue-router'

const routes = [
  { path: '/', redirect: '/calendar' },
  {
    path: '/calendar',
    name: 'calendar',
    component: () => import('./views/CalendarView.vue'),
    meta: { title: '周历排期台' }
  },
  {
    path: '/month',
    name: 'month',
    component: () => import('./views/MonthView.vue'),
    meta: { title: '月历总览' }
  },
  {
    path: '/activities',
    name: 'activities',
    component: () => import('./views/ActivitiesView.vue'),
    meta: { title: '活动系列' }
  },
  {
    path: '/admin',
    name: 'admin',
    component: () => import('./views/AdminView.vue'),
    meta: { title: '管理员台' }
  },
  { path: '/:pathMatch(.*)*', redirect: '/calendar' }
]

export const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 })
})
