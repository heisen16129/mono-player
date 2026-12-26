import { getErrorMessage } from '../../utils/error';
import { isPlaybackCancelled } from './utils/playback';

export function createPlaybackErrorReporter(notify: (message: string) => void) {
  return (error: unknown) => {
    if(isPlaybackCancelled(error)) return;
    notify(getErrorMessage(error, '播放失败'));
  };
}
