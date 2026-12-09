import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const module = { exports: {} };
const code = ts.transpileModule(readFileSync(new URL('./hostTheme.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
new Function('module', 'exports', code)(module, module.exports);
const { readHostThemeOnce } = module.exports;
const appearance = primary => ({ properties: {
  '--smw-button-primary': primary,
  '--smw-bg-workspace': '#fffcfd', '--smw-bg-panel': '#fff8fa', '--smw-bg-input': '#ffffff',
  '--smw-border': '#f1dce5', '--smw-border-soft': '#f8eaf0', '--smw-text-primary': '#33272d',
  '--smw-text-body': '#45353e', '--smw-text-secondary': '#88717d',
}, colorScheme: 'light', revision: 1 });
function documentRoot() {
  const colors = new Map();
  return { colors, style: { setProperty: (name, value) => colors.set(name, value), colorScheme: '' } };
}

test('opening reads the existing appearance API once and releases it without subscribing', async () => {
  const imports = [], root = documentRoot();
  let reads = 0, closed = 0;
  const snapshot = appearance('#b94d78');
  await readHostThemeOnce({ $mount: async selection => {
    imports.push(selection);
    return { readAppearance: async () => { reads++; return snapshot; },
      $subscribe: () => { throw Error('Theme changes must not be subscribed'); },
      $close: async () => { closed++; } };
  } }, root);
  assert.deepEqual(imports, [{ namespace: 'mono.ui-theme-host-service', methods: ['readAppearance'] }]);
  assert.equal(reads, 1);
  assert.equal(closed, 1);
  assert.deepEqual(Object.fromEntries(root.colors), snapshot.properties);
  assert.equal(root.style.colorScheme, 'light');
});

test('an opened page keeps its colors; opening a new page reads the latest colors', async () => {
  const oldPage = documentRoot(), newPage = documentRoot();
  let current = appearance('#4a90e2'), reads = 0;
  const remote = { $mount: async () => ({ readAppearance: async () => { reads++; return current; }, $close: async () => {} }) };
  await readHostThemeOnce(remote, oldPage);
  current = appearance('#b94d78');
  assert.equal(oldPage.colors.get('--smw-button-primary'), '#4a90e2');
  assert.equal(reads, 1);
  await readHostThemeOnce(remote, newPage);
  assert.equal(newPage.colors.get('--smw-button-primary'), '#b94d78');
  assert.equal(oldPage.colors.get('--smw-button-primary'), '#4a90e2');
  assert.equal(reads, 2);
});

test('a failed appearance read releases the service and preserves fallback page colors', async () => {
  const root = documentRoot();
  let closed = 0;
  await assert.rejects(readHostThemeOnce({ $mount: async () => ({
    readAppearance: async () => { throw Error('Theme unavailable'); },
    $close: async () => { closed++; },
  }) }, root), /Theme unavailable/);
  assert.equal(closed, 1);
  assert.equal(root.colors.size, 0);
  assert.equal(root.style.colorScheme, '');
});
