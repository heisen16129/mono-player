import type { WallpaperEngineProject } from '../types/wallpaperEngine';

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
