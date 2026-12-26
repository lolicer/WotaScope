# WotaScope 重写大纲

> **阶段进展**　首版已实现 MP4、MOV、MKV 直读，移除预转码与临时路径选项，默认开启 BPM 自动匹配。实际范围及限制见[阶段记录](./stages/S8-release.md)。
>
> 当前实施依据为 [分步骤开发与验证计划](./Development-and-Validation.md)。其中包含已确认的 BPM 主从调速规则，以及[安装目录写入限制与 JSONC 设置](./Development-and-Validation.md#storage)。
>
> **文件存放原则**　可控文件尽量保存在安装目录内。Windows、安装器或运行时确实无法避免的外部写入，记录原因即可，不影响验收。

**目标平台** Windows 10 / 11　·　**技术栈** Tauri 2、Vue 3、TypeScript、Rust、WebCodecs、Web Audio

> 第一份可用版本要让练习者把参考录像和自己的录像停在同一拍，叠在一起调好位置，再前后走一帧，看清两支光棒从哪一刻开始偏离。这个流程应当能在原始视频上完成，无需等待整段转码。

本文保留第一轮调研，以 [Legacy 源码 93b604c](https://github.com/lolicer/WotaScope-Legacy/tree/93b604ce810bab35cbe917c98eb599e3cb800096) 和 [发布记录](https://github.com/lolicer/WotaScope-Legacy/releases) 为依据。开发遵循 [AGENTS.md](../AGENTS.md)。下文的里程碑和新版交互均为早期建议。新增说明文字、快捷键、手动锚点按钮、默认只听一路等未经确认的功能不进入实施范围。

快速导航　[旧版交互](#2-legacy-值得保留的交互) · [时间轴](#3-用一次双路练习定义时间轴) · [架构](#4-技术架构与模块边界) · [自动对齐](#5-自动对齐怎样帮助练习) · [开发顺序](#7-里程碑和验收) · [本机实测](#附录-a-本机-webview2-可行性验证)

## 1. 重写范围

| 交付阶段 | 用户能完成的事 | 范围边界 |
| --- | --- | --- |
| 首个可用版 | 打开两段本地录像，手动对齐，听一路声音，并排或重叠逐帧检查 | 先保证非加密、非分片 MP4，H.264 8-bit 4:2:0，AAC-LC 或无音轨。支持 B 帧与可变帧率 |
| 旧版主要功能回归 | 1～9 路选中联动、独立调节、混音、六档变速、窗口与偏好设置 | 九路是交互上限。可实时播放的组合按硬件和素材实测公布。单列格式兼容差异 |
| 新版核心增量 | 找到同曲录音的时间差，预览并确认对齐，修正不同速度下的漂移 | 先处理固定偏移，再处理匀速差。保留无声素材和低置信度场景的手动路径 |
| 后续候选 | 多段变速映射、保存对比工程、更多容器、浅色主题、流媒体 | 先验证本地练习流程。不同容器的支持优先级由实际录像样本决定 |

**建议先解决两件事。** 一是从原始长 GOP 视频稳定找到相邻显示帧，二是让不同帧率的两段视频始终指向同一个动作时刻。九宫格、自动对齐都复用这两项能力。

## 2. Legacy 值得保留的交互

旧版用 Kotlin / Compose Desktop 绘制界面，vlcj 4.7.0 驱动 VLC，FFprobe 和 FFmpeg 负责检测与可选预转码。以下行为已对照源码和仓库截图，未运行旧版安装包。

| 场景 | 旧版行为 | 新版处理 |
| --- | --- | --- |
| 添加与移除 | 多选本地文件，最多九路，默认选中，导入后停在首帧 | 保留。每次导入生成独立实例 ID，允许同一文件打开两次。超限列出未添加项，单路失败可重试 |
| 工作区 | 顶栏添加、设置、重叠，中间视频，下方统一控制。青色边框表示选中，悬浮显示单路菜单 | 保留空间关系。把“参与联动”“作为逐帧基准”“正在调整哪一层”分开标明 |
| 排布 | 按数量居中排列。1～9 路的每行数量依次为 `1`、`2`、`2+1`、`2+2`、`3+2`、`3+3`、`2+3+2`、`3+3+2`、`3+3+3` | 用 CSS Grid 或居中行布局。容器改变尺寸只更新视口，保持播放位置和变换 |
| 选中与定位 | 取消选中会暂停该路，并禁用它的进度条。底栏控制选中组，各路可独立拖动进度 | 保留。新增明确的“设为基准”和“对齐到此刻”，避免一次误拖改变全部视频 |
| 底栏 | 后退 5 秒、上一帧、播放 / 暂停、下一帧、前进 10 秒。全局速度为 0.25、0.5、0.75、1、1.5、2 倍 | 保留顺序与档位。增加基准帧号 / 时间跳转和键盘操作。输入框聚焦时不抢按键 |
| 声音 | 全局静音、总音量与每路音量相乘 | 首版默认只听基准路，减少重复录音的回声。随后恢复多路独立混音，音源可单独指定 |
| 画面 | 拖动平移、滚轮缩放 0.5～3 倍、水平镜像。复位只恢复位置和缩放 | 镜像轴经过画面中心，镜像后仍跟手拖动。以画面尺寸归一化保存位置，切换布局后维持对齐 |
| 双路重叠 | 仅加载两路时可开启。两组摇杆分别平移、滚轮缩放、双击回中，独立调透明度 | 保留双层控制，增加 A / B 标识和选层直拖。默认底层不透明、上层 50%。退回并排时恢复不透明显示，保留叠加参数 |
| 系统与设置 | 记忆窗口尺寸、托盘退出、编码进度、失败通知、全关键帧开关与临时目录 | 保留窗口恢复和错误反馈。设置使用 JSONC，建议存于安装目录下的 `data/settings.jsonc`。临时文件优先放在同一安装目录内 |

界面参考　[多路主界面][shot-grid] · [悬浮菜单][shot-menu] · [双路重叠][shot-overlap] · [设置][shot-settings]

### 哪些实现需要换掉

| 源码观察 | 对使用者的影响 | 重写决策 |
| --- | --- | --- |
| [上一帧][prev]、[下一帧][next] 调用 `skipTime(±1000/30)`，整数运算得到 33 ms | 在 60 FPS 下可能跨两帧，在 24 FPS 下可能仍停在原帧。转成全关键帧也无法修正时间步长 | 以基准视频的相邻显示帧时间戳步进 |
| [导入][add] 默认用 [FFprobe 抽查首秒][convert]，必要时用 `libx264 -g 1` 重编码并复制音频 | 首秒不能代表全片。长视频要等转码，额外占用磁盘 | 原片按需解码，缓存附近帧。只有不兼容或回退太慢时才考虑代理文件 |
| [视频表面][display] 将 VLC 的 RV32 数据复制到字节数组并创建 Skia 位图 | 增加多路播放时的复制和分配压力 | 解码、绘制留在 WebView2，避免原始像素经过 Rust IPC 或 Vue 响应式状态 |
| [播放按钮][pause] 汇总多个播放器状态，结束后连续调用两次播放，另有 [进度刷新标志][progress] | 暂停跳转、重播、增删视频时，按钮和画面容易不同步 | 一个会话时钟产生目标时间，进度与画面来自同一次定位结果 |

## 3. 用一次双路练习定义时间轴

### 3.1 用户操作

1. 添加参考录像 A 和练习录像 B，两路都显示首帧。选 A 为基准，默认监听 A。
2. 在 A 找到第一下明确的落拍并暂停。单独拖动 B，必要时用单路逐帧微调，找到对应落拍。点击“对齐到此刻”。
3. 打开重叠，把 B 镜像，按肩宽调整缩放和位置，调低上层透明度。画面复位不会清除时间对齐。
4. 以 0.5 倍速播放，到动作分叉处暂停。左右键逐帧，显示 A、B 各自的帧号及时间。切到 B 为步进基准后，可以看清 A 两帧之间 B 多出来的动作。
5. 跳到结尾复核。若开始对齐、结尾错开，再标第二个共同落拍，预览校正量并允许撤销。

### 3.2 时间与帧的约定

**会话时间**记为 `T`，每路源视频时间为 `tᵢ`。内部统一使用整数微秒。容器时间戳保留原始时基，先处理编辑列表和起始偏移，再从同一原点换算音视频，避免分轨归零抹掉原有声画差。

> `tᵢ(T) = round(anchorSourceUsᵢ + (T − anchorSessionUsᵢ) × rateᵢ)`

- 一个锚点确定固定偏移，默认 `rateᵢ = 1`。例如 A 在 12.000 秒落拍，B 在 12.420 秒落拍，则 A 到 15 秒时应显示 B 的 15.420 秒。界面直接显示“B 读取位置 +420 ms”。
- 两个锚点确定匀速差，`rateᵢ = Δ源时间 / Δ会话时间`。全局播放倍率改变 `T` 推进速度，单路校正倍率只改变该路映射。暂停、变速、切时钟都从当前时刻重新设起点。
- **逐帧**先暂停，找到基准路显示顺序中的前一帧或后一帧，再用其时间反算 `T`。其余选中路显示满足 `PTS[k] ≤ tᵢ < PTS[k+1]` 的帧。一次操作可以让某路保持或跨过一帧。按帧号跳转也走这条路径。
- **例子**　A 为 30 FPS，B 为 60 FPS，两者从零对齐。A 从第 0 帧前进到第 1 帧，B 显示第 2 帧。反过来以 B 为基准走到第 1 帧，A 仍在第 0 帧。帧号示例从 0 开始。
- **边界**　开始前显示“尚未开始”，结束后保留尾帧并静音。单路结束不阻断其余路，全部选中路结束后一次播放即可从组起点重播。基准路到边界时禁用越界步进，仍允许反向返回或切换基准。
- **选择**　取消选中冻结该路并停止出声，重新选中按原映射回到组时间。基准被移除时保留 `T`，顺延到下一条选中路。无选中路则暂停并禁用组控制。
- **单路调整**　底栏和主进度条移动整个组。拖单路进度条进入暂停预览，确认时重设该路锚点，取消则恢复。单独调整基准路时明确提示影响范围。

### 3.3 播放状态由谁决定

会话保留空闲、已暂停、播放中、定位中、已结束五种状态。每路另外记录加载、就绪、越界和失败，单路失败不会把会话切换成错误状态。

| 事件 | 会话如何变化 |
| --- | --- |
| 首次加载 | 首帧就绪后进入已暂停。播放中追加素材，原有视频继续，新路追到当前组时间后加入 |
| 逐帧或拖动 | 保存目标时间和操作后的预期状态，进入定位中。逐帧完成后保持暂停，拖动主进度条完成后恢复拖动前的播放状态 |
| 定位中再次操作 | 新目标覆盖上一次请求。用户此时按暂停，定位完成也保持暂停。过期回调无权改写进度 |
| 全部结束或移除 | 选中组全部结束时进入已结束，重播先定位到组起点。移除最后一路后回到空闲并释放资源 |

## 4. 技术架构与模块边界

~~~text
Vue 工作区 ── 操作意图 ──► TypeScript 会话控制器 ──► 时钟 / 选中组 / 定位批次
     ▲                           │                         │
     └── 状态摘要、进度、错误 ─────┘                         ▼
Rust 文件句柄 ── 压缩数据块 ──► 主线程读取桥 ──► 媒体 Worker（解封装、索引、解码）
                                                     ├─ VideoFrame → Canvas
                                                     └─ PCM → Web Audio / 对齐分析
~~~

| 建议位置 | 负责 | 关键约束 |
| --- | --- | --- |
| `src/features/workspace/` | 工作区、单路面板、重叠控制、底栏、快捷键、错误反馈 | Vue 只订阅状态摘要。布局切换不销毁媒体实例 |
| `src/core/session/` | 选中组、基准路、时间映射、播放状态、定位批次号 | 纯 TypeScript，脱离 Vue 和 WebView 可测。只有会话控制器能修改组时间 |
| `src/media/` | 文件源适配、解封装、帧索引、解码器、缓存、渲染 | 一个 Worker 先管理多路独立解码器。按实测决定是否分池。禁止每帧触发 Vue 更新 |
| `src/audio/` | Web Audio 时钟、缓冲调度、增益、音频特征提取 | 所有路共享一个 AudioContext。分析任务可取消，不阻塞播放 |
| `src-tauri/src/media/` | 原生多选、只读句柄、按范围读取、释放、文件变化检测 | Rust 保管真实路径。前端使用不透明资源 ID。区分同一资源和多个播放实例 |
| `src-tauri/src/settings/` | 管理安装目录内的 JSONC 设置、窗口状态和版本迁移 | Rust 统一校验写入位置，保存时保留注释。缓存和设置分开管理 |
| `src-tauri/src/alignment/` | 可选的音频特征匹配计算 | 先通过测量决定计算是否移至 Rust。跨 IPC 传紧凑特征或结果 |

### 4.1 文件访问与解封装

1. 用 Tauri dialog 在 Rust 侧选择文件并注册只读句柄。接口建议为 `open_media`、`read_range(id, offset, length)`、`close_media`。校验窗口归属、范围、溢出、单次上限和并发数，释放时取消未完成请求。
2. 主线程通过 `invoke` 调用 Rust，以 [二进制 Response][ipc] 返回压缩数据块，再把 ArrayBuffer 转移给 Worker。由读取桥合并相邻请求、限制预取，避免整片读取和逐包 JSON。先测 IPC，若成为瓶颈再比较支持范围读取的本地协议。
3. 推荐先用 [Mediabunny 的 CustomSource][read] 接入 `getSize` 与 `read(start, end)`，区间右端不含。用 [EncodedPacketSink][sink] 获取包、随机访问点和解码配置。WebCodecs 本身不负责解析 MP4。保留解封装适配层，避免 UI 绑定具体库。
4. 同一文件可共享只读字节缓存和索引，各实例独立持有播放状态、解码上下文与变换。最后一个实例关闭再释放源。仅回收缓存清单中由本应用创建的文件。

### 4.2 精确逐帧与连续播放

| 操作 | 解码路径 |
| --- | --- |
| 打开 | 读取轨道、旋转、显示尺寸、时基和解码配置，调用 `VideoDecoder.isConfigSupported()`，再实际解首帧。音频单独检测。首帧就绪即可显示，后台补齐索引 |
| 建索引 | 同时保留解码顺序、显示顺序和可随机访问点。B 帧使两种顺序不同。按文件包的解码顺序送入，按 PTS 选择画面。对重复 PTS 保留稳定序号，无法唯一定位时明确提示精度限制 |
| 向前 | 优先取邻帧缓存，否则继续喂包，等目标显示帧输出。不能看到输入包时间超过目标就停止，后面可能仍有更早显示的 B 帧 |
| 向后或远跳 | 缓存未命中时找到目标之前可靠的随机访问点，重置并重新配置解码器，从该点顺序解到目标输出。必要时退到更早的访问点。接近文件末尾用 `flush()` 排空 |
| 快速拖动 | 拖动中合并请求，可先显示附近关键帧并标注预览。松手后精确定位。每次请求分配批次号，旧结果立即关闭。连续按键按目标帧累计，不能丢掉步数 |
| 多路提交 | 暂停逐帧时，等待同一批次各路命中目标或明确失败，再在同一次绘制中更新。连续播放允许跳过过期画面，暂停后必须补到准确帧 |
| 资源回收 | 同时限制 `decodeQueueSize`、待显示帧数和缓存总字节。淘汰或丢弃的 `VideoFrame`、`AudioData` 及时 `close()`。切换源与关闭时释放解码器、Worker 引用和文件句柄 |

按 [WebCodecs 规范][wc]，`flush()` 后下次解码需从关键块开始，不能每步调用。H.264 的 [AVC 配置][avc] 要让 `description` 与码流封装匹配。优先沿用解封装器返回的配置和包，避免自行混用 Annex B 和长度前缀格式。

**缓存取舍。** 一张 1920×1080 的 8-bit 4:2:0 图像按紧密排列约 3 MiB。九路各留 30 帧约 801 MiB，还没有计入解码器内部表面和画布。优先给基准路保留回退窗口，其余路按需解码。长 GOP 回退过慢时再评估短 GOP 代理，验证代理与原片的显示帧映射。

### 4.3 声音、时钟与画面

- 有声播放用 AudioContext 时间驱动会话，按音频 PTS 调度短 PCM 缓冲。无声时用单调时钟，绘制回调只负责呈现。恢复窗口、切换音源、暂停和跳转时取消旧排程并重建时间锚点。
- 首版用 `AudioDecoder` 解出 AAC。每路增益接总增益，静音不覆盖原音量。变速时音频消耗速率与该路时间映射一致。简单调播放速率会变调，需要保调时另测时间伸缩算法。
- 优先验证 Worker 内 OffscreenCanvas 2D，双层按固定顺序合成。画面先处理旋转和像素宽高比，再做等比适配、镜像、缩放、平移、裁剪和透明度。仅当测量表明合成受限时再引入 WebGL。
- 独立显示“正在定位”“音轨不可用”“解码器资源不足”等状态。音频失败仍可静音比较。资源紧张时先降低非基准路预取和绘制频率，必要时提示减少实时路数，保留暂停精确对比。

## 5. 自动对齐怎样帮助练习

**对齐音乐，保留动作差异。** 如果两个人在同一拍挥棒的时间相差 80 ms，这个差异正是使用者想看的。算法应根据伴奏找共同时间点，避免用人体或光棒轨迹修正动作早晚。现场扩声和收音距离也可能引入延迟，需要保留手动微调。

| 阶段 | 输入与计算 | 用户看到的结果 |
| --- | --- | --- |
| 手动锚点 | 任意两路的对应落拍。无声视频也能使用 | 偏移毫秒数、单帧微调、清除和撤销 |
| 同曲固定偏移 | 选参考音轨，分块下混、重采样、归一化，提取起音强度与频带能量。在重叠区做归一化互相关，用多段窗口复查候选峰 | 给出偏移、匹配区间和可信程度，支持试听及前后跳转核对 |
| 匀速差 | 在相隔较远的多个窗口寻找对应点，剔除离群点后拟合偏移和斜率。只有残差明显降低才建议调速 | 展示首尾偏差、速度变化百分比，用户选择仅平移或同时校速 |
| 剪辑或非匀速 | 找不到稳定映射时标出失配区间。后续评估受限的分段映射 | 保留已确认锚点，允许分段重新标记。首版不自动扭曲局部节奏 |

仅凭 BPM 或最强相关峰容易错开一拍、整小节甚至重复副歌。比较主峰和次峰、有效重叠长度、跨窗口一致性。出现近似候选时给出可试听的位置，不自动套用。多路各自对同一参考路分析，避免串联误差。切换逐帧基准不改变已确认的对齐结果。

**建议验收集**覆盖已知正负偏移、裁掉前奏、不同录音音量、观众噪声、重复副歌、约 1% 速度差、静音和不同歌曲。统计偏移绝对误差、首尾残差及错误高置信率。先要求干净同源样本误差不超过一帧，静音和无关样本拒绝自动应用，再用真实练习录像校准阈值。

## 6. 格式、Windows 环境和发布

| 素材或环境 | 支持策略 |
| --- | --- |
| MP4 / H.264 / AAC-LC | 首批验证目标。分别探测容器、视频、音频和首帧输出，错误信息显示具体失败环节 |
| 手机 MOV、HEVC、HDR、竖屏 | 优先收集真实样片。MOV 容器能打开不代表内部编码可解。检查旋转、色彩、10-bit 配置和设备能力。暂无法保证颜色时提示用户 |
| MKV、AVI、FLV、WMV | Legacy 的文件选择器接受这些扩展名。新版按解封装器与轨道编码组合逐项验证。无法识别容器时不把问题归为显卡故障 |
| 兼容性工具 | 若码流已支持，可先考虑无损重封装。只有确实不支持解码或定位代价过高时再提供可选转码。首版不内置 VLC 或 FFmpeg，不覆盖原件 |
| WebView2 | 在开发与安装版中分别检查安全上下文、Worker、解码配置、Canvas 与音频输出。记录 Runtime 版本。若安装版来源影响能力，核实 [WebView2 来源策略][wv] 和 Tauri 的 `useHttpsScheme`，发布前固定来源 |
| 权限与打包 | 从现有 [权限文件](../src-tauri/capabilities/default.json) 和 [桌面配置](../src-tauri/tauri.conf.json) 出发，只开放所需 API。首个 WebView 创建前优先指定安装目录内的数据路径。验证部署、升级和移除时的写入，区分可配置路径和不可避免的系统行为 |
| 许可 | [Legacy 使用 GPLv3](https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/LICENSE)。迁移代码、图标或打包第三方二进制前分别核对授权。Mediabunny 试验版本标注 MPL-2.0，发布时保留相应许可与声明 |

## 7. 里程碑和验收

| 顺序 | 可演示成果 | 通过条件 |
| --- | --- | --- |
| M0　桌面链路 | 用 Tauri 原生选择一段 MP4，由 Rust 分块读入 Worker，在窗口显示首帧 | 开发和安装版都能打开中文路径与大文件，读取量可观测，不整片加载。关闭后文件可立即移动 |
| M1　单路帧浏览 | 前后逐帧、帧号跳转、拖动和首尾定位 | 对照离线生成的帧时间表，覆盖 24、29.97、30、60 FPS、VFR、B 帧和长 GOP。连续前进再后退回到原帧，跨关键帧不丢帧 |
| M2　双路练习 | 手动锚点、选中组、基准路、并排 / 重叠、镜像、缩放、透明度、一路声音和变速 | 完成第 3 节练习。抽查 100 个目标时刻，两路均命中预期显示帧。切换布局不重开文件，拖动后不闪回旧帧 |
| M3　多路回归 | 支持九路布局、多路混音、设置和错误恢复 | 以 1 / 2 / 4 / 9 个独立文件分档测试。反复增删、切换、重播，跟踪句柄和内存。超负荷可降级且仍能准确暂停 |
| M4　音频辅助对齐 | 同曲偏移估计、试听、确认、撤销、匀速差修正 | 对已标注片段报告误差和误匹配，低置信度保留人工决定。确认后仍可逐帧微调 |
| M5　发布 | 发行包、兼容性说明、故障诊断与许可清单 | 干净环境验证写入边界、JSONC 迁移与升级。公布实测素材组合、已知限制、缓存位置与清理方式 |

**首个迭代建议只做 M0 和 M1。** 先把“读取文件 → 首帧 → 跳到第 30 帧 → 回到第 29 帧 → 关闭文件”做成可重复测试。用关键帧位于第 30 帧的样片，这一步可以直接检验跨 GOP 回退。

### 把旧版故障转成回归用例

- [v1.0.6](https://github.com/lolicer/WotaScope-Legacy/releases/tag/v1.0.6)　播放中添加视频，按钮、选中状态与画面一致。
- [v1.0.9](https://github.com/lolicer/WotaScope-Legacy/releases/tag/v1.0.9)　同一路径打开两次，移除一路不影响另一路。拖动到片尾再播放，界面不挂起。
- [v1.0.17](https://github.com/lolicer/WotaScope-Legacy/releases/tag/v1.0.17)　暂停后跳转立即刷新进度。保存无效窗口尺寸后，下次启动仍可见。损坏视频给出可理解的错误。
- [主分支最后一次修复](https://github.com/lolicer/WotaScope-Legacy/commit/93b604ce810bab35cbe917c98eb599e3cb800096)　两个应用窗口或实例同时运行，音量和静音互不影响。

### 建议的性能记录

在同一台机器、同一批独立文件上分别记录冷启动到首帧、缓存命中和跨 GOP 回退的 P50 / P95、连续播放丢帧率、音画偏差、各路目标时间误差、内存和显存峰值。持续播放至少 10 分钟，重复导入移除 20 轮。暂停定位以命中正确帧为硬条件，实时播放按分辨率、编码、帧率与硬件分档给出结论。

## 附录 A 本机 WebView2 可行性验证

**环境** Windows 11，i7-12700H，WebView2 Runtime 158.0.4370.61，Mediabunny 1.66.8。通过独立 WebView2 宿主的本地 HTTPS 虚拟域运行模块 Worker。FFmpeg 只用于生成测试图案和静音轨，ffprobe 用于离线核对。未指定硬件加速模式，无法据此判断是否使用硬件解码。

### A.1 帧顺序及回退

用两段 320×180、约 2 秒、GOP 长度 30 的 H.264 MP4 做测试。两段均由 FFmpeg 的 `testsrc2` 生成，使用 libx264、yuv420p、最多 3 个连续 B 帧，关闭场景切换插入关键帧。第一段用 30000/1001 FPS 并附加 48 kHz 双声道静音。第二段从 60 FPS 输入中隔帧保留前一秒，后一秒全保留，按原时间戳输出 VFR。

Worker 使用内存中的 `CustomSource`、`EncodedPacketSink`、`VideoDecoder` 和 OffscreenCanvas 2D。先完整顺序解码，再从目标处或之前的关键包重新解码到结尾，比较目标时间戳和画布像素抽样校验值。

| 样片 | 输出 | 与 ffprobe 的逐帧时间差 | 逆向抽查 |
| --- | --- | --- | --- |
| 30000/1001 FPS，42 个 B 帧，AAC-LC 静音 | 60 帧，另有 95 个 AudioData 输出 | 最大约 0.67 μs | 第 59、31、30、29、1、0 帧，6/6 一致 |
| 前 1 秒 30 FPS、后 1 秒 60 FPS，61 个 B 帧，无音轨 | 90 帧 | 最大约 0.67 μs | 第 89、31、30、29、1、0 帧，6/6 一致 |

第一段的前四个输入包 PTS 依次为 `0、133466、66733、33366` μs，解码输出前四帧则为 `0、33366、66733、100100` μs。这个差别直接说明了为什么要保留解码顺序和显示顺序。这里测量的是时间戳换算误差，不能用它推断屏幕呈现或多路同步精度。

### A.2 多路解码与缩放绘制

使用同一段 1280×720、30 FPS、3 秒的 H.264 测试图案。先解封装到内存，在同一 Worker 内创建独立解码器，队列阈值为 8，每路输出 90 帧并绘制到各自的 426×240 离屏画布。预热一次，每档测三次，不按实时播放节奏限速。

| 并发解码器 | 三轮完成耗时（ms） | 中位数（ms） | 每轮总输出 |
| --- | --- | --- | --- |
| 1 | 121 / 102 / 99 | 102 | 90 帧 |
| 2 | 210 / 202 / 190 | 202 | 180 帧 |
| 4 | 379 / 411 / 391 | 391 | 360 帧 |
| 9 | 862 / 898 / 862 | 862 | 810 帧 |

**结论边界**　本机可用这条技术路线解码两类样片，并在短时测试中并发创建九个解码器。测试共用一份压缩数据，未覆盖 Tauri IPC、真实文件随机读取、窗口合成、声卡播放、九路独立录像或长期稳定性。它为 M0 提供选型依据，不能替代 M2、M3 的验收。

## 附录 B 资料索引

- [Legacy README](https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/README.md) · [布局规则](https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/composeApp/src/jvmMain/kotlin/pers/lolicer/wotascope/components/layoutSet/LayoutSet.kt) · [单路状态与全局音量](https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/composeApp/src/jvmMain/kotlin/pers/lolicer/wotascope/status/MediaPlayerListStatus.kt)
- [W3C WebCodecs][wc] · [AVC 编码注册说明][avc] · [Web Audio API](https://www.w3.org/TR/webaudio/)
- [Mediabunny 文件源与轨道][read] · [媒体包读取与定位][sink] · [包与 WebCodecs 转换](https://mediabunny.dev/guide/packets-and-samples)
- [Tauri 调用 Rust 与二进制返回][ipc] · [WebView2 本地内容与安全上下文][wv]

[prev]: https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/composeApp/src/jvmMain/kotlin/pers/lolicer/wotascope/components/bottomController/components/RewindButton.kt#L50
[next]: https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/composeApp/src/jvmMain/kotlin/pers/lolicer/wotascope/components/bottomController/components/FastForwardButton.kt#L55
[add]: https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/composeApp/src/jvmMain/kotlin/pers/lolicer/wotascope/components/titleBar/components/AddButton.kt#L66-L122
[convert]: https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/composeApp/src/jvmMain/kotlin/pers/lolicer/wotascope/utils/ExecUtils.kt#L45-L110
[display]: https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/composeApp/src/jvmMain/kotlin/pers/lolicer/wotascope/components/singleVideoPanel/VideoDisplay.kt#L134-L173
[pause]: https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/composeApp/src/jvmMain/kotlin/pers/lolicer/wotascope/components/bottomController/components/PauseButton.kt#L120-L161
[progress]: https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/composeApp/src/jvmMain/kotlin/pers/lolicer/wotascope/status/PositionStatus.kt
[shot-grid]: https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/images/img_main.png
[shot-menu]: https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/images/img_main_opt.png
[shot-overlap]: https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/images/img_overlap.png
[shot-settings]: https://github.com/lolicer/WotaScope-Legacy/blob/93b604ce810bab35cbe917c98eb599e3cb800096/images/img_settings.png
[wc]: https://www.w3.org/TR/webcodecs/
[avc]: https://www.w3.org/TR/webcodecs-avc-codec-registration/
[read]: https://mediabunny.dev/guide/reading-media-files
[sink]: https://mediabunny.dev/guide/media-sinks
[ipc]: https://v2.tauri.app/develop/calling-rust/
[wv]: https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/working-with-local-content
