import { getErrorMessage } from '../../utils/error';

export function createPlaybackErrorReporter(notify: (message: string) => void) {
  return (error: unknown) => {
    notify(getErrorMessage(error, '播放失败'));
  };
}
