import type { Track } from '../../../types/music';

export function trackIdentityKey(track?: Track | null) {
  const providerId = track?.sourceProviderId?.trim();
  const sourceId = track?.sourceId?.trim();
  if (providerId && sourceId) return `plugin:${providerId}:${sourceId}`;
  if (!track) return '';
  return `${track.id}:${track.path}`;
}
