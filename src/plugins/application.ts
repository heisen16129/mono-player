import * as localLyricPriority from './local-lyric-priority';
import * as baseContextMenu from './base-context-menu';
import * as baseDialog from './base-dialog';
import * as windowControls from './window-controls';
import * as imageCropper from './image-cropper';
import * as searchInput from './search-input';
import * as trackCover from './track-cover';
import * as folderCover from './folder-cover';
import * as spinnerIcon from './spinner-icon';
import * as onlineSearch from './discover/online-search/index';
import * as playlistNav from './playlist-nav';
import * as favoritesNav from './favorites-nav';
import * as navigationMenu from './navigation-menu';
import * as navigationBrand from './navigation-brand';
import * as accountBar from './account-bar';
import * as libraryContentLayout from './library-content-layout';
import * as emptyState from './empty-state';
import * as defaultCover from './default-cover';
import * as trackTable from './track-table';
import * as uiAudioOutput from './ui-audio-output';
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
import * as desktopProfile from '../plugin-host/boot/profiles/desktop.json';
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
import * as fileOperations from './file-operations';
import * as eventReporting from './event-reporting';
import * as logReporting from './log-reporting';
import * as albums from './albums';
import * as artistPanel from './artist-panel';
import * as libraryPanel from './library-panel';
import * as settingsSystem from './settings-system';
import * as lyricsWallpaper from './lyrics-wallpaper';
import * as settingsPlugins from './settings-plugins';
import * as settingsLyrics from './settings-lyrics';
import { registerDesktopLyricsSettings } from './desktop-lyrics/settings';
import * as settingsPlayback from './settings-playback';
import * as playbackBehavior from './playback-behavior';
import * as settingsInterface from './settings-interface';
import * as settingsGeneral from './settings-general';
import * as playbackQueue from './playback-queue';
import * as sleepTimer from './sleep-timer';
import * as timer from './timer';
import * as uiLayout from './ui-layout';
import * as uiTheme from './ui-theme';
import * as uiLanguage from './ui-language';
import * as uiLanguageJa from './ui-language-ja';
import * as uiSlots from './ui-slots';
import * as uiRenderer from './ui-renderer';
import * as lyricsRenderers from './lyrics-renderers';
import * as navigation from './navigation';
import * as content from './content';
import * as playbackBar from './playback-bar';
import * as notifications from './notifications';
import * as settings from './ui-settings';
import * as lyricsPage from './lyrics-page';
import * as libraryHome from './library-home';
import * as discover from './discover';
import * as workspace from './workspace';
import * as artists from './artists';
import * as downloads from './downloads';
import * as pluginManager from './ui-plugin-manager';
import type { Plugin } from '@deepseek-ai/cordis';

// Required modules are required within their plugin, not across the application.
// Only these compiled leaf pages may fail without aborting core UI assembly.
export const optionalApplicationPlugins: ReadonlySet<string> = new Set(
  [...baseProfile.entries, ...desktopProfile.entries].filter(entry => entry.optional).map(entry => entry.id),
);

// Closed compile-time allowlist: Manifest entry strings are never dynamic imports.
export const applicationPlugins: Readonly<Record<string, Plugin<void>>> = {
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
  'mono.albums': albums,
  'mono.artist-panel': artistPanel,
  'mono.library-panel': libraryPanel,
  'mono.timer': timer,
  'mono.storage': storage,
  'mono.storage-files': storageFiles,
  'mono.file-operations': fileOperations,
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
  'mono.ui-renderer': uiRenderer,
  'mono.lyrics-renderers': lyricsRenderers,
  'mono.ui-layout': uiLayout,
  'mono.ui-theme': uiTheme,
  'mono.ui-language': uiLanguage,
  'mono.ui-language-ja': uiLanguageJa,
  'mono.navigation-brand': navigationBrand,
  'mono.navigation-menu': navigationMenu,
  'mono.favorites-nav': favoritesNav,
  'mono.playlist-nav': playlistNav,
  'mono.navigation': navigation,
  'mono.window-controls': windowControls,
  'mono.account-bar': accountBar,
  'mono.content': content,
  'mono.playback-bar': playbackBar,
  'mono.notifications': notifications,
  'mono.settings-general': settingsGeneral,
  'mono.settings-interface': settingsInterface,
  'mono.settings-playback': settingsPlayback,
  'mono.playback-behavior': playbackBehavior,
  'mono.settings-lyrics': settingsLyrics,
  'mono.local-lyric-priority': localLyricPriority,
  'mono.desktop-lyrics': { name: 'mono.desktop-lyrics', inject: ['mono.slots', 'mono.application.context'], apply: registerDesktopLyricsSettings },
  'mono.settings-plugins': settingsPlugins,
  'mono.settings-system': settingsSystem,
  'mono.lyrics-wallpaper': lyricsWallpaper,
  'mono.shortcuts': shortcuts,
  'mono.ui-audio-output': uiAudioOutput,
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
  'mono.lyrics-page': lyricsPage,
  'mono.library-home': libraryHome,
  'mono.discover': discover,
  'mono.workspace': workspace,
  'mono.artists': artists,
  'mono.downloads': downloads,
  'mono.ui-plugin-manager': pluginManager,
};
