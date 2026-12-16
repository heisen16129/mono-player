import type { TrackPageBinder } from '../../../plugin-host/pages/trackPage';

export const accountActionSlot = 'navigation.account-actions';
export const settingsActionId = 'mono.ui-settings';
export interface WindowAnchor { x: number; y: number; width: number; height: number }

/** Allowlisted placement only; the isolated page cannot invoke or render the native component. */
export function bindWindowSlotAnchor(available: () => boolean, place: (anchor: WindowAnchor | null) => boolean): TrackPageBinder {
  return (dispatch, isCurrent) => async request => {
    if (request.method !== 'page.nativeSlot.place') return dispatch(request);
    if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
    const p = request.params as { slot?: unknown; id?: unknown; rect?: unknown } | undefined;
    if (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).sort().join(',') !== 'id,rect,slot') throw { code: 'INVALID_ARGUMENT' };
    if (p.slot !== accountActionSlot || p.id !== settingsActionId) throw { code: 'PERMISSION_DENIED' };
    if (p.rect === null) { place(null); return available(); }
    const r = p.rect as WindowAnchor | undefined;
    if (!r || typeof r !== 'object' || Array.isArray(r) || Object.keys(r).sort().join(',') !== 'height,width,x,y'
      || ![r.x,r.y,r.width,r.height].every(Number.isFinite) || r.x < 0 || r.y < 0 || r.x > 16384 || r.y > 16384
      || r.width < 24 || r.width > 56 || r.height < 24 || r.height > 56) throw { code: 'INVALID_ARGUMENT' };
    return available() && place({ x:r.x, y:r.y, width:r.width, height:r.height });
  };
}

export function projectWindowAnchor(anchor: WindowAnchor, frame: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>,
  shell: Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>): WindowAnchor | null {
  const x=frame.left-shell.left+anchor.x, y=frame.top-shell.top+anchor.y;
  if (anchor.x+anchor.width>frame.width || anchor.y+anchor.height>frame.height
    || x<0 || y<0 || x+anchor.width>shell.width || y+anchor.height>shell.height) return null;
  return { x,y,width:anchor.width,height:anchor.height };
}
