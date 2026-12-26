# 插件配置客户端

这是插件所有的可选客户端，须由使用方显式引入和构建，不属于通用 SDK。

## 插件配置

声明 `configSchema.fields`，使用 `boolean`、`string`、`number` 三种字段，并授予 `config.read` / `config.write`。管理界面按声明生成开关、文本、选项和数字输入。

```ts
import { createPluginConfig } from './client';

const config = createPluginConfig(host);
const snapshot = await config.get();
await config.set(snapshot, { ...snapshot.value, enabled: true });
```

保存必须提交完整字段值；包修订或设置版本变化返回 `CONFLICT`，重新读取后由调用方决定是否重试。每次 `get()` 读取最新设置；可通过下述 watch 接口订阅配置变化。旧数据不符合新规则时，运行时拒绝读取，用户可在管理界面确认默认值并保存修复。

最多 32 个字段，键以 ASCII 字母开头，后续允许字母、数字或下划线，总长最多 64 字节；标题最多 128 个字符。字符串默认最多 256 个字符，可声明 `maxLength`（1–4096）；`enum` 最多 32 个唯一选项，每项最多 128 个字符且不得超过字段长度。数字支持 `minimum` / `maximum`。完整配置及默认值最多 16 KiB UTF-8 JSON。此处不是完整 JSON Schema，不支持嵌套对象、远程引用或密码保险箱。卸载保留配置，重新安装仍需授权。

## 订阅配置变化

```ts
const unwatch = await config.watch(snapshot => {
  console.log(snapshot.value);
});
// 面板销毁时取消订阅；页面断开也会自动清理。
await unwatch();
```

需要 `config.read`；每个页面连接最多一个 `config.changed` 订阅。首次交付当前快照，后续交付版本更高的配置；插件自身与管理界面的保存都会触发通知。宿主收到原生失效提示后，通过绑定实例的网关重新鉴权读取，原生提示不携带配置值，也不能指定其他插件。SDK 自动确认事件，宿主最多保留一项未确认事件并合并后续变化，因此它表示最新状态，不保证逐次修改日志。取消、断开或导航会释放监听；权限失效后的读取失败会关闭连接。初始订阅失败会拒绝 Promise，回调中的异常不会中断端口处理。

底层端口方法为 `events.subscribe` / `events.unsubscribe`，参数仅允许 `{topic:'config.changed'}`；事件和确认消息使用 API 2 及递增序号。目前只开放配置主题，没有任意主题广播或跨插件订阅。

取消订阅请求失败时，SDK 会关闭连接以触发宿主清理，并向调用方返回错误；不能在无法确认取消的情况下继续保留宿主监听。

