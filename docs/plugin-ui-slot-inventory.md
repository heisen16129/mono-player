# UI slot inventory

These literal declarations are present in the host source. Registration does not establish that the contribution supports every operation of the original view.

| Slot | Kind | Declaration |
|---|---|---|
| `root` | single | `src/mono-web/src/plugins/ui-slots/registry.ts` |
| `artists.header-actions` | list | `src/mono-web/src/plugins/artist-panel/index.ts` |
| `artists.navigation` | single | `src/mono-web/src/plugins/artists/index.ts` |
| `cover.search` | single | `src/mono-web/src/plugins/cover-editor/index.ts` |
| `library.albums` | single | `src/mono-web/src/plugins/library-home/index.ts` |
| `library.content` | single | `src/mono-web/src/plugins/library-home/index.ts` |
| `library.folder-header` | single | `src/mono-web/src/plugins/library-panel/index.ts` |
| `library.header-actions` | list | `src/mono-web/src/plugins/library-panel/index.ts` |
| `library.navigation` | single | `src/mono-web/src/plugins/library-home/index.ts` |
| `lyrics.page` | single | `src/mono-web/src/plugins/ui-layout/index.ts` |
| `lyrics.renderer` | chain | `src/mono-web/src/plugins/lyrics-page/index.ts` |
| `lyrics.search` | single | `src/mono-web/src/plugins/lyrics-page/index.ts` |
| `main.page` | keyed | `src/mono-web/src/plugins/content/index.ts` |
| `mono.navigation-menu` | list | `src/mono-web/src/plugins/navigation-menu/index.ts` |
| `navigation.account` | single | `src/mono-web/src/plugins/navigation/index.ts` |
| `navigation.account-actions` | list | `src/mono-web/src/plugins/account-bar/index.ts` |
| `navigation.brand` | single | `src/mono-web/src/plugins/navigation/index.ts` |
| `navigation.favorites` | single | `src/mono-web/src/plugins/navigation/index.ts` |
| `navigation.menu` | single | `src/mono-web/src/plugins/navigation/index.ts` |
| `navigation.playlist-create` | single | `src/mono-web/src/plugins/navigation/index.ts` |
| `navigation.playlists` | single | `src/mono-web/src/plugins/navigation/index.ts` |
| `player.actions` | list | `src/mono-web/src/plugins/playback-bar/index.ts` |
| `player.bar` | single | `src/mono-web/src/plugins/ui-layout/index.ts` |
| `player.controls` | single | `src/mono-web/src/plugins/ui-slots/appHostSlots.ts` |
| `player.controls.extra` | list | `src/mono-web/src/plugins/playback-bar/index.ts` |
| `player.trailing-actions` | list | `src/mono-web/src/plugins/playback-bar/index.ts` |
| `settings.lyrics.cover-search` | single | `src/mono-web/src/plugins/settings-lyrics/index.ts` |
| `settings.page` | single | `src/mono-web/src/plugins/ui-layout/index.ts` |
| `settings.playback.behavior` | single | `src/mono-web/src/plugins/settings-playback/index.ts` |
| `settings.playback.effects` | single | `src/mono-web/src/plugins/settings-playback/index.ts` |
| `settings.tab` | keyed | `src/mono-web/src/plugins/ui-settings/index.ts` |
| `shell.content` | single | `src/mono-web/src/plugins/ui-layout/index.ts` |
| `shell.navigation` | single | `src/mono-web/src/plugins/ui-layout/index.ts` |
| `shell.overlay` | list | `src/mono-web/src/plugins/ui-layout/index.ts` |
| `shell.window-controls` | single | `src/mono-web/src/plugins/ui-layout/index.ts` |
| `track.menu.edit-actions` | list | `src/mono-web/src/plugins/track-context-menu/index.ts` |

Additional declarations are generated from the lyric background and font group lists in `src/mono-web/src/plugins/settings-lyrics/registerStyleTab.ts`, and from each registered preferences tab as `settings.<tab>.extensions`. The lyric style tabs are keyed.

Key selection is connected for main pages through a navigation entry, preferences and lyric styles through their tab registries, and audio effects through the package ID of the active processor. The active processor must already be registered by the audio host.

Desktop verification of individual contributions remains open. List slots can accept separate content alongside the existing interface. Single and chain slots still resolve one contribution by priority, and specialized slots retain their original input and operation requirements.
