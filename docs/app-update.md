# 主程序更新

内置插件 `mono.app-update` 在桌面端「设置 → 系统」提供手动检查、下载、安装并重启。Web 端不显示更新按钮。
Rust 宿主使用 Tauri updater，更新地址和公钥固定在 tauri.conf.json。下载校验签名成功后才允许安装。Windows 安装退出前保存应用状态。

## 发布 Windows 更新

1. 同步 package.json、package-lock.json、src/mono-desktop/Cargo.toml 和 tauri.conf.json 的版本号。
2. 设置 TAURI_SIGNING_PRIVATE_KEY 为已有签名私钥的路径；设置 TAURI_SIGNING_PRIVATE_KEY_PASSWORD（无密码私钥使用空字符串），避免交互式密码提示。
3. 执行 `npm run tauri:build -- --config src/mono-desktop/tauri.windows.conf.json --bundles nsis --ci`。
4. 执行 `node scripts/create-update-manifest.mjs`。
5. 在对应 `v版本号` 的 GitHub Release 上传安装包、同名 `.sig` 和 `latest.json`，全部上传完成后发布为 Latest。

私钥不得提交仓库或上传到 Release。首次生成的私钥位于本机被 Git 忽略的 `.reference/release-signing/mono.key`，请独立备份；后续发布必须继续使用同一把私钥。
第一版仅发布 Windows x64 更新资产。安装这个版本后，后续较高版本才能从程序内升级；旧的无 updater 版本需要先手动安装一次。
