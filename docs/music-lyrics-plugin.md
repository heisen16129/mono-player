# 音源与歌词插件开发文档

## 1. 接口设计

同一个来源只注册一次 `search`。发现页和歌词弹窗按能力筛选来源，选到同一个来源时，调用同一个搜索方法。音源可声明音乐、歌词和封面能力。阿 Q 这样的纯歌词来源提供 `search` 和 `resolveLyrics`。

选中结果后，调用方把 `tracks` 数组里的整条 `track` 原样传回来源插件。宿主校验来源身份，并在切歌、切换音质和恢复队列时复用该条记录。

| 方法 | 入参 | 成功返回 |
| --- | --- | --- |
| `search` | `{ keyword, limit, cursor? }` | `{ tracks, nextCursor }` |
| `qualities` | `{ track }` | `{ options, defaultQuality }` |
| `resolveMusic` | `{ track, qualityId }` | 播放资源对象 |
| `resolveLyrics` | `{ track }` | 歌词对象或 `null` |
| `resolveCover` | `{ track }` | `{ url }` 或 `null` |

当前狐妖酷我、GD 音乐台、网易云音乐和阿Q歌词使用宿主 JS 入口。前三者提供音源能力；阿Q歌词提供歌词搜索与获取能力。本文描述插件入口接收和返回的业务对象，不是前端页面对象，也不是日志外层的响应包装。

后续歌曲操作只传 `track`，音质选择另传 `qualityId`。不再同时传外层 `trackId`、`sourceRaw`，不接受旧 `detail` 字段。配置插件可能额外收到宿主注入的 `hostConfig`，它不是歌曲数据。

## 2. 搜索歌曲和歌词候选

`search` 返回歌曲候选。播放、歌词和封面操作复用同一条候选。

| 入参 | 类型 | 传递方式 |
| --- | --- | --- |
| `keyword` | string | 必填，搜索词，长度 1–256 |
| `limit` | integer | 必填，本次请求的条数，范围 1–100 |
| `cursor` | string 或 null | 可省略。首次请求传 null，翻页传上一页的 `nextCursor`，沿用同一个来源、搜索词和每页条数 |

请求对象

```json
{ "keyword": "EXCUSE ME AOA", "limit": 20, "cursor": null }
```

返回对象

```json
{
  "tracks": [
    {
      "id": "source-track-25532445",
      "title": "EXCUSE ME",
      "artists": ["AOA"],
      "album": "ANGEL’S KNOCK",
      "duration": null,
      "artwork": "https://example.com/cover.jpg",
      "sourceRaw": { "rid": "25532445", "name": "EXCUSE ME" }
    }
  ],
  "nextCursor": null
}
```

- `id`、`title`、`artists`、`album`、`duration` 必填。`id` 是来源内部的歌曲标识，长度 1–256。调用方保留原字符串。
- `duration` 以秒为单位，未知时填 null。`artwork` 是可选的封面 URL。
- `sourceRaw` 是可选的平台原生歌曲对象，结构由插件决定，宿主保留在 `track.sourceRaw` 中并随完整 `track` 传回。平台原生对象内的字段保持原名。
- `track.id` 是插件对外提供的字符串标识，不要求与 `track.sourceRaw.id` 相同。例如阿Q歌词当前的 `track.id` 是编码标识，而平台原始 ID 位于 `track.sourceRaw.id`。直接读取后者，不解码 `track.id`。
- 插件返回的歌手字段为 `artists`，不返回前端使用的 `artist`、`providerId`、`providerName` 或 `isEnd`；这些由宿主转换补充。
- `tracks` 无匹配时为 []。`nextCursor` 为 null 时结束翻页。

## 3. 查询音质

`qualities` 接收搜索结果中的整条 `track`。

```json
{
  "track": {
    "id": "source-track-25532445",
    "title": "EXCUSE ME",
    "artists": [
      "AOA"
    ],
    "album": "ANGEL’S KNOCK",
    "duration": null,
    "artwork": "https://example.com/cover.jpg",
    "sourceRaw": {
      "rid": "25532445",
      "name": "EXCUSE ME"
    }
  }
}
```

