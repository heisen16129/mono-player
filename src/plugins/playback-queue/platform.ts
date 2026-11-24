import { usePlayerStore } from '../../stores/player';
import { getErrorMessage } from '../../utils/error';

export const reportQueueError = (error: unknown) => { usePlayerStore().error = getErrorMessage(error); };
