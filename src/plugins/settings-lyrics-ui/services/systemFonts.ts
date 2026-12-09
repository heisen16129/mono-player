import type { Context } from '@deepseek-ai/cordis';
import type { GatewayService } from '../../../../packages/plugin-contracts/src/gateway';
import { hostClient } from '../../../platform/host/index';

export async function listSystemFontFamilies(ctx: Pick<Context, 'get'>) {
  if (hostClient.capabilities.systemFonts) {
    return (ctx.get('mono.remote-client') as GatewayService).call<string[]>('mono.desktop-lyrics-host-service', 'listFonts', {});
  }
  const browser = window as Window & { queryLocalFonts?: () => Promise<{ family: string }[]> };
  if (!browser.queryLocalFonts) throw new Error('当前环境无法读取系统字体列表。');
  return [...new Set((await browser.queryLocalFonts()).map(font => font.family))];
}
