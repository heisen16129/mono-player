import type { Context } from '@deepseek-ai/cordis';
import { registerAddDialog } from './add-dialog';
import { registerPlaylistMenu } from './context-menu';
import { registerCoverCrop } from './cover-crop';
import { registerEditDialog } from './edit-dialog';
import { registerPlaylistPage } from './page';
import { registerPlaylistService } from './service';

export const name = 'mono.playlist-manager';
export const inject = [
  'mono.remote-client', 'mono.base.dialog', 'mono.base-context-menu',
  'mono.default-cover', 'mono.folder-cover', 'mono.image-crop.dialog',
  'mono.navigation', 'mono.pages', 'mono.slots', 'mono.storage-files',
  'mono.track-context-menu', 'mono.track-info', 'mono.workspace-view',
];

export async function apply(ctx: Context) {
  registerEditDialog(ctx);
  const openAdd = registerAddDialog(ctx);
  registerCoverCrop(ctx);
  const menu = registerPlaylistMenu(ctx);
  await registerPlaylistService(ctx, { openAdd, menu });
  registerPlaylistPage(ctx);
}
