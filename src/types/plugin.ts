export type PluginPlaybackQuality = string;
export type {SourceQualityOption as PluginPlaybackQualityOption,SourceQualities as PluginPlaybackQualities,SourceSearchTrack as PluginSearchTrack,SourceProvider as PluginSearchProvider} from '../../packages/plugin-contracts/src/sources';

export type PluginConfigValue = string | number | boolean | string[] | null | undefined;

export type PluginConfig = Record<string, PluginConfigValue>;

export type PluginConfigFieldType = 'text' | 'password' | 'number' | 'range' | 'select' | 'radio' | 'checkbox' | 'switch' | 'color';

export interface PluginConfigOption {
  label: string;
  value: string;
}

export interface PluginConfigField {
  key: string;
  label: string;
  placement?: 'background';
  visibleWhen?: { key: string; equals: boolean | string };
  group?: string;
  labelEn?: string;
  type: PluginConfigFieldType;
  required?: boolean;
  placeholder?: string;
  defaultValue?: PluginConfigValue;
  min?: number;
  max?: number;
  step?: number;
  options?: PluginConfigOption[];
}

export interface PluginConfigSchema {
  fields: PluginConfigField[];
}
