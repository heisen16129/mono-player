import type { TrackPageBinder } from '../../../plugin-host/pages/trackPage';
import type { FrontendService } from '../../../plugin-host/pages/frontendServices';
import type { Track } from '../../../types/music';

const permissions = ['library.read', 'playlists.read', 'playlists.write'] as const;

interface PlaylistActions {
  available(): boolean;
  findTrack(id: number): Track | undefined;
  refresh(): Promise<unknown>;
  open(track: Track): void;
}

function trackId(params: unknown): number {
  const id = (params as { trackId?: number } | null)?.trackId;
  if (!params || typeof params !== 'object' || Array.isArray(params) ||
      Object.keys(params).join(',') !== 'trackId' || typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    throw { code: 'INVALID_ARGUMENT' };
  }
  return id;
}

async function openAdd(actions: PlaylistActions, id: number, isCurrent: () => boolean) {
  if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
  if (!actions.available() || !actions.findTrack(id)) throw { code: 'NOT_FOUND' };
  await actions.refresh();
  if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
  const track = actions.findTrack(id);
  if (!actions.available() || !track) throw { code: 'NOT_FOUND' };
  actions.open(track);
  return null;
}

export function createWindowPlaylistService(actions: PlaylistActions & { openCreate(): void }): FrontendService {
  return {
    serviceId: 'mono.playlist.web.service',
    version: '1.0.0',
    methods: {
      openAdd: {
        input: { type: 'object', additionalProperties: false, required: ['trackId'], properties: { trackId: { type: 'integer', minimum: 1 } } },
        output: { type: 'null' },
        permissions: [...permissions],
        invoke: (params, _caller, isCurrent) => openAdd(actions, trackId(params), isCurrent),
      },
      openCreate: {
        input: { type: 'object', additionalProperties: false },
        output: { type: 'null' },
        permissions: ['playlists.read', 'playlists.write'],
        invoke(params, _caller, isCurrent) {
          if (!params || typeof params !== 'object' || Array.isArray(params) || Object.keys(params).length) throw { code: 'INVALID_ARGUMENT' };
          if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
          if (!actions.available()) throw { code: 'NOT_FOUND' };
          actions.openCreate();
          return null;
        },
      },
    },
  };
}

export function bindWindowPlaylist(actions: PlaylistActions): TrackPageBinder {
  return (dispatch, isCurrent) => async request => {
    const query = request.method === 'page.playlist.available';
    if (!query && request.method !== 'page.playlist.open') return dispatch(request);
    const p = request.params;
    const id = query ? null : trackId(p);
    if (query && (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).length)) throw { code: 'INVALID_ARGUMENT' };
    if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
    const description = await dispatch({ ...request, method: 'host.describe', params: {} }) as { permissions?: string[] };
    if (!isCurrent()) throw { code: 'PLUGIN_DISABLED' };
    const authorized = permissions.every(permission => description.permissions?.includes(permission));
    if (query) return authorized && actions.available();
    if (!authorized) throw { code: 'PERMISSION_DENIED' };
    return openAdd(actions, id!, isCurrent);
  };
}
