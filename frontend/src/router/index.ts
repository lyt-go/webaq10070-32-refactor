import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'

/**
 * 共享工作台视图壳只在进入具体模块路由时动态装载：
 * 概览路由的初始脚本图里不包含 WorkbenchView，也不包含任何模块领域能力。
 * 视图壳资源首次加载失败时自动重试一次（应对瞬时网络抖动）；
 * 仍失败则把错误交给 router.onError，用户可重新加载页面恢复。
 */
const loadWorkbenchView = () =>
  import('@/views/WorkbenchView.vue').catch((firstError: unknown) => {
    console.warn('[router] 工作台视图首次装载失败，尝试重试', firstError)
    return import('@/views/WorkbenchView.vue')
  })

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/:moduleKey', name: 'module', component: loadWorkbenchView, props: true },
  ],
})

router.onError((error) => {
  console.error('[router] 路由组件装载失败', error)
})

export default router
