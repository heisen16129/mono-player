import type { LibraryCollection, LibraryFilter } from '../composables/useLibraryNavigation';
import type { LibraryFolder } from '../../packages/plugin-contracts/src/library';
export type {LibraryArtist as ArtistGroup,LibraryStatistics} from '../../packages/plugin-contracts/src/library';

export interface LocalFolderItem extends LibraryFolder {
  tone: 'desk' | 'night' | 'mist' | 'road';
}

export interface LibraryPanelProps {
  downloadsActive?: boolean;
  activeCollection: LibraryCollection;
  activeFolderPath: string | null;
  activeLibraryFilter: LibraryFilter;
  activeOnlineSearch: boolean;
  localFolders: LocalFolderItem[];
  recentAddedCount: number;
  showDownloads: boolean;
  visibleTrackCount: number;
}

export interface LibraryPanelEmits {
  chooseFolder: [];
  openAll: [];
  openFolder: [path: string];
  openRecentAdded: [];
  openRecentPlayed: [];
  openDownloads: [];
  openArtists: [];
  openAlbums: [];
  openScanDialog: [];
}

export interface LibraryPanelListeners {
  onChooseFolder: (...args: LibraryPanelEmits['chooseFolder']) => void;
  onOpenAll: (...args: LibraryPanelEmits['openAll']) => void;
  onOpenFolder: (...args: LibraryPanelEmits['openFolder']) => void;
  onOpenRecentAdded: (...args: LibraryPanelEmits['openRecentAdded']) => void;
  onOpenRecentPlayed: (...args: LibraryPanelEmits['openRecentPlayed']) => void;
  onOpenDownloads: (...args: LibraryPanelEmits['openDownloads']) => void;
  onOpenAlbums: () => void;
  onOpenArtists: (...args: LibraryPanelEmits['openArtists']) => void;
  onOpenScanDialog: (...args: LibraryPanelEmits['openScanDialog']) => void;
}
