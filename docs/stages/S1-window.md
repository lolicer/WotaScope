# S1　窗口与统一布局

[验收清单](../Development-and-Validation.md#s1) · [验证环境与样本](./S0-base.md)

对应 R3、R5。`9c83deb`、`1691dd9`、`f82aa36`。Rust 使用显示器工作区恢复窗口，记录正常逻辑宽高、物理坐标及最大化状态。Windows 文本比例在启动与重新获得焦点时读取。Vue 根据实际菜单宽度和 rem 计算最小窗口尺寸。

## 复现和结果

1. `cargo test --locked --manifest-path src-tauri/Cargo.toml shell::tests`。两项测试通过，覆盖负坐标、高 DPI、过小尺寸和离屏位置。不可用位置回到工作区内。
2. `pnpm test src/ui`。布局只由 [workspace.ts](../../src/ui/workspace.ts) 生成。UI-01 的 1～9 路分布与计划一致，七路为 2+3+2，八路为 3+3+2。重叠限两路，添加第十路被禁用。
3. 构建后运行 `pnpm test:session`，检查生成的 home、pair、grid、small 截图。1040×640 和 416×304 下画面及底栏可见，小窗紧凑显示。未在页面添加教程或说明段落。真实 EXE 运行时还验证了窗口关闭与重启，记录正常尺寸 1536×922。

画布保留源显示分辨率，CSS 按单元格等比显示，缩放窗口时不重建解码器。此方案会占用源尺寸的画布内存。UI-02～04 的多台物理显示器、各档文本比例和跨屏切换仍待实机检查。托盘 Exit 已接入，自动化关闭走标题栏。

下一阶段见 [S2](./S2-io.md)。
