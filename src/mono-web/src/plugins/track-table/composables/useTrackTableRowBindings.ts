import { computed, type ComputedRef } from 'vue';
import type { Track } from '../../../types/music';
import type {
  TrackTableHeaderProps,
  TrackTableProps,
  TrackTableRowListeners,
  TrackTableRowProps,
} from '../types/trackTable';

interface UseTrackTableRowBindingsOptions {
  albumLabel: ComputedRef<string>;
  artistLabel: ComputedRef<string>;
  handleTrackClick: (event: MouseEvent, track: Track) => void;
  handleTrackContextMenu: (event: MouseEvent, track: Track) => void;
  isActiveRow: (track: Track) => boolean;
  isFavoriteTrack: (track: Track) => boolean;
  localMusicLabel: ComputedRef<string>;
  props: TrackTableProps;
  showTrackCovers: () => boolean;
  showTrackNumbers: () => boolean;
  titleLabel: ComputedRef<string>;
  toggleFavoriteLabel: ComputedRef<string>;
  unknownArtistLabel: ComputedRef<string>;
}

export function useTrackTableRowBindings({
  albumLabel,
  artistLabel,
  handleTrackClick,
  handleTrackContextMenu,
  isActiveRow,
  isFavoriteTrack,
  localMusicLabel,
  props,
  showTrackCovers,
  showTrackNumbers,
  titleLabel,
  toggleFavoriteLabel,
  unknownArtistLabel,
}: UseTrackTableRowBindingsOptions) {
  const trackTableHeaderProps = computed<TrackTableHeaderProps>(() => ({
    albumLabel: albumLabel.value,
    artistLabel: artistLabel.value,
    enableDownloadAction: props.enableDownloadAction,
    hideActionHeader: props.hideActionHeader,
    hideActionsColumn: props.hideActionsColumn,
    showFavoriteAction: props.showFavoriteAction ?? true,
    showTrackCovers: showTrackCovers(),
    showTrackNumbers: showTrackNumbers(),
    titleLabel: titleLabel.value,
  }));

  function getTrackTableRowProps(track: Track, index: number): TrackTableRowProps {
    return {
      active: isActiveRow(track),
      enableDownloadAction: props.enableDownloadAction,
      extraColumns: props.extraColumns,
      hideActionsColumn: props.hideActionsColumn,
      index,
      isFavorite: isFavoriteTrack(track),
      isPlaying: props.isPlaying,
      localMusicLabel: localMusicLabel.value,
      preparing: props.preparingTrackId === track.id,
      rowClass: props.rowClass,
      showTrackCovers: showTrackCovers(),
      showTrackNumbers: showTrackNumbers(),
      showFavoriteAction: props.showFavoriteAction ?? true,
      toggleFavoriteLabel: toggleFavoriteLabel.value,
      track,
      unknownArtistLabel: unknownArtistLabel.value,
    };
  }

  const trackTableRowListeners: TrackTableRowListeners = {
    onClick: handleTrackClick,
    onContextMenu: handleTrackContextMenu,
  };

  return {
    getTrackTableRowProps,
    trackTableHeaderProps,
    trackTableRowListeners,
  };
}
