# Mono 接入 Navidrome 的 OpenSubsonic 客户端设计

## 目标与首版范围

用户在 Mono 添加一个 Navidrome 连接，验证访问权限，在「发现」中搜索服务器歌曲，加入现有队列，并使用 Mono 的音频输出、媒体键和歌词界面。首版以桌面端原格式流播放为验收目标，支持搜索分页、封面、服务端支持时的结构化歌词，以及使用曲目 ID 恢复队列。专辑和艺人浏览、服务端歌单与收藏、播放上报和按需转码按后续阶段实施。

```text
Mono 桌面或 Web 界面
  → Mono Remote Gateway → 音源目录、连接配置、搜索
  → mono-host 播放队列 → 音源 resolve → 本机短期媒体地址
  → Mono 音频 worker → 本机媒体入口 → Navidrome HTTPS /rest/stream
```

这套接入沿用当前播放模型。Mono 的 Web 界面控制它连接的 `mono-host`，音频由该宿主的设备输出。Navidrome 保存服务器曲库，Mono 保存自己的队列和播放位置。

## 改动清单

| 位置 | 当前入口 | 拟新增或调整 |
| --- | --- | --- |
| Navidrome 插件 | [GD 音乐台清单](../plugins/gdstudio-standard/source/package.json) | 新建 `plugins/navidrome/`，依照现有清单注册 Host JS 音源。声明 `music` 源，按扩展提供 `covers` 和 `lyrics-companion`。Host JS 负责协议请求和结果映射，Client 模块按需提供连接设置或远程曲库页面。 |
| 音源契约 | [音乐 provider JSON Schema](../src/mono-host/contracts/schemas/music-provider.json)、[宿主解析入口](../src/mono-host/src/plugin_host/sources_remote/music.rs) | 首版沿用 `search`、`qualities`、`resolve` 和既有 URL 返回形状。接收可供 worker 读取的本机媒体地址。以宿主 JSON Schema 和实际分派参数为准，同时核对 TS 类型与 `track` 包装及 `sourceRaw` 的一致性。 |
| 连接配置 | [插件配置类型](../src/mono-web/contracts/src/config.ts)、[配置校验](../src/mono-host/src/config_schema.rs) | 增加服务器地址、显示名和测试连接。连接标识独立于地址和密钥。凭据由 Host 管理，优先接入平台凭据库或仓库已有的等价能力。先核实配置 `secret` 的读回和存储语义，再决定是否复用。 |
| 媒体传输 | [Host JS 独立 HTTP](host-js-http-plugin-development.md)、[本机资源服务](../src/mono-host/src/plugin_host/storage_files/http_resource.rs) | 优先验证现有独立 HTTP 插件能力能否提供带授权的流式回环端点。若不能覆盖 Range、取消或 worker 消费，则在 Host 媒体层加受限入口，仍返回同一种播放地址。 |
| 播放恢复 | [音源播放解析](../src/mono-host/src/plugin_host/playback_remote/player/provider.rs)、[会话快照](../src/mono-host/src/plugin_host/playback_remote/player/session.rs) | 审查解析 URL 写入 `QueueTrack.path` 后的快照、事件和恢复路径。持久化连接标识、远程歌曲 ID 及来源元数据，播放和重启恢复时重新解析。现有队列持久化若已清理临时地址，沿用该逻辑。 |
| 搜索和浏览 | [发现页结果适配](../src/mono-web/src/plugins/discover-ui/composables/usePluginSearchTableTracks.ts) | 首版让 Navidrome 出现在现有来源列表和搜索结果中。后续新增远程曲库页，通过插件导航和服务注册接入专辑、艺人、歌单。 |

桌面入口、CLI 协议、播放输出设备、音效和本地扫描继续使用现有实现。CLI 能否直接搜索该来源取决于当前在线来源枚举和授权，作为兼容性验证项处理。

## 协议与数据映射

