import { uiText } from '../../ui-language/uiText';
import { resolveLocale } from '../../ui-language/i18n';
import { computed, type Ref } from 'vue';
import type { TrackAudioInfo } from '../../../../packages/plugin-contracts/src/track-info';
import type { Locale } from '../../ui-language/types/locale';
import type { Track } from '../../../types/music';
import { formatDuration } from '../../../utils/format';
import { formatFileSize, formatMetadataDate, formatSampleRate } from '../utils/format';
import { displayPath, folderTitle } from '../../../utils/path';


interface TrackMetadataDisplayLabelOptions {
  audioInfo: Ref<TrackAudioInfo | null>;
  locale: Ref<Locale>;
  track: Ref<Track>;
}

export function useTrackMetadataDisplayLabels({ audioInfo, locale, track }: TrackMetadataDisplayLabelOptions) {
  const fileName = computed(() => folderTitle(track.value.path));
  const durationLabel = computed(() => formatDuration(audioInfo.value?.durationSeconds ?? track.value.duration));
  const containerFormatLabel = computed(() => audioInfo.value?.containerFormat || uiText('未知'));
  const codecLabel = computed(() => audioInfo.value?.codec || uiText('未知'));
  const bitrateLabel = computed(() => audioInfo.value?.bitrateKbps ? `${audioInfo.value.bitrateKbps} kbps` : uiText('未知'));
  const sampleRateLabel = computed(() => audioInfo.value?.sampleRateHz ? formatSampleRate(audioInfo.value.sampleRateHz) : uiText('未知'));
  const bitDepthLabel = computed(() => audioInfo.value?.bitDepth ? `${audioInfo.value.bitDepth} bit` : uiText('未知'));
  const losslessLabel = computed(() => {
    if (audioInfo.value?.lossless === true) return uiText('是');
    if (audioInfo.value?.lossless === false) return uiText('否');
    return uiText('未知');
  });
  const channelsLabel = computed(() => { const count=audioInfo.value?.channels; return !count ? uiText('未知') : count===1 ? `1 ${uiText('单声道')}` : count===2 ? `2 ${uiText('立体声')}` : uiText('{count} 声道',{count}); });
  const fileSizeLabel = computed(() => audioInfo.value?.fileSizeBytes ? formatFileSize(audioInfo.value.fileSizeBytes) : uiText('未知'));
  const addedAtLabel = computed(() => track.value.addedAt ? formatMetadataDate(track.value.addedAt, resolveLocale(locale.value)) : uiText('未知'));
  const filePathLabel = computed(() => displayPath(track.value.path) || uiText('未知'));

  return {
    addedAtLabel,
    bitrateLabel,
    bitDepthLabel,
    channelsLabel,
    codecLabel,
    containerFormatLabel,
    durationLabel,
    fileName,
    filePathLabel,
    fileSizeLabel,
    losslessLabel,
    sampleRateLabel,
  };
}
