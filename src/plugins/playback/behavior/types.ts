import type { RemoteNamespace } from '../../../../packages/plugin-contracts/src/remote-client';
import type { PlayerSettings } from '../../../types/music';

export type PlaybackBehavior = Pick<PlayerSettings,
  'seamlessPlayback' | 'fadePlayback' | 'crossfadePlayback' | 'qualityFallback' | 'onlinePlaybackFailureAction'
>;
export type PlaybackBehaviorRemote = RemoteNamespace<'readBehavior' | 'updateBehavior', 'behaviorChanged'>;
