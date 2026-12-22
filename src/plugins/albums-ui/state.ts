import { shallowRef } from 'vue';

export function createAlbumViewState(showPage: (albumName?: string) => void) {
  const selectedName = shallowRef<string | null>(null);
  const scrollTop = shallowRef(0);
  const locateRequest = shallowRef<{ name: string } | null>(null);
  return {
    selectedName, scrollTop, locateRequest,
    show() { locateRequest.value = null; showPage(); },
    open(name: string) {
      selectedName.value = name;
      locateRequest.value = { name };
      showPage(name);
    },
  };
}

export type AlbumViewState = ReturnType<typeof createAlbumViewState>;
