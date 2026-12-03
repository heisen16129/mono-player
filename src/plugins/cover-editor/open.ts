import type { AppTrackDialogsService } from '../../types/appDialogs';
import type { TrackInfoService } from '../track-info/types';
import type { Track } from '../../types/music';

export function createCoverOpenAction(dialogs: AppTrackDialogsService, info: TrackInfoService, report: (error: unknown) => void) {
  let active = true;
  async function open(track: Track) {
    if (!active) return;
    dialogs.openCover(track);
    const selection = dialogs.beginCoverSelection();
    if (!selection) return;
    const session = dialogs.getSnapshot().coverSession;
    const current = () => active && dialogs.isCoverSelectionCurrent(selection);
    const fallback = async () => {
      const next = dialogs.beginCoverSelection();
      if (!next) return;
      try {
        const path = await dialogs.selectCoverFile();
        if (!active || !dialogs.isCoverSelectionCurrent(next)) return;
        if (path) dialogs.acceptCoverSelection(next, path);
        else if (dialogs.getSnapshot().coverSession === session && !dialogs.getSnapshot().coverCropImagePath) dialogs.closeCover();
      } catch (error) {
        if (active && dialogs.isCoverSelectionCurrent(next)) {
          report(error);
          if (!dialogs.getSnapshot().coverCropImagePath) dialogs.closeCover();
        }
      }
    };
    try {
      const path = await info.readCoverOriginal(selection.track.path);
      if (!current()) return;
      if (path) dialogs.acceptCoverSelection(selection, path);
      else await fallback();
    } catch (error) {
      if (!current()) return;
      report(error);
      await fallback();
    }
  }
  return { open, dispose() { active = false; } };
}
