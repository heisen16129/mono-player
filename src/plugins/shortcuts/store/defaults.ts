import type { PlayerSettings } from '../../../types/music';

export const shortcutsDefaults = {
  serviceShortcuts: [],
  enableAppShortcuts: true,
} satisfies Partial<PlayerSettings>;
