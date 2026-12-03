import type { OnlineSearchSnapshot } from './onlineSearch';

export type DiscoverMusicPageListeners = {
  onSearchStarted: () => void;
  onSearchReady: (snapshot: OnlineSearchSnapshot) => void;
  onSearchUpdated: (snapshot: OnlineSearchSnapshot) => void;
};
