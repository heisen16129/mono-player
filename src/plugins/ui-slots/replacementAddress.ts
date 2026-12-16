import type { PackageSlotContribution } from '../../../packages/plugin-contracts/src/ui-slots';

export const homeLayoutAddress = 'shell.home-layout';
export function declaresHomeLayout(spec: PackageSlotContribution) {
  return spec.slot === homeLayoutAddress && spec.kind === 'keyed' && spec.key === 'home' && spec.view === 'page' && spec.requiresBackground !== true;
}
export const pageReplacementPermission = 'ui.page.replace';
export const legacyPageReplacementPermission = 'ui.library-page.replace';

export function authorizedReplacementAddress(spec: PackageSlotContribution, grants: readonly string[]) {
  const target = packageReplacementAddress(spec);
  // A package manifest cannot select the whole window. Only the host's explicit action can.
  if (target === homeLayoutAddress || target === 'shell.root') return undefined;
  if (spec.slot === 'library.page-replacement') {
    return target === 'page.all-songs' && grants.includes(legacyPageReplacementPermission) ? target : undefined;
  }
  return grants.includes(pageReplacementPermission) ? target : undefined;
}

// Layout panel IDs use a colon, which is not accepted in manifest keys.
export function pageReplacementAddress(key: string) {
  return key.startsWith('package:') ? 'package.' + key.slice('package:'.length) : key;
}

const componentName = /^[a-z][a-z0-9-]{0,47}$/;
const pageName = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;
export function splitReplacementAddress(address: string) {
  const [page, component, ...extra] = address.split('#');
  if (extra.length || !pageName.test(page) || (component !== undefined && !componentName.test(component))) return;
  return { page, component };
}

export function isReplacementSlot(slot: string) {
  return slot === 'library.page-replacement' || slot === 'page.replacement' || slot.startsWith('page.replacement.');
}

/** Translate old package manifests at the boundary. All mounted targets use the same address. */
export function packageReplacementAddress(spec: PackageSlotContribution) {
  if (!isReplacementSlot(spec.slot) || spec.kind !== 'keyed' || spec.view !== 'page' || !spec.key
    || !pageName.test(spec.key)) return;
  const suffix = spec.slot.startsWith('page.replacement.') ? spec.slot.slice('page.replacement.'.length) : undefined;
  const address = suffix === undefined ? spec.key : spec.key + '#' + suffix;
  return splitReplacementAddress(address) ? address : undefined;
}
