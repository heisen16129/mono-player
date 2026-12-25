import { withClientDependencies } from '../packages/plugin-contracts/src/client-dependencies.mjs';
import { withHostDependencies, isHostModule } from '../packages/plugin-contracts/src/host-dependencies.mjs';

/** Resolve standard npm subpath exports; the archive host verifies them independently. */
function resolveEntries(pkg, manifest, builtin) {
  if (pkg.exports === undefined) return manifest;
  const claimed = new Set();
  const paths = new Set();
  return { ...manifest, modules: manifest.modules.map(module => {
    const key = module.runtime === 'client' ? './client' : module.runtime === 'host-js' ? '.' : undefined;
    if (key === undefined) return module;
    if (Object.hasOwn(module, 'entry')) throw Error('Declare JavaScript entry only through package exports: ' + pkg.name);
    if (claimed.has(key)) throw Error('Duplicate package export: ' + key);
    claimed.add(key);
    const value = pkg.exports?.[key];
    const target = typeof value === 'string' ? value : value?.default;
    const entry = typeof target === 'string' && target.startsWith('./') ? target.slice(2) : '';
    const extensions = builtin && module.runtime === 'client' ? /\.(?:js|mjs|ts|tsx)$/ : /\.(?:js|mjs)$/;
    if (!entry || entry.length > 512 || /[\\:\u0000-\u001f%?#<>"|*]/.test(entry) || !extensions.test(entry) || entry.split('/').some(part => !part || part === '.' || part === '..' || /[. ]$/.test(part))) {
      throw Error('Invalid package export ' + key + ': ' + pkg.name);
    }
    if (paths.has(entry.toLowerCase())) throw Error('Client and Host exports must identify different files');
    paths.add(entry.toLowerCase());
    return { ...module, entry };
  }) };
}

/** Tooling projection; the Rust host independently validates the same document. */
export function readPluginPackage(pkg, { builtin = false } = {}) {
  const mono = pkg.mono;
  if (!mono?.plugin || pkg.name !== mono.plugin.id ||
      (pkg.version !== undefined && pkg.version !== mono.plugin.version)) {
    throw Error('Invalid package.json plugin identity: ' + pkg.name);
  }
  let manifest = resolveEntries(pkg, mono.plugin, builtin);
  let inject;
  if (manifest.modules.some(module => module.runtime === 'client') || mono.client) {
    if (manifest.modules.some(module => module.runtime === 'client' && module.requires?.length)) {
      throw Error('Client dependencies must be defined only once: ' + pkg.name);
    }
    ({ manifest, inject } = withClientDependencies(manifest, pkg, { builtin }));
  }
  if (manifest.modules.some(isHostModule) || mono.host) {
    if (manifest.modules.some(module => isHostModule(module) && module.requires?.length)) {
      throw Error('Host dependencies must be defined only once: ' + pkg.name);
    }
    manifest = withHostDependencies(manifest, mono.host);
  }
  return { manifest, inject };
}
