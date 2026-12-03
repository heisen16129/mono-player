import * as favoriteService from './favorite-service';
import * as playlistService from './playlist-service';
import * as baseContextMenu from './base-context-menu';
import * as baseDialog from './base-dialog';
import * as windowControls from './window-controls-ui';
import * as imageCropper from './image-cropper';
import * as searchInput from './search-input';
import * as trackCover from './track-cover';
import * as folderCover from './folder-cover';
import * as spinnerIcon from './spinner-icon';
import * as onlineSearch from './discover-ui/online-search/index';
import * as playlistNav from './playlists-ui';
import * as favoritesNav from './favorites-ui';
import * as navigationMenu from './navigation-menu';
import * as navigationBrand from './navigation-brand';
import * as accountBar from './account-bar';
import * as libraryContentLayout from './library-content-layout';
import * as localFolders from './local-folders';
import * as allSongs from './all-songs-ui';
import * as recentAdded from './recent-added-ui';
import * as recentPlayed from './recent-played-ui';
import * as emptyState from './empty-state';
import * as defaultCover from './default-cover';
import * as trackTable from './track-table';
import * as audioEffects from './audio-effects';
import * as audioEffectsHost from './audio-effects-host';
import * as splitPlugin5 from './scan-dialog';
import * as splitPlugin4 from './playlist-cover-crop';
import * as splitPlugin3 from './playlist-dialog';
import * as splitPlugin2 from './add-to-playlist-dialog';
import * as splitPlugin1 from './playlist-context-menu';
import * as splitPlugin0 from './track-context-menu';
import * as playbackSpeed from './playback-speed';
import * as volumeControl from './volume-control';
import * as shortcuts from './shortcuts';
import * as lyricsSearch from './lyrics-search';
import * as sourceSearchUI from './source-search-ui';
import * as coverSearch from './cover-search';
import * as trackMetadata from './track-metadata';
import * as coverEditor from './cover-editor';
import * as baseProfile from '../plugin-host/boot/profiles/base.json';
import * as connection from './connection';
import * as hmr from './hmr';
import * as desktopProfile from '../plugin-host/boot/profiles/all.json';
import * as trackInfo from './track-info';
import * as gateway from './gateway-desktop';
import * as remoteClient from './remote-client';
import * as storageDomain from './storage-domain';
import * as storageJson from './storage-json';
import * as storageMemory from './storage-memory';
import * as storageLocal from './storage-local';
import * as storageSqlite from './storage-sqlite';
import * as storage from './storage';
import * as storageFiles from './storage-files';
import * as fileOperations from './file-operations-service';
import * as eventReporting from './event-reporting';
import * as logReporting from './log-reporting';
import * as albums from './albums-ui';
import * as artistPanel from './artist-panel';
import * as libraryPanel from './library-panel';
import * as settingsSystem from './settings-system-ui';
import * as lyricsWallpaper from './lyrics-wallpaper';
import * as settingsPlugins from './settings-plugins-ui';
import * as settingsLyrics from './settings-lyrics-ui';
import { registerDesktopLyricsSettings } from './desktop-lyrics/settings';
import * as settingsPlayback from './settings-playback-ui';
import * as playbackBehavior from './playback-behavior';
import * as settingsInterface from './settings-interface-ui';
import * as settingsGeneral from './settings-general-ui';
import * as playbackQueue from './playback-queue';
import * as sleepTimer from './sleep-timer';
import * as timer from './timer';
import * as uiLayout from './ui-layout';
import * as uiTheme from './theme-ui';
import * as uiLanguage from './ui-language';
import * as uiSlots from './ui-slots';
import * as lyricsRenderers from './lyrics-renderers';
import * as navigation from './navigation';
import * as content from './content';
import * as playbackBar from './playback-bar';
import * as notifications from './notifications';
import * as settings from './ui-settings';
import * as lyricsPage from './lyrics-page-ui';
import * as libraryHome from './library-home-ui';
import * as discover from './discover-ui';
import * as workspace from './workspace-view';
import * as artists from './artists-ui';
import * as downloads from './downloads-ui';
import * as pluginManager from './plugin-manager-ui';
import type { Plugin } from '@deepseek-ai/cordis';

// Required modules are required within their plugin, not across the application.
// Only these compiled leaf pages may fail without aborting core UI assembly.
export const optionalApplicationPlugins: ReadonlySet<string> = new Set(
  [...baseProfile.entries, ...desktopProfile.entries].filter(entry => entry.optional).map(entry => entry.id),
);

