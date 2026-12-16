import type { TrackPageBinder } from '../../../plugin-host/pages/trackPage';

/** An active whole-window page can open the same settings already offered by the shell. */
export function bindWindowSettings(available: () => boolean, open: () => void, setEntryVisible: (visible: boolean) => void): TrackPageBinder {
  return (dispatch, isCurrent) => async request => {
    const entry = request.method === 'page.settings.entry';
    if (!entry && request.method !== 'page.settings.open') return dispatch(request);
    if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
    const params = request.params as { visible?: unknown } | undefined;
    if (!params || typeof params !== 'object' || Array.isArray(params)) throw { code: 'INVALID_ARGUMENT' };
    const fields = Object.keys(params).join(',');
    if (entry) {
      if (fields !== 'visible' || typeof params.visible !== 'boolean') throw { code: 'INVALID_ARGUMENT' };
      const supported = available();
      setEntryVisible(supported && params.visible);
      return supported;
    }
    if (fields) throw { code: 'INVALID_ARGUMENT' };
    if (!available()) throw { code: 'NOT_FOUND' };
    open();
    return null;
  };
}
