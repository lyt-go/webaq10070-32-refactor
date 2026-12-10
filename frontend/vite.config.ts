import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// 各页面从本地数据服务读取记录，入口位于 src/api/local-service.ts。
export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    // 关掉自动打开页面：起服务时只打印地址，不拉起浏览器
    open: false,
    strictPort: false,
  },
  build: {
    outDir: 'dist',
    rollupOptions: {
      // 工作台首页（Vue 概览/工作台）与独立现场简报是两个互不依赖的 HTML 入口。
      input: { app: 'index.html', desk: 'desk.html' },
      output: {
        // 每个业务模块的领域处理能力固定拆成 cap-<moduleKey> 分包：
        // 直达或从概览跳入某模块时，只下载该模块对应的能力块。
        manualChunks(id: string) {
          const match = id.match(/[\\/]src[\\/]domain[\\/]([^\\/]+)\.ts$/)
          if (match && !['index', 'contract', 'capability-loader'].includes(match[1])) {
            return `cap-${match[1]}`
          }
          return undefined
        },
      },
    },
    sourcemap: process.env.INTERNAL_DEBUG === '1' ? 'hidden' : false,
  },
})
