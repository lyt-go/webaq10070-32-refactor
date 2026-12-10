import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import './styles/global.css'
import { MODULE_KEYS, getCapabilitySnapshot, loadCapability } from './domain/capability-loader'
import { allRows, listRows } from './data/local-store'
import { listAcceptance } from './data/acceptance-log'

const app = createApp(App)
app.use(router)
app.mount('#app')

// 诊断与跨入口核对钩子：只读检查装载状态、已受理数据与台账，不参与业务写入。
// 测试/排障可在控制台通过 window.__BUILD_TRACE_DESK__ 核对边界行为。
declare global {
  interface Window {
    __BUILD_TRACE_DESK__?: {
      version: number
      moduleKeys: readonly string[]
      capability: {
        snapshot: (key: string) => ReturnType<typeof getCapabilitySnapshot>
        load: (key: string) => Promise<unknown>
      }
      store: { allRows: typeof allRows; listRows: typeof listRows }
      acceptance: { list: typeof listAcceptance }
    }
  }
}

window.__BUILD_TRACE_DESK__ = {
  version: 2,
  moduleKeys: MODULE_KEYS,
  capability: { snapshot: getCapabilitySnapshot, load: loadCapability as (key: string) => Promise<unknown> },
  store: { allRows, listRows },
  acceptance: { list: listAcceptance },
}
