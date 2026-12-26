import { inject, provide, type InjectionKey } from 'vue';
import { usePluginService } from '../../remote-client/useService';
import type {} from '../../artists-ui';
import type {} from '../../albums-ui';

function createTrackLinks() {
  return {
    artists: usePluginService('mono.artists-ui'),
    albums: usePluginService('mono.albums-ui'),
  };
}
const key: InjectionKey<ReturnType<typeof createTrackLinks>> = Symbol('track-links');
export function provideTrackLinks() { provide(key, createTrackLinks()); }
export function useTrackLinks() {
  const links = inject(key);
  if (!links) throw new Error('Track links are unavailable');
  return links;
}
