export type BuiltInTheme = 'blueWhite' | 'pink';
export type CustomThemeId = `custom:${string}`;
export type AppTheme = BuiltInTheme | CustomThemeId;
export interface CustomTheme {
  id: CustomThemeId; name: string; author: string; variables: Record<string,string>;
  preview?: string|null; background?: string|null; backgroundOpacity?: number|null;
}
export interface ThemeSnapshot { themes: CustomTheme[]; activeTheme: AppTheme }
export interface UiThemeSelection { id: string; variables?: Record<string,string>; backgroundOpacity?: number }
export interface UiThemeRenderer { apply(selection: UiThemeSelection): void }
export interface UiThemeController extends UiThemeRenderer {
  listThemes(): Promise<ThemeSnapshot>;
  selectTheme(id: AppTheme): Promise<ThemeSnapshot>;
  saveCustomTheme(theme: CustomTheme, activate: boolean): Promise<ThemeSnapshot>;
  deleteCustomTheme(id: CustomThemeId): Promise<ThemeSnapshot>;
  writeStartupBackground(value: string): Promise<void>;
  subscribe(listener: (snapshot: ThemeSnapshot) => void): () => void;
}
