# 可扩展桌面卡片宿主

`mono.desktop-lyrics.card` 是 `mono.desktop-lyrics` 用 `ctx.plugin()` 挂载的子插件。内置 14 种样式和第三方卡片共用实例注册表；设置页与桌面窗口各自创建注册表。第三方代码在隔离页面内执行，不进入宿主 Vue 上下文。

## 第三方卡片声明

在 API 2 插件的隔离页面模块上声明：

```json
{
  "id": "card",
  "runtime": "isolated-web",
  "entry": "index.html",
  "required": true,
  "desktopCard": { "name": "我的卡片", "width": 380, "height": 540 }
}
```

当前支持一个包一个隔离页面模块。名称必填，宽度 200–1200、高度 100–1200；尺寸按桌面歌词缩放设置调整。宿主使用 `plugin:<包 id>` 作为样式身份，避免与内置样式重名。安装并启用、授权后自动加入设置页的样式下拉框，不再作为普通主页面显示。无需修改内置插件或添加内置映射。

声明权限不等于获得授权：必须在插件管理中授权 `services.call`、`playback.read`、`lyrics.read` 才加入卡片列表；封面需要 `files.read`，播放操作需要 `playback.control`。远程服务的其他权限仍按现有规则校验。

## 卡片通信

卡片模块必须在 `requires` 中声明 `{ "serviceId": "mono.desktop-card", "version": "^1.0.0" }`。

```ts
import { connectPageHost } from '../../../src/plugin-host/isolated-page/connect'
import type { DesktopCardSnapshot } from '../../../packages/plugin-contracts/src/desktop-card'

const ctx = await connectPageHost()
await ctx.remote.$mount({ namespace: 'mono.desktop-card', methods: ['read', 'action'] })
const state = await ctx.remote['mono.desktop-card'].read<DesktopCardSnapshot>({})
await ctx.remote['mono.desktop-card'].action({ action: 'toggle-play' })
```

上面相对路径适用于本仓库 `plugin/examples/desktop-card`，外部项目按其目录引入现有通信入口及契约并打包。

- MessagePort 只负责认证传输；读取、动作通过 Remote → 网关 → `mono.desktop-lyrics-host-service`，没有专用方法拦截。
- `read({})`：当前歌曲展示字段、歌词行、播放时间（秒）、播放/锁定状态，不包含磁盘路径或音源内部数据。
- 桌面歌词宿主通过 `publish` 提交现有渲染快照；只有 `mono.desktop-lyrics` 可以提交，且目标必须是当前桌面窗口内的已验证卡片实例。第三方不能发布快照。
- 封面仍由文件插件读取，缩为 128×128 JPEG，data URL 上限 24 KiB；没有 `files.read` 权限或读取失败时为 null。
- 快照上限 48 KiB，歌词最多 2048 行，每行最多 4096 字节；超限会拒绝并回退悬浮歌词。发布按完成后延时 150 ms 串行执行，页面读取按需进行。
- `action({action})` 支持 `previous`、`next`、`toggle-play`、`{type:'seek',time:秒}`，播放动作额外检查 `playback.control`。动作保留第三方原始身份，消费前再次检查；撤权或实例停止后丢弃。
- `drag`、`close` 仅操作所属桌面窗口；锁定时忽略拖动。拖动应由自定义标题栏的鼠标按下事件触发。
- 每次调用都检查网关身份、权限和页面绑定；发布者停止后旧快照不可读，卡片释放时清除快照。

读取没有自动推送。示例采用串行轮询；页面关闭/连接关闭时停止任务，不叠加请求。

## 生命周期

- 包版本变化：撤销旧描述，重新加载已选卡片。
- 权限变化：更新注册信息；缺少必要读取权限时撤销卡片。
- 禁用/卸载：注册表撤销描述，桌面窗口回退悬浮歌词；设置下拉框同步反映可用样式。
- 切换样式/关闭窗口：断开连接、停止实例、释放已验证页面资源；迟到请求不能执行动作。
- 页面加载失败或连接关闭：回退悬浮歌词。
- 子插件或父插件卸载：effect 撤销所有内置/第三方卡片描述和包列表监听。

## 文件职责

- `index.ts`：子插件装配与 effect。
- `catalog.ts`：已安装包 → 样式注册。
- `ExternalCard.vue`：隔离页面、封面快照与实例清理。
- `src-tauri/src/plugin_host/desktop_cards.rs`：Remote 快照校验与动作分发。
- `sessions.ts`：等待旧实例释放，串行创建替换实例。
- `DesktopCard.vue`：原有内置卡片渲染器适配。
- `packages/plugin-contracts/src/desktop-card.ts`：共享快照/动作类型；`desktop-card-remote.json` 声明 Remote 契约。
- `plugin/examples/desktop-card`：可构建安装的第三方示例。

验收结果见下方记录；实际桌面视觉与拖动由用户验收。

## 2026-10-31 验证记录

- 前端类型检查与生产构建通过。
- Rust 清单校验 6 项、隔离页面 6 项、应用存储校验 2 项、窗口所有权 7 项、内置装配 5 项通过。
- 内存验证通过：动作字段/数值校验、读取/控制权限、锁定拖动、迟到回调、包更新、撤权、卸载及监听清理。
- 实例替换验证通过：新实例等待旧实例清理完成；关闭后才完成的启动仍释放原生实例。
- 第三方示例已构建并经原生打包工具验证，产物 `.reference/example.desktop-card.mono-plugin`。
- 未启动桌面窗口或修改实际业务数据；真实卡片显示、拖动及按钮操作仍需桌面验收。

## Remote 改造

已删除旧 `desktopCard.read/action` 协议、`createDesktopCardClient` 和 `plugin_host_card_check`。新包必须声明 Remote 依赖与 `services.call` 权限，不提供旧协议兼容。当前验证记录见 `docs/plugin-rebuild/business-remote-completion-development-plan.md`。
