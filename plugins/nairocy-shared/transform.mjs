import { parse } from '@babel/parser';

// Keep the downloaded files unchanged. Mono owns HTTP deadlines; remove only
// OneMusic's Promise.race timeout wrappers and retry delays from the built copy.
export function transformUpstream(code) {
  const edits = new Map();
  let timeouts = 0, delays = 0;
  function visit(node, parents = []) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'Identifier' && node.name === 'setTimeout') {
      const executor = [...parents].reverse().find(p => p.type === 'FunctionExpression');
      if (!executor) throw new Error('Unrecognized upstream timer');
      if (executor.params.length === 2) {
        const wrapper = [...parents].reverse().find(p => p.type === 'FunctionDeclaration');
        if (!wrapper || wrapper.params.length !== 2 || !code.slice(wrapper.start, wrapper.end).includes('clearTimeout')) {
          throw new Error('Unrecognized upstream timeout wrapper');
        }
        edits.set(wrapper.body.start, { end: wrapper.body.end, text: `{return Promise.resolve(${wrapper.params[0].name});}` });
        timeouts++;
      } else if (executor.params.length === 1) {
        const promise = [...parents].reverse().find(p => p.type === 'NewExpression' && p.callee.name === 'Promise');
        if (!promise) throw new Error('Unrecognized upstream retry delay');
        edits.set(promise.start, { end: promise.end, text: 'Promise.resolve()' });
        delays++;
      } else throw new Error('Unrecognized upstream timer executor');
    }
    if (node.type === 'Identifier' && node.name === 'sleep') {
      const wait = [...parents].reverse().find(p => p.type === 'AwaitExpression');
      if (!wait) throw new Error('Unrecognized upstream sleep');
      edits.set(wait.start, { end: wait.end, text: 'void 0' });
      delays++;
    }
    if (node.type === 'Identifier' && node.name === 'clearTimeout') {
      const call = [...parents].reverse().find(p => p.type === 'CallExpression');
      if (!call) throw new Error('Unrecognized upstream timeout cleanup');
      edits.set(call.start, { end: call.end, text: 'void 0' });
    }
    for (const [key, value] of Object.entries(node)) {
      if (key === 'loc') continue;
      if (Array.isArray(value)) value.forEach(child => visit(child, [...parents, node]));
      else if (value && typeof value === 'object') visit(value, [...parents, node]);
    }
  }
  visit(parse(code));
  if (timeouts !== 1) throw new Error(`Expected one timeout wrapper, found ${timeouts}`);
  const outerEdits = [...edits].filter(([start, edit]) => ![...edits].some(([other, parent]) => other < start && parent.end >= edit.end));
  for (const [start, edit] of outerEdits.sort((a, b) => b[0] - a[0])) {
    code = code.slice(0, start) + edit.text + code.slice(edit.end);
  }
  function check(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'Identifier' && ['setTimeout', 'clearTimeout', 'sleep'].includes(node.name)) throw new Error('Upstream still depends on timers');
    for (const [key, value] of Object.entries(node)) {
      if (key === 'loc') continue;
      if (Array.isArray(value)) value.forEach(check);
      else if (value && typeof value === 'object') check(value);
    }
  }
  check(parse(code));
  return { code, timeouts, delays };
}
