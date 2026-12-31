---
layout: post
title: "Granola 和 Wispr Flow 朴实无华的商战"
description: "拆解 Granola 与 Wispr Flow 的 macOS 客户端，梳理两家如何从互补走向功能重叠，不拉机器人进会议室是怎么录音的，以及 Granola 写进代码里的单向黑名单。"
headline:
modified: 2026-12-31
category: "genai"
tags: ["genai", "agent", "macos"]
section: tech
imagefeature:
mathjax: false
chart: false
comments: true
---

2025 年，不少硅谷和伦敦的创业者与工程师在 Mac 上会同时安装两个 AI 工具：开会时用 Granola 静默整理纪要，日常写邮件、发 Slack 或给 Cursor 提需求时，按住键盘左下角的 `Fn` 键用 Wispr Flow 语音输入。两款产品边界清晰，许多用户甚至习惯打开 Granola 的记事本，再用 Wispr Flow 口述几行会议要点。

到了 2026 年下半年，这种互补关系在三个月内被打破。Wispr Flow 先推出了自己的会议记录功能，同样不往会议室里拉录音机器人，并向 Granola 付费用户提供最高一年的迁移额度；Granola 随后上线了全局语音听写，默认也绑定在 `Fn` 键上，并且对所有套餐免费、不限字数。同时安装两款软件的用户很快遇到了一个尴尬问题：按一次键说话，两款工具同时转写，同一句话被连续粘贴两遍。Wispr Flow 随后向用户发送邮件，说明如何在 Granola 的设置中关闭冲突的快捷键。

这轮竞争在公开层面表现为功能重叠和补贴迁移，但在两家发布的 macOS 客户端里，也能看到这场冲突留下的不少细节，甚至包括专门针对对方的进程内过滤逻辑。要看清这些设计背后的来龙去脉，得先从两家各自起步时的路线说起。

## 伦敦记事本和硅谷输入法

Granola 于 2023 年在伦敦成立。创始人 Chris Pedregal 此前创办过拍照解题应用 Socratic，2018 年被 Google 收购；另一位联合创始人 Sam Stephenson 是产品设计师。Chris 在 *Platformer* 和 *Generative Now* 等播客中多次解释过不做会议机器人的原因：传统工具会往 Zoom 或 Google Meet 房间里拉入一个名为 `AI Notetaker` 的虚拟参会人，参会者看到角落里多出一个不发言的账号，谈话容易变得拘谨。因此 Granola 从一开始就选择在用户电脑本地静默录音，鼓励用户在会中随手记录要点，会后再结合转写扩写成结构化纪要。

Wispr Flow 于 2021 年在硅谷成立，联合创始人是斯坦福同寝室友 Tanay Kothari 和 Sahaj Garg。成立后的前三年，团队主要研发默声手环和神经接口硬件。两人在 *Notable Perspectives* 和 *Village Global* 播客中提到过 2024 年的转型：原本只是为硬件项目搭建的软件语音测试工具，内部使用后发现独立需求非常明确，于是决定停止硬件研发，转向全局语音输入法，目标是把口述转文字做到基本无需手动修改（zero-edit）。

两家产品在 2026 年下半年迎来了正面重叠。

2026 年 8 月 5 日，Wispr Flow 在 macOS 上线 Flow Notetaker（9 月扩展至 Windows）。该功能同样不在会议室中引入机器人账号，并附带了 Granola 历史笔记导入工具。与此同时，Wispr Flow 推出“Granola Switch”迁移活动：付费的 Granola 用户上传订阅凭证，即可获得覆盖剩余会期、最高一年的免费 Wispr Flow 订阅额度。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/granola-vs-wispr-flow/overlap-notetaker.png' | relative_url }}" alt="会议纪要界面对比：左为 Granola，右为 Wispr Flow 新增的 Flow Notetaker" width="1600" height="680">
	<figcaption>会议纪要界面对比：左为 Granola，右为 Wispr Flow 新增的 Flow Notetaker</figcaption>
</figure>

两个多月后的 10 月 29 日，据 TechCrunch 报道，Granola 推出了系统级全局听写功能 Voice Typing，默认同样绑定 macOS 的 `Fn` 键。Wispr Flow 的免费版设有每周字数上限，付费订阅为每月 18 美元，而 Granola 将这一功能面向所有套餐免费开放且不限字数，直接覆盖了 Wispr Flow 的核心付费场景。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/granola-vs-wispr-flow/overlap-voice-typing.png' | relative_url }}" alt="听写风格设置对比：左为 Wispr Flow，右为 Granola 新增的 Voice Typing" width="1600" height="680">
	<figcaption>听写风格设置对比：左为 Wispr Flow，右为 Granola 新增的 Voice Typing</figcaption>
