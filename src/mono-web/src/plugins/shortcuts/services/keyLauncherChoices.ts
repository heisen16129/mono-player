/** Presentation presets for public actions; these do not call or grant access to a service. */
interface PanelChoice {
  zh: string;
  en: string;
  serviceId: string;
  method: string;
}

const choices: readonly PanelChoice[] = [
  { zh: '打开键位面板', en: 'Open key panel', serviceId: 'mono.shortcuts.panel', method: 'open' },
  { zh: '打开音乐池', en: 'Open music library', serviceId: 'mono.library-home-ui.page', method: 'open' },
  { zh: '打开发现音乐', en: 'Open Discover', serviceId: 'mono.discover-ui.page', method: 'open' },
  { zh: '切换播放队列', en: 'Toggle queue', serviceId: 'mono.playback-queue', method: 'toggle' },
  { zh: '切换歌词页面', en: 'Toggle lyrics page', serviceId: 'mono.lyrics-page-ui.presentation', method: 'toggle' },
  { zh: '打开下载管理', en: 'Open downloads', serviceId: 'mono.downloads.page', method: 'openPage' },
  { zh: '打开插件管理', en: 'Open plugins', serviceId: 'mono.plugin-manager-ui.page', method: 'open' },
  { zh: '打开偏好设置', en: 'Open preferences', serviceId: 'mono.ui-settings.page', method: 'open' },
  { zh: '打开定时关闭', en: 'Open sleep timer', serviceId: 'mono.sleep-timer', method: 'toggle' },
  { zh: '播放／暂停', en: 'Play / pause', serviceId: 'mono.playback-host-service', method: 'togglePlayback' },
  { zh: '打开歌词搜索', en: 'Open lyric search', serviceId: 'mono.lyrics-search', method: 'search.open' },
  { zh: '打开桌面歌词', en: 'Open desktop lyrics', serviceId: 'mono.playback', method: 'openDesktopWindow' },
  { zh: '继续播放', en: 'Resume playback', serviceId: 'mono.playback', method: 'resume' },
  { zh: '打开艺术家页', en: 'Open artists', serviceId: 'mono.artists-ui', method: 'open' },
  { zh: '打开专辑', en: 'Open albums', serviceId: 'mono.albums-ui.page', method: 'show' },
  { zh: '打开外观页', en: 'Open appearance', serviceId: 'mono.appearance-ui.page', method: 'open' },
  { zh: '打开主题样式', en: 'Open theme styles', serviceId: 'mono.theme-ui', method: 'openTab' },
  { zh: '打开启动样式', en: 'Open startup styles', serviceId: 'mono.startup-style-ui', method: 'openTab' },
  { zh: '打开收藏夹', en: 'Open favorites', serviceId: 'mono.favorites.page', method: 'open' },
  { zh: '打开指定歌单', en: 'Open playlist', serviceId: 'mono.playlists.page', method: 'open' },
  { zh: '打开本地文件夹', en: 'Open local music folder', serviceId: 'mono.local-folders.page', method: 'open' },
];

export function keyLauncherPresentation(serviceId: string, method: string) {
  return choices.find(choice => choice.serviceId === serviceId && choice.method === method);
}
