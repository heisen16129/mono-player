# mono.track-cover 歌曲封面插件

拥有三个私有组件 TrackCoverThumb、TrackCoverThumbContent、TrackCoverEqualizer，以及专属封面 URL 逻辑和竖条类型。对外参数为 track、active、playing、loading，保留原尺寸、样式、懒加载、失败处理及频谱订阅逻辑。不执行播放操作。

组件服务 mono.track-cover.component 自己通过 withArtwork / withDefaultCover 提供图片资源和默认音符能力，manifest 显式声明 mono.artwork-host-service、mono.remote-client、mono.default-cover 依赖及读取权限。默认图标不复制实现。

歌曲列表与播放队列只声明 mono.track-cover 并传入歌曲和状态。表格公开的分页、定位方法显式透传；队列不再替封面提供默认图标或图片资源。所有旧共享组件／专属逻辑路径已删除，内置清单、profile 和说明已更新。桌面交互待用户验收。

验证通过：类型、前端生产构建、Rust；独立资源依赖、两个消费者依赖、内置配置身份及旧路径移除检查。
