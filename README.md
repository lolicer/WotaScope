# WotaScope

Windows 多视频逐帧对比工具，用于并排或重叠检查 WOTA 艺练习录像。本机读取原片，最多同时打开九路。使用 Tauri 2、Vue 3、Rust、WebCodecs 和 Web Audio。

## 试用

在安装了 WebView2 Runtime 的 Windows x64 电脑上，将 `wotascope.exe` 放在可写目录直接运行。首版支持 **MP4、MOV、MKV**，实际编解码能力取决于 WebView2 和系统。已用 H.264 样片验证三种容器，用 MP4 验证 AAC。**不支持 AVI、FLV、WMV**。程序运行无需 FFmpeg、VLC 或预转码。

1. 点击“添加”或中央图标，选择参考录像和自己的录像。每次导入独立控制，青色边框表示参与联动。
2. 拖动各路底部进度条，让两段录像停在同一拍。底栏逐帧按钮按所选 Master 的显示时间戳步进。它未选中或已结束时，优先用仍可播放的选中路。不同帧率的画面可能停留在同一帧或跨过多帧。
3. 首次启动默认开启“自动匹配 BPM”。点击右下角数字可手动修正，按 Enter 提交或 Esc 取消。点击皇冠切换 Master。首路默认是 Master，移除后由最早导入的剩余视频接替。手改和角色仅在当前会话生效。
4. 两路时可打开“重叠”，调低上层透明度，用两组控制盘分别平移、滚轮缩放、双击回中。并排时直接拖动画面或用滚轮。悬浮菜单可调音量、镜像和复位。复位保留镜像。
5. 在“设置”里点击“主题模式”右侧的图标，按系统、浅色、深色循环切换。显示器、太阳、月亮分别表示当前模式。默认跟随 Windows 的应用配色，重启后保留选择。

BPM 按 2 的整数次幂折算到 `[120, 240)`。例如 80 显示为 160，原动作速度仍为 1×。以这一路为主时，190 那一路以 `160 / 190 ≈ 0.8421×` 播放。全局倍率再乘一次。关闭匹配或缺少有效 BPM 时只使用全局倍率。变速会影响音高，匹配速度不会自动对齐前奏。噪声、弱节拍和变速段可能误判。

## 数据位置

- 默认在 EXE 同级的 `data/` 内创建 `settings.jsonc`、`settings.lock` 和 `webview2/`。设置保存窗口状态、`playback.autoMatchBpm` 和 `themeMode`（`system`、`light`、`dark`）。关闭程序后可手工编辑 UTF-8 JSONC。损坏或版本过高时保留原件并使用默认值。
- 创建数据目录或进行写入探测时如遇权限拒绝，Rust 会尝试 `%LOCALAPPDATA%\pers.lolicer.wotascope\data`。选择可写目录可避免这类回退。Windows、安装器和 WebView2 也可能产生系统记录。详见[写入边界](docs/stages/S8-release.md#storage)。
- 原始媒体只读，帧与音频缓冲保留在内存，移除了旧版的自动全关键帧编码与临时视频路径设置。

## 开发

安装 [Tauri Windows 依赖](https://v2.tauri.app/start/prerequisites/)，包括 MSVC C++ 构建工具、Windows SDK、Rust MSVC 工具链和 WebView2。实测 Node 24.11、pnpm 12.4.2、Rust 1.97.1。

```powershell
pnpm install --frozen-lockfile
pnpm tauri dev
```

单独运行 `pnpm dev` 仅供界面开发。桌面文件选择、读取与设置依赖 Rust IPC。退出开发程序后执行以下命令验证和打包。

```powershell
pnpm fixtures
pnpm test
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path src-tauri/Cargo.toml
pnpm test:media
pnpm tauri build
pnpm test:session
pnpm test:desktop
pnpm test:soak 12 2 on
```

测试素材生成与逐帧核对需要 PATH 中的 FFmpeg 和 ffprobe，浏览器测试使用已安装的 Edge。`pnpm test:desktop` 会短暂启动发行 EXE 的隔离副本并自动操作它的原生文件选择器。测试生成物在 `tests/.generated/`。构建产物位于 `src-tauri/target/release/`，安装包在其 `bundle/` 子目录。

[开发约定](AGENTS.md) · [分阶段开发与验证](docs/Development-and-Validation.md) · [本机实测与未测项](docs/stages/S8-release.md) · [Legacy 调研](docs/WotaScope-Rewrite.md)
