import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFile } from 'node:fs/promises';
import { parse } from '@babel/parser';

for (const source of ['kugou', 'kuwo', 'qishui', 'qq']) {
  test(`${source}: self-contained Host JS bundle loads without Node or timers`, async () => {
    const code = await readFile(new URL(`../../nairocy-${source}/dist/host-js/entry.mjs`, import.meta.url), 'utf8');
    const ast = parse(code, { sourceType: 'module' });
    function check(node, parent) {
      if (!node || typeof node !== 'object') return;
      if (node.type === 'Identifier' && ['setTimeout', 'clearTimeout', 'sleep'].includes(node.name)) {
        assert.fail(`Timer dependency ${node.name}`);
      }
      if (node.type === 'ImportDeclaration') assert.fail('Unbundled import');
      for (const [key, value] of Object.entries(node)) {
        if (key === 'loc') continue;
        if (Array.isArray(value)) value.forEach(child => check(child, node));
        else if (value && typeof value === 'object') check(value, node);
      }
    }
    check(ast);
    const module = new vm.SourceTextModule(code, { context: vm.createContext({}) });
    await module.link(() => { throw new Error('Unexpected import'); });
    await module.evaluate({ timeout: 1000 });
    assert.deepEqual(Object.keys(module.namespace).sort(), ['qualities', 'resolveCover', 'resolveLyrics', 'resolveMusic', 'search']);
    const manifest = JSON.parse(await readFile(new URL(`../../nairocy-${source}/manifest.json`, import.meta.url), 'utf8'));
    const quality = module.namespace.qualities({});
    assert.deepEqual(JSON.parse(JSON.stringify(quality.options)), manifest.configSchema.fields.defaultQuality.options);
    await assert.rejects(module.namespace.resolveLyrics({ track: { id: '123' } }), /sourceRaw/u);
  });
}
