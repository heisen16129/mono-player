import type { Locale } from '../../../ui-language/types/locale';
import type { UserPlaylist } from '../../../../types/music';

export interface SidebarPlaylistNavListProps {
  activePlaylistId: string | null;
  collapsed: boolean;
  playlists: UserPlaylist[];
}

export interface SidebarPlaylistNavListEmits {
  openPlaylist: [playlistId: string];
}

export interface SidebarPlaylistNavListListeners {
  onOpenPlaylist: (...args: SidebarPlaylistNavListEmits['openPlaylist']) => void;
}

export interface SidebarPlaylistCreateControlProps {
  collapsed: boolean;
  locale: Locale;
}
