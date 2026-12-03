import type { FavoriteService as BackendFavoriteService } from '../../../packages/plugin-contracts/src/favorite';
import type { FavoriteList } from '../../../packages/plugin-contracts/src/library';
import type { SnapshotState } from '../../plugin-host/state/snapshot';
export interface FavoriteService extends BackendFavoriteService { readonly state: SnapshotState<FavoriteList> }
