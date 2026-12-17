/** New host protocol; intentionally incompatible with the retired API 1. */
export const HOST_API_VERSION = 2 as const;
export { SUBPROCESS_SERVICE, SUBPROCESS_VERSION, SUBPROCESS_METHOD_PERMISSIONS, SUBPROCESS_LIMITS } from './subprocess';
export type { ProcessRef, ProcessStream, OutputPolicy, ProcessEnvironment, SpawnSpec, SpawnRequest, RestartPolicy, RestartState, StreamStats, ProcessState, OutputChunk, ReadOutputRequest, ProcessEventMap, SubprocessMethods, SubprocessReason } from './subprocess';
export type { DesktopCardSnapshot, DesktopCardAction } from './desktop-card';
export type { LyricsStyleSnapshot } from './lyrics-style';
export type {RemoteServiceDescriptor} from './remote';
export type {RemoteExportDeclaration,RemoteExporter,RemoteMethodContract} from './remote-export';
export type {RemoteClient,RemoteImportDeclaration,RemoteNamespace,RemoteNamespaceMap} from './remote-client';
export type {GatewayService,GatewayHandle,GatewaySubscription,GatewayRequestOptions,GatewayCallOptions} from './gateway';
export type {SlotKind,SlotProps,SlotDeclaration,SlotContribution,SlotOwner,SlotEntry,SlotTarget,SlotDiagnostic,SlotRegistry} from './ui-slots';
export type {TrustedUIBuild} from './ui-build';
export type {LayoutService,LayoutSnapshot,LibraryPanelService,LibraryPanelSnapshot,LibraryPanelPointer} from './ui-layout';
export type {NavigationService,NavigationSnapshot,AppView,LibraryCollection,LibraryFilter} from './navigation';
export type {ConfigChangedEvent,EventAcknowledgement} from './events';

export type Runtime = 'rust' | 'trusted-web' | 'isolated-web' | 'node' | 'host-js';
export type DesiredState = 'enabled' | 'disabled';
export type RuntimeState = 'starting' | 'waiting' | 'running' | 'stopping' | 'stopped' | 'failed';
export type HostErrorCode = 'CANCELLED' | 'INVALID_ARGUMENT' | 'UNSUPPORTED' | 'PERMISSION_DENIED'
  | 'NOT_FOUND' | 'CONFLICT' | 'PLUGIN_DISABLED' | 'SERVICE_UNAVAILABLE' | 'INTERNAL';
export function isHostErrorCode(value: unknown): value is HostErrorCode {
  return typeof value === 'string' && ['CANCELLED','INVALID_ARGUMENT','UNSUPPORTED','PERMISSION_DENIED',
    'NOT_FOUND','CONFLICT','PLUGIN_DISABLED','SERVICE_UNAVAILABLE','INTERNAL'].includes(value);
}

