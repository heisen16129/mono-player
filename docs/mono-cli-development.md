# Mono CLI 开发设计

> 本文保留当前实现与既有命令/连接参考。独立宿主、轻量 CLI 和三端统一启动退出的后续迁移，以 [独立宿主与多端客户端开发方案](mono-host-architecture-development.md) 为准。阶段 A（独立 CLI 与主程序无界面入口）已完成；独立宿主剩余状态和桌面跨进程装配仍在开发。

Mono CLI 是 Mono 的轻量命令行客户端。用户可通过 `mono-cli start` 启动主程序的无界面宿主（`mono-player.exe --headless`），查歌、管理歌单和播放队列，并播放指定歌曲。退出终端后，宿主继续运行，用户可以从另一个终端接着操作。

平台配置沿用 [Web 与桌面端插件配置开发方案](platform-plugin-profiles-development.md) 的独立目录设计。

## Windows 开发构建

```powershell
npm run cli:build -- --debug
$mono = ".\src-tauri\target\debug\mono-cli.exe"
& $mono --help
& $mono start
& $mono songs list
& $mono playlists list
& $mono stop
```

独立无界面宿主以独占方式打开现有曲库。启动独立 CLI 前，先退出正在使用该曲库的桌面或 Web 宿主。桌面与独立 CLI 共用当前歌曲、播放进度、队列、播放模式和音量。从独立 CLI 切回桌面时，先运行 `mono-cli stop` 等后台退出，再打开桌面。`all` 装配在线音源服务，`offline` 只装配本地功能。

桌面或 Web 宿主运行时，终端可连接当前宿主，查询歌曲、专辑、歌单、收藏、曲库目录和最近播放，也可以用 `mono-cli playlists show ID` 查看歌单内容，用 `mono-cli play --playlist ID` 播放歌单。

## 1. 启动入口与插件职责

| 模块 | 职责 |
| --- | --- |
| `mono-cli.exe` | 解析命令、启动和停止后台宿主、连接宿主、输出结果。宿主尚未运行时也能执行 `mono-cli --help` 和 `mono-cli start` |
| 主程序无界面宿主 | 锁定本次运行方案，装配原生服务与插件，维护音频设备、播放状态及本地连接 |
| `mono.cli` | CLI 方案的必需插件。注册歌曲、歌单、队列等命令处理器，通过插件服务调用现有业务能力 |
| 播放、曲库、歌单、收藏服务 | 执行现有业务逻辑和数据读写。已有接口缺少操作时，在所属服务中补齐 |

建议先把 `mono.cli` 实现为 Rust 内置插件。Shell 参数解析、后台进程管理和传输留在启动层，命令处理按业务拆分，曲库查询和播放控制通过宿主服务调用。

## 2. 独立配置

```text
src/mono-web/src/plugin-host/boot/profiles/
  cli/
    all.json
    offline.json
```

- `all` 是 CLI 默认方案。`offline` 提供本地播放能力，在线音源和下载等功能随功能实现后按方案装配。
- 每份文件声明完整的 CLI 插件清单。构建索引自动登记新增 JSON，并校验必需插件、服务依赖和平台支持。`mono.cli` 在所有 CLI 方案中必需。
- CLI 单独保存下次启动选择。启动顺序为显式 `--profile`、已保存选择、默认 `all`。显式指定未知方案时报错，已保存方案被移除时回到 `all`。
- `mono-cli profile list` 列出 CLI 方案，`mono-cli profile current` 显示当前运行及下次启动方案，`mono-cli profile select offline` 保存下次选择。运行中的宿主固定当前方案，重启时应用新配置。

## 3. 后台生命周期与本地连接

1. `mono-cli start` 获取当前用户的启动锁，检查现有宿主。已就绪时直接返回其状态。
2. 宿主加载方案、打开曲库并初始化服务。必需服务就绪后开放命令入口，启动命令收到就绪响应才返回成功。失败时释放已申请的资源并报告失败阶段。
3. Windows 使用仅当前用户可访问的命名管道。每次连接使用版本化的请求与响应，携带请求 ID、命令名和参数。宿主只分派已注册命令，校验参数并为长任务设置超时或取消入口。
4. 后台进程独立于启动终端。`mono-cli start --foreground` 则把宿主留在当前终端，用于调试。
5. `mono-cli stop` 请求宿主正常退出。宿主保存约定的会话状态，关闭播放器与连接，然后释放进程锁。`mono-cli restart` 等待旧宿主退出后再启动。

通过宿主共用的曲库锁协调独立后台与其他宿主的启动和退出。播放队列和进度保存在共享播放会话中，音量保存在宿主的应用设置存储中。曲库、收藏和歌单继续使用现有数据。

