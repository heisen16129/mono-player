import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const source = await readFile(new URL('./presentation.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } });
const { bindPagePresentation, createFirstViewGate } = await import('data:text/javascript,' + encodeURIComponent(outputText));
const request = params => ({ method: 'page.presented', params });

test('only an active first-view consumer accepts the empty presentation request', async () => {
  const dispatch = async call => call.method;
  await assert.rejects(bindPagePresentation(dispatch)(request({})), { code: 'UNSUPPORTED' });
  let count = 0;
  const bound = bindPagePresentation(dispatch, undefined, () => count++);
  for (const params of [null, [], { instanceId: 'another-frame' }])
    await assert.rejects(bound(request(params)), { code: 'INVALID_ARGUMENT' });
  assert.equal(count, 0);
  assert.equal(await bound(request({})), null);
  assert.equal(count, 1);
  assert.equal(await bound({ method: 'services.call', params: {} }), 'services.call');
});

test('a hidden page needs both signals and a closed frame can never reveal', () => {
  for (const [first, second] of [['connected', 'presented'], ['presented', 'connected']]) {
    let active = true, count = 0;
    const gate = createFirstViewGate(() => active, () => count++);
    gate[first]();
    assert.equal(count, 0);
    gate[second]();
    gate.presented();
    assert.equal(count, 1);
    const stale = createFirstViewGate(() => active, () => count++);
    stale[first](); active = false; stale[second]();
    assert.equal(count, 1);
  }
});
