# Mono 音频转码服务

服务 ID：`mono.audio-transcode-host-service`；版本：`1.0.0`。

## 插件调用

在 `package.json` 的对应 `mono.client.inject` 或 `mono.host.requires` 声明该服务 ID，并授权 `services.call`、`library.read`、`source.media.read` 和 `files.read`。使用现有 Remote 调用，不新增进程执行权限，不允许传任意本地文件路径或未授权 URL。

```ts
const audio = await ctx.remote.$mount({ namespace: 'mono.audio-transcode-host-service', methods: ['transcode'] })
const resource = await audio.transcode({
  trackId: 123,
  options: { seek: 60, speed: 1.5, normalize: true }
})
// resource.id, resource.url, resource.mimeType, resource.size
```

`trackId` 是 Mono 本地曲库的 ID；`seek` 为曲内秒数（0–86400）；`speed` 为 0.5–2.0 倍；`normalize` 控制响度标准化。返回值是经过权限检查的临时 MP3 资源，支持 HTTP HEAD 和 Range。资源不再使用时，调用现有 `mono.file-storage-host-service.closeResource({ id })` 并关闭挂载；资源也会在调用者撤销或超时后清理。服务不修改源曲目。较长文件调用应按现有 Remote 超时机制设置适合的请求超时。

## 小爱复用（公开 Service）

小爱在 `mono.host.requires` 声明该服务，JavaScript 后端直接调用公开的 `prepareStream`：

```js
const plan = await hostRequest('services.call', {
  serviceId: 'mono.audio-transcode-host-service',
  method: 'prepareStream',
  params: {
  source: { trackId: 123 }, // 或 { url: 已授权的 HTTP 音频地址 }
  options: { seek: 60, speed: 1.5, normalize: true }
  }
})
// { key, preflight }
```

该接口适用于已授权 `runtime.host-js.execute` 和 `source.media.read`、并在模块声明 `http: true` 的独立 Host JS 运行时；仍需通用的 `services.call`、`library.read`、`files.read` 数据权限。流计划绑定调用插件、实例、修订及模块；HTTP Worker 只接受服务签发的随机 key，经 Rust 私有桥验证授权、读取计划，在独立进程的同一个端口中完成编码，不传输 PCM 或 MP3 数据到 Mono 主进程。JS 不接收本地文件路径或自行提交转码参数。普通不转码的播放仍发送原格式；本地 Seek 预先准备 MP3、保留 Range，网络电台及在线音频采用实时编码。

## 处理链路

Rodio/Symphonia（源解码和定位） + `rusty_aac`（ADTS AAC / HE-AAC） → PCM → `wsola`（保音高倍速） → `ebur128`（目标 -16 LUFS、峰值限制） → `rump3`（192 kbps MP3）。不调用 FFmpeg.exe 或系统音频编码器。复用已授权流，音频数据不经过 QuickJS。

编解码库：`rump3` 0.1.0（MIT）、`wsola` 0.1.0（MIT）、`ebur128` 0.1.11（MIT）、`rusty_aac` 2.3.1（Apache-2.0）、`m3u8-rs` 6.0.0（MIT）、`mpeg2ts-reader` 0.18.2（MIT/Apache-2.0）。
