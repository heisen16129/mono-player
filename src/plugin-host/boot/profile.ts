/** Main-window profile editing types. Runtime authorization remains host-owned. */
export interface ProfileDocument {
  schemaVersion: 1;
  patches: { id: string; disabled?: boolean; config?: Record<string, unknown> }[];
  nodes?: { id: string; revision: string; disabled?: boolean }[];
  hosts?: { id: string; disabled: boolean }[];
  includes?: { id: string; path: string; disabled?: boolean; patches?: ProfileDocument['patches'] }[];
  bundles?: { id: string; packageId: string; revision: string; disabled?: boolean; patches?: ProfileDocument['patches'] }[];
}

export interface BuiltinProfile {
  name: string;
  includeId: 'include';
  document: ProfileDocument;
  snapshot: unknown;
  includes: { entryId: string; source: string }[];
  placements: { packageId: string; entryId: string; source: string }[];
  nodes: NonNullable<ProfileDocument['nodes']>;
  bundles: { entryId: string; packageId: string; revision: string; enabled: boolean }[];
  entries: { id: string; name: string; optional: boolean; disabled: boolean; config?: Record<string, unknown> }[];
  hostEntries: { id: string; name: string; optional: boolean; disabled: boolean }[];
}

export interface ProfileSelection {
  current: string;
  selected: string;
  names: string[];
}
