import type {LyricsBundle} from './lyrics';

/** Trusted core-library model. Local paths are not a third-party API. */
export interface LibraryTrack {
  quality?:{actualQuality:string;options:{id:string;name:string;available:boolean}[]} | null;
  id:number;
  path:string;
  title:string;
  artist:string[] | null;
  album:string | null;
  duration:number | null;
  addedAt?:string | null;
  lastPlayedAt?:number | null;
  scanId?:string | null;
  year?:number | null;
  genre?:string | null;
  trackNumber?:number | null;
  coverVersion?:number;
  artwork?:string | null;
  associatedArtwork?:string | null;
  lyrics?:LyricsBundle | null;
  associatedLyrics?:LyricsBundle | null;
  sourceId?:string | null;
  sourceName?:string | null;
  sourceProviderId?:string | null;
  sourceRaw?:unknown;
}
export type LibraryEventTopic = 'changed' | 'recentChanged' | 'foldersChanged';
export interface FolderWatchSnapshot {roots:{path:string;watching:boolean;error:string|null}[];changed:string[]}
export interface LibraryOverview { allCount: number; recentAddedCount: number; recentPlayedCount: number }
export interface CoreLibrary {
  overview(): Promise<LibraryOverview>;
  folderSummaries(directories: string[]): Promise<LibraryFolder[]>;
  watchFolders(enabled:boolean):Promise<FolderWatchSnapshot>;
  directories():Promise<string[]>;
  setDirectories(paths:string[]):Promise<LibraryDirectorySnapshot>;
  startScan(paths:string[]):Promise<{jobId:string}>;
  scanResult(jobId:string):Promise<LibraryScanOutcome>;
  cancelScan(jobId:string):Promise<boolean>;
  scanState():Promise<LibraryScanProgress>;
  onScanProgress(listener:(progress:LibraryScanProgress)=>void, closed?:(error:unknown)=>void):Promise<()=>void>;
  on(topic:LibraryEventTopic, listener:(payload: { scanRevision: number } | null)=>void):Promise<()=>void>;
  play(input: import('./playback').CollectionPlayback<import('./playback').LibraryQueueSource>): Promise<void>;
  list():Promise<LibraryTrack[]>;
  listArtistTracks(name: string | null, query: string): Promise<LibraryTrack[]>;
  listAlbumTracks(name: string, query: string): Promise<LibraryTrack[]>;
  listFolderTracks(path: string, query: string): Promise<LibraryTrack[]>;
  latest():Promise<LibraryTrack[]>;
  recent():Promise<LibraryTrack[]>;
  search(query:string):Promise<LibrarySearchResult>;
  statistics(input:LibraryStatisticsInput):Promise<LibraryStatistics>;
}
export interface LibraryScanProgress {
  result?: LibraryScanOutcome;
  running:boolean;canceling:boolean;currentFolder:string;completedFolders:number;totalFolders:number;scannedTracks:number;
}
export interface LibraryTrackStatistics {count:number;totalSeconds:number}
export interface LibraryFavorite {id:number;identityKey:string;track:LibraryTrack}
export interface FavoriteList {items:LibraryFavorite[];statistics:LibraryTrackStatistics}
export interface LibraryPlaylist {
  statistics:LibraryTrackStatistics;id:string;name:string;cover?:string | null;
  trackIds:number[];tracks?:LibraryTrack[];createdAt:number;
}
export interface LibraryListStatistics {
  tracks:LibraryTrackStatistics;
  latestAddedTracks:LibraryTrackStatistics;
  recentPlayedTracks:LibraryTrackStatistics;
}
export interface LibrarySearchResult {
  statistics:LibraryListStatistics;
  totals:LibraryListStatistics;
  tracks:LibraryTrack[];
  latestAddedTracks:LibraryTrack[];
  recentPlayedTracks:LibraryTrack[];
}
export type LibraryCoverReference = Pick<LibraryTrack, 'id' | 'artwork' | 'coverVersion'>;
export interface LibraryFolder {
  path:string;title:string;count:number;totalSeconds:number;covers:LibraryCoverReference[];
}
export interface LibraryArtist {name:string;unknown:boolean;count:number;totalSeconds:number;cover?:LibraryCoverReference}
export interface LibraryStatistics {
  albums: { name: string; count: number; cover: LibraryCoverReference }[];
  artists:LibraryArtist[];artistCount:number;artistTrackCount:number;
  folders:LibraryFolder[];folderTrackCount:number;
}
export interface LibraryStatisticsInput {directories:string[];query:string;unknownArtist:string}

export interface LibraryScanOutcome {jobId:string;status:"running"|"completed"|"canceled"|"failed";error:string|null;scanRevision?:number}

export interface LibraryDirectorySnapshot {musicDirs:string[];musicDir:string;tracks:LibraryTrack[];latestAddedTracks:LibraryTrack[];statistics:LibraryTrackStatistics}
