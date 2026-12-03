import type { LibraryFolder } from '../../../../packages/plugin-contracts/src/library';

export interface LocalFolderItem extends LibraryFolder {
  tone: 'desk' | 'night' | 'mist' | 'road';
}
