# 项目长期记忆（mono 播放器）

- 音源/歌词插件：接口契约见 docs/music-lyrics-plugin.md；实现参照 plugins/gdstudio-standard、huyao-kuwo、xiaoyu-qq。开发流程与坑已沉淀为 skill `mono-host-js-source-plugin`（~/.workbuddy/skills/）。
- 插件构建打包：`node plugins/<name>/build-host-js.mjs` → `plugin_pack.exe`（绝对路径、先删旧包）。plugin_pack 在 src-tauri/target/debug/examples/。
- mono host-js 运行时只注入 `httpGet(url, binary?, headersJson?)`——仅 GET，无 POST（src-tauri/src/js_engine/http.rs）；POST 接口需改 GET+query 形式。
- **大坑**：宿主对插件请求头做白名单——只允许 `Referer`、`User-Agent`（js_engine/http.rs `request_headers`），多传任何头（如 Cookie）都会让 httpGet 抛错，而 host_js.rs 把任意 JS 异常统一映射成前端 toast「Host JavaScript runtime is unavailable」，看起来像引擎挂了，其实只是某个调用抛错。排查顺序：先看自己插件最近改了什么请求参数/头。另：httpGet 不跟随重定向、10s 超时、响应上限 1MB。
- QQ 官方接口版插件 `plugins/qq-official/`（v1.0.0）：**只走 onemusic.js 脚本的三条 musicu.fcg 接口**——搜索 `music.search.SearchCgiService/DoSearchForQQMusicDesktop`、播放 `vkey.GetVkeyServer/CgiGetVkey`（filename 由 file.media_mid 拼：M500=128/M800=320/F000=flac/A000=ape）、歌词 `music.musichallSong.PlayLyricInfo/GetPlayLyricInfo`（实测 req.data.lyric/trans 为 base64 LRC）；全部 GET+`data=<json>`（宿主只有 httpGet），仅带 Referer/UA。旧 c.y.qq.com 接口已删：client_search_cp 已失效恒返空列表。本环境出口 IP 被 QQ 风控（musicu 搜索 req_1.code=0 但列表空、estimate_sum 伪造；vkey retcode 104009 invalidq），搜索只能用户真机验证。
- 小宇API（api.xiaoyu17.cn）两源：id=91 酷狗 kg.php（page/pagesize 分页、按序号 choose）、id=88 QQ yqq.php（无分页、lyric 按歌曲 id、quality 自动降级）；同 apikey，错误包络 {"code":403,"msg"} 数字码，成功按 code===200。xiaoyu-qq 已落地（v1.0.0），xiaoyu-kugou 待做。
- xiaoyu-qq search 字段已实测校准：id/songid/song/singer/album/cover/duration（标题是 `song` 不是 songname，坑）；歌曲 ID 取 `id`（mid，如 003Pz4dV4fcOjL）作 lyric 的 id 参数。待实测：choose/lyric 响应字段、choose 序号上限、actualQuality 回传。小宇 apikey 可能绑 IP（本环境 curl 用有效 key 也报「无效的apikey」）。
