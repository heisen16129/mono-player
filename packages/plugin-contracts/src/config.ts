export type ConfigValue = boolean | string | number;
export type ConfigValues = Record<string,ConfigValue>;
export type ConfigField = ({
  /** Omit or set true to show; false hides this field only in plugin management. */
  showInPluginManager?: boolean;
} & (
  | {type:'boolean';title:string;default:boolean}
  | {type:'string';title:string;default:string;maxLength?:number;options?:{id:string;name:string;available:boolean}[];secret?:boolean}
  | {type:'number';title:string;default:number;minimum?:number;maximum?:number}));
export interface PluginConfigSchema { fields:Record<string,ConfigField> }
export interface ConfigSnapshot<T extends ConfigValues = ConfigValues> {
  packageRevision:string;
  revision:number;
  value:T;
  valid:boolean;
}
