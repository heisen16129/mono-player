# mono.storage-local

可信前端插件的浏览器 Local Storage 后端。已加入默认 profile，与 JSON、SQLite、后端内存并列；不迁移现有业务或旧的启动主题键。

```text
前端业务插件 → mono.storage-domain → mono.storage → mono.storage-local → localStorage
```

数据保存在当前 WebView 来源的浏览器存储中，刷新或正常重启后保留。清除浏览器数据会删除记录；开发地址和打包后的应用来源拥有不同的存储空间。Rust、Node 和隔离页面不能通过这个插件访问主页面的 Local Storage，也不提供相应 Remote。

## 使用

消费者声明 `mono.storage-domain`、`mono.storage.backend.local` 依赖。现有宿主装配会绑定插件身份；需要在该插件的存储上下文选择 `local` 路由，例如：

```ts
import { bindStorageTransport, storageBinding } from '../storage/context';

const binding = storageBinding(ctx);
const scoped = bindStorageTransport(ctx, binding.request, {
  ...binding.routing,
  domains: { ...binding.routing.domains, preferences: 'local' },
});
const domain = await scoped['mono.storage-domain'].open(Preferences);
await domain.table('settings').put('global', { theme: 'dark' });
ctx.effect(() => () => domain.close());
```

`Preferences` 是调用方通过现有 `defineDomain` / `domainTable` 声明的领域，名称为 `preferences`。路由绑定保留宿主赋予的插件身份；不在记录请求中接收插件 ID。

## 行为

- 存储键：`mono.storage-local.v1:<插件ID>`，领域和表继续沿用现有模型。
- 支持读写、删除、分页、revision CAS 和变更订阅；所有返回值是 JSON 快照。
- 宿主不限制记录数、单条大小和总容量。实际容量受浏览器 localStorage 配额约束，变更日志保留最近 256 次。
- 多窗口通过 Web Locks 串行访问同一插件文档；不支持 Web Locks 的环境明确报错，不静默降级。
- 先校验，再调用 `setItem`；容量不足或写入失败时不发布变更，不覆盖旧文档。
- 不存在的记录删除返回 false；坏文档报错，不自动清空。卸载插件释放连接和订阅，但保留已保存的数据。
- 插件命名空间用于避免误覆盖，不是对同源可信代码的安全隔离；同源脚本本身可以访问浏览器 localStorage。不用于敏感信息或歌曲文件。

## 验证

类型检查、生产构建和 5 项宿主插件启动测试通过。使用内存替身模拟浏览器存储及锁，验证插件隔离、重建客户端后读取、并发 CAS、写入失败不覆盖、分页、空删除、领域校验与更新、卸载失效和坏数据拒绝；另用真实 Cordis 验证宿主身份绑定、领域路由、无原生 IO 和后端卸载清理。没有操作用户真实 WebView 数据，也未新增测试脚本文件。实际 WebView 重启保留行为由用户验收。
