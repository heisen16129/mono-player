import { usePlayerStore } from '../../stores/player';
import { getErrorMessage } from '../../utils/error';
import { isPlaybackCancelled } from '../playback/utils/playback';

export const reportQueueError = (error: unknown) => { if(!isPlaybackCancelled(error)) usePlayerStore().error = getErrorMessage(error); };
