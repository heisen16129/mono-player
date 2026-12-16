import type { HostRequest } from '../../../packages/plugin-contracts/src';
import type { Track } from '../../types/music';

export const trackPagePermissions = ['ui.library-page.replace', 'library.read', 'playback.read', 'playback.control', 'playback.queue.write'] as const;

export function canAccessTrackPage(permissions: readonly string[]) {
  return (permissions.includes('ui.page.replace') || permissions.includes(trackPagePermissions[0]))
    && trackPagePermissions.slice(1).every(permission => permissions.includes(permission));
}

type Dispatch = (request: HostRequest) => Promise<unknown>;
export type TrackPageBinder = (dispatch: Dispatch, isCurrent: () => boolean) => Dispatch;
interface TrackPageActions {
  tracks(): readonly Track[];
  query(): string;
  search(query: string): void;
  current(): Track | null;
  revision(): number;
  cover(track: Track): Promise<string | null>;
  play(track: Track | null): Promise<unknown>;
}

export function bindTrackPage(dispatch: Dispatch, actions: TrackPageActions, isCurrent: () => boolean): Dispatch {
  return async request => {
    if (!request.method.startsWith('library.page.')) return dispatch(request);
    const methods = ['library.page.read', 'library.page.search', 'library.page.covers', 'library.page.play', 'library.page.locate', 'library.page.state'];
    if (!methods.includes(request.method)) throw { code: 'NOT_FOUND' };
    const description = await dispatch({ ...request, method: 'host.describe', params: {} }) as { permissions?: string[] };
    if (!canAccessTrackPage(description.permissions ?? [])) throw { code: 'PERMISSION_DENIED' };
    if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
    const p = request.params;
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw { code: 'INVALID_ARGUMENT' };
    const fields = Object.keys(p).sort().join(',');
    const params = p as Record<string, unknown>;
    const tracks = actions.tracks();
    if (request.method === 'library.page.state' || request.method === 'library.page.locate') {
      if (fields) throw { code: 'INVALID_ARGUMENT' };
      if (request.method === 'library.page.state') return actions.revision();
      const id = actions.current()?.id;
      const found = tracks.findIndex(track => track.id === id);
      return found < 0 ? null : found;
    }
    if (request.method === 'library.page.read') {
      if (fields !== 'count,offset' || !Number.isSafeInteger(params.offset) || !Number.isSafeInteger(params.count)
        || Number(params.offset) < 0 || Number(params.count) < 1 || Number(params.count) > 120) throw { code: 'INVALID_ARGUMENT' };
      const offset = Number(params.offset);
      return { count: tracks.length, query: actions.query(), activeId: actions.current()?.id ?? null,
        tracks: tracks.slice(offset, offset + Number(params.count)).map(track => ({
          id: track.id, title: track.title.slice(0, 512), artist: (track.artist ?? []).join(' / ').slice(0, 512),
        })) };
    }
    if (request.method === 'library.page.search') {
      if (fields !== 'query' || typeof params.query !== 'string' || params.query.length > 256) throw { code: 'INVALID_ARGUMENT' };
      actions.search(params.query);
      return null;
    }
    if (request.method === 'library.page.covers') {
      if (fields !== 'ids' || !Array.isArray(params.ids) || params.ids.length > 8 || !params.ids.every(Number.isSafeInteger)) {
        throw { code: 'INVALID_ARGUMENT' };
      }
      const allowed = new Map(tracks.map(track => [track.id, track]));
      const images = await Promise.all([...new Set<number>(params.ids)].map(async id => {
        const track = allowed.get(id);
        const url = track ? await actions.cover(track).catch(() => null) : null;
        return { id, url: url && /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(url) && url.length < 48_000 ? url : null };
      }));
      if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
      return images;
    }
    if (fields !== 'id' || (params.id !== null && !Number.isSafeInteger(params.id))) throw { code: 'INVALID_ARGUMENT' };
    const track = params.id === null ? null : tracks.find(track => track.id === params.id && track.path);
    if (track === undefined || !tracks.some(track => track.path)) throw { code: 'NOT_FOUND' };
    await actions.play(track);
    return null;
  };
}
