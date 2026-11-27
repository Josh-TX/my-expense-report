import { createRouter, createWebHistory } from 'vue-router'
import DashboardView from './views/DashboardView.vue'
import ReportView from './views/ReportView.vue'
import TransactionsView from './views/TransactionsView.vue'

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: DashboardView },
    { path: '/transactions', component: TransactionsView },
    { path: '/monthly', component: ReportView, props: { isYearly: false } },
    { path: '/yearly', component: ReportView, props: { isYearly: true } },
  ],
})
