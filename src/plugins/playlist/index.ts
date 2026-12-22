import monoClientPackage from './package.json';
import { clientInject } from '../../../packages/plugin-contracts/src/client-dependencies.mjs';
import type { Context } from '@deepseek-ai/cordis';
import { registerAddDialog } from './add-dialog';
import { registerPlaylistMenu } from './context-menu';
import { registerCoverCrop } from './cover-crop';
import { registerEditDialog } from './edit-dialog';
import { registerPlaylistPage } from './page';
import { registerPlaylistService } from './service';

export const name = 'mono.playlist-manager';
export const inject = clientInject(monoClientPackage);

export async function apply(ctx: Context) {
  registerEditDialog(ctx);
  const openAdd = registerAddDialog(ctx);
  registerCoverCrop(ctx);
  const menu = registerPlaylistMenu(ctx);
  await registerPlaylistService(ctx, { openAdd, menu });
  registerPlaylistPage(ctx);
}
