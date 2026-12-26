import { defineConfig, normalizePath } from 'vite';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { cordisLoaderBrowser } from '../../scripts/cordis-loader-browser.mjs';

export default defineConfig({
  plugins: [cordisLoaderBrowser(), vue()],
  clearScreen: false,
  optimizeDeps: {
    entries: ['index.html'],
  },
  server: {
    fs: { allow: [fileURLToPath(new URL('.', import.meta.url)), fileURLToPath(new URL('../mono-host/contracts', import.meta.url)), fileURLToPath(new URL('../mono-desktop/client', import.meta.url)), fileURLToPath(new URL('../mono-desktop/src/plugins', import.meta.url)), fileURLToPath(new URL('../../node_modules', import.meta.url))] },
    proxy: {
      '/api/mono': {
        target: `http://127.0.0.1:${process.env.MONO_WEB_PORT ?? '17332'}`,
        ws: true,
      },
    },
    strictPort: true,
    port: 1420,
    watch: {
      // Keep Rust build trees and reference projects out of the initial file scan.
      ignored: [
        '**/target/**',
        '**/target-*/**',
        '**/.cargo-check-target/**',
        '**/.reference/**',
        '**/.history/**',
        '**/.uploads/**',
        '**/.tmp/**',
        normalizePath(fileURLToPath(new URL('../../data', import.meta.url))),
        `${normalizePath(fileURLToPath(new URL('../../data', import.meta.url)))}/**`,
      ],
    },
  },
  envPrefix: ['VITE_', 'TAURI_'],
  build: {
    target: process.env.TAURI_ENV_PLATFORM === 'windows' ? 'chrome105' : 'safari13',
    minify: !process.env.TAURI_ENV_DEBUG ? 'esbuild' : false,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
});

