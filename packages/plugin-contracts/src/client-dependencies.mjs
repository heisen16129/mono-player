// Authoring metadata. Installation manifests and Client factories are build outputs.
export function clientInject(pkg) {
  return (pkg.mono?.client?.inject ?? []).map(spec => typeof spec === 'string' ? spec : spec.serviceId);
}

export function clientDependencies(pkg, { builtin = false } = {}) {
  const client = pkg.mono?.client;
  if (!client || !Array.isArray(client.inject) ||
      (client.hostRequires !== undefined && !Array.isArray(client.hostRequires))) {
    throw Error('Expected mono.client.inject and optional mono.client.hostRequires arrays');
  }
  const seen = new Set();
  const requires = [];
  const inject = [];
  function add(value, injectHere) {
    const spec = typeof value === 'string' ? { serviceId: value } : value;
    if (!spec || typeof spec !== 'object' || Array.isArray(spec) ||
        Object.keys(spec).some(key => !['serviceId', 'version', 'optional', 'host'].includes(key)) ||
        typeof spec.serviceId !== 'string' || spec.serviceId.length > 128 ||
        !/^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*$/.test(spec.serviceId) ||
        (spec.version !== undefined && (typeof spec.version !== 'string' || !spec.version.trim())) ||
        (spec.optional !== undefined && spec.optional !== true) ||
        (spec.host !== undefined && (spec.host !== false || !injectHere || !builtin))) {
      throw Error('Invalid Client dependency: ' + JSON.stringify(value));
    }
    if (!builtin && (injectHere ? spec.optional === true : spec.optional !== true)) {
      throw Error(injectHere ? 'Cordis Client imports cannot be optional' : 'Remote Client imports must not block Cordis activation');
    }
    if (seen.has(spec.serviceId)) throw Error('Duplicate Client dependency: ' + spec.serviceId);
    seen.add(spec.serviceId);
    if (injectHere) inject.push(spec.serviceId);
    if (spec.host !== false) requires.push({
      serviceId: spec.serviceId, version: spec.version ?? '*', ...(spec.optional ? { optional: true } : {}),
    });
  }
  for (const spec of client.inject) add(spec, true);
  for (const spec of client.hostRequires ?? []) add(spec, false);
  return { inject, requires };
}

export function withClientDependencies(manifest, pkg, { builtin = false } = {}) {
  const modules = manifest.modules.filter(module => module.runtime === 'client');
  if (modules.length !== 1 || pkg.name !== manifest.id) {
    throw Error('Expected one Client module in matching package ' + manifest.id);
  }
  const { inject, requires } = clientDependencies(pkg, { builtin });
  const module = modules[0];
  return { inject, manifest: { ...manifest, modules: manifest.modules.map(entry =>
    entry === module ? { ...module, requires } : entry) } };
}
