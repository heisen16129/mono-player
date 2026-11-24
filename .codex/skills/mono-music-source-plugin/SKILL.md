---
name: mono-music-source-plugin
description: 将第三方音乐平台 API 封装为 Mono Host JS 音源插件，包含歌曲搜索、音质、播放地址、歌词、封面、配置、网络请求和安装包构建。用户要求接入/迁移音源 API 时使用。
---

# Mono 音源插件开发

将用户提供或已核实的第三方 API 接入 Mono 的 Host JS 插件。按仓库当前协议实现；不要增加宿主接口、修改 Mono 响应格式或凭空假定第三方 API 行为。

## 开始前

1. 阅读 `docs/music-lyrics-plugin.md`，并检查 `packages/plugin-contracts/schemas/music-provider.json`、`lyrics-provider.json`、`cover-provider.json`。
2. 检查 `plugins/gdstudio-standard`、`plugins/huyao-kuwo` 或 `plugins/netease-music` 中最接近的实现；优先复用其布局和构建方式，不要复制整套宿主逻辑。
3. 确认 API 的请求方法、URL、参数、分页、鉴权、响应字段、音质 ID、播放 URL 和歌词格式。证据不足时标出未知项，不编造字段或接口。
4. 确认用户给出的目标插件目录、插件名和已有包是否要替换。不要删除其他插件或旧目录，除非用户明确要求。

## 插件目录与清单

新插件放在 `plugins/<source-id>/`，典型文件：

- `manifest.json`：API v2、唯一 `org.mono.*` ID、`runtime.host-js.execute` 权限、模块入口与服务声明。
- `entry.mjs`：导出 Mono 需要的方法，并把第三方响应转换为 Mono schema。
- `build-host-js.mjs`：用 esbuild 将入口和本地模块打包至 `dist/host-js/entry.mjs`，复制清单。
- `build.ps1`：调用构建脚本和 `scripts/pack-plugin.mjs`，生成 `.mono-plugin` 安装包。
- 按需拆分 `api.mjs`、`model.mjs`、`lyrics.mjs`、`covers.mjs`，避免把所有业务堆进入口。

音源模块清单示例：

```json
{
  "schemaVersion": 1,
  "apiVersion": 2,
  "id": "org.mono.example-source",
  "name": "示例音源",
  "version": "1.0.0",
  "minHostVersion": "0.1.0",
  "dataVersion": 1,
  "permissions": ["runtime.host-js.execute", "config.read"],
  "modules": [{
    "id": "service",
    "runtime": "host-js",
    "entry": "entry.mjs",
    "required": true,
    "provides": [
      {"serviceId": "org.mono.example-source.music", "version": "3.0.0"},
      {"serviceId": "org.mono.example-source.lyrics", "version": "1.0.0"}
    ],
    "sourceContracts": {
      "org.mono.example-source.music": "music",
      "org.mono.example-source.lyrics": "lyrics"
    }
  }]
}
```

只声明插件确实实现的服务。没有单独歌词 API 时，不要虚构 `.lyrics` 服务；只支持音乐时可以只声明 `.music`。独立歌词插件可参考 `plugins/aq-lyrics/manifest.json`。需要 API Key 或默认音质时，在 `configSchema.fields` 声明配置，入口函数从 `hostConfig` 读取。

## 方法和对象

JS 导出名称是宿主到插件的调用入口：

| 能力 | 导出方法 | 入参 | 返回 |
| --- | --- | --- | --- |
| 歌曲搜索 | `search` | `{ keyword, limit, cursor? }` | `{ tracks, nextCursor }` |
| 音质列表 | `qualities` | `{ track, hostConfig? }` | `{ options, defaultQuality }` |
| 播放地址 | `resolveMusic` | `{ track, qualityId, hostConfig? }` | `{ url, quality, title?, artists?, album?, duration?, artwork? }` |
| 歌词 | `resolveLyrics` | `{ track, hostConfig? }` | `{ lyrics, defaultFormat }` 或 `null` |
| 封面 | `resolveCover` | `{ track, hostConfig? }` | `{ url }` 或 `null` |

搜索必须返回歌曲候选列表。每条 `track` 至少含 `id`、`title`、`artists`（字符串数组）、`album`、`duration`（秒或 null）；可含 `artwork` URL、`detail` 对象。`detail` 保存后续接口需要的来源 ID 或原始字段。

后续方法按 Mono 约定接收搜索结果中的整条 `track`。从 `track.id` 和 `track.detail` 取第三方 ID/数据。不要另造 `lyrics_search` 等重复搜索方法；歌词候选复用同一个 `search`。

音质选项为 `{ id, name, available }`；`defaultQuality` 必须对应可用选项。播放返回的 `quality.actualQuality` 必须对应 `quality.options` 中的实际档位。URL 直接返回 URL 字符串，不把正常 URL 改成 Base64。

歌词返回原始歌词文本，例如 `[{"format":"lrc","content":"[00:12.00]…"}]`。成功但无歌词返回 `null`，由 Mono 统一封装为成功响应并展示暂无歌词；不要自行包一层 `{code,message,data}`。错误通过抛出带明确信息的 Error 交给宿主统一响应。

完整约束以以上 schema 文件为准。特别注意实际 schema 中的 `maxItems`、字符串长度和 `additionalProperties`；不要另写与 schema 相冲突的限制。

## HTTP 与实现

Host JS 中使用宿主注入的 `httpRequest(url, optionsJson?)`，不要依赖 Node `fetch`、`Buffer`、`process` 或原生 Node 模块。接口支持 GET/HEAD/POST/PUT/PATCH/DELETE；请求体为 UTF-8 字符串，响应 JSON 为 `{status, headers, body}`。二进制模式返回 `{status, headers, bytes}`。

```js
async function requestJson(url, {method = 'GET', headers = {}, body} = {}) {
  const raw = await globalThis.httpRequest(url, JSON.stringify({method, headers, body}));
  const response = JSON.parse(raw);
  if (response.status < 200 || response.status >= 300) {
    throw new Error(`第三方接口 HTTP ${response.status}`);
  }
  return JSON.parse(response.body);
}
```

只传 API 所需请求头；不要引入未经用户提出的通用限制层或自制宿主通信协议。请求失败、HTTP 错误码和第三方业务错误码要转换成包含可读原因的 Error。不要把合法的空搜索结果/无歌词当作异常。

将第三方对象转换为 Mono 对象时，保留 API 原有的歌曲 ID 和必要 `detail`，duration 统一换算为秒。封面、播放资源若 API 返回 URL，就保留 URL。不要为了“清洗”响应而丢掉艺术家、专辑等有效字段。

## 构建和核对

1. 从仓库根目录运行插件自己的构建脚本：`powershell -ExecutionPolicy Bypass -File plugins/<source-id>/build.ps1`。
2. 检查 `dist/host-js/manifest.json` 的 runtime、服务 ID、版本和 sourceContracts。
3. 检查生成的 `.mono-plugin` 存在且清单/入口均已打包；不要只报告脚本启动成功。
4. 不把本地桌面交互验收说成已完成；用户要亲自验收时，只报告构建与静态核对结果。
5. 若改了接口契约，同步更新 `docs/music-lyrics-plugin.md`，并说明改变的方法、对象字段和打包产物。
