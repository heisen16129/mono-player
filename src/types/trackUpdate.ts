import type { Track } from './music';
export interface TrackUpdate { track?: Track; id?: number; path?: string; patch: Partial<Track> }