// Closed compile-time allowlist: Manifest entry strings are never dynamic imports.
export const applicationPlugins: Readonly<Record<string, Plugin<void>>> = {
  'mono.favorite-service': favoriteService,
  'mono.playlist-service': playlistService,
  'mono.lyrics-search': lyricsSearch,
  'mono.source-search-ui': sourceSearchUI,
  'mono.track-table': trackTable,
  'mono.default-cover': defaultCover,
  'mono.track-cover': trackCover,
  'mono.spinner-icon': spinnerIcon,
  'mono.empty-state': emptyState,
  'mono.base-context-menu': baseContextMenu,
  'mono.base-dialog': baseDialog,
  'mono.image-cropper': imageCropper,
  'mono.search-input': searchInput,
  'mono.folder-cover': folderCover,
  'mono.online-search': onlineSearch,
  'mono.library-content-layout': libraryContentLayout,
  'mono.cover-search': coverSearch,
  'mono.track-info': trackInfo,
  'mono.track-metadata': trackMetadata,
  'mono.cover-editor': coverEditor,
  'mono.connection': connection,
  'mono.hmr': hmr,
  'mono.gateway-desktop': gateway,
  'mono.remote-client': remoteClient,
  'mono.albums-ui': albums,
  'mono.artist-panel': artistPanel,
  'mono.library-panel': libraryPanel,
  'mono.timer': timer,
  'mono.storage': storage,
  'mono.storage-files': storageFiles,
  'mono.file-operations-service': fileOperations,
  'mono.event-reporting': eventReporting,
  'mono.log-reporting': logReporting,
  'mono.storage-domain': storageDomain,
  'mono.storage-json': storageJson,
  'mono.storage-memory': storageMemory,
  'mono.storage-local': storageLocal,
  'mono.storage-sqlite': storageSqlite,
  'mono.sleep-timer': sleepTimer,
  'mono.playback-queue': playbackQueue,
  'mono.ui-slots': uiSlots,
  'mono.lyrics-renderers': lyricsRenderers,
  'mono.ui-layout': uiLayout,
  'mono.theme-ui': uiTheme,
  'mono.ui-language': uiLanguage,
  'mono.navigation-brand': navigationBrand,
  'mono.navigation-menu': navigationMenu,
  'mono.favorites-ui': favoritesNav,
  'mono.playlists-ui': playlistNav,
  'mono.navigation': navigation,
  'mono.window-controls-ui': windowControls,
  'mono.account-bar': accountBar,
  'mono.content': content,
  'mono.playback-bar': playbackBar,
  'mono.notifications': notifications,
  'mono.settings-general-ui': settingsGeneral,
  'mono.settings-interface-ui': settingsInterface,
  'mono.settings-playback-ui': settingsPlayback,
  'mono.playback-behavior': playbackBehavior,
  'mono.settings-lyrics-ui': settingsLyrics,
  'mono.desktop-lyrics': { name: 'mono.desktop-lyrics', inject: ['mono.slots', 'mono.application.context'], apply: registerDesktopLyricsSettings },
  'mono.settings-plugins-ui': settingsPlugins,
  'mono.settings-system-ui': settingsSystem,
  'mono.lyrics-wallpaper': lyricsWallpaper,
  'mono.shortcuts': shortcuts,
  'mono.audio-effects': audioEffects,
  'mono.audio-effects-host': audioEffectsHost,
  'mono.scan-dialog': splitPlugin5,
  'mono.playlist-cover-crop': splitPlugin4,
  'mono.playlist-dialog': splitPlugin3,
  'mono.add-to-playlist-dialog': splitPlugin2,
  'mono.playlist-context-menu': splitPlugin1,
  'mono.track-context-menu': splitPlugin0,
  'mono.playback-speed': playbackSpeed,
  'mono.volume-control': volumeControl,
  'mono.ui-settings': settings,
  'mono.lyrics-page-ui': lyricsPage,
  'mono.library-home-ui': libraryHome,
  'mono.local-folders': localFolders,
  'mono.all-songs-ui': allSongs,
  'mono.recent-added-ui': recentAdded,
  'mono.recent-played-ui': recentPlayed,
  'mono.discover-ui': discover,
  'mono.workspace-view': workspace,
  'mono.artists-ui': artists,
  'mono.downloads-ui': downloads,
  'mono.plugin-manager-ui': pluginManager,
};