export interface HostError { code: HostErrorCode; message: string; details?: Record<string, unknown> }
export interface ServiceRequirement { serviceId: string; version: string; optional?: boolean }
export interface ServiceExport { serviceId: string; version: string }
export interface ModuleManifest {
  id: string;
  runtime: Runtime;
  entry: string;
  required: boolean;
  requires?: ServiceRequirement[];
  provides?: ServiceExport[];
  /** Host-governed ordinary Node RPC; this grants no platform authority. */
  serviceMode?: 'generic';
  /** Registers this isolated page with mono.desktop-lyrics.card. */
  desktopCard?: { name: string; width: number; height: number };
  /** Lists this isolated page as a selectable playback lyrics style. */
  lyricsRenderer?: boolean;
  lyricsPresentation?: { edgeToEdge?: boolean; coverThumbnail?: boolean; thumbnailWebp?: string; thumbnailAccent?: string; animationFields?: string[] };
  sourceContracts?: Record<string, "music" | "lyrics" | "lyrics-companion" | "covers">;
  privateServices?: Record<string, string[]>;
  loopbackConnection?: { serviceId: string; port: number };
  lyricsStyles?: import('./lyrics-style').PackageLyricsStyle[];
  uiSlots?: import('./ui-slots').PackageSlotContribution[];
  lyricsBackground?: boolean;
  desktopWallpaper?: boolean;
}
export interface PackageTheme {
  id: string;
  name: string;
  author: string;
  /** Optional host-rendered backdrop, not plug-in CSS. */
  backdrop?: 'startupLight';
  /** Share the window backdrop; omitted areas inherit it, specified areas use #RRGGBB. */
  regionBackgrounds?: { menu?: string; content?: string; player?: string };
  /** Archive-local raster images. The preview also serves as the reduced-motion fallback. */
  artwork?: { background: string; preview: string; video?: string };
  /** All colors must use #RRGGBB. No CSS, URLs, or scripts. */
  palette: Record<'background' | 'surface' | 'text' | 'muted' | 'accent' | 'border' | 'selected', string> & { primary?: string };
}
export interface PluginManifest {
  /** Optional self-declared author credit; not a verified identity. */
  author?: string;
  /** Optional one-line description supplied by the plugin. */
  description?: string;
  /** Optional base64 WebP icon for the plugin card, distinct from lyrics-style thumbnails. */
  iconWebp?: string;
  /** Catalog label only; does not change trust, permissions, or activation. */
  experimental?: boolean;
  themes?: PackageTheme[];
  languagePack?: { locale: string; name: string; messages: Record<string, Record<string, string>> };
  schemaVersion: 1;
  apiVersion: typeof HOST_API_VERSION;
  id: string;
  name: string;
  version: string;
  minHostVersion: string;
  dataVersion: number;
  permissions: string[];
  modules: ModuleManifest[];
  configSchema?: import('./config').PluginConfigSchema;
}
export interface HostRequest {
  apiVersion: typeof HOST_API_VERSION;
  requestId: string;
  method: string;
  params: unknown;
}
const hostResponseCodes = {
  CANCELLED: 2,
  INVALID_ARGUMENT: 3,
  UNSUPPORTED: 4,
  PERMISSION_DENIED: 5,
  NOT_FOUND: 6,
  CONFLICT: 7,
  PLUGIN_DISABLED: 8,
  SERVICE_UNAVAILABLE: 9,
  INTERNAL: 10,
} as const satisfies Record<HostErrorCode, number>;
type FailureResponseCode = typeof hostResponseCodes[HostErrorCode];
export function hostResponseCode(code: HostErrorCode): FailureResponseCode {
  return hostResponseCodes[code];
}
export function hostErrorFromResponseCode(code: unknown): HostErrorCode | undefined {
  const name = Object.keys(hostResponseCodes).find(key => hostResponseCodes[key as HostErrorCode] === code);
  return name as HostErrorCode | undefined;
}
export type ApiResponse<T = unknown> = { code: 1; message: string; data: T }
  | { code: FailureResponseCode; message: string; data: HostError['details'] | null };
export type HostResponse = ApiResponse & { requestId: string };

/** Media time in seconds, finite and nonnegative; clocks are not media time. */
export type MediaSeconds = number;
export function mediaSeconds(value: number): MediaSeconds {
  if (!Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER / 1000) {
    throw new RangeError('Invalid media position');
  }
  return value;
}

export type {MusicProvider,ProviderTrack,ProviderSearchRequest,ProviderSearchPage,ProviderQuality,ProviderQualities,ProviderPlaybackSource} from './provider-music';
export type {LyricsProvider,ProviderLyricsVariant,ProviderLyricsBundle} from './provider-lyrics';

export type {ProviderCoverRequest,ProviderCoverImage} from './provider-covers';
export type {NotificationsService,NotificationSnapshot,NotificationVariant,ShowNotification} from './notifications';
export type {PlaybackBarContext,PlaybackBarSnapshot,PlaybackBarPresentation} from './playback-bar';
export type {ContextMenusService,ContextMenusSnapshot,TrackMenu,PlaylistMenu} from './context-menus';
export type {PlaylistDialogTarget,PlaylistDialogsSnapshot,PlaylistDialogsService,PlaylistCoverSelection,PlaylistCoverCropSave} from './playlist-dialogs';
export type {TrackDialogsService,TrackDialogsSnapshot,TrackDialogOperation,TrackCoverSave} from './track-dialogs';
export type {ScanDialogService,ScanDialogSnapshot,ScanDialogTask,ScanFolder,ScanFolderSelection} from './scan-dialog';
export type {LyricsPresentation,LyricsPresentationSnapshot} from './lyrics-presentation';
export type {DiscoverSearchService,DiscoverSearchSnapshot,DiscoverSearchState} from './discover-search';

export type {TimerService,TimerCallback,TimerDisposer} from './timer';

export type {SleepTimerAction,SleepTimerSnapshot,SleepTimerViewSnapshot,SleepTimerService} from './sleep-timer';

export type {PlaybackQueueContext,PlaybackQueueViewSnapshot,PlaybackQueueService} from './playback-queue';

export type {StoredJson,StoredRecord,StorageWriteOptions,StoragePage,StorageChange,StorageChanges,StorageCollection,PluginStorage} from './storage-kv';

export type {StorageOwner,StorageTransport,StorageBackend,StorageRegistry,StorageRouting} from './storage-kv';

export type {DomainSchema,DomainTableSpec,DomainSpec,DomainValue,DomainTable,DomainChange,Domain,StorageDomain} from './storage-domain';

export type {DomainRecordRef,DomainRecordEntry} from './storage-domain';
