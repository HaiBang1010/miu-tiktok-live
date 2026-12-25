import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ command }) => ({
  plugins: [react()],
  // The build is served by core at /stage; dev runs at the root.
  base: command === 'build' ? '/stage/' : '/',
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/ws': { target: 'ws://127.0.0.1:4000', ws: true },
      // Cat clips, item pictures, effect pictures and sounds are served by core, at the same paths as in the built stage.
      '/assets': { target: 'http://127.0.0.1:4000' },
    },
  },
}));
