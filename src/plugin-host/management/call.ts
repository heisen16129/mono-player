import type { Context } from '@deepseek-ai/cordis';
import type { GatewayService } from '../../../packages/plugin-contracts/src/gateway';

export function pluginManagementCall<T>(ctx: Pick<Context, 'get'>, method: string, params: unknown): Promise<T> {
  return (ctx.get('mono.remote-client') as GatewayService).call<T>('mono.plugin-manager-host-service', method, params);
}
