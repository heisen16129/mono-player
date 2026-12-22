const hostRuntimes = new Set(['rust', 'node', 'host-js']);
export const isHostModule = module => hostRuntimes.has(module.runtime);

function requirement(value) {
  const spec = typeof value === 'string' ? { serviceId: value } : value;
  if (!spec || typeof spec !== 'object' || Array.isArray(spec) ||
      Object.keys(spec).some(key => !['serviceId', 'version', 'optional'].includes(key)) ||
      typeof spec.serviceId !== 'string' || spec.serviceId.length > 128 ||
      !/^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*$/.test(spec.serviceId) ||
      (spec.version !== undefined && (typeof spec.version !== 'string' || !spec.version.trim())) ||
      (spec.optional !== undefined && typeof spec.optional !== 'boolean')) {
    throw Error('Invalid Host dependency: ' + JSON.stringify(value));
  }
  return {
    serviceId: spec.serviceId, version: spec.version ?? '*', ...(spec.optional ? { optional: true } : {}),
  };
}

/** Project authoring metadata onto host modules only; never grant access or change exports. */
export function withHostDependencies(manifest, authoring) {
  const modules = manifest.modules.filter(isHostModule);
  if (!modules.length || !authoring || typeof authoring !== 'object') {
    throw Error('No Host dependency declaration for ' + manifest.id);
  }
  const keys = Object.keys(authoring);
  if (keys.length !== 1 || !['requires', 'modules'].includes(keys[0])) {
    throw Error('Declare mono.host.requires or mono.host.modules: ' + manifest.id);
  }
  let byModule;
  if (keys[0] === 'requires' && modules.length === 1) {
    byModule = { [modules[0].id]: authoring.requires };
  } else if (keys[0] === 'modules' && authoring.modules &&
      !Array.isArray(authoring.modules) && typeof authoring.modules === 'object' &&
      Object.keys(authoring.modules).length === modules.length &&
      modules.every(module => Object.hasOwn(authoring.modules, module.id))) {
    byModule = authoring.modules;
  } else {
    throw Error('Host dependency declaration must cover exactly the Host modules: ' + manifest.id);
  }
  return { ...manifest, modules: manifest.modules.map(module => {
    if (!isHostModule(module)) return module;
    const list = byModule[module.id];
    if (!Array.isArray(list)) throw Error('Expected Host dependency array: ' + manifest.id + '/' + module.id);
    const requires = list.map(requirement);
    if (new Set(requires.map(item => item.serviceId)).size !== requires.length) {
      throw Error('Duplicate Host dependency: ' + manifest.id + '/' + module.id);
    }
    return { ...module, requires };
  }) };
}
