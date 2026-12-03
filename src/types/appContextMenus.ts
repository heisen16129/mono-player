import type { Track, UserPlaylist } from './music';
import type { ContextMenusService } from '../../packages/plugin-contracts/src/context-menus';

export type AppContextMenusService = ContextMenusService<Track, UserPlaylist>;
