
import type { LibraryFilter, NavigationService, NavigationSnapshot } from '../../../packages/plugin-contracts/src/navigation';
import type { SlotProps } from '../../../packages/plugin-contracts/src/ui-slots';
import type { Context } from '@deepseek-ai/cordis';
import type { PageNavigation } from '../ui-slots/pages';

function applyViewState(navigation: NavigationService, target: Partial<NavigationSnapshot>, filter: LibraryFilter = 'all') {
  navigation.libraryHome.selectAlbums(false);
  navigation.update({
    activeView: 'library', activeCollection: 'all', isLibraryPanelMode: false,
    activeFolderPath: null, activePlaylistId: null, activeArtistName: null,
    ...target,
  });
  navigation.libraryHome.selectFilter(filter);
}

export function createPageOpener(ctx: Context) {
  const pages = ctx['mono.pages'];
  let sequence = 0;

  function apply(target: PageNavigation) {
    const navigation = ctx['mono.navigation'];
    switch (target.kind) {
      case 'state':
        return navigation.update(target.state);
      case 'overlay':
        return target.reveal();
      case 'view':
        applyViewState(navigation, target.state, target.filter);
        target.afterOpen?.();
    }
  }

  return (key: string, params: SlotProps) => {
    const request = ++sequence;
    const target = pages.navigationTarget(key);
    const prepare = target?.prepareNavigation;
    if (!prepare) {
      if (target?.navigation) apply(target.navigation);
      else ctx['mono.layout'].selectPanel(key, params);
      return;
    }
    const from = ctx['mono.navigation'].getSnapshot();
    const prepared = prepare(params, from);
    if (!(prepared instanceof Promise)) {
      if (prepared) apply(prepared);
      return;
    }
    const isCurrent = () => request === sequence && ctx.get('mono.navigation')?.getSnapshot() === from
      && pages.navigationTarget(key)?.prepareNavigation === prepare;
    void prepared.then(result => {
      if (result && isCurrent()) apply(result);
    }).catch(error => {
      if (isCurrent()) console.warn('Page could not be opened', key, error);
    });
  };
}
