import { shallowRef } from 'vue';
import type { LyricsRendererContext } from '../../types/lyricsRenderer';

// The settings dialog can use the active lyrics page without owning its playback lifecycle.
export const currentLyricsContext = shallowRef<LyricsRendererContext | null>(null);