## 4. 命令设计

### 宿主管理

| 命令 | 用途 |
| --- | --- |
| `mono-cli start [--profile offline]` | 启动后台宿主 |
| `mono-cli status` | 查看宿主、当前方案、播放与音频输出状态 |
| `mono-cli stop` / `mono-cli restart` | 正常关闭或重启宿主 |
| `mono-cli logs --follow` | 查看后台日志 |

### 查歌与播放

| 命令 | 用途 |
| --- | --- |
| `mono-cli songs list --limit 30` | 分页列出本地歌曲 |
| `mono-cli songs search "走过咖啡屋"` | 按关键词查歌 |
| `mono-cli songs show 42` | 查看歌曲详情 |
| `mono-cli play --song 42` | 点播指定歌曲，保留现有队列 |
| `mono-cli albums list` | 列出专辑及其 ID |
| `mono-cli play --album "专辑名" --from 3` | 按专辑 ID 或名称选专辑，从第 3 首开始播放 |
| `mono-cli play --playlist 7 --from 3` | 从歌单第 3 首开始播放 |
| `mono-cli play --file "D:\music\song.flac"` | 播放指定文件，保留现有队列 |
| `mono-cli now` | 查看当前歌曲、播放进度和状态 |
| `mono-cli pause` / `mono-cli resume` | 暂停或继续 |
| `mono-cli next` / `mono-cli prev` | 切歌 |
| `mono-cli seek 1:30` / `mono-cli volume 65` | 调整进度或音量 |
| `mono-cli repeat <one\|all>` / `mono-cli shuffle <on\|off>` | 设置播放模式 |

歌曲 ID、歌单 ID 由宿主返回。列表位置从 1 开始。`play --playlist` 和 `play --album` 重建队列并从指定位置开始播放。同名歌曲用 ID 区分。

### 播放队列

| 命令 | 用途 |
| --- | --- |
| `mono-cli queue list` | 列出队列和当前项 |
| `mono-cli queue add --song 42` | 追加歌曲 |
| `mono-cli queue add --playlist 7 --next` | 把歌单插在当前项之后 |
| `mono-cli queue play 3` | 播放队列第 3 项 |
| `mono-cli queue move 5 2` | 把第 5 项移到第 2 项 |
| `mono-cli queue remove 3` | 移除队列第 3 项 |
| `mono-cli queue clear` | 清空待播项，当前歌曲继续播放 |

### 歌单、收藏和曲库

| 命令 | 用途 |
| --- | --- |
| `mono-cli playlists list` / `mono-cli playlists show 7` | 列出歌单或查看歌曲 |
| `mono-cli playlists create "通勤"` | 新建歌单并返回 ID |
| `mono-cli playlists add 7 --song 42` | 把歌曲加入歌单 |
| `mono-cli playlists remove 7 --position 3` | 移除歌单第 3 项 |
| `mono-cli playlists rename 7 "开车听"` / `mono-cli playlists delete 7` | 重命名或删除歌单 |
| `mono-cli favorites list` / `mono-cli favorites add 42` / `mono-cli favorites remove 42` | 查看及修改收藏 |
| `mono-cli library folders` / `mono-cli library add-folder "D:\music"` | 查看及添加曲库目录 |
| `mono-cli library scan` | 扫描已配置的目录并显示进度 |
| `mono-cli library scan-status JOB_ID` | 查询当前扫描任务 |
| `mono-cli library history --limit 20` | 查看最近播放记录 |

删除歌单时，交互模式请求确认，脚本可显式传入 `--yes`。使用序号操作时，宿主检查范围，并对同一队列的修改串行处理。

## 5. 输出与失败处理

- 默认用表格或简明文本输出。查询和常用写入命令支持 `--json`，标准输出只包含结果，日志和错误写入标准错误。
- 区分参数错误、宿主未启动、歌曲或歌单不存在、方案未提供所需服务、播放失败。错误包含可定位的命令和原因，退出码可供脚本处理。
- 曲库扫描期间可继续查看状态和执行播放命令。扫描提供进度，连接断开后仍可查询当前任务状态。

## 6. 开发顺序与验收

| 阶段 | 实现 | 验收 |
| --- | --- | --- |
| 独立播放 | 构建 `mono-cli.exe`、CLI 方案登记、后台连接、查询和播放命令 | 关闭 Web 与桌面界面，从终端启动宿主，搜索并播放指定歌曲。关闭终端后仍能播放，新终端可查看状态和暂停 |
| 队列和歌单 | 队列编辑、歌单查询和修改、收藏操作 | 播放同名歌曲的指定版本，从歌单第 3 首开播。CLI 创建的歌单可在共享曲库的其他界面读取 |
| 曲库和方案 | 文件夹管理、扫描、方案选择、会话恢复 | 重启后应用 CLI 方案，保持 Web 和桌面选择独立。新增一份 CLI JSON 并重新构建，确认只进入 CLI 列表 |
| 异常与退出 | 启动冲突、服务未就绪、无效参数、正常停止 | 重复启动只产生一个宿主，错误可从退出码判断，停止后可重新打开曲库和音频设备 |

