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
export type LibraryEventTopic = 'changed' | 'recentChanged' | 'favoritesChanged' | 'playlistsChanged';
export interface CoreLibrary {
  directories():Promise<string[]>;
  setDirectories(paths:string[]):Promise<LibraryDirectorySnapshot>;
  startScan(paths:string[]):Promise<{jobId:string}>;
  scanResult(jobId:string):Promise<LibraryScanOutcome>;
  cancelScan(jobId:string):Promise<boolean>;
  scanState():Promise<LibraryScanProgress>;
  onScanProgress(listener:(progress:LibraryScanProgress)=>void):Promise<()=>void>;
  on(topic:LibraryEventTopic, listener:()=>void):Promise<()=>void>;
  list():Promise<LibraryTrack[]>;
  latest():Promise<LibraryTrack[]>;
  recent():Promise<LibraryTrack[]>;
  favorites():Promise<FavoriteList>;
  playlists():Promise<LibraryPlaylist[]>;
  addFavorite(track:LibraryTrack):Promise<FavoriteList>;
  removeFavorite(id:number):Promise<FavoriteList>;
  createPlaylist(name:string,tracks:LibraryTrack[],cover?:string | null):Promise<LibraryPlaylist[]>;
  renamePlaylist(id:string,name:string):Promise<LibraryPlaylist[]>;
  updatePlaylistCover(id:string,cover:string | null):Promise<LibraryPlaylist[]>;
  deletePlaylist(id:string):Promise<LibraryPlaylist[]>;
  editPlaylistTracks(id:string,tracks:LibraryTrack[],add:boolean):Promise<LibraryPlaylist[]>;
  search(query:string):Promise<LibrarySearchResult>;
  statistics(input:LibraryStatisticsInput):Promise<LibraryStatistics>;
}
export interface LibraryScanProgress {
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
export interface LibraryFolder {
  path:string;title:string;count:number;totalSeconds:number;tracks:LibraryTrack[];
  filteredCount:number;filteredTotalSeconds:number;filteredTracks:LibraryTrack[];
}
export interface LibraryArtist {name:string;count:number;totalSeconds:number;tracks:LibraryTrack[]}
export interface LibraryStatistics {
  albums: { name: string; count: number; tracks: LibraryTrack[] }[];
  artists:LibraryArtist[];artistCount:number;artistTrackCount:number;
  folders:LibraryFolder[];folderTrackCount:number;
}
export interface LibraryStatisticsInput {directories:string[];query:string;unknownArtist:string}

export interface LibraryScanOutcome {jobId:string;status:"running"|"completed"|"canceled"|"failed";error:string|null}

export interface LibraryDirectorySnapshot {musicDirs:string[];musicDir:string;tracks:LibraryTrack[];latestAddedTracks:LibraryTrack[];statistics:LibraryTrackStatistics}
