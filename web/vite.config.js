import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

const WEB_PORT = Number(process.env.WEB_PORT || 4181);
const API_PORT = Number(process.env.PORT || 4180);

export default defineConfig({
  plugins: [vue()],
  server: {
    port: WEB_PORT,
    strictPort: false,
    proxy: {
      '/api': `http://127.0.0.1:${API_PORT}`,
    },
  },
});
