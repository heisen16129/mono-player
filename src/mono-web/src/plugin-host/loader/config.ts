/** JSON-only Loader input. In particular, user configuration cannot execute !!js. */
export function snapshotEntryConfig(value: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (value === undefined) return undefined;
  const text = JSON.stringify(value);
  if (new TextEncoder().encode(text).length > 64 * 1024) throw new Error('Plugin configuration exceeds size limit');
  const snapshot: unknown = JSON.parse(text);
  const valid = (value: unknown, depth: number): boolean => {
    if (depth > 16) return false;
    if (!value || typeof value !== 'object') return true;
    return Object.entries(value).every(([key, child]) =>
      !['__jsExpr', '__proto__', 'prototype', 'constructor'].includes(key) && valid(child, depth + 1));
  };
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot) || !valid(snapshot, 0)) {
    throw new Error('Invalid plugin configuration');
  }
  return snapshot as Record<string, unknown>;
}
