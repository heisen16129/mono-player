import type { TrackInfoService as BackendTrackInfoService } from '../../../contracts/src/track-info';
import type { TrackUpdate } from '../../types/trackUpdate';
export interface TrackInfoService extends BackendTrackInfoService { subscribeUpdates(listener: (update: TrackUpdate) => void): () => void }
