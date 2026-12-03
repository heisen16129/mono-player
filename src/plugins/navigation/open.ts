
import type { LibraryFilter, NavigationService, NavigationSnapshot } from '../../../packages/plugin-contracts/src/navigation';

export function openPluginPage(ctx: { get(name: string): unknown }, target: Partial<NavigationSnapshot>, filter: LibraryFilter = 'all') {
  const navigation = ctx.get('mono.navigation') as NavigationService | undefined;
  if (!navigation) throw new Error('Navigation service is unavailable');
  navigation.libraryHome.selectAlbums(false);
  if (target.activeView === 'artists') navigation.openArtistsView();
  navigation.update({
    activeView: 'library', activeCollection: 'all', isLibraryPanelMode: false,
    activeFolderPath: null, activePlaylistId: null, activeArtistName: null,
    ...target,
  });
  navigation.libraryHome.selectFilter(filter);
}
