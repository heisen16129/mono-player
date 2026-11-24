const allocations = {
  'services.resolve': ['services.release', 'handle'],
  'services.events.subscribe': ['services.events.unsubscribe', 'subscriptionId'],
  'services.resources.prepare': ['services.resources.release', 'referenceId'],
} as const;
export function allocatesCapability(method: string): boolean { return Object.hasOwn(allocations, method); }
/** Teardown remains best-effort after the caller stops; it cannot start business work. */
export function isCleanupRequest(method: string): boolean {
  return ['services.release', 'services.events.unsubscribe', 'services.resources.release', 'services.cancel', 'events.unsubscribe'].includes(method);
}
export function lateCapabilityRelease(method: string, value: unknown): { method: string; params: Record<string, string> } | undefined {
  if (!allocatesCapability(method) || !value || typeof value !== 'object') return;
  const [release, field] = allocations[method as keyof typeof allocations];
  const id = (value as Record<string, unknown>)[field];
  if (typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return { method: release, params: { [field]: id } };
}
