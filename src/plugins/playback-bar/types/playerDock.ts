import type { Track } from '../../../types/music';

export interface PlayerDockProps {activeTrack:Track|null;lyricsOpen:boolean}

export interface PlayerDockEmits {
  mouseenter: [];
  mouseleave: [];
}


