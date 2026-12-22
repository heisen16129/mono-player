# 内置前端插件依赖

内置 Cordis 插件的依赖写在各自的 `package.json`，只维护一份：

```json
{
  "mono": {
    "client": {
      "inject": [
        "mono.slots",
        { "serviceId": "mono.navigation", "version": "^1.0.0" }
      ],
      "hostRequires": [
        { "serviceId": "mono.artwork-host-service", "version": "^1.0.0" }
      ]
    }
  }
}
```

- `inject` 填 **Cordis Service ID**，不是包名。字符串表示不限制服务版本，对象可指定版本范围。
- `hostRequires` 是只由宿主解析的依赖，例如走 `ctx.remote.$mount()` 的原生服务，不会加进 Cordis 的等待列表。它也用于原有的宿主启动顺序约束。
- 少数旧内置入口含客户端局部依赖，用 `host: false` 表示只进 Cordis，不改变原有宿主依赖。原内置清单中的 `optional: true` 仍只表示宿主可以缺少该依赖，不会改变 Cordis 的等待行为。

宿主直接读取作者配置，不生成 manifest.json。完整格式见 [插件 package.json](plugin-package-json.md)。
