import type { InjectionKey, Ref } from 'vue';

export const hostDialogTarget: InjectionKey<Ref<HTMLElement | null>> = Symbol('mono-app-dialog-layer');

export const lyricsBackgroundTarget: InjectionKey<Ref<HTMLElement | null>> = Symbol('window-lyrics-background');

export interface ThemeBackgroundPresentation {
  image: string;
  artwork: boolean;
  photo: boolean;
  startupLight: boolean;
  video: string;
}

export const themeBackgroundPresentation: InjectionKey<Ref<ThemeBackgroundPresentation>> = Symbol('window-theme-background');

/** The closing animation is foreground-only: the shared backdrop returns to home as soon as lyrics close. */
export function windowBackgroundSource(lyricsOpen: boolean, appearanceReady: boolean, followHome: boolean) {
  return lyricsOpen && appearanceReady && !followHome ? 'lyrics' : 'theme';
}
