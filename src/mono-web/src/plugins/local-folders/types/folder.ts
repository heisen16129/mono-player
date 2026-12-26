import type { LibraryFolder } from '../../../../contracts/src/library';

export interface LocalFolderItem extends LibraryFolder {
  tone: 'desk' | 'night' | 'mist' | 'road';
}
