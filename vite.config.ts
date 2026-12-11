import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 相对基址：构建产物可放到任意静态目录 / 子路径下托管。
// 多页入口：校样台 index.html 与织尺校准 calibrate/index.html（发布为 /calibrate/）。
// input 中的相对路径由 Vite 相对项目根解析。
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    target: 'esnext',
    sourcemap: false,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      input: {
        main: 'index.html',
        calibrate: 'calibrate/index.html',
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
});
