import type { HostPackage } from '../../../plugin-host/package-management/packages';

export const pluginPagePackages = (packages: readonly HostPackage[]) =>
  packages.filter(item => item.trust !== 'builtin' || item.manifest.experimental === true);

export function filterPluginPagePackages(packages: readonly HostPackage[], showExperimental: boolean, query: string) {
  const term = query.trim().toLocaleLowerCase();
  return packages.filter(({ manifest }) =>
    (showExperimental || manifest.experimental !== true) &&
    (!term || [manifest.name, manifest.id, manifest.version, manifest.description ?? '', manifest.author ?? '']
      .some(value => value.toLocaleLowerCase().includes(term))));
}
