import type {LibraryTrack} from '../../../mono-web/contracts/src/library';
export interface DesktopPresentationContent {
 track:Pick<LibraryTrack,'id'|'path'|'title'|'artist'|'album'|'duration'|'artwork'>|null;
 lyricContent:string|null;lyricFormat:string|null;lyricColor:string;lyricGlowColor?:string;
}
export interface DesktopPresentationClock {version:string;sequence:number;currentTime:number;isPlaying:boolean}
export interface DesktopPresentationSnapshot {version:string;content?:DesktopPresentationContent;clock:DesktopPresentationClock|null}
export interface DesktopPresentationReader {read(afterVersion?:string):Promise<DesktopPresentationSnapshot|null>}
