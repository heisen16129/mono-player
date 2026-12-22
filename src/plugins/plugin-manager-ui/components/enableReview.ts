import type { HostPackage } from '../../../plugin-host/package-management/packages';

const execution = [
  { runtime: 'client', permission: 'runtime.ui.execute' },
  { runtime: 'node', permission: 'runtime.node.execute' },
  { runtime: 'host-js', permission: 'runtime.host-js.execute' },
] as const;

export function executionPermissions(item: HostPackage) {
  return execution.filter(({ runtime, permission }) => item.trust !== 'builtin'
    && item.manifest.permissions.includes(permission)
    && item.manifest.modules.some(module => module.runtime === runtime))
    .map(({ permission }) => permission);
}

export function selectablePermissions(item: HostPackage) {
  const onConfirm: readonly string[] = executionPermissions(item);
  return item.manifest.permissions.filter(permission => !onConfirm.includes(permission));
}

/** Only call on explicit submit of the exact package revision shown in the dialog. */
export function confirmedPermissions(item: HostPackage, selected: readonly string[]) {
  const permissions = selectablePermissions(item).filter(permission => selected.includes(permission));
  return [...permissions, ...executionPermissions(item)];
}
