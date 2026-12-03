import { createRouter, createWebHistory } from 'vue-router';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/equipment' },
    { path: '/equipment', name: 'equipment', component: () => import('./views/EquipmentView.vue'), meta: { title: '装备库' } },
    { path: '/plans', name: 'plans', component: () => import('./views/PlansView.vue'), meta: { title: '搭配单' } },
    { path: '/plans/:id', name: 'plan-edit', component: () => import('./views/PlanEditView.vue'), meta: { title: '搭配单编辑' } },
    { path: '/review', name: 'review', component: () => import('./views/ReviewView.vue'), meta: { title: '审核台' } },
  ],
});

router.afterEach(to => {
  document.title = `${to.meta.title ? to.meta.title + ' · ' : ''}CampFit 搭配协作平台`;
});
