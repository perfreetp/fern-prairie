import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { federation } from '@module-federation/vite'

// 三个远程子系统的 manifest 地址（运行时按需注册，见 src/remote-runtime.js）。
// 这里仅声明 shared，不声明静态 remotes —— 静态 remotes 会在启动时预取所有远程。
export default defineConfig({
  plugins: [
    vue(),
    federation({
      name: 'portal_shell',
      filename: 'remoteEntry.js',
      // 纯 JS 工程，关闭联邦类型生成（dts-plugin 会强依赖 tsc/tsconfig）
      dts: false,
      // vue 与共享包以单例联邦；vue 同时被 exclude 出预打包，
      // 使 MF 以 ESM 源码而非 CJS 代理形式共享（规避 reactive 为 undefined）
      shared: {
        vue: { singleton: true, requiredVersion: '3.5.47' },
        '@portal/shared': { singleton: true, requiredVersion: '1.0.0' },
      },
    }),
  ],
  // 关键：不要让 Vite 把 vue 预打包成独立 CJS/ESM 依赖，交给 MF 共享层处理
  optimizeDeps: {
    exclude: ['vue', '@portal/shared'],
  },
  server: { port: 5000, strictPort: true },
  preview: { port: 5000, strictPort: true },
  resolve: {
    dedupe: ['vue', '@portal/shared'],
  },
  build: { target: 'es2022' },
})
