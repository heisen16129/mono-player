import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);
const loaderRoot = path.dirname(require.resolve('@deepseek-ai/cordis-plugin-loader/package.json'));
const entry = path.join(loaderRoot, 'lib/index.js');
const browserId = '\0mono-cordis-loader-browser';

/** Only the Loader's platform adapter is replaced; upstream entry/Fiber logic is retained. */
export function cordisLoaderBrowser() {
  return {
    name: 'mono-cordis-loader-browser', enforce: 'pre',
    config() { return {
      define: { 'process.env.CORDIS_SHARED': 'undefined' },
      optimizeDeps: { exclude: ['@deepseek-ai/cordis-plugin-loader'] },
    }; },
    resolveId(source) {
      if (source === '@deepseek-ai/cordis-plugin-loader') return browserId;
    },
    async load(id) {
      if (id !== browserId) return;
      const source = await readFile(entry, 'utf8');
      const start = source.indexOf('//#region lib/types/internal.js');
      const end = source.indexOf('//#endregion', start);
      if (start < 0 || end < 0 || !source.startsWith('import { createRequire } from "node:module";')) {
        throw Error('Pinned Loader platform adapter changed; inspect before rebuilding');
      }
      const license = await readFile(path.join(loaderRoot, 'LICENSE'), 'utf8');
      const browser = (source.slice(0, start) + 'const ModuleLoader = { fromInternal() { return undefined; } };\n' + source.slice(end))
        .replace('import { createRequire } from "node:module";', '');
      return `/*! @deepseek-ai/cordis-plugin-loader 1.0.6\n${license}\n*/\n${browser}`;
    },
  };
}
