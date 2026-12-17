import type { InjectionKey, Ref } from 'vue';

export const hostDialogTarget: InjectionKey<Ref<HTMLElement | null>> = Symbol('mono-app-dialog-layer');

export interface ThemeBackgroundPresentation {
  image: string;
  artwork: boolean;
  photo: boolean;
  startupLight: boolean;
  video: string;
}

export const themeBackgroundPresentation: InjectionKey<Ref<ThemeBackgroundPresentation>> = Symbol('window-theme-background');

/** Chooses the stationary backdrop beneath the lyrics surface and home content. */
export function windowBackgroundSource(lyricsOpen: boolean, appearanceReady: boolean) {
  return lyricsOpen && appearanceReady ? 'lyrics' : 'theme';
}
