# mono.image-crop.dialog 图片裁剪插件

提供前端本地组件服务 mono.image-crop.dialog.component。私有 CoverCropDialog / CoverCropEditor 拥有弹窗、图片预览、拖动缩放、裁剪框和图片导出。自身声明图片资源 Remote 依赖与权限，不依赖调用页面替它提供 artwork provider。

参数和事件沿用现有契约：imagePath、saving、canChooseImage、canSearchImage、searchQuery；发出 chooseImage、close、confirm（坐标、大小、imageDataUrl）。无图片时可打开、准备完成后才能保存。图片持久化及歌曲／歌单更新由调用插件负责。

歌曲封面编辑保留调用方拥有的 cover.search Slot；歌单裁剪显式关闭搜索。withArtwork 不改变 Slot owner。两个业务插件通过所属上下文获取组件，旧共享裁剪文件已删除，注册与说明已同步。

验证通过：前端类型、生产构建、Rust、资源依赖、业务接入、歌曲搜索 Slot 所有权、歌单禁用搜索、配置身份及旧路径移除检查。实际桌面交互待用户验收。
