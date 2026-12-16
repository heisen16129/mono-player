import type { SlotRegistry } from '../../packages/plugin-contracts/src/ui-slots';

export function resolveRootContentSurface(slots: SlotRegistry | undefined) {
  const root = slots?.has('root') ? slots.resolveRoot()[0] : undefined;
  return root && slots?.has('shell.content') ? slots.resolve(root.owner, 'shell.content')[0]?.owner.token : undefined;
}
