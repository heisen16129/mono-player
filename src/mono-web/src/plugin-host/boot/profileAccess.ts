import type { Context } from '@deepseek-ai/cordis';
import { pluginManagementCall } from '../management/call';
import { hostClient } from '../../platform/host/index';
import type { BuiltinProfile, ProfileSelection } from './profile';

export const readBuiltinProfile = (name?: string): Promise<BuiltinProfile> => hostClient.readProfile(name);
export const listBuiltinProfiles = (ctx: Pick<Context, 'get'>): Promise<ProfileSelection> => hostClient.listProfiles?.() ?? pluginManagementCall(ctx, 'listProfiles', {});
/** Changes the persistent selection only; the running process keeps its pinned profile. */
export const selectBuiltinProfile = (ctx: Pick<Context, 'get'>, name: string): Promise<ProfileSelection> => hostClient.selectProfile?.(name) ?? pluginManagementCall(ctx, 'selectProfile', { name });

