import { MACHI_QUALITY_REVISION } from '@folia/components/visualizer/machi/types';

export function readMachiViews(value: unknown): unknown {
  if (typeof value !== 'string') return undefined;
  try { return JSON.parse(value); } catch { return undefined; }
}

export function applyCompoundTuning(mode: string, tuning: Record<string, unknown>) {
  if (mode !== 'diorama' && mode !== 'machi') return;
  const prefix = mode === 'diorama' ? 'geometry_' : 'quality_';
  const group: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(tuning)) {
    if (!key.startsWith(prefix)) continue;
    group[key.slice(prefix.length)] = value;
    delete tuning[key];
  }
  if (mode === 'machi' && typeof tuning.machiViews === 'string') {
    tuning.views = readMachiViews(tuning.machiViews);
    delete tuning.machiViews;
  }
  if (!Object.keys(group).length) return;
  if (mode === 'diorama') {
    tuning.geometryVisibility = group;
  } else {
    if (group.renderScale !== undefined && group.renderScale !== 'global') group.renderScale = Number(group.renderScale);
    group.revision = MACHI_QUALITY_REVISION;
    tuning.quality = group;
  }
}
