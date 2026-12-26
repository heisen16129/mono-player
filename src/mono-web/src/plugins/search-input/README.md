# mono.search-input 通用搜索输入插件

提供前端本地组件服务 mono.search-input.component。私有 SearchInput.vue 保留 modelValue、placeholder、disabled、iconSize、rootClass、after 插槽；发出 update:modelValue 和 submit（去掉首尾空白），公开 focusInput 方法。不新增历史浮层、回车提示、搜索请求或存储。

艺术家、工作区和来源搜索弹窗声明依赖，通过所属插件上下文获取组件。直接使用组件服务，无额外组件包装，原组件引用和样式保持不变。发现页使用独立的 mono.online-search，不依赖本插件。

已删除旧共享文件，同步应用、Rust、desktop profile 及多语言说明。桌面效果待用户验收。

验证通过：类型检查、生产构建、Rust 检查及消费者依赖／旧路径清理检查。未新增永久测试脚本。
