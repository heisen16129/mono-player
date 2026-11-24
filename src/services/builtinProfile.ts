import type { Context } from '@deepseek-ai/cordis';
import { pluginManagementCall } from './pluginManagement';
import { hostClient } from '../platform/host';
import type { BuiltinProfile, ProfileDocument, ProfileSelection } from '../plugin-host/boot/profile';

export const readBuiltinProfile = (name?: string): Promise<BuiltinProfile> => hostClient.readProfile(name);
export const listBuiltinProfiles = (ctx: Pick<Context, 'get'>): Promise<ProfileSelection> => pluginManagementCall(ctx, 'listProfiles', {});
export const createBuiltinProfile = (ctx: Pick<Context, 'get'>, name: string, document?: ProfileDocument): Promise<ProfileSelection> =>
  pluginManagementCall(ctx, 'createProfile', { name, ...(document === undefined ? {} : { document }) });
/** Changes the persistent selection only; the running process keeps its pinned profile. */
export const selectBuiltinProfile = (ctx: Pick<Context, 'get'>, name: string): Promise<ProfileSelection> => pluginManagementCall(ctx, 'selectProfile', { name });

