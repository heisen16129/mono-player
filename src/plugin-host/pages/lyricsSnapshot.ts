import type { LyricsInput, LyricsDocument, LyricsVariant } from '../../../packages/plugin-contracts/src/lyrics';
import type { HostRequest } from '../../../packages/plugin-contracts/src';
import type { LyricsStyleSnapshot } from '../../../packages/plugin-contracts/src/lyrics-style';

export interface LyricsBackgroundSnapshot {
  cover: string | null;
  isPlaying: boolean;
  options: Record<string, number>;
}
export function bindLyricsSnapshot(
  dispatch: (request: HostRequest) => Promise<unknown>,
  read: (canReadCover: boolean) => LyricsStyleSnapshot | LyricsBackgroundSnapshot | Promise<LyricsBackgroundSnapshot>,
  background = false,
  operations?: {
    parse(input: LyricsInput): Promise<LyricsDocument | null>;
    resolve(source: string): Promise<LyricsVariant | null>;
  },
) {
  const method = background ? 'lyrics.background.snapshot' : 'lyrics.snapshot';
  return async (request: HostRequest) => {
    const snapshot = request.method === method;
    const appearance = !background && request.method === 'lyrics.appearance.snapshot';
    const parse = !!operations && request.method === 'lyrics.parse';
    const resolve = !!operations && request.method === 'lyrics.resolveCurrent';
    if (!snapshot && !appearance && !parse && !resolve && request.method !== 'host.describe') return dispatch(request);
    if ((snapshot || appearance) && (!request.params || typeof request.params !== 'object' || Array.isArray(request.params) || Object.keys(request.params).length)) {
      throw { code: 'INVALID_ARGUMENT' };
    }
    // Native authorization is checked for every lyrics request; cached catalog grants are not authority.
    const description = await dispatch(snapshot || appearance || parse || resolve ? { ...request, method: 'host.describe', params: {} } : request) as { permissions: string[]; methods: string[] };
    const allowed = (background ? ['playback.read'] : ['playback.read', 'lyrics.read']).every(permission => description.permissions.includes(permission));
    if (snapshot || appearance || parse || resolve) {
      if (!allowed) throw { code: 'PERMISSION_DENIED' };
      if (appearance) return (await read(false) as LyricsStyleSnapshot).typography ?? null;
      if (snapshot) return read(description.permissions.includes('files.read'));
      const params = request.params as Record<string, unknown> | null;
      if (parse) {
        if (!params || Object.keys(params).sort().join(',') !== 'content,format'
          || typeof params.content !== 'string' || !params.content.trim() || params.content.length > 60_000
          || typeof params.format !== 'string' || !/^[a-zA-Z0-9._-]{1,16}$/.test(params.format)) throw { code: 'INVALID_ARGUMENT' };
        return operations!.parse({ content: params.content, format: params.format });
      }
      if (!params || Object.keys(params).join(',') !== 'source'
        || typeof params.source !== 'string' || !params.source || params.source.length > 32_768) throw { code: 'INVALID_ARGUMENT' };
      return operations!.resolve(params.source);
    }
    return allowed ? { ...description, methods: [...description.methods, method,
      ...(!background ? ['lyrics.appearance.snapshot'] : []),
      ...(operations ? ['lyrics.parse', 'lyrics.resolveCurrent'] : []),
    ] } : description;
  };
}
