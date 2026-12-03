import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { federation } from '@module-federation/vite'

// 远程子系统：独立构建、独立部署。
// vue / @portal/shared 走 MF 单例；vue 排除出预打包，确保以 ESM 源码共享。
export default defineConfig({
  plugins: [
    vue(),
    federation({
      name: 'remote_leaderboard',
      filename: 'remoteEntry.js',
      manifest: true,
      dts: false,
      exposes: {
        './LeaderboardApp': './src/LeaderboardApp.vue',
      },
      shared: {
        vue: { singleton: true, requiredVersion: '3.5.47' },
        '@portal/shared': { singleton: true, requiredVersion: '1.0.0' },
      },
    }),
  ],
  optimizeDeps: {
    exclude: ['vue', '@portal/shared'],
  },
  server: { port: 5001, strictPort: true, cors: true },
  preview: { port: 5001, strictPort: true },
  resolve: {
    dedupe: ['vue', '@portal/shared'],
  },
  build: { target: 'es2022' },
})
