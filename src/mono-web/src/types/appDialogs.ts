import type { Track } from './music';
import type { PlaylistDialogsService } from '../../contracts/src/playlist-dialogs';
import type { TrackDialogsService } from '../../contracts/src/track-dialogs';

export type AppPlaylistDialogsService = PlaylistDialogsService<Track>;
export type AppTrackDialogsService = TrackDialogsService<Track>;

