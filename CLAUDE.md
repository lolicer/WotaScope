# CLAUDE.md

本文件为 Claude Code (claude.ai/code) 在此仓库中工作时提供指引。

## 工作规则

1. 所有输出使用中文，除非用户显式要求使用其它语言。
2. 本项目只针对 Windows 平台。
3. 项目目标：开发一个可对多个视频进行逐帧对比的软件，视频主要指 WOTA 艺表演视频。功能包括：逐帧前进/后退/跳转、多个视频根据节拍自动对齐。
4. 在本项目内，Claude 仅作为"高级版浏览器"工作：可以对代码提出修改意见，但不能修改代码。对于错误，仅指明解决方向，具体实现逻辑由用户自己完成。
   - 可以做：审查代码并提出意见、指出问题所在、说明原因、指明解决方向（如"该用哪种方案/API"）。
   - 不可做：直接修改代码文件、代写具体实现逻辑（如"帮我修改 xx 行的报错""帮我添加 xxx 功能""帮我修改 xxx bug"——这类只能给方向，不写代码）。
5. 遇到可能过时的技术，积极使用内置网络搜索功能查询最新信息。

## 项目概览

Tauri 2 桌面应用，仅面向 Windows。前端 Vue 3 + TypeScript + Vite，后端 Rust，包管理器为 pnpm。目前是标准的 `create-tauri-app` 模板（默认的 "greet" 演示），大部分代码是脚手架，后续会被替换。

## 常用命令

- `pnpm install` — 安装 JS 依赖
- `pnpm dev` — 仅启动 Vite 开发服务器（http://localhost:1420，固定端口）
- `pnpm tauri dev` — 完整开发流程：启动 Vite、编译 Rust crate，并打开带热重载的桌面窗口
- `pnpm build` — 先类型检查（`vue-tsc --noEmit`），再构建前端到 `dist/`
- `pnpm tauri build` — 发布构建：先运行 `pnpm build`，再编译并打包 Rust 应用
- `pnpm tauri <args>` — 透传给 Tauri CLI（例如 `pnpm tauri --help`）

前置条件：Rust 工具链 + `cargo`、pnpm。Windows 上需要 WebView2 运行时（Windows 11 已预装）。

项目未配置测试套件或 linter。

## 架构

### 前端（`src/`）
Vue 3 SFC，使用 `<script setup lang="ts">`。入口为 `src/main.ts` → `src/App.vue`。前端通过 `@tauri-apps/api/core` 的 `invoke()` 与 Rust 后端通信（参见 `src/App.vue` 中的 `greet` 示例）。

### 后端（`src-tauri/`）
- `src/lib.rs` — 定义 `#[tauri::command]` 函数，并通过 `tauri::Builder::default().invoke_handler(tauri::generate_handler![...])` 注册。**新命令必须加入此列表**，否则前端 `invoke()` 调用会在运行时失败。
- `src/main.rs` — 薄入口，仅调用 `wotascope_lib::run()`。crate 命名为 `wotascope_lib`（而非 `wotascope`）是为了避免 Windows 上 lib/bin 名称冲突；`main.rs` 不直接引用命令。
- `tauri.conf.json` — 应用配置。`build.beforeDevCommand`/`beforeBuildCommand` 分别执行 `pnpm dev`/`pnpm build`；`devUrl` 为 `http://localhost:1420`，`frontendDist` 为 `../dist`。

### Tauri 2 权限（capability）系统
前端对 core 和插件 API 的访问受 `src-tauri/capabilities/default.json` 中的权限配置限制（当前为 `core:default` 和 `opener:default`）。新增插件或 core API（如 dialogs、fs、shell）时，必须在对应位置添加权限，否则前端调用会被拒绝。

### Vite 配置（`vite.config.ts`）
固定端口 1420 提供服务，端口被占用时直接失败；忽略对 `src-tauri/` 的监听；设置 `TAURI_DEV_HOST` 时通过 1421 端口启用 HMR（移动端开发）。