客户端保存 Navidrome 的服务根地址，保留反向代理子路径，再拼接 `/rest/<endpoint>`。统一处理 HTTP 状态、网络错误和 JSON 内的 `subsonic-response.status/error`。连接时先 `ping`，再请求 `getOpenSubsonicExtensions` 并记录扩展。首版以 Navidrome 支持的 API Key 登录为目标，实例能力以探测结果为准。登录失败和扩展缺失应分别显示。 [Navidrome API 与认证](https://navidrome.org/docs/developers/subsonic-api/) · [OpenSubsonic 扩展发现](https://opensubsonic.github.io/docs/endpoints/getopensubsonicextensions/)

| 功能 | Navidrome 接口 | Mono 接入方式 |
| --- | --- | --- |
| 搜索 | `search3` | 用 `query`、`songCount`、`songOffset` 取歌曲页。将分页偏移封装在现有 `cursor` 里，并绑定当前连接和搜索词。 |
| 播放 | `stream` | 传远程歌曲 `id`，首版显式请求原格式 `format=raw`。音质菜单提供「原始」，实际编码和码率只使用服务器可验证的信息。 |
| 封面 | `getCoverArt` | 保存封面 ID，使用 Mono 的资源出口或受限媒体入口获取。无封面时沿用默认封面。 |
| 歌词 | `getLyricsBySongId` | 探测 `songLyrics`。将同步歌词映射为 Mono 支持的歌词格式，时间单位按协议转换。无同步时间的歌词按纯文本展示。 |
| 专辑与艺人 | `getAlbumList2`、`getAlbum`、`getArtists`、`getArtist` | 后续由远程曲库页调用，生成和搜索结果一致的可播放曲目对象。 |
| 歌单、收藏和历史 | `getPlaylists`、`getPlaylist`、`getStarred2`、`scrobble` | 后续先做读取，再按用户选择写回。只在达到产品定义的播放时点时上报，预取和切歌重试不得重复记账。 |

接口来源：[搜索](https://opensubsonic.github.io/docs/endpoints/search3/) · [音频流](https://opensubsonic.github.io/docs/endpoints/stream/) · [Navidrome 支持的端点与扩展](https://navidrome.org/docs/developers/subsonic-api/)

曲目映射沿用 `sourceProviderId`、`sourceId`、`sourceRaw`。`sourceId` 保留 Navidrome 返回的字符串 ID，`sourceRaw` 保存稳定连接标识和必要的远程对象 ID，例如封面 ID。若后续支持多服务器，曲目唯一键必须覆盖「连接 + 远程歌曲 ID」，或为每条连接注册独立来源。首版可限制为一个连接，但更换服务器地址时要显式判定是编辑同一连接还是替换连接，避免旧队列误播另一台服务器上的同名 ID。

## 播放、快进与凭据

直接把含 API Key 的 Navidrome URL 放进当前 `resolve.url` 虽然容易接通，但该 URL 会随现有播放流程进入队列项的 `path`。设计采用本机短期媒体地址，Navidrome 凭据仅由代理在上游请求时附加。代理仅接受已配置连接和受支持的媒体操作，按流转发音频、状态和必要响应头。地址到期、插件停用或连接删除时撤销对应授权。连接测试、错误、日志、前端事件、封面地址及持久化记录都应检查凭据暴露。上游重定向需要明确限制，不能把凭据带到另一来源。 [Mono 当前 URL 写入点](../src/mono-host/src/plugin_host/playback_remote/player/provider.rs) · [Navidrome 认证文档](https://navidrome.org/docs/developers/subsonic-api/#authentication)

- **原格式流。** 转发 worker 的 `Range`，保留上游 `206`、`Content-Range`、`Content-Length`、`Accept-Ranges` 和 `Content-Type`。验证 Mono 实际网络解码器在未缓冲位置发生的快进行为。收到 `200` 时按顺序读取处理，不能伪造分段响应。
- **按需转码。** 后续依据实际响应处理快进。有字节范围时继续用 Range。对顺序转码流，服务端具备 `transcodeOffset` 时可用秒数重新发起 `stream`，或在协商过 `transcoding` 扩展时使用 `getTranscodeStream` 的 `offset`。这需要播放层以目标时间重新解析并重新打开流，还要保证 UI 与歌词进度使用整首曲目的时间轴。
- **恢复与取消。** 重启后凭身份重新解析。换歌、结束播放和关闭宿主时取消上游读取。超时允许受限重试，凭据被撤销时提示重新授权。读取前判断响应是音频还是协议错误，避免把 JSON 错误交给解码器。

协议参考：[Navidrome 取流、快进与转码协商](https://navidrome.org/docs/developers/subsonic-api/#streaming)

## 实施顺序与验收

| 阶段 | 交付 | 验收 |
| --- | --- | --- |
| 1. 验证媒体路径 | 真实 Navidrome 实例和自制测试音频，确定凭据存放和代理边界 | API Key 错误时能定位原因。验证带子路径的实例。原格式能边收边播，快进到尚未缓冲处。切歌后上游请求取消。检查数据库、响应及日志无凭据。 |
| 2. 接入现有音源 | 配置页、来源注册、搜索分页、解析和队列恢复 | 「发现」内能搜索并分页，能加入已有队列并自动下一首。重启后可重新解析，凭据轮换和服务器替换的行为明确。本地歌曲与其他音源的播放回归通过。 |
| 3. 补全曲库体验 | 封面、歌词、远程艺人和专辑浏览，按范围接入歌单与收藏 | 缺封面和缺歌词时能正常播放。专辑播放与搜索使用同一曲目身份。远程歌曲的歌单操作作用于用户明确选定的目标。 |
| 4. 验证转码 | 按客户端需求支持转码档位及可协商的时间跳转 | 分别覆盖原格式、即时转码、缓存转码、上游忽略 Range、无偏移扩展和连接中断。验证快进后的实际声音、进度和歌词一致。 |

阶段 1 决定需要多少宿主改动。若现有插件 HTTP 层和原生 worker 能完整支持受限媒体地址、流式转发和取消，搜索与播放可主要落在插件里。若需要网络解码器重开流或传递快进时间，再把对应能力加到宿主播放层。
