import { shallowReactive, type Component } from 'vue';

interface LyricsBackgroundContribution {
  id: string;
  name: string;
  component: Component;
  isolated?: boolean;
  numberOptions?: Readonly<Record<string, { label: string; min: number; max: number; step: number; default: number }>>;
}

export const activeIsolatedBackgrounds = shallowReactive(new Set<string>());
export const lyricsBackgrounds = shallowReactive(new Map<string, LyricsBackgroundContribution>());

export function registerLyricsBackground(background: LyricsBackgroundContribution) {
  if (!/^[a-zA-Z0-9._-]{1,128}$/.test(background.id) || lyricsBackgrounds.has(background.id)) throw new Error('Duplicate lyrics background ID');
  lyricsBackgrounds.set(background.id, background);
  return () => { lyricsBackgrounds.delete(background.id); };
}
