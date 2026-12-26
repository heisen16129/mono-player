/** Framework-neutral UI extension contracts. Components are opaque to the registry. */
export type PackageSlotContribution = {
  id: string;
  slot: string;
  kind: SlotKind;
  label: string;
  view: 'label' | 'page' | 'config' | 'default-background' | 'page-dialog';
  icon?: 'speaker' | 'plug' | 'audio-lines' | 'settings';
  action?: { serviceId: string; method: string; params: Record<string, unknown>; visibleWhen?: { serviceId: string; method: string; params: Record<string, unknown>; equals: string | number | boolean | null }; after?: 'dismiss' | 'show' };
  settingsCard?: boolean;
  requiresBackground?: boolean;
  key?: string;
  order?: number;
  fields?: string[];
  rendererIds?: string[];
  configKey?: string;
  rendererThumbnails?: Record<string, string>;
};

export type SlotKind = 'single' | 'list' | 'keyed' | 'chain';
export type SlotProps = Readonly<Record<string, unknown>>;
export interface SlotDeclaration { kind: SlotKind }
export interface SlotBase {
  component: unknown;
  bindings?: SlotProps;
  inheritSlotProps?: boolean;
  children?: Readonly<Record<string, SlotDeclaration>>;
}
export type SlotContribution = SlotBase & (
  | { kind: 'single'; priority?: number }
  | { kind: 'list'; id: string; order?: number }
  | { kind: 'keyed'; key: string }
  | { kind: 'chain'; priority?: number; select(owner: SlotProps): SlotProps | null }
);
/** Opaque identity; knowing a slot name does not grant rendering authority. */
export interface SlotOwner { readonly token: symbol }
export interface SlotEntry {
  readonly id?: string;
  readonly owner: SlotOwner;
  readonly component: unknown;
  readonly bindings: SlotProps;
}
export interface SlotTarget {
  register(contribution: SlotContribution): () => void;
}
export interface SlotDiagnostic { name: string; kind?: SlotKind; contributions: number; waiting: number }
export interface SlotRegistry {
  whenDeclared(name: string, callback: (target: SlotTarget) => () => void): () => void;
  /** Immediate registration fails if the position has not been declared. */
  register(name: string, contribution: SlotContribution): () => void;
  /** Availability metadata only; this does not grant rendering authority. */
  has(name: string, entryKey?: string): boolean;
  kindOf(name: string): SlotKind | undefined;
  resolveRoot(props?: SlotProps): readonly SlotEntry[];
  resolve(owner: SlotOwner, name: string, props?: SlotProps, entryKey?: string): readonly SlotEntry[];
  subscribe(listener: () => void): () => void;
  diagnostics(): readonly SlotDiagnostic[];
  dispose(): void;
}
