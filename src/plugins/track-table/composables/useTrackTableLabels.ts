import { uiText } from '../../ui-language/uiText';
import type { MaybeRefOrGetter } from 'vue';
import { computed, toValue } from 'vue';
import { t } from '../../ui-language/i18n';
import type { Locale } from '../../ui-language/types/locale';

interface TrackTableLabelsOptions {
  locale: MaybeRefOrGetter<Locale>;
}

export function useTrackTableLabels(options: TrackTableLabelsOptions) {
  const albumLabel = computed(() => uiText('专辑'));
  const artistLabel = computed(() => t(toValue(options.locale), 'artist'));
  const localMusicLabel = computed(() => t(toValue(options.locale), 'localMusic'));
  const titleLabel = computed(() => uiText('标题'));
  const toggleFavoriteLabel = computed(() => t(toValue(options.locale), 'toggleFavorite'));
  const unknownArtistLabel = computed(() => t(toValue(options.locale), 'unknownArtist'));

  return {
    albumLabel,
    artistLabel,
    localMusicLabel,
    titleLabel,
    toggleFavoriteLabel,
    unknownArtistLabel,
  };
}