## 7. 在线搜索、下载管理和终端歌词

### 第一阶段：在线搜索

`mono-cli sources list` 列出已启用的音乐音源。`mono-cli search "珊瑚海" --source org.mono.gdstudio --limit 20` 搜索指定音源。省略 `--source` 时，使用按现有搜索优先级排列的第一个可用音源。音源参数接受插件 ID、来源 ID 或唯一名称。`--json` 输出歌曲、歌手、专辑、时长和来源。

命令以 `mono.cli` 身份调用 `mono.music-source-host-service`，复用已安装且已授权的 Host JS 音源。CLI 的 `all` 方案提供这一能力，`offline` 给出方案未启用在线音源的提示。验收时，用两个来源分别搜索同一首歌，检查来源一致，再覆盖无可用音源、无匹配结果及源端失败的情形。

### 第二阶段：在线播放

宿主保存搜索返回的原始来源身份、歌曲 ID 和来源数据，并在结果的 ID 列显示 `s-` 开头的短 ID。缓存最多保留 256 条结果，每条有效 30 分钟。宿主重启后旧 ID 失效。`mono-cli play --result ID` 使用缓存中的歌曲建立在线队列项，沿用现有默认音质选择、来源授权和播放地址解析。验收时选择同名歌曲的不同版本，确认来源和版本贯穿搜索、播放和切歌。

### 第三阶段：下载管理

`mono-cli downloads add --result ID [--quality QUALITY] [--dir PATH]` 把所选歌曲和音质交给现有下载服务。后台优先使用命令指定的目录和音质。省略 `--dir` 时使用 Mono 设置中的下载目录，未配置时提示指定目录。省略 `--quality` 时使用音源提供的默认音质。用 `list` 查看任务 ID、进度和路径，用 `watch [ID]` 持续查看更新，并可用 `pause`、`resume`、`retry` 和 `cancel` 管理任务。`cancel` 复用现有清除记录操作，会取消任务并移除记录，已完成的文件会保留。退出观看时任务继续。

### 第四阶段：终端歌词

`mono-cli lyrics` 输出当前歌曲的歌词。`mono-cli lyrics --follow` 根据宿主汇报的进度打印当前歌词行，只在行变化时更新。歌曲内附歌词优先，本地歌曲可读取同目录歌词文件，在线歌曲使用该歌曲的原音源获取歌词。`offline` 可以显示本地歌词。验收覆盖暂停、跳转、切歌、无歌词以及按 Ctrl+C 退出显示后继续播放。

终端交互界面可以复用同一套命令与宿主连接。

## 8. 插件管理

先用 `mono-cli start` 启动后台。CLI 通过 `mono.plugin-manager-host-service` 使用与桌面端、Web 相同的插件包目录和授权记录。

| 命令 | 用途 |
| --- | --- |
| `mono-cli plugins list` | 列出已登记的插件包、版本和启停状态。`--json` 提供完整清单及权限 |
| `mono-cli plugins install "D:\packages\source.mono-plugin"` | 安装或更新本地插件包，返回插件 ID 和版本摘要 |
| `mono-cli plugins enable PLUGIN_ID --grant PERMISSION` | 启用插件并授权一项权限。`--grant` 可重复 |
| `mono-cli plugins enable PLUGIN_ID --grant-all` | 显式同意插件声明的全部权限 |
| `mono-cli plugins disable PLUGIN_ID` | 停用插件并保留安装包 |
| `mono-cli plugins uninstall PLUGIN_ID` | 确认后卸载插件包，保留用户数据。脚本可显式传入 `--yes` |

安装不自动授予新权限。插件声明了权限时，直接运行 `enable` 会列出所需权限。内置插件通过启动方案管理，插件命令只修改第三方插件。CLI 插件后端使用 Host JS（QuickJS）或内置 Rust 服务，不支持 Node 运行时。`offline` 仍可管理支持的插件包。


### 共享宿主中的 Web 服务

`mono-cli web start --port 17332` 显式启动宿主 Web 服务（返回经过认证的一次性入口）；可加 `--open` 打开浏览器。`mono-cli web status` 读取开关与端口；`mono-cli web stop` 只关闭 Web 会话及端口，不停止播放或本地 IPC。CLI 自身不监听 HTTP。
