# 后端插件依赖

后端依赖只在源码的 `package.json` 中声明。最常见的写法是：

```json
{
  "name": "org.mono.miot",
  "mono": {
    "host": {
      "requires": [
        { "serviceId": "mono.library-host-service", "version": "^1.0.0" }
      ]
    }
  }
}
```

填的是服务 ID，不是包名。字符串代表不限版本；对象可以指定版本和 `optional: true`。只影响对应 Node、Rust 或 Host JS 模块的 `requires`。如果一个清单含多个后端模块，使用 `mono.host.modules`，以模块 ID 为键，值为依赖数组。CLI、Web 宿主等同一目录有多份清单时，使用 `mono.host.manifests`，以相对清单路径为键，每个值指定清单的 `id` 和 `requires`（或 `modules`）。

宿主直接读取作者配置，不生成 manifest.json。完整格式见 [插件 package.json](plugin-package-json.md)。
