import { reactive } from 'vue';
import type { Track } from '../../../types/music';
import { downloadTrackKey } from './utils/trackKey';

const pending = reactive(new Set<string>());
export function isSubmittingDownload(track: Track) { return pending.has(downloadTrackKey(track)); }
export function beginDownloadSubmission(track: Track) {
  const key = downloadTrackKey(track);
  if (pending.has(key)) return false;
  pending.add(key);
  return true;
}
export function finishDownloadSubmission(track: Track) { pending.delete(downloadTrackKey(track)); }