</figure>

由于两款应用同时监听 `Fn` 键，不久后 Reddit 和 X 上的共同用户陆续反馈出现了“双倍听写（double dictation）”：按住快捷键说话时，两款应用会同时转写并先后插入两段文本。Wispr Flow 随后向用户发送了排查邮件，详细说明如何在 Granola 设置中关闭冲突的热键，并在客户端内加入了相应的设置跳转提示。

顺着 Wispr Flow 本地数据库表结构的演进时间线，可以清楚地看到双方的功能边界是如何逐步交汇的。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/granola-vs-wispr-flow/timeline-expansion.png' | relative_url }}" alt="Wispr Flow 与 Granola 产品功能扩张时间线" width="1344" height="756">
	<figcaption>Wispr Flow 与 Granola 产品功能扩张时间线</figcaption>
</figure>

从 2024 年 5 月的语音听写，到 2025 年引入屏幕上下文读取，再到 2026 年 4 月加入日历与会议表、7 月建立 Granola 历史会议导入队列，以及年底支持共享幻灯片记录，Wispr Flow 逐步补齐了会议场景的完整链路。另外，在 2024 年放弃默声手环转向纯软件之后，其 Mac 客户端如今又加入了蓝牙麦克风戒指的支持，允许用户免按键发起听写。

Granola 这边也出现了相似的扩展。团队此前曾公开强调克制，希望避免唤醒词、传统听写和显眼的会议存在感。但当前的客户端中已经包含这些能力：除了全局听写（粘贴后还会持续比对 30 秒内用户是否手动修改）以及在视频会议画面上叠加水印的虚拟摄像头，安装包还内置了一个 1.1 MB 的 ONNX 唤醒词模型。2026 年底依然在端侧看到 ONNX 略显复古，但考虑到模型体积很小，且需要在 Electron 中同时兼容 macOS 和 Windows，ONNX Runtime 仍然是比较稳妥的工程选择。

## 不拉机器人进会议室，是怎么录音的

Otter、Fireflies 等早期会议工具通常采用云端机器人方案：在服务器上启动无头客户端，通过会议链接加入 Zoom 或 Google Meet 房间。这种方式会引入一个额外账号，遇到等候室需要主持人放行，也无法覆盖没有会议链接的线下沟通或 Slack Huddle。

Granola 和 Wispr Flow 绕开了会议平台的服务端。无论通话发生在哪个应用里，其他参会者的声音最终都会经由用户电脑的耳机或扬声器播放。因此在本地同时采集两路音频即可：一路通过麦克风录制本人发言，另一路截取系统即将输出的声音。这一方案不依赖 Zoom 或 Teams 的平台接口，在线上和线下场景中都能工作。

具体实现上，两家都直接用了 Electron 内置的系统回环音频接口，没有另写底层音频驱动。真正影响用户权限弹窗的，是 macOS 在 14.4 前后提供了两套不同的系统接口：

- **macOS `14.4` 及以上（`MacCatapSystemAudioLoopbackCapture`）**：对应苹果新增的 **CoreAudio Process Tap** 接口。此前 macOS 没有将“录制屏幕画面”和“录制系统声音”拆开，新版系统完成了分离，应用只需弹出独立的“允许获取系统音频”请求，不必再申请权限更敏感的“屏幕录制”。
- **macOS `13.0` 到 `14.3`（`MacSckSystemAudioLoopbackOverride`）**：旧版系统缺少独立的音频捕获接口，只能借用 **ScreenCaptureKit**（屏幕捕获框架）发起抓屏流，拿到数据后丢弃视频帧、仅保留音轨。这也是老版本 macOS 用户安装这类工具时仍会看到屏幕录制权限弹窗的原因。

