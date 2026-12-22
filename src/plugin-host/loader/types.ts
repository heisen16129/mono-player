import type { Context } from '@deepseek-ai/cordis';
import type { HostRequest, PluginManifest } from '../../../packages/plugin-contracts/src';

export interface Activation {
  manifest: PluginManifest;
  optional?: boolean;
  instanceId: string;
  packageRevision: string;
  installOrder?: number;
  entryId?: string;
  includePaths?: string[];
  config?: Record<string, unknown>;
  hmrProfile?: unknown;
}

export interface LifecycleBridge {
  ready(pluginId: string, instanceId: string): Promise<void>;
  waiting(pluginId: string, instanceId: string): Promise<void>;
  stop(pluginId: string, instanceId: string): Promise<void>;
  stopped(pluginId: string, instanceId: string): Promise<void>;
  request?(activation: Activation, request: HostRequest): Promise<unknown>;
  cancel?(activation: Activation, requestId: string): Promise<void>;
  extendContext?(context: Context, activation: Activation): Context;
}
