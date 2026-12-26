import type { Track, UserPlaylist } from './music';
import type { ContextMenusService } from '../../contracts/src/context-menus';

export type AppContextMenusService = ContextMenusService<Track, UserPlaylist>;