不过，省去会议机器人也意味着放弃了会议平台原本提供的三项能力。传统会议机器人以参会者身份接入 Zoom 或 Teams 服务器，平台服务端本来就掌握每个人的独立音频流和账号信息，也能直接在房间里弹出录音提示，机器人通过接口就能拿到。改走本地系统回环后，客户端只能接到电脑声卡的最终输出：所有远程参会者的声音已经被会议软件混成了一条音轨，平台不会把人名和当前发言状态透传给第三方应用，也不会替它向房间广播录音提醒。于是分轨处理、说话人识别和合规告知这三件事，都得靠客户端自己补齐。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/granola-vs-wispr-flow/local-audio-pipeline.png' | relative_url }}" alt="不拉机器人进会议室的本地双路录音与说话人对齐流程" width="1344" height="756">
	<figcaption>不拉机器人进会议室的本地双路录音与说话人对齐流程</figcaption>
</figure>

### 外放串音与回声

如果参会时没有佩戴耳机，远程参会者的声音从扬声器播放出来后，会在几十毫秒内被旁边的麦克风再次录下。若不加处理，两路音轨里都会混入对方的语音，转写结果会出现重复，甚至将他人的发言归到本人名下。

Granola 在音频处理线程中将麦克风和系统回环拆开处理，并按场景控制回声消除、降噪和自动增益。客户端还实现了耳机状态判断：检测到用户佩戴耳机时，会自动关闭回声消除。因为耳机场景下不存在外放串音，继续启用回声消除反而容易损伤正常人声的尾音。

### 混合音轨中的说话人识别

Zoom 机器人能直接从服务端拿到每个人的身份，但本地抓到的系统回环只是所有远程声音混在一起的一条音轨，线下开会时笔记本麦克风也会录下同一间屋子里的所有人。线下场景里，Granola 会在本地跑一个轻量的声纹模型，提前记住机主的声音，把麦克风里的片段和本人声纹比对，先区分出哪些话是自己说的、哪些是旁边同事说的。

线上视频会议则靠看会议窗口补齐人名。远程音轨有新发言时才会触发检查，遇到空白画面或者窗口正在移动就直接跳过。具体过程如下：能从无障碍树读到发言人就不截屏，读不到就截一张会议窗口图，按 Zoom、Google Meet 和 Teams 各自的高亮边框颜色找到发言框，裁出名字区域在本地识别，实在认不清才把压缩图发给云端视觉模型兜底，并把认出来的人缓存下来。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/granola-vs-wispr-flow/speaker-attribution-flow.png' | relative_url }}" alt="Granola 线上会议说话人识别流程" width="1344" height="756">
	<figcaption>Granola 线上会议说话人识别流程</figcaption>
</figure>

视频会议软件的发言边框通常比人开口慢半拍，Zoom 大约半秒，Meet 和 Teams 接近 1 秒。画面认出说话人后，Granola 会往前倒推，把过去最多 30 秒内还没标出身份的转写一并补上；如果亮框的是机主自己，就直接忽略，免得把远程音轨标错。

### 合规告知与虚拟摄像头

在欧美不少企业中，法务要求录音前必须向其他参会者明确告知。在没有机器人头像进入房间的情况下，两家采取了类似的替代方案：开始录音后自动在 Zoom 或 Teams 的聊天窗口中发送一段告知文本。Granola 还会给参会者提供一个状态页，展示当前会议里谁在开启转录。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/granola-vs-wispr-flow/granola-watermark-transparency.png' | relative_url }}" alt="Granola 官方的会议转录提示页" width="1600" height="1000">
	<figcaption>Granola 官方的会议转录提示页</figcaption>
</figure>

在此基础上，Granola 还额外做了一套虚拟摄像头水印。macOS 不允许第三方应用直接劫持物理摄像头的画面流，所以它借用了苹果的 **CoreMediaIO（CMIO）Camera Extension** 框架，把自己注册成一个系统级的可选摄像头设备。这套机制由两部分配合完成：一个后台助手进程通过 `AVCapture` 打开真实摄像头，在每一帧画面角落合成水印角标（支持调整大小和背景透明度，图标可以在 Granola 标志或麦克风等样式间切换），再把处理好的帧送进系统扩展的输入流（Sink）；运行在沙盒里的系统扩展随后通过输出流（Source）把画面提供给 Zoom、Teams 或 Chrome。如果真实摄像头暂时没有送帧，扩展会输出一张内置的深灰噪点空闲图（中央带白色 Granola 标志），避免对方看到黑屏或报错。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/granola-vs-wispr-flow/granola-camera-watermark.png' | relative_url }}" alt="Granola 虚拟摄像头在视频画面角落叠加的转录水印" width="1600" height="900">
	<figcaption>Granola 虚拟摄像头在视频画面角落叠加的转录水印</figcaption>
</figure>

