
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
  sourceLabel: string;
};

export function wallpaperProjectSettings(project: WallpaperEngineProject, manualRoot: string) {
  return {
    wallpaperRoot: manualRoot,
    wallpaperProjectId: project.id,
    wallpaperTitle: project.title,
    wallpaperProjectType: project.projectType,
    wallpaperMediaPath: project.mediaPath,
    wallpaperPreviewPath: project.previewPath,
  };
}

export type WallpaperEngineLibrarySnapshot = {
  projects: WallpaperEngineProject[];
  count: number;
  engineAvailable: boolean;
  engineExecutable: string;
};

export type WallpaperEngineSceneStatus = {
  active: boolean;
  projectId: string;
  sessionId: string;
  frameUrl: string;
};

