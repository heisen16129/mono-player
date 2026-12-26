import type { LibraryWallSeamStyle } from './paperSwatches';

export type ConfigValue = boolean | string | number;
export interface ConfigRangePresentation {
  step?: number;
  unit?: 'percent';
  visibleWhen?: {key:string;equals:boolean|string};
}
export type ConfigValues = Record<string,ConfigValue>;
export type ConfigField = ({
  /** Omit or set true to show; false hides this field only in plugin management. */
  showInPluginManager?: boolean;
} & (
  | {type:'boolean';title:string;default:boolean}
  | {type:'string';title:string;default:string;maxLength?:number;options?:{id:string;name:string;available:boolean;swatch?:LibraryWallSeamStyle}[];secret?:boolean;choiceCards?:{glyph:string;disabledWhen?:{key:string;equals:boolean};disabledHint?:string}}
  | {type:'number';title:string;default:number;minimum?:number;maximum?:number;range?:ConfigRangePresentation}));
export interface PluginConfigSchema { fields:Record<string,ConfigField> }
export interface ConfigSnapshot<T extends ConfigValues = ConfigValues> {
  packageRevision:string;
  revision:number;
  value:T;
  valid:boolean;
}
