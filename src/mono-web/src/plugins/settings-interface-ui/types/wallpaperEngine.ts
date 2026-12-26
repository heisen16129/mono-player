

export type WallpaperEngineProject = {
  id: string;
  title: string;
  projectType: 'image' | 'video' | 'scene' | 'web' | 'application' | 'unknown';
  mediaType: '' | 'image' | 'video';
  mediaPath: string;
  previewPath: string;
  previewUrl: string;
  playable: boolean;
  enginePlayable: boolean;
  webPlayable?: boolean;
  sourceLabel: string;
};

export type WallpaperEngineLibrarySnapshot = {
  projects: WallpaperEngineProject[];
  count: number;
  engineAvailable: boolean;
  engineExecutable: string;
};
