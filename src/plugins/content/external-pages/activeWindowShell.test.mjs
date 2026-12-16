import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('./activeWindowShell.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { disableWithWindowShell, ownsWindowShell, waitForPreviewClose } = await import('data:text/javascript,' + encodeURIComponent(outputText));
const item = { manifest: { id: 'org.mono.folia-bravais' }, revision: 'r1' };

test('can turn off the fullscreen plugin by waiting for the isolated page to shut down before disabling it', async () => {
  let finish, calls = [];
  const shell = { pluginId: item.manifest.id, revision: 'r1',
    close: () => { calls.push('close'); return new Promise(resolve => { finish = resolve; }); },
    reopen: () => calls.push('reopen'),
  };
  assert.equal(ownsWindowShell(item, shell), true);
  const result = disableWithWindowShell(item, shell, async () => { calls.push('disable'); });
  assert.deepEqual(calls, ['close']);
  finish(); await result;
  assert.deepEqual(calls, ['close', 'disable']);
});

test('a different package or revision does not touch the active interface; failed disable reopens the current page', async () => {
  const calls = [];
  const shell = { pluginId: item.manifest.id, revision: 'r1',
    close: async () => { calls.push('close'); }, reopen: () => calls.push('reopen'),
  };
  await disableWithWindowShell({ ...item, revision: 'r0' }, shell, async () => { calls.push('other disable'); });
  assert.deepEqual(calls, ['other disable']);
  await assert.rejects(disableWithWindowShell(item, shell, async () => { throw new Error('cannot disable'); }), /cannot disable/);
  assert.deepEqual(calls, ['other disable', 'close', 'reopen']);
});

test('a slow native preview close cannot complete a timed-out shell switch later', async () => {
  let finish, selected = false;
  const cleanup = new Promise(resolve => { finish = resolve; });
  const switchAfterClose = waitForPreviewClose(cleanup, 5).then(() => { selected = true; });
  await assert.rejects(switchAfterClose, /超时/);
  finish(); await cleanup;
  assert.equal(selected, false);
});

test('a quick close allows the switch and native errors are preserved', async () => {
  await waitForPreviewClose(Promise.resolve(), 100);
  const failure = new Error('native close failed');
  await assert.rejects(waitForPreviewClose(Promise.reject(failure), 100), error => error === failure);
});