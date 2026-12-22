import type { SlotRegistry } from '../../../../packages/plugin-contracts/src/ui-slots';
import type { HostPackage } from '../../../plugin-host/package-management/packages';

export const PLUGIN_CARD_ACTIONS_SLOT = 'plugins.card-actions';

export function registeredClientPageKey(item: HostPackage, slots: Pick<SlotRegistry, 'has'>, placement: 'card' | 'details' = 'details'): string | undefined {
  if (!item.manifest.modules.some(module => module.runtime === 'client')) return undefined;
  const id = item.manifest.id;
  const key = `package:${id}`;
  if (slots.has('main.page', key)) return key;

  // Older packages can supply their own Open Page action in the keyed card slot.
  if (placement === 'card' && slots.has(PLUGIN_CARD_ACTIONS_SLOT, id)) return undefined;
  const legacyKey = `page.${id}`;
  if (slots.has('main.page', legacyKey)) return legacyKey;
}