返回对象

```json
{
  "options": [
    { "id": "SQ", "name": "超高品质 320 kbps", "available": true },
    { "id": "lossless", "name": "无损", "available": true }
  ],
  "defaultQuality": "lossless"
}
```

`options` 的排列和档位 ID 由插件定义。每项的 `id`、`name`、`available` 必填。`defaultQuality` 可为 null，填写时必须对应一个可用选项。Rust 播放服务用它选择默认档位，并按播放设置使用音质顺序处理回退。当前播放栏直接读取播放对象的 `quality.options`，前端当前没有播放前查询音质的页面。

### 设置页与播放栏统一音质名称

所有音源插件的配置与音质接口统一使用 `options: [{ id, name, available }]`。设置保存 `id`，界面显示 `name`，`available: false` 时不可选择。默认值必须对应可用选项。

GD 音乐台配置示例：

```json
{
  "configSchema": {
    "fields": {
      "defaultQuality": {
        "type": "string",
        "title": "默认音质",
        "default": "320",
        "maxLength": 3,
        "options": [
          {
            "id": "128",
            "name": "标准音质",
            "available": true
          },
          {
            "id": "192",
            "name": "较高音质",
            "available": true
          },
          {
            "id": "320",
            "name": "高音质",
            "available": true
          },
          {
            "id": "740",
            "name": "无损音质",
            "available": false
          },
          {
            "id": "999",
            "name": "最高音质",
            "available": false
          }
        ]
      }
    }
  }
}
```

- 配置字段的 `options`、`qualities` 返回的 `options`、播放返回的 `quality.options` 使用相同的 ID、名称和可用状态。
- 每个插件维护一份音质定义。当前音源插件直接从 `manifest.json` 的 `configSchema.fields.defaultQuality.options` 读取，运行时接口复用该数组，不再维护平行映射。
- 不再使用配置字段 `enum`、`optionLabels`、`disabledOptions`，宿主不保留旧配置结构兼容。此处指插件配置控件，不改变 API JSON Schema 中用于协议校验的标准 `enum` 关键字。
- `default` 和 `defaultQuality` 必须指向可用档位；解析播放地址也应拒绝不可用档位。不可只在界面禁用。
- GD 的 `740`、`999` 显示为“无损音质”“最高音质”，在设置页和播放栏均禁用；其他音源按自身能力声明。
- 修改清单后重新打包插件。宿主通用控件按选项渲染，不按音源 ID 硬编码。

## 4. 获取播放资源

`resolveMusic` 的 `track` 和 `qualityId` 必填。`qualityId` 取选定音质的 `options[].id`，包括大小写。直接播放时由 Rust 选择档位，切换音质时使用用户新选的档位。

```json
{
  "track": {
    "id": "source-track-25532445",
    "title": "EXCUSE ME",
    "artists": [
      "AOA"
    ],
    "album": "ANGEL’S KNOCK",
    "duration": null,
    "artwork": "https://example.com/cover.jpg",
    "sourceRaw": {
      "rid": "25532445",
      "name": "EXCUSE ME"
    }
  },
  "qualityId": "lossless"
}
```

返回对象

```json
{
  "url": "https://example.com/audio.flac",
  "quality": {
    "actualQuality": "lossless",
    "options": [
      { "id": "SQ", "name": "超高品质 320 kbps", "available": true },
      { "id": "lossless", "name": "无损", "available": true }
    ]
  },
  "title": "EXCUSE ME",
  "artists": ["AOA"],
  "album": "ANGEL’S KNOCK",
  "duration": 224,
  "artwork": "https://example.com/cover-original.jpg"
}
```

`url` 与 `quality` 必填。`quality.actualQuality` 对应实际返回的播放资源，必须出现在 `quality.options` 的可用项中。歌曲信息、秒数和封面 URL 可选。播放栏用 `actualQuality` 显示当前档位，用 `options` 生成菜单。

## 5. 获取歌词

