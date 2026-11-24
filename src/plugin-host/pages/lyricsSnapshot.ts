import type { HostRequest } from '../../../packages/plugin-contracts/src';
import type { LyricsStyleSnapshot } from '../../../packages/plugin-contracts/src/lyrics-style';

export interface LyricsBackgroundSnapshot {
  cover: string | null;
  isPlaying: boolean;
  options: Record<string, number>;
}
export function bindLyricsSnapshot(
  dispatch: (request: HostRequest) => Promise<unknown>,
  read: (canReadCover: boolean) => LyricsStyleSnapshot | LyricsBackgroundSnapshot,
  background = false,
) {
  const method = background ? 'lyrics.background.snapshot' : 'lyrics.snapshot';
  return async (request: HostRequest) => {
    const snapshot = request.method === method;
    if (!snapshot && request.method !== 'host.describe') return dispatch(request);
    if (snapshot && (!request.params || typeof request.params !== 'object' || Array.isArray(request.params) || Object.keys(request.params).length)) {
      throw { code: 'INVALID_ARGUMENT' };
    }
    // Native authorization is checked for every snapshot; cached catalog grants are not authority.
    const description = await dispatch(snapshot ? { ...request, method: 'host.describe' } : request) as { permissions: string[]; methods: string[] };
    const allowed = (background ? ['playback.read'] : ['playback.read', 'lyrics.read']).every(permission => description.permissions.includes(permission));
    if (snapshot) {
      if (!allowed) throw { code: 'PERMISSION_DENIED' };
      return read(description.permissions.includes('files.read'));
    }
    return allowed ? { ...description, methods: [...description.methods, method] } : description;
  };
}
