import vm from 'node:vm';
import { createRequire } from 'node:module';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';

const traverse = traverseModule.default ?? traverseModule;
const require = createRequire(import.meta.url);

// Decode constant string lookups at build time, in a context with no network or
// filesystem access. The original script remains available for attribution.
export function decodeUpstream(code) {
  const module = { exports: {} };
  const blockedHttp = () => { throw new Error('Network is disabled during build'); };
  blockedHttp.get = blockedHttp.post = blockedHttp;
  const context = vm.createContext({ module, exports: module.exports, require: name => {
    if (name === 'axios') return blockedHttp;
    if (name === 'crypto-js') return require('crypto-js');
    throw new Error(`Unexpected upstream dependency: ${name}`);
  } });
  new vm.Script(code).runInContext(context, { timeout: 5000 });
  const ast = parse(code);
  const decoders = new Map(), bases = new Set();
  traverse(ast, { FunctionDeclaration(path) {
    if (path.parentPath.isProgram() && code.slice(path.node.start, path.node.end).includes('decodeURIComponent')) {
      bases.add(path.scope.parent.getBinding(path.node.id.name));
    }
  } });
  function isDecoder(binding) {
    if (!binding) return false;
    if (bases.has(binding)) return true;
    if (decoders.has(binding)) return decoders.get(binding);
    decoders.set(binding, false);
    if (!binding.path.isFunctionDeclaration() || binding.path.node.async) return false;
    const statements = binding.path.node.body.body;
    const returns = statements.filter(node => node.type === 'ReturnStatement');
    if (returns.length !== 1 || statements.some(node => !['VariableDeclaration', 'FunctionDeclaration', 'ReturnStatement'].includes(node.type))) return false;
    const result = returns[0].argument;
    if (result?.type !== 'CallExpression' || result.callee.type !== 'Identifier') return false;
    const target = binding.path.scope.getBinding(result.callee.name);
    const yes = isDecoder(target);
    decoders.set(binding, yes);
    return yes;
  }
  function declarations(path) {
    const collected = new Map();
    function collect(binding) {
      if (!binding || !binding.constant) throw new Error('Dynamic value');
      if (binding.scope.path.isProgram() || collected.has(binding)) return;
      const declaration = binding.path;
      if (declaration.isFunctionDeclaration()) {
        if (!isDecoder(binding)) throw new Error('Not a decoder');
      } else if (!declaration.isVariableDeclarator() || !declaration.node.init) throw new Error('Dynamic binding');
      collected.set(binding, '');
      declaration.traverse({ ReferencedIdentifier(reference) {
        const dependency = reference.scope.getBinding(reference.node.name);
        if (dependency && dependency.path.node.start >= declaration.node.start && dependency.path.node.end <= declaration.node.end) return;
        collect(dependency);
      } });
      collected.set(binding, declaration.isFunctionDeclaration() ? code.slice(declaration.node.start, declaration.node.end)
        : `const ${declaration.node.id.name}=${code.slice(declaration.node.init.start, declaration.node.init.end)};`);
    }
    path.traverse({ ReferencedIdentifier(reference) { collect(reference.scope.getBinding(reference.node.name)); } });
    return [...collected.values()].join('\n');
  }
  const edits = [];
  traverse(ast, { CallExpression(path) {
    if (path.node.callee.type !== 'Identifier' || !isDecoder(path.scope.getBinding(path.node.callee.name))) return;
    try {
      const scope = declarations(path);
      const value = new vm.Script(`(()=>{${scope}\nreturn (${code.slice(path.node.start, path.node.end)});})()`)
        .runInContext(context, { timeout: 100 });
      if (typeof value === 'string') edits.push({ start: path.node.start, end: path.node.end, text: JSON.stringify(value) });
    } catch { /* Calls depending on function parameters are handled by their callers. */ }
  } });
  // The initial table-rotation IIFE is no longer needed once lookups are constants.
  // It is the only top-level IIFE receiving a string-table function and a number.
  for (const statement of ast.program.body) {
    const call = statement.type === 'ExpressionStatement' && statement.expression;
    if (call?.type === 'CallExpression' && call.callee.type === 'FunctionExpression' && call.arguments.length === 2
      && call.arguments[0].type === 'Identifier' && call.arguments[1].type === 'NumericLiteral') {
      const name = call.arguments[0].name;
      const table = ast.program.body.find(node => node.type === 'FunctionDeclaration' && node.id.name === name);
      const values = new vm.Script(`${name}()`).runInContext(context, { timeout: 100 });
      if (!table || !Array.isArray(values) || !values.every(value => typeof value === 'string')) throw new Error('Unknown string table initializer');
      edits.push({ start: table.body.start, end: table.body.end,
        text: `{const values=${JSON.stringify(values)};${name}=()=>values;return values;}` });
      edits.push({ start: statement.start, end: statement.end, text: '' });
    }
  }
  const outer = edits.filter(edit => !edits.some(other => other.start < edit.start && other.end >= edit.end));
  for (const edit of outer.sort((a, b) => b.start - a.start)) code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
  return { code, decoded: edits.length };
}
