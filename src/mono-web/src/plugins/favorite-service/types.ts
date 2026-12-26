import type { FavoriteService as BackendFavoriteService } from '../../../contracts/src/favorite';
import type { FavoriteList } from '../../../contracts/src/library';
import type { SnapshotState } from '../../plugin-host/state/snapshot';
export interface FavoriteService extends BackendFavoriteService { readonly state: SnapshotState<FavoriteList> }
