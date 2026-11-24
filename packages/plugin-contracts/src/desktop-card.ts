import type * as contract from './desktop-card-remote.json';
import type { RemoteNamespace } from './remote-client';
declare module './remote-client' { interface RemoteNamespaceMap { 'mono.desktop-card': RemoteNamespace<keyof typeof contract.methods> } }
/** Snapshot and actions for the explicitly mounted desktop card Remote service. */
export interface DesktopCardSnapshot {
  styleId: string;
  track: { id: number; title: string; artist?: string[] | null; album?: string | null; duration?: number | null; artwork: string | null } | null;
  lines: { time: number | null; text: string }[];
  currentTime: number;
  isPlaying: boolean;
  locked: boolean;
}
export type DesktopCardAction = 'previous' | 'next' | 'toggle-play' | 'drag' | 'close' | { type: 'seek'; time: number };
