import type { Track } from './music';
import type { PlaylistDialogsService } from '../../packages/plugin-contracts/src/playlist-dialogs';
import type { TrackDialogsService } from '../../packages/plugin-contracts/src/track-dialogs';

export type AppPlaylistDialogsService = PlaylistDialogsService<Track>;
export type AppTrackDialogsService = TrackDialogsService<Track>;

