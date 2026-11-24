import { computed } from 'vue';
import type { AppDialogsHostListeners, AppDialogsHostProps } from '../types/appDialogs';

type AppDialogsPropSources = {
  [Key in keyof AppDialogsHostProps]: () => AppDialogsHostProps[Key];
};

interface UseAppDialogsBindingsOptions {
  listeners: AppDialogsHostListeners;
  props: AppDialogsPropSources;
}

export function useAppDialogsBindings({ listeners, props }: UseAppDialogsBindingsOptions) {
  const appDialogsProps = computed<AppDialogsHostProps>(() => ({
    locale: props.locale(),
    playlists: props.playlists(),
    tracksForPlaylist: props.tracksForPlaylist(),
  }));

  return {
    appDialogsListeners: listeners,
    appDialogsProps,
  };
}
