import type { TrackPageBinder } from '../../../plugin-host/pages/trackPage';
import type { Track } from '../../../types/music';

const permissions = ['library.read', 'playlists.read', 'playlists.write'] as const;

export function bindWindowPlaylist(actions: {
  available(): boolean;
  findTrack(id: number): Track | undefined;
  refresh(): Promise<unknown>;
  open(track: Track): void;
}): TrackPageBinder {
  return (dispatch, isCurrent) => async request => {
    const query = request.method === 'page.playlist.available';
    if (!query && request.method !== 'page.playlist.open') return dispatch(request);
    const p = request.params as { trackId?: number } | undefined;
    if (!p || typeof p !== 'object' || Array.isArray(p) || (query ? Object.keys(p).length !== 0 :
      Object.keys(p).join(',') !== 'trackId' || !Number.isSafeInteger(p.trackId) || p.trackId! <= 0)) {
      throw { code: 'INVALID_ARGUMENT' };
    }
    if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
    const description = await dispatch({ ...request, method: 'host.describe', params: {} }) as { permissions?: string[] };
    if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
    const authorized = permissions.every(permission => description.permissions?.includes(permission));
    if (query) return authorized && actions.available();
    if (!authorized) throw { code: 'PERMISSION_DENIED' };
    if (!actions.available() || !actions.findTrack(p.trackId!)) throw { code: 'NOT_FOUND' };
    await actions.refresh();
    if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
    const track = actions.findTrack(p.trackId!);
    if (!actions.available() || !track) throw { code: 'NOT_FOUND' };
    actions.open(track);
    return null;
  };
}
