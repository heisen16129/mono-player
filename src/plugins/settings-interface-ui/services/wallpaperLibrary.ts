import type { RemoteContext } from '../../remote-client/service';

export function mountWallpaperLibrary(remote: RemoteContext['remote']) {
  return remote.$mount({
    namespace: 'mono.wallpaper-engine-host-service',
    methods: ['listWallpaperEngineProjects', 'openWallpaperEngineWebPreview'],
  });
}
