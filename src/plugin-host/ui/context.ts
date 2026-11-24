import type {DesktopPresentationReader} from '../../../packages/plugin-contracts/src/desktop-presentation';
import type {DesktopPlaybackControls} from '../../../packages/plugin-contracts/src/desktop-actions';
import type {DesktopLyricsWindow} from '../../../packages/plugin-contracts/src/desktop-window';
import type {CoreSources} from '../../../packages/plugin-contracts/src/sources';
import { inject, onScopeDispose, shallowRef, watch, type InjectionKey, type ShallowRef } from 'vue';
import type { LayoutService, LayoutSnapshot, LibraryPanelService } from '../../../packages/plugin-contracts/src/ui-layout';
import type { LyricsParser } from '../../../packages/plugin-contracts/src/lyrics';
import type {CoreDownloads} from '../../../packages/plugin-contracts/src/downloads';
import type { NotificationsService } from '../../../packages/plugin-contracts/src/notifications';

export const NOTIFICATIONS_SERVICE: InjectionKey<ShallowRef<NotificationsService | undefined>> = Symbol('mono.notifications');

export const LAYOUT_SERVICE: InjectionKey<ShallowRef<LayoutService | undefined>> = Symbol('mono.layout');
export const LIBRARY_PANEL_SERVICE: InjectionKey<ShallowRef<LibraryPanelService | undefined>> = Symbol('mono.layout.panel');

export function useLibraryPanelService() {
  const service = inject(LIBRARY_PANEL_SERVICE);
  if (!service) throw new Error('Library panel service host is missing');
  return service;
}

export function useLayoutService() {
  const service = inject(LAYOUT_SERVICE);
  if (!service) throw new Error('Layout service host is missing');
  return service;
}

export function useLayoutPanel() {
  const service = useLayoutService();
  const snapshot = shallowRef<LayoutSnapshot>();
  const unwatch = watch(service, (value, _previous, cleanup) => {
    snapshot.value = value?.getSnapshot();
    if (value) cleanup(value.subscribe(() => { snapshot.value = value.getSnapshot(); }));
  }, { immediate: true, flush: 'sync' });
  onScopeDispose(unwatch);
  return snapshot;
}
export const LYRICS_PARSER: InjectionKey<ShallowRef<LyricsParser | undefined>> = Symbol('mono.lyrics.parser');
export const DOWNLOADS_SERVICE:InjectionKey<ShallowRef<CoreDownloads|undefined>>=Symbol('mono.downloads');
export function useDownloadsService(){
  const service=inject(DOWNLOADS_SERVICE);
  if(!service)throw new Error('Downloads service host is missing');
  return service;
}

export function useLyricsParser() {
  const parser = inject(LYRICS_PARSER);
  if (!parser) throw new Error('Lyrics parser host is missing');
  return parser;
}

export const SOURCES_SERVICE:InjectionKey<ShallowRef<CoreSources|undefined>>=Symbol('mono.sources');
export function useSourcesService(){
  const service=inject(SOURCES_SERVICE);if(!service)throw new Error('Sources service host is missing');return service;
}

export const DESKTOP_WINDOW:InjectionKey<ShallowRef<DesktopLyricsWindow|undefined>>=Symbol('mono.desktop-lyrics.window');
export function useDesktopWindow(){const service=inject(DESKTOP_WINDOW);if(!service)throw new Error('Desktop window host is missing');return service;}

export const DESKTOP_CONTROLS:InjectionKey<ShallowRef<DesktopPlaybackControls|undefined>>=Symbol('mono.desktop-lyrics.controls');
export function useDesktopControls(){const controls=inject(DESKTOP_CONTROLS);if(!controls)throw new Error('Desktop controls host is missing');return controls;}

export const DESKTOP_PRESENTATION:InjectionKey<ShallowRef<DesktopPresentationReader|undefined>>=Symbol('mono.desktop-lyrics.presentation');
export function useDesktopPresentation(){const service=inject(DESKTOP_PRESENTATION);if(!service)throw new Error('Desktop presentation host is missing');return service;}

import type { TrackInfoService } from '../../plugins/track-info/types';
export const TRACK_INFO_SERVICE:InjectionKey<ShallowRef<TrackInfoService|undefined>>=Symbol('mono.track-info');
export function useTrackInfoService(){const service=inject(TRACK_INFO_SERVICE);if(!service)throw new Error('Track information host is missing');return service;}
