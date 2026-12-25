import { build } from 'esbuild';
import { parse, compileScript, compileStyle, compileTemplate } from '@vue/compiler-sfc';
import ts from 'typescript';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const require = createRequire(import.meta.url);
const sharedDependencies = Object.fromEntries(['vue', '@deepseek-ai/cordis'].map(name => [name, require(`${name}/package.json`).version]));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

/** Produces an inert factory; admission and execution belong to a future host loader. */
export async function buildTrustedUI(entryPoint, { inject, virtualModules = {}, nodePaths = [], extraStyles = [], outputEntry = 'ui.mjs' } = {}) {
  const styles = new Map();
  const base = path.dirname(path.resolve(entryPoint));
  const result = await build({ entryPoints: [entryPoint], bundle: true, write: false, format: 'iife',
    globalName: '__monoUIExports', platform: 'browser', target: 'es2022', metafile: true, nodePaths,
    plugins: [{ name: 'host-shared-ui', setup(builder) {
      builder.onResolve({ filter: /.*/ }, ({ path: name }) => {
        if (Object.hasOwn(virtualModules, name)) return { path: name, namespace: 'mono-ui-virtual' };
      });
      builder.onLoad({ filter: /.*/, namespace: 'mono-ui-virtual' }, ({ path: name }) => {
        const value = virtualModules[name];
        return { ...(typeof value === 'string' ? {contents:value} : value), loader: 'js' };
      });
      builder.onResolve({ filter: /^(vue|@deepseek-ai\/cordis)(\/|$)/ }, ({ path: name }) => {
        if (!(name in sharedDependencies)) throw Error(`Shared dependency subpaths are unsupported: ${name}`);
        return { path: name, namespace: 'host-shared-ui' };
      });
      builder.onLoad({ filter: /.*/, namespace: 'host-shared-ui' }, ({ path: name }) => ({
        contents: `module.exports = __monoUIShared[${JSON.stringify(name)}];`, loader: 'js',
      }));
      builder.onLoad({ filter: /\.vue$/ }, async ({ path: filename }) => {
        const { descriptor, errors } = parse(await readFile(filename, 'utf8'), { filename });
        if (errors.length) throw errors[0];
        if (descriptor.script?.src || descriptor.scriptSetup?.src || descriptor.template?.src) throw Error('External SFC blocks are unsupported');
        const id = digest(path.relative(base, filename).replaceAll('\\', '/')).slice(0, 12);
        let script;
        if (descriptor.script || descriptor.scriptSetup) {
          script = compileScript(descriptor, { id, inlineTemplate: true, genDefaultAs: '__component',
            fs: { fileExists: existsSync, readFile: file => readFileSync(file, 'utf8') } }).content;
        } else { script = 'const __component = {};'; }
        if (!descriptor.scriptSetup) {
          const template = compileTemplate({ source: descriptor.template?.content ?? '', filename, id,
            scoped: descriptor.styles.some(style => style.scoped) });
          if (template.errors.length) throw template.errors[0];
          script += `\n${template.code}\n__component.render = render;`;
        }
        const css = [];
        for (const style of descriptor.styles) {
          if (style.src || style.lang || style.module || /url\s*\(|@import/i.test(style.content)) throw Error('Only inline CSS without asset imports is supported');
          const compiled = compileStyle({ source: style.content, filename, id: `data-v-${id}`, scoped: style.scoped });
          if (compiled.errors.length) throw compiled.errors[0];
          css.push(compiled.code);
        }
        styles.set(filename, css.join('\n'));
        return { contents: `${script}\n${descriptor.styles.some(style => style.scoped) ? `__component.__scopeId = "data-v-${id}";` : ''}\nexport default __component;`, loader: 'ts', resolveDir: path.dirname(filename) };
      });
    } }],
  });
  const output = result.outputFiles[0].text;
  const ast = ts.createSourceFile('ui.js', output, ts.ScriptTarget.Latest, true);
  const check = node => {
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
      || (ts.isIdentifier(node.expression) && node.expression.text === '__require'))) {
      throw Error('Runtime module loading is unsupported in UI build artifacts');
    }
    ts.forEachChild(node, check);
  };
  check(ast);
  const dependencies = JSON.stringify(sharedDependencies);
  const factory = `// Generated UI factory. Importing this file does not activate the plugin.\nexport function instantiate(shared) {\nconst expected = ${dependencies};\nfor (const name of Object.keys(expected)) {\n  if (!shared?.[name] || shared.versions?.[name] !== expected[name]) throw new Error('Shared UI dependency mismatch: ' + name);\n}\nconst __monoUIShared = shared;\n${output}\nreturn ${inject === undefined ? '__monoUIExports' : '{ ...__monoUIExports, inject: ' + JSON.stringify(inject) + ' }'};\n}\n`;
  const css = extraStyles.concat([...styles].sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => value)).filter(Boolean).join('\n');
  if (typeof outputEntry !== 'string' || !/\.(?:js|mjs)$/.test(outputEntry) || outputEntry.split('/').some(part => !part || part === '.' || part === '..') || /[\\:]/.test(outputEntry)) throw Error('Invalid UI output entry');
  const styleEntry = outputEntry.replace(/\.(?:js|mjs)$/, '.css');
  const files = { [outputEntry]: factory, ...(css ? { [styleEntry]: css } : {}) };
  const descriptor = { format: 'mono-ui-factory-v1', entry: outputEntry, styles: css ? [styleEntry] : [], sharedDependencies,
    files: Object.fromEntries(Object.entries(files).map(([name, content]) => [name, digest(content)])) };
  return { files, descriptor, inputs: Object.keys(result.metafile.inputs) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [entry, destination] = process.argv.slice(2);
  if (!entry || !destination) throw Error('Usage: node scripts/build-trusted-ui.mjs <entry.ts> <output-directory>');
  const output = path.resolve(destination);
  const built = await buildTrustedUI(path.resolve(entry));
  await mkdir(output, { recursive: true });
  for (const [name, content] of Object.entries(built.files)) await writeFile(path.join(output, name), content);
  await writeFile(path.join(output, 'ui-build.json'), JSON.stringify(built.descriptor, null, 2) + '\n');
  console.log(`UI build: ${output}`);
}
