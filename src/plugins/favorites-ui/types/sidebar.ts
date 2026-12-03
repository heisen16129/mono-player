import type { Locale } from '../../ui-language/types/locale';

export interface SidebarFavoritesNavLinkProps {
  active: boolean;
  collapsed: boolean;
  locale: Locale;
}

export interface SidebarFavoritesNavLinkEmits {
  openFavorites: [];
}

export interface SidebarFavoritesNavLinkListeners {
  onOpenFavorites: (...args: SidebarFavoritesNavLinkEmits['openFavorites']) => void;
}
