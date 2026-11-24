# mono.storage-memory

后端进程内存存储插件，与 `mono.storage-json`、`mono.storage-sqlite` 并列。默认 profile 注册该后端，但不改变现有业务路由。

## 职责

- 前端模块只注册后端适配器，记录保存在 Rust 宿主内存，前端不保存后端数据容器。
- 通过现有 `mono.storage-domain → mono.storage → memory` 链路使用，不新增业务 API 或架构层。
- 使用认证连接的插件身份隔离记录；沿用 `storage.read`、`storage.write` 授权。
- 支持领域读写、删除、分页、revision CAS 和现有变更订阅协议。
- 每条值最多 16 KiB，每插件最多 256 条记录、1 MiB 值数据；变更日志保留最近 256 次。
- 上述限额针对公开插件记录接口。固定 Rust 业务领域另有宿主内部的整份查询快照，复用同一个内存后端；不会以 16 KiB 限额截断歌曲或歌单，不向插件记录请求开放。见[五类业务缓存开发记录](../../../docs/plugin-rebuild/business-memory-cache-development-plan.md)。
- 宿主关闭清空，进程重启不恢复。关闭领域或卸载消费者只释放句柄，不删除同一宿主内的记录。

## 选择内存后端

在现有认证存储连接绑定时指定路由：

```ts
bindStorageTransport(ctx, authenticatedRequest, {
  defaultBackend: 'sqlite',
  domains: { temporaryState: 'memory' },
});
```

消费者仍使用 `ctx['mono.storage-domain'].open(spec)`；需要声明对 `mono.storage.backend.memory` 的依赖。隔离页面现有领域客户端也接受同一选项：

```ts
const storage = createPluginStorageDomain(client, { defaultBackend: 'memory' });
const domain = await storage.open(spec);
```

上述变量沿用调用方已有的认证连接、Context 和领域声明，不允许通过请求参数指定其他插件身份。Node 使用现有宿主存储传输，同样选择 `memory` 后端。

## 验证（2026-10-31）

前端类型检查及生产构建通过；存储模块 62 项、插件启动模块 5 项测试通过。测试使用独立临时数据库，覆盖三后端分离、CAS、领域读取、授权撤销、取消、关闭拒绝访问以及重新打开后内存为空。现有业务和真实应用数据库未迁移。
