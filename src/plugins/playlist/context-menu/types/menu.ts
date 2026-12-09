import type { Locale } from '../../../ui-language/types/locale';
import type { UserPlaylist } from '../../../../types/music';

export interface PlaylistContextMenuModel {
  playlist: UserPlaylist;
  x: number;
  y: number;
}

export interface PlaylistContextMenuProps {
  menu: PlaylistContextMenuModel;
  locale: Locale;
}
