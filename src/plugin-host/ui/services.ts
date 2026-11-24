import type { RemoteContext } from '../../plugins/remote-client/service';
import type {} from '../../plugins/ui-layout';
import type {PlaybackQueueService} from '../../../packages/plugin-contracts/src/playback-queue';
import type {Context} from '@deepseek-ai/cordis';
import type {CorePlayback} from '../../../packages/plugin-contracts/src/playback';
import type {CoreLibrary} from '../../../packages/plugin-contracts/src/library';
import type {CoreDownloads} from '../../../packages/plugin-contracts/src/downloads';
import type {CoreSources} from '../../../packages/plugin-contracts/src/sources';
import type {LocalLyricsSource,LyricsParser} from '../../../packages/plugin-contracts/src/lyrics';
import type { UIRenderer } from '../../plugins/ui-renderer/renderer';
import type { LayoutService, LibraryPanelService } from '../../../packages/plugin-contracts/src/ui-layout';
import type { SlotRegistry } from '../../../packages/plugin-contracts/src/ui-slots';
import type { NavigationService } from '../../../packages/plugin-contracts/src/navigation';
import type { NotificationsService } from '../../../packages/plugin-contracts/src/notifications';
import type { PlaybackBarPresentation } from '../../../packages/plugin-contracts/src/playback-bar';
import type { AppContextMenusService } from '../../types/appContextMenus';
import type { AppPlaylistDialogsService, AppTrackDialogsService } from '../../types/appDialogs';
import type { ScanDialogService } from '../../../packages/plugin-contracts/src/scan-dialog';
import type { LyricsPresentation } from '../../../packages/plugin-contracts/src/lyrics-presentation';
import type { AppDiscoverSearchService } from '../../types/onlineSearch';
import type {} from '../../plugins/track-info';
import type { TrackInfoService } from '../../plugins/track-info/types';
export interface ApplicationServices {
 applicationContext?:RemoteContext;
 trackInfo?:TrackInfoService;
 playbackQueue?:PlaybackQueueService;
 playback?:CorePlayback;library?:CoreLibrary;downloads?:CoreDownloads;sources?:CoreSources;
 localLyricsSource?:LocalLyricsSource;lyricsParser?:LyricsParser;
 renderer?:UIRenderer;
 layout?:LayoutService;
 slots?:SlotRegistry;
 navigation?:NavigationService;
 libraryPanel?:LibraryPanelService;
 notifications?:NotificationsService;
 playbackBar?:PlaybackBarPresentation;
 contextMenus?:AppContextMenusService;
 playlistDialogs?:AppPlaylistDialogsService;
 trackDialogs?:AppTrackDialogsService;
 scanDialog?:ScanDialogService;
 lyricsPresentation?:LyricsPresentation;
 discoverSearch?:AppDiscoverSearchService;
}
const cropDraftSessions=new WeakMap<object,number|undefined>();
const names=new Set(['mono.application.context','mono.track-info','mono.playback-queue','mono.slots','mono.ui-renderer','mono.layout','mono.layout.panel','mono.navigation','mono.notifications','mono.playback-bar.presentation','mono.track-context-menu','mono.playlist-context-menu','mono.playlist-dialog.state','mono.add-to-playlist-dialog.state','mono.playlist-cover-crop.state','mono.track-metadata.state','mono.cover-editor.state','mono.scan-dialog.state','mono.lyrics-page.presentation','mono.discover.search','mono.playback','mono.library','mono.downloads','mono.sources','mono.lyrics.local','mono.lyrics.parser']);
export function observeApplicationServices(context:Context,listener:(services:ApplicationServices)=>void){
 let active=true;
 const publish=()=>{
  if(!active)return;
  // Cordis 4.0.5 reflect.notify emits internal/service on activation and
  // withdrawal. Read strictly; its event payload can still contain an inactive value.
  const snapshot:ApplicationServices={applicationContext:context.get('mono.application.context'),trackInfo:context.get('mono.track-info'),playback:context.get('mono.playback'),library:context.get('mono.library'),downloads:context.get('mono.downloads'),sources:context.get('mono.sources'),localLyricsSource:context.get('mono.lyrics.local'),lyricsParser:context.get('mono.lyrics.parser')};
  const playbackQueue=context.get('mono.playback-queue') as PlaybackQueueService|undefined;
  if(playbackQueue)snapshot.playbackQueue=playbackQueue;
  const renderer=context.get('mono.ui-renderer') as UIRenderer|undefined;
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
  const edit=context.get('mono.playlist-dialog.state') as AppPlaylistDialogsService|undefined;
  const add=context.get('mono.add-to-playlist-dialog.state') as AppPlaylistDialogsService|undefined;
  const crop=context.get('mono.playlist-cover-crop.state') as AppPlaylistDialogsService|undefined;
  if(edit || add || crop){
    const missing=()=>{throw Error('Dialog plugin is unavailable');};
    snapshot.playlistDialogs={
      getSnapshot:()=>({session:edit?.getSnapshot().session??0,isPlaylistDialogOpen:edit?.getSnapshot().isPlaylistDialogOpen??false,editingPlaylistId:edit?.getSnapshot().editingPlaylistId??null,newPlaylistName:edit?.getSnapshot().newPlaylistName??'',newPlaylistCover:edit?.getSnapshot().newPlaylistCover??null,addToPlaylistTrack:add?.getSnapshot().addToPlaylistTrack??null,isPlaylistCoverCropOpen:crop?.getSnapshot().isPlaylistCoverCropOpen??false,playlistCoverCropImagePath:crop?.getSnapshot().playlistCoverCropImagePath??'',playlistCoverCropTargetId:crop?.getSnapshot().playlistCoverCropTargetId??null,isSavingPlaylistCoverCrop:crop?.getSnapshot().isSavingPlaylistCoverCrop??false}),
      subscribe(fn){const stops=[edit,add,crop].map(service=>service?.subscribe(fn));return()=>{for(const stop of stops)stop?.();};},
      selectCoverFile:crop?.selectCoverFile??missing,
      openCreate:edit?.openCreate??missing,
      openRename:edit?.openRename??missing,
      closeCreate:edit?.closeCreate??missing,
      openAdd:add?.openAdd??missing,
      closeAdd:add?.closeAdd??missing,
      updateDraft:edit?.updateDraft??missing,
      beginCoverSelection:crop?.beginCoverSelection??missing,
      isCoverSelectionCurrent:crop?.isCoverSelectionCurrent??missing,
      acceptCoverSelection:crop?.acceptCoverSelection??missing,
      openCrop:crop?.openCrop??missing,
      closeCrop:crop?.closeCrop??missing,
      beginCropSave(){const operation=crop?.beginCropSave();if(operation)cropDraftSessions.set(operation,edit?.getSnapshot().session);return operation??null;},
      isCropSaveCurrent:crop?.isCropSaveCurrent??missing,
      endCropSave:crop?.endCropSave??missing,
      completeCropSave(operation,cover){
        if(!crop?.completeCropSave(operation,cover))return false;
        if(operation.targetId===null && edit?.getSnapshot().session===cropDraftSessions.get(operation))edit?.updateDraft({newPlaylistCover:cover});
        cropDraftSessions.delete(operation);return true;
      },
    };
  }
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
  const lyricsPresentation=context.get('mono.lyrics-page.presentation') as LyricsPresentation|undefined;
  if(lyricsPresentation)snapshot.lyricsPresentation=lyricsPresentation;
  const discoverSearch=context.get('mono.discover.search') as AppDiscoverSearchService|undefined;
  if(discoverSearch)snapshot.discoverSearch=discoverSearch;
  try{listener(snapshot);}catch{console.warn('Application service observer failed');}
 };
 const stop=context.on('internal/service',name=>{if(names.has(name))publish();},{global:true});
 publish();return ()=>{if(!active)return;active=false;stop();};
}
