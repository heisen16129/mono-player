import type { SlotRegistry } from '../../packages/plugin-contracts/src/ui-slots';

export function resolveRootContentSurface(slots: SlotRegistry | undefined) {
  const root = slots?.has('root') ? slots.resolveRoot()[0] : undefined;
  // Isolated roots own no host outlets; the default root retains those declarations.
  if (root?.bindings.externalInterface === true) return undefined;
  return root && slots?.has('shell.content') ? slots.resolve(root.owner, 'shell.content')[0]?.owner.token : undefined;
}
