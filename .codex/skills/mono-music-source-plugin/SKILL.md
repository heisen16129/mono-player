---
name: mono-music-source-plugin
description: 根据 Mono 当前契约接入或修改 Host JS 音源、歌词与封面来源插件，处理平台原始数据、音质配置、HTTP 请求及插件包构建。适用于新增音源 API、迁移来源或修复来源接口，不用于歌词渲染器和播放器布局。
---

# Mono 音源与歌词来源插件

将已核实的第三方 API 接入 Mono；以当前仓库文档和契约为准，不创造宿主协议，不保留已移除字段的兼容分支。

## 开始前核对

先读仓库根目录的 [音源与歌词插件开发文档](../../../docs/music-lyrics-plugin.md)，再核对：

- `packages/plugin-contracts/schemas/music-provider.json`
- `packages/plugin-contracts/schemas/lyrics-provider.json`
- `packages/plugin-contracts/schemas/cover-provider.json`
- `packages/plugin-contracts/src/config.ts`

上述路径均相对仓库根目录。核实 API 的方法、参数、分页、鉴权、平台 ID、音质和歌词格式；未知项说明证据缺口，不猜接口。修改现有插件时先检查其入口、模型和构建脚本。音源参考 `plugins/huyao-kuwo`、`plugins/gdstudio-standard`、`plugins/netease-music`；纯歌词来源参考 `plugins/aq-lyrics`。

## 插件结构与清单

业务代码归入 `plugins/<source-id>/`。入口只导出能力并装配实现；请求、平台对象转换、歌词处理按已有结构拆分。沿用现有构建方式，输出 `dist/host-js/entry.mjs`、清单和 `.mono-plugin`。

清单使用 API v2，模块 runtime 为 `host-js`，入口指向打包文件，声明 `runtime.host-js.execute`；需要读取配置时声明 `config.read`。只提供真实实现的服务：音乐服务版本 `3.0.0`，歌词及封面服务版本 `1.0.0`。通过 `sourceContracts` 声明 `music`、`lyrics`、`lyrics-companion` 或 `covers`，具体结构以相近插件为准。

`lyrics-companion` 是音源共用搜索的歌词能力；纯歌词来源使用 `lyrics`。不要为歌词另造重复的搜索方法。不要将歌词渲染器误当成歌词来源。

## 当前入口参数与返回值

| JS 导出 | 业务参数 | 直接返回 |
| --- | --- | --- |
| `search` | `{ keyword, limit, cursor? }` | `{ tracks, nextCursor }` |
| `qualities` | `{ track }` | `{ options, defaultQuality }` |
| `resolveMusic` | `{ track, qualityId }` | `{ url, quality, title?, artists?, album?, duration?, artwork? }` |
| `resolveLyrics` | `{ track }` | `{ lyrics, defaultFormat }` 或 `null` |
| `resolveCover` | `{ track }` | `{ url }` 或 `null` |

有配置的插件可能额外收到宿主注入的 `hostConfig`。插件直接返回业务对象；`{ code, message, data }` 和日志的请求 ID、耗时由宿主生成。

### 搜索歌曲对象

```js
{
  id: "平台或插件定义的字符串标识",
  title: "歌曲标题",
  artists: ["歌手"],
  album: "专辑",
  duration: null, // 秒；未知用 null
  artwork: "https://example.com/cover.jpg", // 可选
  sourceRaw: platformSong // 可选，平台原生歌曲对象
}
```

- `id`、`title`、`artists`、`album`、`duration` 是搜索必填字段。
- 用 `sourceRaw` 保留平台原始歌曲对象和后续 API 所需字段，不再返回 `detail`。
- 后续操作只传完整 `track`，不重复传外层 `trackId`、`sourceRaw`；音质选择单独传 `qualityId`。
- 原生 ID 从 `track.sourceRaw` 按平台真实字段读取。不要为了请求歌词而编码再解码 `track.id`。阿Q歌词明确使用 `track.sourceRaw.id`，缺失时报参数错误，不回退解码。
- `track.id` 是插件字符串标识，类型或内容可能不同于平台原始 ID；修改已有 ID 规则需结合用户任务确定，不能顺手改变队列身份。
- 不返回前端内部的 `artist`、`providerId`、`providerName`、`isEnd`。宿主转换时补充这些字段；前端的 `sourceRaw` 包装还可能包含完整原始 track 和来源标识，不与插件入口的 `track.sourceRaw` 混淆。
- 无匹配返回空 `tracks`；分页结束返回 `nextCursor: null`。保留平台给出的有效标题、歌手、专辑、封面和时长。