虚拟摄像头在日常使用里有个很常见的问题：用户开会时经常忘记手动切换镜头。Granola 的系统扩展会把“当前到底是哪个应用在调用虚拟摄像头”的状态回传给主程序，主程序再配合界面自动化逻辑，尝试自动把 Zoom 和 Teams 的视频源切到带水印的虚拟摄像头上。这里的前置条件写得比较谨慎：只有在目标会议软件正在占用麦克风、当前还没有切到 Granola 摄像头，并且系统中**恰好只有一个**其他物理摄像头正在工作时才会触发。如果没有摄像头在运行，它不会自作主张帮用户打开视频；如果有多个摄像头同时运行，它也会跳过切换，以免选错设备。条件满足后，自动化流程会打开会议软件的摄像头菜单，选中对应的水印摄像头，再关闭菜单。此外，企业管理员还可以在工作区设置里强制指定这个水印摄像头的安装截止日期。

## 两种 Electron 架构

两款产品都基于 Electron 构建。Electron 的优势是界面迭代快，一套前端代码可以同时覆盖 macOS 和 Windows；局限在于 JavaScript 无法直接访问操作系统底层能力，例如读取其他应用的窗口文本、监听全局快捷键、注册虚拟摄像头或接管输入法。涉及这些能力时，必须将 JavaScript 桥接到 Swift 或 C++ 编写的原生代码上。

这一步通常伴随着一个明确的工程取舍。将原生模块直接加载进 Electron 主进程，调用链路短、实现简单，但底层系统接口一旦异常崩溃，整个应用都会随之退出。将原生能力放进独立进程则能显著提高稳定性，代价是需要承担额外的进程间通信和跨平台维护成本。Granola 和 Wispr Flow 在这里走向了相反的两端。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/granola-vs-wispr-flow/architecture-comparison.png' | relative_url }}" alt="Granola 与 Wispr Flow 桌面端原生桥接架构对比" width="1344" height="756">
	<figcaption>Granola 与 Wispr Flow 桌面端原生桥接架构对比</figcaption>
</figure>

Granola 倾向于通过多进程隔离风险。其主界面体积较小，但拆分了 13 个后台子进程，把权限检测和本地小模型推理等任务隔离开来，并配合 23 个职责单一的原生功能模块。本地数据库启用了加密，虚拟摄像头扩展也运行在主程序之外，通过系统共享目录同步状态。某个原生模块崩溃时，只需重启对应子进程，不会中断正在进行的会议记录；缺点是进程数量较多，跨进程状态排查成本较高，且 macOS 和 Windows 需要各自维护一套原生模块。

Wispr Flow 则采取了集中化的设计。它将绝大部分业务逻辑、未加密的本地数据库以及音频编码保留在 Electron 核心层里，再把全部 macOS 底层操作收拢进一个独立的 7.7 MB Swift 原生助手（`Wispr Flow Companion.app`）。Electron 启动后拉起该进程，双方通过标准输入输出管道以 JSON 格式通信。

这种架构的优势在于跨平台边界清晰。Wispr Flow 使用同一份 JSON Schema 定义通信协议，再通过 `quicktype` 自动生成 TypeScript、Swift（macOS）和 C#（Windows）三端模型代码。上层 Electron 业务保持复用，切换操作系统时只需替换底层的原生助手进程；macOS 侧也可以直接使用纯 Swift 编写系统输入法、蓝牙连接和屏幕文字识别，减少 Node 原生胶水代码的维护负担。

## 屏幕上下文、上屏方式与语音管线

对于语音输入工具而言，语音识别只是整条链路中的一环。真正影响日常体验的还有三个问题：是否了解用户当前的输入语境、如何稳定地将文本写入光标位置，以及如何在延迟与模型成本之间取得平衡。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/granola-vs-wispr-flow/context-and-insertion.png' | relative_url }}" alt="Wispr Flow 上下文采集、流式推理与文本上屏流程" width="1344" height="756">
	<figcaption>Wispr Flow 上下文采集、流式推理与文本上屏流程</figcaption>
</figure>

### 读取前台窗口上下文

缺乏上下文时，语音识别很容易出错。例如在 Slack 中口述同事的英文名，或在 Cursor 中提及某个代码标识符，单纯依赖声学模型容易将专有名词改写为常见词汇；此外，商务邮件和日常聊天的行文风格也存在明显差异。

