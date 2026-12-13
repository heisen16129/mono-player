import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import ts from 'typescript';

const source = await readFile(new URL('./frontendCapture.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const capture = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));

test('captures all four levels in order, batches early logs, and preserves original Console calls', async () => {
  const originalConsole = globalThis.console, originalWindow = globalThis.window;
  const originalCalls = [], batches = [];
  const methods = ['debug', 'log', 'info', 'warn', 'error'];
  const fake = Object.fromEntries(methods.map(name => [name, (...args) => originalCalls.push([name, ...args])]));
  globalThis.console = fake;
  globalThis.window = new EventTarget();
  let stop;
  try {
    capture.installFrontendCapture();
    console.debug('before connection');
    assert.equal(batches.length, 0);
    const delivered = new Promise(resolve => {
      stop = capture.useFrontendLogSender(async lines => {
        batches.push(lines);
        resolve();
        return { enabled: true };
      });
    });
    console.log('literal');
    console.info('also info');
    console.warn('warn');
    console.error(new Error('stack example'));
    await delivered;
    assert.equal(batches.length, 1);
    assert.deepEqual(batches[0].map(line => line.level), ['debug', 'info', 'info', 'warn', 'error']);
    assert.match(batches[0][4].text, /Error: stack example/);
    assert.equal(originalCalls.length, 5);
  } finally {
    stop?.();
    globalThis.console = originalConsole;
    globalThis.window = originalWindow;
  }
});
