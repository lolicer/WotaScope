# S0　基线、存储与测试素材

[验收清单](../Development-and-Validation.md#s0)

对应 R6～R8。`69f5f67` 引入 Vitest、媒体依赖及测试数据生成器，`a80c0cc` 实现 JSONC 与首窗数据目录，`9c83deb` 补窗口边界。所有阶段共用以下环境。

| 项目 | 本机验证条件 |
| --- | --- |
| 系统 | Windows 11 家庭中文版 26100，x64 MSVC，1920×1200 |
| 硬件 | i7-12700H，Intel Iris Xe，驱动 32.0.101.7088 |
| 运行时 | Edge 及 WebView2 158.0.4370.61，Tauri 2.11.5，Vue 3.5.41 |
| 工具 | Node 24.11.0、pnpm 12.4.2、Rust/Cargo 1.97.1、Vite 6.4.3，FFmpeg 2025-11-06 git-222127418b |

## 复现

1. 依照 [README](../../README.md) 安装依赖，确保 FFmpeg 支持 libx264、drawtext、AAC 和本机 Arial 字体。执行 `pnpm fixtures`。仅测试脚本调用 FFmpeg。
2. 在 `tests/.generated/` 核对 V1～V4。24、30000/1001、30、60 FPS 各对应 240、300、300、600 帧。GOP 为 30，有 B 帧。VFR 共 90 帧，第 29～31 帧 PTS 为 966667、1000000、1016667 μs。另有单帧、旋转、坏文件、MOV、MKV 和两段 24 秒 AAC 脉冲。
3. `pnpm test tests/fixtures.test.mjs` 读取独立的 ffprobe 帧表，两组断言通过。未生成样片时这两组会跳过。`cargo test --locked --manifest-path src-tauri/Cargo.toml settings::tests` 运行五项设置测试。

## CFG 验证

- 默认文件包含版本 1 和开启的 `playback.autoMatchBpm`。支持注释、尾逗号、UTF-8 BOM 和无版本迁移。更改一个值后，用户注释和未知属性仍在。
- 全程锁定独立的 `settings.lock`，重新读入后按节点修改。临时文件位于同目录，刷新成功才替换。测试验证两实例修改不同字段能合并，目标被锁时保留原件且无临时残留。
- 损坏、类型错误或未来版本不能被写回。首次 WebView 指向指定数据目录，实际启动及重启结果见 [S8](./S8-release.md#storage)。
- 未对断电、所有重解析点竞争、企业策略或全新 Windows 做完整验证。

下一阶段见 [S1](./S1-window.md)。
