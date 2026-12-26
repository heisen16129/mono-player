import { shallowRef } from 'vue';
import type { LyricsRendererContext } from './types/lyricsRenderer';

// Style previews observe the active renderer context. Feature buttons use their own services.
export const currentLyricsContext = shallowRef<LyricsRendererContext | null>(null);
