import type { Context } from '@deepseek-ai/cordis';
import { pluginManagementCall } from '../management/call';
import type { HostPackage } from '../package-management/packages';
import type { HostInstance } from './background';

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

