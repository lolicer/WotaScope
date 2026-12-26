# S2　本地文件与首帧

[验收清单](../Development-and-Validation.md#s2) · [验证环境与样本](./S0-base.md)

对应 R2、R7。`31cafaa`、`250d23a`、`0de4685`。Windows 原生多选使用 `FOS_DONTADDTORECENT`。每次打开独立登记只读句柄和随机 ID，前端不传入任意路径。最多九路，Rust 同时放行八次读取，每次上限 8 MiB，前端分块上限 1 MiB。压缩数据转移到独立 Worker，Mediabunny 解析容器并检查 WebCodecs 支持。

| 复现 | 预期与结果 |
| --- | --- |
| `cargo test --locked --manifest-path src-tauri/Cargo.toml media::tests` | IO-02～04 的四项测试通过。稀疏文件 4 GiB + 23 字节偏移读到预期内容。越界、外部修改、过期 ID 和跨窗访问被拒绝 |
| 同文件两次打开 | 关闭一份后另一份仍可读。全部关闭后测试目录只剩源文件，重命名成功 |
| `pnpm test:media` | IO-01 的 H.264 MP4/MOV/MKV、单帧、旋转和无声样本可用，损坏容器被拒绝。AAC 的三次并行读取取得预期样本数 |
| `pnpm test:desktop` | Windows 原生对话框选择带中文和空格的 MP4，Rust 二进制 IPC 交给 WebView2，首帧和音频检测成功 |

只接受本期确定的三种容器。不附带转码工具，取消全关键帧与临时路径选项。未验证 IO-05 干净机、超大实际录像的尾索引读取量、所有音视频起点组合以及其他编码。文件大偏移测试仅证明访问精度。

下一阶段见 [S3](./S3-frames.md)。
