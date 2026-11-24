# 存储领域客户端

这是 storage-domain 插件提供的可选客户端，须由使用方显式引入和构建，不属于通用 SDK。

## 领域数据

Manifest 声明并授予 `storage.read` / `storage.write`。身份由认证连接决定，不能指定其他插件、曲库表或文件路径。

```ts
import { connectPageHost } from '@mono/plugin-page-sdk';
import { createPluginStorageDomain, defineDomain, domainTable } from './page';
const client = await connectPageHost();
const spec = defineDomain({
  name: 'preferences', version: 1,
  tables: { settings: domainTable({ parse(value: unknown) {
    if (!value || typeof (value as { mode?: unknown }).mode !== 'string') throw Error('Invalid settings');
    return { mode: (value as { mode: string }).mode };
  } }) },
});
const domain = await createPluginStorageDomain(client).open(spec);
const settings = domain.table('settings');
await settings.put('default', { mode: 'compact' });
const current = await settings.get('default');
await settings.update('default', value => ({ ...value, mode: 'expanded' }));
await domain.close();
```

同一连接的同名领域不能重复打开；打开验证已存格式和记录，关闭后释放名字与资源。连接关闭会清理领域。读写均异步，update 使用 revision CAS，失败不覆盖另一写入者。

`createPluginStorage` 和旧 storage.get/set/delete 入口已移除。schema 8 在启动事务中一次性把旧 KV 导入领域，原表只作归档；没有运行时兼容回退。完整规则见 [存储说明](../../../docs/plugin-rebuild/storage.md)。