Wispr Flow 的做法是在用户按下 `Fn` 键时，由 Swift 助手读取当前前台窗口的**无障碍树（Accessibility Tree，简称 AX 树）**。AX 树原本是苹果为读屏软件（VoiceOver）提供的系统接口：在用户授予“辅助功能”权限后，外部应用可以查询当前活跃窗口、光标所在的输入框、光标前后的已有文本以及浏览器当前的网址。

但在实际工程中，Slack、Cursor 和 Chrome 等基于 Electron 或 Chromium 的应用，为了控制内存和性能开销，默认会关闭无障碍树。Wispr Flow 在识别到这类应用后，会主动向目标进程写入 `AXManualAccessibility` 属性，触发其开启无障碍树再提取文本。客户端甚至为每次听写分别保留了 7 类调试日志，用来追踪文本框上下文、粘贴校验和用户后续修改等环节，可见跨应用读取上下文涉及的边界情况相当复杂。

### 剪贴板粘贴与系统输入法上屏

早期桌面端听写工具普遍采用剪贴板中转方案：先暂存用户剪贴板中的原有内容，写入转写文本，模拟按下 `Cmd+V` 完成粘贴，再将剪贴板还原。

这种方案在多数场景下可用，但存在明显的边界问题。如果用户运行着剪贴板历史工具，每次语音输入都会留下额外记录；如果目标网页编辑器响应较慢，在尚未读取到内容前剪贴板就被还原，最终贴出的会是上一次复制的旧文本；部分终端应用也不遵循标准的粘贴快捷键。

Wispr Flow 除了保留剪贴板回退（并做了避免污染剪贴板历史的处理），还额外实现了一套基于苹果 **Input Method Kit（系统输入法框架）** 的直插路径。它将自身注册为类似系统拼音输入法的组件，直接向当前光标提交文本，全程不改动剪贴板。Granola 新推出的全局听写目前仍采用剪贴板粘贴方案，但在写入时标记为临时内容以避免进入历史记录，并在上屏后 30 秒内持续比对用户是否手动修正，用于评估识别质量。

### 云端路由与端侧模型

在云端与端侧的分工上，两款产品也有各自侧重。

Wispr Flow 对外强调 700 毫秒以内的端到端延迟。客户端启动后会先拉取动态配置以获取推理节点地址，便于后端在不强制客户端升级的情况下调整流量。传输协议优先使用长连接的 gRPC，遇到受限网络或代理环境时自动降级为 HTTP。其云端推理运行在 Baseten 上，客户端协议中已包含自研语音模型 `Canto` 从 `1.0` 到 `2.0` 的版本号；对接 Slack、Linear 和 Notion 的 MCP 扩展服务则托管在 Modal 上。客户端内置的 `fasttext` 语言识别模型并未用于实时听写，而是运行在已完成的会议记录上，用于统计非英语词占比。

Granola 在云端接入了更多备选方案。其音频流可在 Cloudflare 和 AWS 两条中继链路之间切换，同时内建了一项“影子实验”机制：在后台将同一段会议音频同步发送给另一家语音识别服务做对照，结果不展示给用户，仅用于横向评估准确率。目前的候选名单包含 Deepgram、ElevenLabs 以及 Grok 和三个版本的 AssemblyAI。Granola 后端多个微服务沿用了早餐配料的命名习惯，包括 `maple`（枫糖）、`pecan`（碧根果）以及 `cinnamon`（肉桂）和 `berry`（浆果）；会议检索采用 Turbopuffer，会后还支持通过 URL 协议将上下文直接移交至 `codex://` 或 `claude://`。端侧方面，除了前文提到的 1.1 MB 唤醒词模型，它还支持按需下载声纹模型和本地语音识别（`parakeet` 或 Metal 加速的 `whisper-server`），在流式输出时根据前后两次识别结果的前缀一致度确定稳定片段。至于用户笔记与转写内容的具体融合提示词，则保留在服务端，客户端仅负责将两者一并提交后端用于人名校正。

## 客户端里的黑名单

此前的公开讨论主要集中在 `Fn` 键冲突和迁移补贴上，但 Granola 的客户端里其实还带了一个专门针对 Wispr Flow 的过滤插件。在 macOS 上，同一家公司经过苹果公证的应用共用一个唯一的开发者签名标识，Granola 在初始化这个插件时，黑名单里只写了 Wispr AI 这一家。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/granola-vs-wispr-flow/denylist-flow.png' | relative_url }}" alt="Granola automation_denylist 对无障碍读取与合成输入的过滤路径" width="1344" height="756">
	<figcaption>Granola automation_denylist 对无障碍读取与合成输入的过滤路径</figcaption>
