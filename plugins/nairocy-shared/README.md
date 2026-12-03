# OneMusic → Mono 音源插件

四个独立安装包位于相邻的 `nairocy-kugou`、`nairocy-kuwo`、`nairocy-qishui`、`nairocy-qq` 目录。本目录是这些插件共用的构建与协议适配代码，不是需要安装的第五个插件。

## 构建与验证

在仓库根目录执行：

```powershell
npm ci --prefix plugins/nairocy-shared --ignore-scripts
npm run build --prefix plugins/nairocy-shared
npm test --prefix plugins/nairocy-shared
```

每个来源也有独立的 `build-host-js.mjs`。随后使用仓库已有打包工具，例如：

```powershell
node scripts/pack-plugin.mjs plugins/nairocy-kugou/dist/host-js plugins/nairocy-kugou/org.mono.nairocy-kugou-1.0.0.mono-plugin
```

打包工具不会覆盖已有安装包；重新打包时请先指定新的输出文件名。

## 结构与行为

- `upstream.js`：用户指定 URL 下载的原文件，保留原作者信息，不直接修改。
- `entry.mjs`：装配并导出 Mono 接口；`manifest.json` 声明音源、共用搜索的歌词和封面服务。
- `adapter.mjs`：Mono 歌曲、分页、音质及歌词转换；后续接口只接收完整 `track`，平台参数取 `track.sourceRaw`。
- `http.mjs`：原脚本使用的 HTTP 调用接入现有 `httpRequest`，使用 Mono 的授权、日志及网络超时。
- `transform.mjs`：从构建副本移除脚本内部的超时包装和重试等待，不创建计时器或空计时器替身。
- `decode.mjs`：在禁用网络的构建环境中提前解析常量字符串。保留解码后的字符串表，使运行时剩余的动态查表仍然正确。
- `build.mjs`：将依赖一起打成 Host JS 单文件；酷狗 KRC 的原始 DEFLATE 解压实现替换为等价的纯 JS `fflate.inflateSync`，避免混淆解压代码触发执行超时。

运行时不需要 Node、axios、浏览器对象或计时器。设置页和播放栏复用清单中的同一份音质选项。原脚本可能跨平台匹配或降级返回资源；可从返回地址确认的 128/320 kbps 分别显示标准/高音质，无法确认实际档位时显示“自动音质”，不冒称请求的无损或最高音质。

保留原脚本的来源请求、鉴权算法和跨源兜底行为；不另外添加接口，也不修改 Mono 源码。歌词能力输出原脚本返回的 LRC；酷狗 KRC 仍由原脚本转换为 LRC。

2026-11-30 已用 Mono 当前 Rust `ScriptWorker` 和公开接口实际验证四个来源的搜索、播放地址解析、歌词与封面返回；这不等于已完成桌面音频播放和每首歌曲、每个音质档位的实测。QQ 的公开搜索曾有一次返回空结果，重试正常。

原脚本权利仍属于原作者；本转换不改变其授权。各插件 README 记录来源 URL 和文件 SHA-256。安装包同时包含打包依赖的许可证。
