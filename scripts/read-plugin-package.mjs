import { withClientDependencies } from '../packages/plugin-contracts/src/client-dependencies.mjs';
import { withHostDependencies, isHostModule } from '../packages/plugin-contracts/src/host-dependencies.mjs';

/** Tooling projection; the Rust host independently validates the same document. */
export function readPluginPackage(pkg, { builtin = false } = {}) {
  const mono = pkg.mono;
  if (!mono?.plugin || pkg.name !== mono.plugin.id ||
      (pkg.version !== undefined && pkg.version !== mono.plugin.version)) {
    throw Error('Invalid package.json plugin identity: ' + pkg.name);
  }
  let manifest = mono.plugin;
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
