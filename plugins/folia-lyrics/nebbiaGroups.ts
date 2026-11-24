import { NEBBIA_FADE_STYLES, NEBBIA_LAYOUTS, NEBBIA_SCENERY } from '@folia/components/visualizer/nebbia/types';

const groups = [
  { key: 'fade', values: NEBBIA_FADE_STYLES, minimum: 1 },
  { key: 'layouts', values: NEBBIA_LAYOUTS, minimum: 1 },
  { key: 'scenery', values: NEBBIA_SCENERY, minimum: 0 },
] as const;

export function readNebbiaGroups(value: unknown) {
  const parts = typeof value === 'string' ? value.split('|') : [];
  const selected = groups.map((group, index) => {
    if (parts[index] === undefined) return undefined;
    const values = parts[index].split(',');
    const valid = (group.values as readonly string[]).filter(option => values.includes(option));
    return valid.length >= group.minimum ? valid : undefined;
  });
  return { fade: selected[0], layouts: selected[1], scenery: selected[2] };
}
