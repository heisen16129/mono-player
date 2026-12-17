import type { ConfigField, ConfigValues } from '../../../packages/plugin-contracts/src/config';

type Row = { key:string; field:ConfigField };

/** Place dependent sliders with their controller when that controller is also on this tab. */
export function groupPackageSettingsRows<T extends Row>(rows:readonly T[], values:Partial<ConfigValues>) {
  const groups = new Map<string,{key:string; items:T[]}>();
  const byKey = new Map(rows.map(row => [row.key,row]));
  const children = new Map<string,T[]>();
  for (const row of rows) {
    const when = row.field.type === 'number' ? row.field.range?.visibleWhen : undefined;
    const parent = when ? byKey.get(when.key) : undefined;
    if (when && (values[when.key] ?? parent?.field.default) !== when.equals) continue;
    // The schema only allows boolean or string controllers.
    if (parent && parent.field.type !== 'number' && parent.key !== row.key) {
      const items = children.get(parent.key) ?? [];
      items.push(row);
      children.set(parent.key,items);
    } else groups.set(row.key,{key:row.key,items:[row]});
  }
  for (const [key,items] of children) groups.get(key)?.items.push(...items);
  return [...groups.values()];
}
