import type { Locale } from '../../ui-language/types/locale';
import type { Track } from '../../../types/music';

export interface TrackContextMenuModel {
  track: Track;
  x: number;
  y: number;
}

export interface TrackContextMenuProps {
  locale: Locale;
  menu: TrackContextMenuModel;
}
