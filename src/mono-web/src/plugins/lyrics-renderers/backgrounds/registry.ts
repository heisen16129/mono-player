import { shallowReactive, type Component } from 'vue';

interface LyricsBackgroundContribution {
  id: string;
  name: string;
  component: Component;
  numberOptions?: Readonly<Record<string, { label: string; min: number; max: number; step: number; default: number }>>;
}

export const lyricsBackgrounds = shallowReactive(new Map<string, LyricsBackgroundContribution>());

export function registerLyricsBackground(background: LyricsBackgroundContribution) {
  if (!/^[a-zA-Z0-9._-]{1,128}$/.test(background.id) || lyricsBackgrounds.has(background.id)) throw new Error('Duplicate lyrics background ID');
  lyricsBackgrounds.set(background.id, background);
  return () => { if (lyricsBackgrounds.get(background.id) === background) lyricsBackgrounds.delete(background.id); };
}
