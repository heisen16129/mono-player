import type { Context } from '@deepseek-ai/cordis';
import { pluginManagementCall } from './pluginManagement';
import type { HostPackage } from './pluginHostPackages';
import type { HostInstance } from './pluginHostBackground';

export interface RuntimeEntry {
  entryId: string;
  source?: string | null;
  package: HostPackage;
  installed: boolean;
  configuredEnabled: boolean;
  state: string;
  instances: HostInstance[];
}

export const listRuntimeEntries = (ctx: Pick<Context, 'get'>): Promise<RuntimeEntry[]> => pluginManagementCall(ctx, 'snapshot', {});

