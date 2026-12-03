import { build } from 'vite';
import vue from '@vitejs/plugin-vue';
import { copyFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { patchWordColors } from './amllWordColors.mjs';

const root = fileURLToPath(new URL('./', import.meta.url));
await build({ root, configFile: false, base: './', plugins: [vue(), {
  name: 'mono-amll-word-colors',
  transform(code, id) {
    if (id.replaceAll('\\', '/').endsWith('/@applemusic-like-lyrics/core/dist/amll-core.mjs')) return patchWordColors(code);
  },
}] });
await copyFile(new URL('./manifest.json', import.meta.url), new URL('./dist/manifest.json', import.meta.url));
const amllEntry = createRequire(import.meta.url).resolve('@applemusic-like-lyrics/core');
await copyFile(new URL('../LICENSE', pathToFileURL(amllEntry)), new URL('./dist/AMLL-LICENSE.txt', import.meta.url));