### 音质名称和可用状态

所有音源的设置页和播放栏必须显示相同的音质名称及可用状态，宿主不按音源 ID 硬编码：

- 配置统一使用 `options: [{ id, name, available }]`，与音质接口选项结构相同。保存 `id`，显示 `name`，`available: false` 时禁用。移除旧配置的 `enum`、`optionLabels`、`disabledOptions`，不增加兼容分支；API JSON Schema 的标准 `enum` 不在此迁移范围。
- 配置 `options` 与 `qualities.options`、`resolveMusic.quality.options` 的 ID、名称、可用状态一致。维护一份定义：当前音源直接从 manifest.json 的默认音质配置读取，运行时接口复用，不复制平行数组。解析时拒绝不可用档位。
- `default` 和 `defaultQuality` 指向可用档位。设置值仍保存 ID，不保存显示名称。
- `quality.actualQuality` 必须是实际返回资源的可用档位，不以请求音质冒充实际音质。
- GD 的 `740`（无损音质）、`999`（最高音质）目前禁用；其他音源按实际能力声明，不照搬 GD 限制。

完整配置示例见开发文档“设置页与播放栏统一音质名称”。修改时同步配置清单、音质查询及播放返回。

### 歌词与封面

歌词返回 `{ lyrics: [{ format, content }], defaultFormat }`；内容为原始歌词文本，格式名唯一，默认格式匹配实际选项。成功无歌词返回 `null`，请求或解析失败抛出明确 Error，不伪装成无歌词。

不要自行添加歌词字符数或总大小限制。保留契约要求的非空、格式和控制字符校验。宿主当前 HTTP 层仍有通用响应上限，不能把它描述为已无限制，也不能未经任务要求修改通用网络策略。

封面和音频 API 返回 URL 时直接保留 URL，不改成 Base64。封面能力返回 `{ url }` 或 `null`。

## HTTP 与错误日志

Host JS 使用 `globalThis.httpRequest(url, optionsJson)`，不直接依赖 Node 的 fetch、Buffer、process 或原生模块。需要已有兼容工具时按插件构建脚本显式打包，不假定运行时提供 Node。

```js
const response = JSON.parse(await globalThis.httpRequest(url,
  JSON.stringify({ method: 'GET' })));
if (response.status < 200 || response.status >= 300) {
  throw new Error(`平台接口 HTTP ${response.status}`);
}
const payload = JSON.parse(response.body);
// 根据平台真实协议校验业务码，再转换返回字段。
```

保留传输错误、HTTP 状态及平台业务码/说明，不 catch 后统一改成 `SERVICE_UNAVAILABLE`。不要把 API 密钥写入源码。JS 引擎 `http.rs` 统一记录 `[host-js-http]` 请求、状态、耗时和错误；普通查询参数显示，敏感参数隐藏。插件调用由 `[plugin-remote]` 记录，业务实现不需要重复搭建日志层。

## 验证与交付

- 使用模拟 API 响应验证搜索字段、`sourceRaw` 原样保留、歌词使用正确原生 ID、分页、音质名称和禁用状态、失败原因保留及合法空结果。
- 对照实际 schema 校验返回值，不仅检查 JavaScript 语法。不要引入与当前契约冲突的限制。
- 运行目标插件的现有构建脚本，验证 `dist/host-js` 清单及入口，再生成安装包。打包工具不覆盖已有文件时，先生成临时包，成功后替换目标包。
- 修改宿主类型/契约时做相应 Rust 检查和前端构建；仅修改插件时按影响范围验证，不运行无关迁移。
- 更新接口或配置规则时同步 `docs/music-lyrics-plugin.md`。报告实际生成的安装包路径、验证结果和是否需要重启宿主/重新安装；未做桌面播放验证时明确说明。
