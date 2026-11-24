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

狐妖酷我、GD 音乐台和阿 Q 歌词的 2.2.0 宿主 JS 入口已接入这些方法。宿主保留已有服务身份用于授权及来源定位。这三个来源使用新版宿主 JS 安装包。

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
      "detail": { "rid": "25532445", "name": "EXCUSE ME" }
    }
  ],
  "nextCursor": null
}
```

- `id`、`title`、`artists`、`album`、`duration` 必填。`id` 是来源内部的歌曲标识，长度 1–256。调用方保留原字符串。
- `duration` 以秒为单位，未知时填 null。`artwork` 是可选的封面 URL。
- `detail` 是可选的来源数据，结构由插件决定。宿主在选中歌曲后把它传回原来源。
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
    "detail": {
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
    "detail": {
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

`resolveLyrics` 接收整条 `track`。自动取词时传当前在线歌曲对应的搜索结果，手动关联时传歌词弹窗选中的结果。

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
    "detail": {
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
- 请求超时、权限不足等失败使用对应错误码。参见 [统一响应](api-response.md)。

## 6. 获取封面

调用 `resolveCover({ track })` 时，`track` 同样取自搜索结果。成功返回 `{ "url": "https://example.com/cover-original.jpg" }`，查无封面时返回 `null`。

## 7. 参数如何从搜索传到后续调用

1. 来源插件返回 `tracks`。宿主记录每条结果的来源身份，并保留插件返回的完整对象。
2. 用户选中一条后，宿主根据来源身份路由，把这条对象作为 `track` 传回来源插件。插件需要的歌曲 ID、标题、封面和私有数据都从 `track` 内读取。
3. 播放队列保存来源身份和这条 `track`。切换音质时沿用同一个 `track`，只更新 `qualityId`。
4. 插件直接返回业务数据。宿主在调用边界封装一层 `{ code, message, data }`。成功查不到歌词时，`data` 为 `null`。
