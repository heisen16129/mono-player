import type { TrackPageBinder } from '../../../plugin-host/pages/trackPage';
import type { LyricsPresentation } from '../../../../packages/plugin-contracts/src/lyrics-presentation';

/** Only the explicitly activated window replacement can reach this native UI action. */
export function bindWindowPlayback(available: () => boolean, open: () => void): TrackPageBinder {
  return (dispatch, isCurrent) => async request => {
    const query = request.method === 'page.playback.available';
    if (!query && request.method !== 'page.playback.open') return dispatch(request);
    if (!request.params || typeof request.params !== 'object' || Array.isArray(request.params)
      || Object.keys(request.params).length !== 0) throw { code: 'INVALID_ARGUMENT' };
    const descriptor = await dispatch({ ...request, method: 'host.describe', params: {} }) as { permissions?: string[] };
    if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
    const authorized = descriptor.permissions?.includes('playback.control') === true && available();
    if (query) return authorized;
    if (!authorized) throw { code: 'PERMISSION_DENIED' };
    open();
    return null;
  };
}
/** Keep the native lyrics surface owned by the window shell that opened it. */
export function createWindowLyricsLifecycle() {
  let owned: LyricsPresentation | undefined;
  return {
    open(service: LyricsPresentation | undefined, navigate: () => void) {
      const wasOpen = service?.getSnapshot().isLyricsOpen;
      navigate();
      if (service && !wasOpen && service.getSnapshot().isLyricsOpen) owned = service;
    },
    close() {
      const service = owned;
      owned = undefined;
      if (!service) return;
      if (service.getSnapshot().isLyricsOpen) service.close();
      // The whole surface is being removed, so it cannot deliver its leave callback.
      const state = service.getSnapshot();
      if (!state.isLyricsOpen && state.isLyricsTransitioning) service.finishLeave(state.transitionId);
    },
  };
}
