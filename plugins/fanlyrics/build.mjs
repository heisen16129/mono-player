import { build } from 'vite';
import { copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./', import.meta.url));
await build({ root, configFile: false, base: './' });
for (const file of ['manifest.json', 'LICENSE', 'NOTICE.md']) {
  await copyFile(new URL(file, import.meta.url), new URL('dist/' + file, import.meta.url));
}
