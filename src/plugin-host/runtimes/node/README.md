# Node 本地服务与显式 Remote

同一 Node Context 的插件通过 `provide` / `inject` 直接调用本地服务。不会自动扫描或导出 ctx 服务，回调和对象引用不需要为本地调用做 JSON 转换。

需要跨运行边界使用的方法，必须显式注册 Remote：

```js
export default {
  inject: ['remote'],
  apply(ctx) {
    ctx.provide('acme.local', {
      echo: value => value,
      internalOnly: () => 42,
    });
    ctx.remote.expose({
      namespace: 'acme.echo',
      service: 'acme.local',
      version: '1.0.0',
      methods: {
        echo: {
          input: { type: 'string', maxLength: 100 },
          output: { type: 'string', maxLength: 100 },
        },
      },
    });
  },
};
```

Node 模块清单的 `provides` 须声明 `acme.echo@1.0.0`。实际 namespace 还须位于包自己的命名空间内。原生宿主验证契约、包身份、版本和授权。`internalOnly` 没有声明，不可远程访问。

`expose` 返回生命周期 disposer，通常无需手动调用；所属 fiber 卸载时自动撤销。当前只允许启动期间导出当前 fiber 自己提供的对象方法，不访问 getter、不隐式选择原型方法。适配其他本地服务时，显式提供自己的包装对象，再导出选定方法。

本地服务和 Remote 适配可拆成独立 fiber：适配层依赖本地服务与 `remote`，本地服务不依赖 `remote`。这样停止远程适配不会卸载独立本地服务。独立进程内的已安装 Node 包不共享 Context，不能据此直接访问其他包的本地服务。

导出元数据在注册时快照，并与执行对象绑定。替换本地对象不会让旧 Remote 静默指向新对象；准备完成后不能追加 Remote。协议输入输出、事件及授权最终由原生宿主检查。

`contracts` 可以作为可复用声明数据导出，但运行时不再根据它隐式查找同名服务。旧的仅 `contracts + ctx.provide` 方式已移除，不做兼容回退。旧 Node 包需要增加 expose 并重新构建；生产安装授信和执行权限规则保持原有边界。

Node 支持 `ctx.remote.expose()` 导出与 `ctx.remote.$mount()` 显式消费。运行时不自动挂载文件、存储、定时器等业务插件。宿主请求只提供通用 `ctx.get('mono.host').request(method, params)`，不再附带 config/events 便捷接口。详见 [文件服务调用与 SDK 边界](../../../../docs/plugin-rebuild/node-remote-files.md)。

验证：`npm run plugins:gateway:test` 包含本地与 Remote 边界测试；真实 Node 验证使用 `npm run plugins:rebuild:node:probe`。
