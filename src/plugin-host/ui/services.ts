import type { FavoriteService } from '../../plugins/favorite-service/types';
import type { PlaylistService } from '../../plugins/playlist-service/types';
import type { RemoteContext } from '../../plugins/remote-client/service';
import type {} from '../../plugins/ui-layout';
import type {PlaybackQueueService} from '../../../packages/plugin-contracts/src/playback-queue';
import type {Context} from '@deepseek-ai/cordis';
import type { PlaybackService } from '../../plugins/playback/types';
import type { LibraryService } from '../../plugins/library/types';
import type {DownloadService} from '../../plugins/download-service/types';
import type {SourcesService} from '../../plugins/sources/types';
import type {LocalLyricsSource,LyricsParser} from '../../../packages/plugin-contracts/src/lyrics';
import type { UIRenderer } from '../../plugins/ui-slots/renderer';
import type { LayoutService, LibraryPanelService } from '../../../packages/plugin-contracts/src/ui-layout';
import type { SlotRegistry } from '../../../packages/plugin-contracts/src/ui-slots';
import type { NavigationService } from '../../../packages/plugin-contracts/src/navigation';
import type { NotificationsService } from '../../../packages/plugin-contracts/src/notifications';
import type { PlaybackBarPresentation } from '../../../packages/plugin-contracts/src/playback-bar';
import type { AppContextMenusService } from '../../types/appContextMenus';
import type { AppTrackDialogsService } from '../../types/appDialogs';
import type { ScanDialogService } from '../../../packages/plugin-contracts/src/scan-dialog';
import type { LyricsPresentation } from '../../../packages/plugin-contracts/src/lyrics-presentation';
import type { AppDiscoverSearchService } from '../../plugins/discover-ui/types/onlineSearch';
import type {} from '../../plugins/track-info';
import type { TrackInfoService } from '../../plugins/track-info/types';
export interface ApplicationServices {
 favoriteService?:FavoriteService;
 playlistService?:PlaylistService;
 applicationContext?:RemoteContext;
 trackInfo?:TrackInfoService;
 playbackQueue?:PlaybackQueueService;
 playback?:PlaybackService;library?:LibraryService;downloads?:DownloadService;sources?:SourcesService;
 localLyricsSource?:LocalLyricsSource;lyricsParser?:LyricsParser;
 renderer?:UIRenderer;
 layout?:LayoutService;
 slots?:SlotRegistry;
 navigation?:NavigationService;
 libraryPanel?:LibraryPanelService;
 notifications?:NotificationsService;
 playbackBar?:PlaybackBarPresentation;
 contextMenus?:AppContextMenusService;
 trackDialogs?:AppTrackDialogsService;
 scanDialog?:ScanDialogService;
 lyricsPresentation?:LyricsPresentation;
 discoverSearch?:AppDiscoverSearchService;
}
const names=new Set(['mono.favorite-service','mono.playlist-service','mono.application.context','mono.track-info','mono.playback-queue','mono.slots','mono.slots.renderer','mono.layout','mono.layout.panel','mono.navigation','mono.notifications','mono.playback-bar.presentation','mono.track-context-menu','mono.playlist-context-menu','mono.track-metadata.state','mono.cover-editor.state','mono.scan-dialog.state','mono.lyrics-page-ui.presentation','mono.discover-ui.search','mono.playback','mono.library','mono.downloads','mono.sources','mono.local-lyrics-service','mono.lyrics.parser']);
export function observeApplicationServices(context:Context,listener:(services:ApplicationServices)=>void){
 let active=true;
 const publish=()=>{
  if(!active)return;
  // Cordis 4.0.5 reflect.notify emits internal/service on activation and
  // withdrawal. Read strictly; its event payload can still contain an inactive value.
  const snapshot:ApplicationServices={favoriteService:context.get('mono.favorite-service'),playlistService:context.get('mono.playlist-service'),applicationContext:context.get('mono.application.context'),trackInfo:context.get('mono.track-info'),playback:context.get('mono.playback'),library:context.get('mono.library'),downloads:context.get('mono.downloads'),sources:context.get('mono.sources'),localLyricsSource:context.get('mono.local-lyrics-service'),lyricsParser:context.get('mono.lyrics.parser')};
  const playbackQueue=context.get('mono.playback-queue') as PlaybackQueueService|undefined;
  if(playbackQueue)snapshot.playbackQueue=playbackQueue;
  const renderer=context.get('mono.slots.renderer') as UIRenderer|undefined;
  if(renderer)snapshot.renderer=renderer;
  const layout=context.get('mono.layout') as LayoutService|undefined;
  if(layout)snapshot.layout=layout;
  const slots=context.get('mono.slots') as SlotRegistry|undefined;
  if(slots)snapshot.slots=slots;
  const navigation=context.get('mono.navigation') as NavigationService|undefined;
  if(navigation)snapshot.navigation=navigation;
  const libraryPanel=context.get('mono.layout.panel') as LibraryPanelService|undefined;
  if(libraryPanel)snapshot.libraryPanel=libraryPanel;
  const notifications=context.get('mono.notifications') as NotificationsService|undefined;
  if(notifications)snapshot.notifications=notifications;
  const playbackBar=context.get('mono.playback-bar.presentation') as PlaybackBarPresentation|undefined;
  if(playbackBar)snapshot.playbackBar=playbackBar;
  const trackMenu=context.get('mono.track-context-menu') as import('../../plugins/track-context-menu/model').MenuService|undefined;
  const playlistMenu=context.get('mono.playlist-context-menu') as import('../../plugins/playlist-context-menu/model').MenuService|undefined;
  if(trackMenu || playlistMenu)snapshot.contextMenus={
    getSnapshot:()=>({track:trackMenu?.getSnapshot()??null,playlist:playlistMenu?.getSnapshot()??null}),
    subscribe(listener){const a=trackMenu?.subscribe(listener),b=playlistMenu?.subscribe(listener);return ()=>{a?.();b?.();};},
    openTrack(track,x,y){playlistMenu?.close();trackMenu?.open({track,x,y});},
    openPlaylist(playlist,x,y){playlistMenu?.open({playlist,x,y});},
    closeTrack(){trackMenu?.close();},closePlaylist(){playlistMenu?.close();},close(){trackMenu?.close();playlistMenu?.close();},
  };
  const metadata=context.get('mono.track-metadata.state') as AppTrackDialogsService|undefined;
  const cover=context.get('mono.cover-editor.state') as AppTrackDialogsService|undefined;
  if(metadata || cover){
    const missing=()=>{throw Error('Dialog plugin is unavailable');};
    snapshot.trackDialogs={
      getSnapshot:()=>({metadataEditingTrack:metadata?.getSnapshot().metadataEditingTrack??null,isSavingTrackMetadata:metadata?.getSnapshot().isSavingTrackMetadata??false,trackMetadataError:metadata?.getSnapshot().trackMetadataError??null,coverSession:cover?.getSnapshot().coverSession??0,coverCropTrack:cover?.getSnapshot().coverCropTrack??null,coverCropImagePath:cover?.getSnapshot().coverCropImagePath??'',isSavingCoverCrop:cover?.getSnapshot().isSavingCoverCrop??false}),
      subscribe(fn){const a=metadata?.subscribe(fn),b=cover?.subscribe(fn);return()=>{a?.();b?.();};},
      selectCoverFile:cover?.selectCoverFile??missing,
      openMetadata:metadata?.openMetadata??missing,closeMetadata:metadata?.closeMetadata??(()=>{}),setMetadataError:metadata?.setMetadataError??missing,beginMetadataSave:metadata?.beginMetadataSave??(()=>null),isMetadataSaveCurrent:metadata?.isMetadataSaveCurrent??(()=>false),completeMetadataSave:metadata?.completeMetadataSave??(()=>false),endMetadataSave:metadata?.endMetadataSave??(()=>{}),
      openCover:cover?.openCover??missing,closeCover:cover?.closeCover??(()=>{}),beginCoverSelection:cover?.beginCoverSelection??(()=>null),isCoverSelectionCurrent:cover?.isCoverSelectionCurrent??(()=>false),acceptCoverSelection:cover?.acceptCoverSelection??(()=>false),beginCoverSave:cover?.beginCoverSave??(()=>null),isCoverSaveCurrent:cover?.isCoverSaveCurrent??(()=>false),completeCoverSave:cover?.completeCoverSave??(()=>false),endCoverSave:cover?.endCoverSave??(()=>{}),
    };
  }
  const scanDialog=context.get('mono.scan-dialog.state') as ScanDialogService|undefined;
  if(scanDialog)snapshot.scanDialog=scanDialog;
  const lyricsPresentation=context.get('mono.lyrics-page-ui.presentation') as LyricsPresentation|undefined;
  if(lyricsPresentation)snapshot.lyricsPresentation=lyricsPresentation;
  const discoverSearch=context.get('mono.discover-ui.search') as AppDiscoverSearchService|undefined;
  if(discoverSearch)snapshot.discoverSearch=discoverSearch;
  try{listener(snapshot);}catch{console.warn('Application service observer failed');}
 };
 const stop=context.on('internal/service',name=>{if(names.has(name))publish();},{global:true});
 publish();return ()=>{if(!active)return;active=false;stop();};
}