`resolveLyrics` 接收整条 `track`。自动取词在 `advanced` 确认当前在线歌曲后触发，传这首歌对应的搜索结果；手动关联时传歌词弹窗选中的结果。

```json
{
  "track": {
    "id": "source-track-25532445",
    "title": "EXCUSE ME",
    "artists": [
      "AOA"
    ],
    "album": "ANGEL’S KNOCK",
    "duration": null,
    "artwork": "https://example.com/cover.jpg",
    "sourceRaw": {
      "rid": "25532445",
      "name": "EXCUSE ME"
    }
  }
}
```

返回对象

```json
{
  "defaultFormat": "lrc",
  "lyrics": [
    { "format": "lrc", "content": "[00:12.00]示例歌词" }
  ]
}
```

- 有歌词时，两字段必填。`lyrics` 包含 1–8 种格式，每项都提供格式名和原文，格式名在同一结果内唯一。`defaultFormat` 可为 null，填写时必须与其中一种格式匹配。
- 查询成功但没有歌词时直接返回 null。Mono 业务响应为 `{ "code": 1, "message": "操作成功", "data": null }`，页面显示「暂无歌词」。
- 歌词 `content` 没有字符数上限，歌词对象没有单独的总大小上限；仍校验格式名唯一、内容非空及有效控制字符。JS 引擎 HTTP 接口目前仍有通用 1 MiB 响应上限，这不属于歌词契约。
- 插件通过抛出异常表示失败，不把失败包装成成功数据或返回 `null`。宿主保留插件错误信息，统一响应参见 [统一响应](api-response.md)。

## 6. 获取封面

调用 `resolveCover({ track })` 时，`track` 同样取自搜索结果。成功返回 `{ "url": "https://example.com/cover-original.jpg" }`，查无封面时返回 `null`。

## 7. 参数如何从搜索传到后续调用

1. 来源插件返回 `tracks`。宿主记录每条结果的来源身份，并保留插件返回的完整对象。
2. 用户选中一条后，宿主根据来源身份路由，把这条对象作为 `track` 传回来源插件。插件需要的歌曲 ID、标题、封面和私有数据都从 `track` 内读取。
3. 播放队列保存来源身份和这条 `track`。切换音质时沿用同一个 `track`，只更新 `qualityId`。
4. 插件直接返回业务数据。宿主在调用边界封装一层 `{ code, message, data }`。成功查不到歌词时，`data` 为 `null`。

## 8. 阿Q歌词实际请求示例

搜索入口：

```js
export const search = methods.search;
// 接收 { keyword, limit, cursor }，返回 { tracks, nextCursor }
```

获取歌词入口：

```js
export const resolveLyrics = ({ track }) =>
  methods.resolve({ sourceRaw: track.sourceRaw });
```

插件从 `track.sourceRaw.id` 取平台 ID，例如 `405385`，发起：

```http
GET https://api.vkeys.cn/v2/music/tencent/lyric?id=405385
```

这是平台 HTTP 接口参数，不是 Mono 调用插件的外层参数。平台响应中的 `data.lrc`、`data.trans`、`data.yrc` 被转换为前文的 `{ lyrics, defaultFormat }`。优先选择 `yrc`，其次 `lrc`，最后 `trans`。缺少 `sourceRaw.id` 报参数错误，不回退解码 `track.id`。

## 9. 调用日志与返回包装

插件入口直接返回业务对象。`[plugin-remote]` 日志记录宿主调用插件，响应外层形如：

```json
{
  "event": "response",
  "requestId": "...",
  "elapsedMs": 120,
  "result": {
    "code": 1,
    "message": "操作成功",
    "data": { "tracks": [], "nextCursor": null }
  }
}
```

`requestId`、`elapsedMs`、`result.code`、`result.message` 由宿主生成，不由插件返回。`data` 才是插件返回对象。

JS 引擎在 `http.rs` 统一输出 `[host-js-http]` 请求、响应和失败日志，通过请求 ID 关联；记录方法、URL、HTTP 状态及耗时。普通 URL 查询参数会显示，密钥和令牌等参数值隐藏；不打印请求正文或响应正文。
