import type { TrackMetadataFormValue } from '../composables/useTrackMetadataForm';
import type { Locale } from '../../ui-language/types/locale';
import type { Track } from '../../../types/music';

export interface TrackMetadataDialogProps {
  track: Track;
  saving?: boolean;
  error?: string | null;
  locale: Locale;
}

export interface TrackMetadataDialogEmits {
  close: [];
  save: [value: TrackMetadataFormValue];
}
