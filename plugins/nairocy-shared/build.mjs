import { build } from 'esbuild';
import { readFile, mkdir, writeFile, copyFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { transformUpstream } from './transform.mjs';
import { decodeUpstream } from './decode.mjs';
import { parse } from '@babel/parser';

export async function buildPlugin(root) {
  const output = new URL('dist/host-js/', root);
  await mkdir(output, { recursive: true });
  const shared = fileURLToPath(new URL('./', import.meta.url));
  await build({
    entryPoints: [fileURLToPath(new URL('entry.mjs', root))],
    outfile: fileURLToPath(new URL('entry.mjs', output)),
    bundle: true, platform: 'neutral', format: 'esm', target: 'es2020',
    alias: { crypto: shared + 'no-native-crypto.cjs' },
    plugins: [{ name: 'remove-onemusic-timers', setup(builder) {
      builder.onLoad({ filter: /[/\\]upstream\.js$/u }, async ({ path }) => {
        const transformed = transformUpstream(await readFile(path, 'utf8'));
        const decodedSource = decodeUpstream(transformed.code);
        let { code, decoded } = decodedSource;
        // This source implements raw DEFLATE itself for KRC. Use the bundled
        // equivalent so lyric decompression fits Mono's existing JS time budget.
        const inflate = parse(code).program.body.filter(node => node.type === 'FunctionDeclaration'
          && node.params.length === 1 && code.slice(node.start, node.end).includes('KRC 解压失败'));
        if (inflate.length > 1) throw new Error('Unknown KRC decompressor');
        for (const node of inflate) code = code.slice(0, node.body.start)
          + `{return Array.from(__monoInflate(new Uint8Array(${node.params[0].name})));}` + code.slice(node.body.end);
        console.log(`${path}: removed ${transformed.timeouts} timeout wrapper and ${transformed.delays} retry delays; decoded ${decoded} lookups`);
        const prelude = `import axios from ${JSON.stringify(shared + 'http.mjs')};\nimport CryptoJS from ${JSON.stringify(shared + 'node_modules/crypto-js/index.js')};\nimport {inflateSync as __monoInflate} from ${JSON.stringify(shared + 'node_modules/fflate/esm/browser.js')};\nconst module = {exports:{}}; const exports = module.exports;\nfunction require(id) {if(id==='axios')return axios;if(id==='crypto-js')return CryptoJS;throw new Error('Unsupported upstream dependency: '+id);}\n`;
        return { contents: prelude + code + '\nexport default module.exports;', loader: 'js', resolveDir: fileURLToPath(root) };
      });
    } }],
  });
  await writeFile(new URL('manifest.json', output), await readFile(new URL('manifest.json', root)));
  await copyFile(new URL('README.md', root), new URL('README.md', output));
  const notices = await Promise.all(['crypto-js/LICENSE', 'fflate/LICENSE'].map(name => readFile(new URL('node_modules/' + name, import.meta.url), 'utf8')));
  await writeFile(new URL('THIRD-PARTY-NOTICES.txt', output), 'Original OneMusic script: see README.md for source and attribution.\n\nCryptoJS\n' + notices[0] + '\n\nfflate\n' + notices[1]);
}
