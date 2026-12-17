import type { TrackPageBinder } from '../../../plugin-host/pages/trackPage';
import type { LyricsHomeTransition, LyricsHomeTransitions, LyricsPresentation } from '../../../../packages/plugin-contracts/src/lyrics-presentation';

export interface WindowPlaybackOpenOptions { showLyrics:boolean; moveBackground?:boolean; blur?:boolean; wallLyrics?:boolean }
function readHomeFade(value: unknown): LyricsHomeTransition {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw { code:'INVALID_ARGUMENT' };
  const names = Object.keys(value);
  const { kind, durationMs } = value as Partial<LyricsHomeTransition>;
  if (names.length !== 2 || !names.includes('kind') || !names.includes('durationMs') || kind !== 'home-fade'
    || typeof durationMs !== 'number' || !Number.isInteger(durationMs) || durationMs < 0 || durationMs > 600) throw { code:'INVALID_ARGUMENT' };
  return { kind, durationMs };
}
/** Only the explicitly activated window replacement can reach this native UI action. */
export function bindWindowPlayback(available: () => boolean, open: (options:WindowPlaybackOpenOptions) => void, closeBackdrop?:()=>void, setTransitions?:(transitions:LyricsHomeTransitions)=>void): TrackPageBinder {
  return (dispatch, isCurrent) => async request => {
    const query = request.method === 'page.playback.available';
    const closing = request.method === 'page.playback.background.close';
    const registering = request.method === 'page.playback.transition.register';
    if (!query && !closing && !registering && request.method !== 'page.playback.open') return dispatch(request);
    if (!request.params || typeof request.params !== 'object' || Array.isArray(request.params)) throw { code: 'INVALID_ARGUMENT' };
    const opts = request.params as Partial<WindowPlaybackOpenOptions>;
    const names=Object.keys(opts);
    let transitions: LyricsHomeTransitions | undefined;
    if (registering) {
      if (names.length && names.every(name => name === 'open' || name === 'close')) {
        const payload = request.params as Record<string, unknown>;
        transitions = {
          ...(names.includes('open') ? { open:readHomeFade(payload.open) } : {}),
          ...(names.includes('close') ? { close:readHomeFade(payload.close) } : {}),
        };
      } else {
        // The first version of the API accepted a flat opening descriptor.
        transitions = { open:readHomeFade(request.params) };
      }
    } else if (query || closing) {
      if(names.length) throw {code:'INVALID_ARGUMENT'};
    } else if (names.some(name=>!['showLyrics','moveBackground','blur','wallLyrics'].includes(name))
      || Object.values(opts).some(value=>typeof value!=='boolean')
      || (opts.showLyrics!==false && ('blur' in opts || 'wallLyrics' in opts))) throw {code:'INVALID_ARGUMENT'};
    const descriptor = await dispatch({ ...request, method: 'host.describe', params: {} }) as { permissions?: string[] };
    if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
    const authorized = descriptor.permissions?.includes('playback.control') === true && available();
    if (query) return authorized;
    if (!authorized) throw { code: 'PERMISSION_DENIED' };
    if (transitions) {
      if (!setTransitions) throw { code:'UNSUPPORTED' };
      setTransitions(transitions);
    } else if (closing) closeBackdrop?.();
    else open({showLyrics:opts.showLyrics!==false,moveBackground:opts.moveBackground,blur:opts.blur,wallLyrics:opts.wallLyrics});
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