</figure>

该原生插件仅作用于 Granola 自身进程，既不修改 Wispr Flow，也不影响系统上的其他应用。具体逻辑分为三部分：

首先是拦截无障碍树读取。插件动态加载了苹果 `HIServices` 框架中的私有回调接口 `_AXSetAuditTokenIsAuthenticatedCallback`。每当外部进程尝试读取 Granola 窗口内的笔记、按钮状态或界面结构时，系统会先调用该回调进行校验。如果调用方签名属于 Wispr AI，无论用户是否在系统设置中向 Wispr Flow 授予了辅助功能权限，Granola 都会直接返回拒绝；若来自读屏工具或窗口管理器等其他应用，则照常交回 macOS 的系统授权机制判断。

其次是过滤模拟键鼠输入，但保留粘贴通道。插件替换了 Granola 窗口处理事件的 `NSApplication sendEvent:` 方法。每收到一次按键或点击事件，它会读取底层事件中标识来源进程的编号（物理键盘输入不会携带第三方应用的 PID）。若来源属于 Wispr AI，该事件会被直接丢弃。但在丢弃判断之前，代码明确放行了两类操作：按住 `Command` 加 `v` 的粘贴事件，以及左右 `Command` 键本身的状态变化。这种取舍相对克制：既阻止了对方向窗口读取会议内容或发送其他自动化操作，又避免影响同时安装两款软件的用户在 Granola 中通过 Wispr Flow 粘贴语音听写文本。

最后，插件还注册了一个退出事件监听器。如果外部进程发送系统指令要求 Granola 退出，插件不会拦截退出流程，但会将发送方的进程编号与开发者签名信息写入日志，用于后续排查异常退出的原因。

相比之下，Wispr Flow 的客户端里没有针对 Granola 的拦截逻辑。它应对这场竞争的方式很直接：一方面在检测到快捷键冲突时引导用户修改 Granola 设置，另一方面提供历史会议导入功能，通过 CSV 文件和 Granola 公开的 MCP 接口迁移数据，并不去触碰 Granola 的应用窗口。

## 这类工具的壁垒在哪里

这两家公司做到最后撞在一起，其实很好理解。只做语音输入，很难长期撑起十几亿美元的估值。Wispr Flow 往会议记录里做，用户每天待在软件里的时间更长，拿到的工作上下文也更全，续费才更有底气。反过来，Granola 只做会议纪要，一个人每天开的会就那么多，打开次数有限，纯会议总结也很容易被通用大模型替代。它把全局听写做成免费不限字数，一方面让自己变成全天都会用到的工具，另一方面也正好打在 Wispr Flow 靠付费订阅赚钱的地方。

不过两家真正难办的，是来自上下两头的挤压。下面有苹果这样的操作系统厂商：无障碍树、全局热键和系统音频回环本来就是系统层的东西，macOS 14.4 把系统音频捕获从屏幕录制里拆出来，已经能看出苹果自己在调整这套权限。如果后面 macOS 把够用的听写和会议转录直接做成系统自带功能，独立工具能卖钱的空间就会小很多。上面还有 general agent 和 personal agent。不管是记会议还是改口述文字，做的都是读上下文再生成结果。一旦通用助手把日历、邮件和本地文件接管下来，这两件事很容易就变成一个内置功能，大家未必还愿意为了某个单点功能单独交一份月费。

从前面的实现来看，这类桌面工具纯技术上的门槛其实不高。本地双路录音直接复用 Electron 现成的系统回环，客户端里用私有接口拦竞品也挡不住用户拿 CSV 或 MCP 把记录导走，macOS 升级后还得跟着维护。如果功能和模型能力都很容易被追平，最后能留住人的东西反而偏软，可能很大一部分就是品牌和使用习惯。开会时顺手点开 Granola，想口述一段话时习惯按住 `Fn` 键，这种高频动作里的顺手程度，系统默认功能和什么都想干的全能助手往往不容易做出来；再加上平时存下来的个人词典、历史会议和团队共享笔记，换工具的成本才会真正变高。两家急着互相补齐对方的功能，甚至在代码里提前设防，大概也是因为彼此都清楚，单靠某个功能赚钱的时间不会太长，得在系统和通用助手追上来之前，先把品牌和用户习惯建立起来。

## License

- This article is licensed under [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/).
- Please contact me for commercial use.
