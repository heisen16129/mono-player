import type { RemoteNamespace } from '../../../contracts/src/remote-client';
export interface AudioHostState {
  enabled: boolean;
  selectedId: string | null;
  status: 'active' | 'bypassed';
  processors: {id:string;name:string}[];
}
export type AudioHostRemote = RemoteNamespace<'getState'|'selectProcessor'|'setEnabled', 'changed'>;
