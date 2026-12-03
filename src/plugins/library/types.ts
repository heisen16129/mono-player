import type { CoreLibrary } from '../../../packages/plugin-contracts/src/library';
import type { SnapshotState } from '../../plugin-host/state/snapshot';
import type { Track } from '../../types/music';
export interface LibrarySnapshot { tracks: Track[]; latest: Track[]; recent: Track[]; directories: string[] }
export interface LibraryService extends CoreLibrary { readonly state: SnapshotState<LibrarySnapshot> }
