---
layout: post
title: "小议 Browser Use 与桌面端 Computer Use 的演进"
headline:
modified: 2026-12-05
category: genai
tags: [genai]
imagefeature:
mathjax: false
chart:
comments: true
featured: true
---

> 本文内容主要基于对本地 Codex App（macOS ChatGPT 桌面端内置，build 30866）和 Ego Lite（闭源 Chromium 158 分支 + 开源 JS SDK）的静态逆向与源码观察。想到哪里写到哪里，顺便记录一下。

Browser Use 并不是一个新概念。从最早套一层 Playwright 或 Puppeteer 暴露几十个工具给模型，到后来纯靠截图和视觉坐标点屏幕，大家折腾了好几轮，但真正在日常桌面场景里用起来，速度慢、成功率低的问题一直没解决好。

最近花了一点时间，分别看了两个新一代桌面端的实现：一个是 OpenAI 的 Codex App，另一个是开源社区和创业团队在做的 Ego Lite。有意思的地方在于，这两者的技术路线几乎是反着来的——Codex 不改浏览器内核，在标准浏览器外面套了一层很重的运行时和 Swift Wasm；Ego Lite 则直接把 Chromium 158 fork 下来改了内核，外部反倒只留了一个几兆的命令行工具。

## 上一代方案为什么不太行

最直接的问题是工具爆炸和往返延迟。早期的做法习惯把浏览器能力拆成二三十个原子 MCP 工具，像 `click`、`type` 这类微操作各占一个接口。光是把这些 schema 放进上下文就已经很占地方了，更麻烦的是每做一步都要走一次完整的 LLM round-trip。填写一个带下拉框的表单，或者翻几页表格找一条记录，很容易就变成十几轮来回交互。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/browser-use-evolution/gen1_vs_codeact.png' | relative_url }}" alt="原子 MCP 工具多轮往返与 Code-Act 单轮执行对比" width="1376" height="768">
	<figcaption>原子 MCP 工具多轮往返与 Code-Act 单轮执行对比</figcaption>
</figure>

第二个问题出在页面表示上。如果直接把完整 HTML 丢给模型，现代 SPA 动辄几万 token 的嵌套 `<div>` 会很快占满上下文，其中绝大部分都是和交互无关的布局节点。后来不少人转向纯视觉路线，每步截一张图让模型猜坐标，但小图标和密集表格的点击精度不够稳，视口外的内容也看不到，每轮还要额外消耗视觉 token，延迟和成本都很可观。

第三个问题来自浏览器本身的复杂性。真实网页里到处都是跨域 `iframe` 和多层嵌套的 `Shadow DOM`，还有各种反爬和风控逻辑会直接忽略网页脚本发出的合成点击（`isTrusted: false`）。同时，页面弹一个原生的 `alert`/`confirm` 就会把渲染线程卡死，点一下 `<input type="file">` 唤起系统原生文件选择框直接让自动化流程挂住，点击之后没等导航或异步请求落定（settle）就急着抓下一帧，拿到的大概率还是过期状态。

最后还有两个经常被忽略的问题：上下文压缩（compaction）和安全性。长对话触发 compaction 之后，模型很容易丢失前面注入过的浏览器用法，开始编造不存在的 API；而在安全层面，如果直接把用户已经登录了各种账号的浏览器通过原始 CDP 暴露给 agent，网页里藏一段 prompt injection，就可能读取并带走 cookie，或者直接触发不可逆的提交。

## 现在的基本流程，以及模型和工程的边界

Codex 和 Ego Lite 底层差异很大，但单轮交互的主链路高度一致，模型侧和工程侧的边界如下：

- **Snapshot（工程侧抓取 → 喂给模型）**：本地运行时先去读取当前页面状态，把原始 DOM 或当前视口里可见的节点（包括跨 `iframe` 内容），压缩成一份带着短数字编号（比如 `42` 或 `@e42`）的轻量文本树，连同按需加载的接口文档和页面元信息，一起放进上下文里喂给模型。
- **Plan / Code-Act（模型侧推理）**：模型不再输出“点一下按钮 A”这种单个原子工具调用，而是直接写一小段 JavaScript 代码——把点击、输入和局部循环或等待组合在一次返回里。
- **Grounding（工程侧确定性执行）**：这里的 grounding 不是视觉模型猜像素位置，而是本地确定性代码。当模型写的 `click(42)` 进入本地运行时，引擎先拿着编号在本地缓存的快照映射表里反查到对应的底层节点，然后自己穿透 `Shadow DOM` 和跨进程 `iframe`（OOPIF），把目标元素滚进视口、做命中测试（hit-test），算出真实可点击的屏幕坐标。
- **Act & Bridge（工程侧）**：拿到坐标和目标后，引擎通过 CDP 或浏览器内核的 IPC 通道，从宿主层注入带 `isTrusted: true` 标记的真实输入事件，绕开页面对伪造事件的拦截。如果中途撞上原生弹窗、文件上传或下载，同样由底层协议直接拦截桥接，不让系统模态框把流程卡死。
- **Settle & Observe（工程侧 → 下一轮喂给模型）**：动作发出后，运行时不会立刻返回，而是自动等待页面导航或异步加载完成，再采集一份新的 snapshot（或者只算前后 diff），作为这段 JS 执行的返回值写回上下文，进入下一轮循环。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/browser-use-evolution/browser_use_loop.png' | relative_url }}" alt="Browser Use 单轮执行链路与模型/工程边界" width="1376" height="768">
	<figcaption>Browser Use 单轮执行链路与模型/工程边界</figcaption>
</figure>

## 模型接口和上下文怎么喂

两家都放弃了原子 MCP 工具，转向了 Code-Act，但在运行时生命周期和文档加载上选了完全不同的路线。

Codex App 正在从早期的 `node_repl` 往统一的 `cua_repl` 迁移，底层都是一个大约 22 MB 的 Rust 编译二进制文件。模型侧看到的浏览器工具极其克制，核心就一个常驻内存的 JS REPL（提供 `js` 和 `js_reset` 两个入口），外加一个宿主钩子 `turn_ended` 在每轮结束时负责清理现场——清除临时剪贴板，关掉未标记保留的临时标签页，并断开 CDP 调试连接。因为进程是常驻的，模型在上一轮声明的顶层变量和页面句柄下一轮还能接着用。

Ego Lite 的做法更简单，它甚至不走 MCP，而是直接复用宿主 agent 手里本来就有的 Shell 工具，靠 `ego-browser nodejs <<'EOF' ... EOF` 跑一小段脚本。每次调用默认起一个短生命周期的嵌入式 Node v26 进程，通过 Chromium 的 Named Mojo IPC（`ipcz`）直接和内核通信，把传统方案里容易被端口扫描和抢占的 `--remote-debugging-port` 彻底去掉了。因为默认进程跑完即退，跨轮次的标签页句柄和元素引用状态，靠的是本地一份 append-only 的版本化 JSON 账本来持久化，这样顺便还能避开 Windows 上文件重命名和锁冲突的常见问题。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/browser-use-evolution/codex_vs_ego_arch.png' | relative_url }}" alt="Codex App 与 Ego Lite 整体架构与安全边界对照" width="1376" height="768">
	<figcaption>Codex App 与 Ego Lite 整体架构与安全边界对照</figcaption>
</figure>

文档加载和防错方面，Codex 维护了一套三层渐进式文档机制：一类是在首次绑定浏览器时自动注入一次，并在会话内去重；一类是按需检索（比如文件上传或排障文档）；还有一类是按能力拆分，在调用涉及 CDP 或鉴权的高敏 RPC 之前作为前置条件强制校验是否读过对应文档。比较实用的一点是它专门处理了 compaction 之后上下文丢失的问题：系统提示里明确交代，如果模型发现上下文是以历史任务摘要开头的，先调用 `await cua.rewriteDocumentation()` 把之前加载过的文档重新输出一遍。此外，Codex 把当前打开的标签页列表作为环境状态放进 `<in-app-browser-context>` 标签时，会显式标成不可信输入（untrusted），提醒模型不要把网页标题当成用户指令；用户在对话里 `@Tab` 引用的页面，如果中途 URL 或标题发生了跳转漂移，也会直接 fail-closed 报错。

Ego Lite 的文档设计更偏向“适配任意第三方 agent”。它的常驻 `SKILL.md` 只有 36 行，核心只教模型一件事：先跑一遍 `ego-browser skill`。这个命令会从 C++ 二进制里输出一份按当前操作系统裁切过的 333 行使用手册，末尾还特意带了一行带版本号的哨兵标记，好让模型在输出被截断时能第一时间察觉。在运行时里，`help()` 的内容和唯一一份 `PUBLIC_API_SCHEMA` 绑定，甚至对废弃旧用法还用 `acorn` 解析 JSDoc AST 来给提示。

Ego Lite 还在运行时里加了一组防模型幻觉校验。大模型写浏览器脚本最常犯的一个错，就是把运行在 Node 里的控制代码和跑在页面里的 DOM 代码混为一谈，随手就在外层写了 `document.querySelector` 或者 `localStorage`。Ego Lite 直接在外部全局作用域拦截了这些访问，一旦触发就明确报错让模型放进 `page.evaluate()` 里执行；对于被旧版技能提示词带偏、写出已废弃接口的模型，也套了层 Proxy 直接点名纠正。同时它把业务输出全部先缓冲起来，一旦这一轮因为用户手动接管或安全策略触发了 Hard Stop，直接把缓冲里的业务日志丢弃，避免半截日志误导模型在错误的状态下继续重试。

## 感知层：Swift Wasm 与魔改 Chromium

两套系统分歧最大的地方在感知层。Codex 在 JS bundle 里内置了一个 4.08 MB 的 Brotli 压缩文件 `browser-accessibility.wasm.br`，解压后是 20.2 MB 的 WASI 模块，源码来自 OpenAI 内部的 Swift 基础库 `ComputerUseCore`。

它在运行时双向工作：

- 第一步，Node 层先通过 CDP 拉取原始页面结构，包括 `Page.getFrameTree`、`DOMSnapshot.captureSnapshot` 以及跨 `iframe` 的无障碍树。这里硬卡了一个时间预算——整页最多 1000ms，单个 `iframe` 最多 500ms，防止某个加载缓慢的广告 frame 拖慢整轮交互。
- 第二步，Node 层把抓到的原始 JSON，连同上一轮留下的 `Revision` 句柄指针，一起喂进 Wasm 模块。
- 第三步，Swift 内核在 Wasm 里完成整套清洗逻辑：把 Web 节点映射成 `AXHeading` 或 `AXButton` 这类 macOS 风格的 AX 角色，拍平无意义的布局包装层，关联表单标签和标题，分配紧凑的数字编号。最关键的是，它会拿当前树和上一轮的 `Revision` 直接算一遍**结构化的树级 diff**（分别标出节点的变更、新增和删除，只有首次读取或显式禁用 diff 时才输出全量）。真正喂给模型的，就是这小段头部元信息加上 diff 文本；而如果某个操作报错，运行时会自动补抓一份新快照附在错误里返回。
- 第四步，算完之后，这个 `Revision` 对象并不销毁，而是继续留在 Wasm 的线性内存里（靠 JS 的 `FinalizationRegistry` 做回收）。等模型下一轮返回 `click(42)` 或 `setValue(42, ...)`，JS 运行时再反过来调 Wasm 导出接口，拿着 `Revision` 和 `42` 查出底层精确的 frame 与节点身份，核验控件是否可编辑，然后再交给 CDP 去发真实输入。

局部页面刷新后，喂给模型的 diff 文本大致如下（示意）：

```text
Browser tab: tab-1, Title: "Checkout", URL: "https://example.com/cart"
~ [18] AXTextField value="user@example.com"
+ [42] AXButton "Pay now"
- [39] AXStaticText "Loading..."
```

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/browser-use-evolution/codex_swift_wasm.png' | relative_url }}" alt="Codex Swift Wasm 双向工作机制" width="1376" height="768">
	<figcaption>Codex Swift Wasm 双向工作机制</figcaption>
</figure>

花 20 MB 体积把 Swift 编译成 Wasm，原因有两个：**训练与推理的格式对齐**，以及**跨平台复用同一套实现**。OpenAI 原生桌面端的 Computer Use（`@oai/sky`，后面单独再提）底层就是一个用 Swift 写的原生服务 `SkyComputerUseService`，模型在后训练阶段吃的正是这套 macOS 风格的 AX 树和 diff 语法。如果不借助 Wasm，工程团队就得在 TypeScript 里重写一套同样的树处理与 diff 算法，还要在多端和云端容器之间持续修补格式差异。直接把同一个 `ComputerUseCore` 编译到 WASI，就省掉了这层跨语言对齐成本。

如果用户只是读取页面内容（比如划选一段文本，或者提取文章正文和 PDF），Codex 还有一条旁路可以直接把内容抽进上下文，不用启动完整的交互式浏览；如果网页自己按规范暴露了 `WebMCP` 工具，它也可以直接认出来调用。

Ego Lite 作为独立的 Chromium 158 分支，不需要对齐某家专有的 macOS 训练语料，设计更贴近人看网页的习惯。

在快照策略上，Ego Lite 没有做跨轮次的状态 diff，走的是**视口快照（viewport snapshot）**路线。它的 C++ 原生接口默认开启 `only_within_viewport`，只返回当前屏幕不用滚动就能看到的交互元素和关键文本，屏外内容直接裁掉；如果下方还有内容，就在末尾附上一句类似 `[more content below the viewport: ...]` 的提示，让模型按需往下滚。相比 diff，这种方式会多占一点单轮 token，但胜在无状态，不会因为前面某轮状态错位导致整棵树理解偏掉。

而在 grounding 上，Ego Lite 采用了双轨定位：短数字 `@ref` 加上基于 CSS 或 Role 的稳定选择器 `loc=css:/role:`，原生穿透 `Shadow DOM` 和跨进程 `iframe`，并且要求唯一命中，一旦匹配出多个元素直接报错失败，宁可停下来也不猜测目标。

对应地，Ego Lite 返回给模型的视口快照大致长这样（示意）：

```text
heading "Checkout"
textbox "Email" [ref=2, loc=css:#email]
button "Pay now" [ref=3, loc=css:#confirm]
[more content below the viewport: ...]
```

桌面端还有一个实际问题：后台窗口遮挡（background window occlusion）。在桌面端跑自动化时，浏览器窗口经常被用户切换到了别的软件后面；这种情况下 Chromium 的合成器有时会让 `Input.dispatchMouseEvent` 卡住直到 1 秒超时，但实际上页面已经收到了这次点击事件。如果业务层看到超时就直接重试，表单或支付按钮就会被点两遍。Ego Lite 的解法是在真正派发鼠标事件之前，先往页面里插一个轻量级的临时探针（click probe）；真要是遇到了 1 秒 IPC 超时，先查一下探针到底有没有收到可信点击，确认没收到才报失败。此外，它的指针操作还支持传入 `{ label }`，直接画在原生的 agent 光标浮层上。

## 安全边界

Codex 运行在标准浏览器外面，无法在内核层面硬拦截，所以它的安全模型主要建在宿主运行时和审查链路里：一套四级用户确认策略；敏感登录凭据走 `browserAuth` 不透明句柄，明文密码自始至终不进模型上下文；禁止访问 `localhost`、`127.*` 和 `169.254.*` 附带站点指令头以防内网探测；最核心的一层安全审查是 Rust `codex` 二进制内置的 Guardian 分类器，在执行高危 REPL 调用前，会把当前调用连同前 5 步和预测的后 2 步行为一并交给它审查（上下文太长时还会把冗长的 REPL 输出折叠成资源边界占位符）。

Ego Lite 因为自己维护了 Chromium 源码，很多安全边界可以直接下沉到浏览器进程里做硬隔离。比如它设计了一套三态的 `TaskSpace` 控制权模型：只要用户手动接管了窗口，或者网页弹出了摄像头、定位等 18 种原生系统权限提示中的任何一种，Chromium 主进程自己就会硬性拒绝来自 agent 的一切变更和 CDP 调用，从进程层把控制权锁回给人。再比如针对“已登录态下被 prompt injection 偷 cookie”的问题，Ego Lite 在内核里默认拒绝通过 CDP 读取 cookie（拦截 `Storage.getCookies` 等接口），agent 可以继续在已登录会话里操作，但无法导出原始凭据。另外它还开了个私有 CDP 域 `egoAutomated`，默认把 `Runtime.consoleAPICalled` 这类容易暴露自动化痕迹的调试通道藏了起来。

## 延伸：Codex 的 Computer Use 是怎么设计的

如果只看浏览器部分，带一个 20 MB 的 Swift Wasm 显得有些重。但放到 Codex 整个桌面架构里看，这个选择就很合理了——在 Codex App 里，Browser Use 和桌面端的 Computer Use（内部基于 `@oai/sky`）并不是两套割裂的系统。

两者的架构几乎是同构的：模型侧依然只暴露完全同一个持久化 JS REPL（`cua_repl` / `node_repl`），沿用同一套四级确认策略与 Guardian 审查链路，系统指令也明确禁止模型绕开这个接口去直接跑 `osascript` 或原生 `CGEvent`。当模型在 JS 里调 `cua.getApp(...)` 时，请求会通过本地 RPC 经过一个约 1.4 MB 的原生桥接模块（`sky.node`），路由到旁边一个 21 MB 的独立原生 Swift 服务进程 `SkyComputerUseService`（打包在 `Codex Computer Use.app` 中）。这个服务内部拆出了几个很干净的子模块：`ComputerUseCore` 负责 AX 树渲染和增量 diff（前面 Browser Use 里的 Swift Wasm 编的就是这个模块），`Appshot` 负责应用级窗口截图，`SkyPermissions` 管理 macOS 辅助功能、录屏和按 App 粒度的白名单授权，外加一个负责锁屏态安全的守护组件 `CUALockScreenGuardian.app`。

### 怎么做到在后台干活不打扰人

在 macOS 上让 agent 后台操作桌面软件并不容易：全局 `CGEventPost` 会抢走物理鼠标；调用 `activate` 拉起目标软件会抢走前台焦点；不激活目标软件，AppKit 和 Electron 应用又会拒收输入或自动关闭菜单；窗口被挡住时普通截屏也截不到画面。`SkyComputerUseService` 通过五层机制解决这个问题：

- **合成激活事件，不抢系统前台**：它并不把目标窗口提到前台，而是自己构造 AppKit 的应用激活和窗口获焦事件（`NSEvent` 转成底层 `CGEvent`），然后用 `CGEventPostToPid` 定向投递进目标进程的事件队列。目标 App 会认为自己拿到了 key focus 并正常响应点击和输入，而用户正在使用的前台窗口保持不变。
- **反抢焦点拦截与菜单防收起**：有些应用收到操作后会自己主动把窗口拉到前台，或者用户在自己的前台窗口里点了一下，后台刚展开的下拉菜单就会关闭。服务里挂了系统级 `CGEventTap` 监听——一旦发现后台被控进程试图抢占前台焦点，立刻把焦点切回用户原本的应用；在后台菜单展开期间，还会临时拦截会导致菜单收起的失焦事件。
- **不动物理鼠标与窗口级定向投递**：鼠标点击和滚动不移动系统指针，而是先通过 macOS 私有 WindowServer 接口把窗口内相对坐标写进 `CGEvent`，再按 PID 定向投递（键盘事件同理，天然不会误触全局快捷键）；屏幕上只画一个挂在目标窗口上方的独立软件虚拟光标浮层，用来提示当前操作位置。
- **穿透遮挡抓图与按需开启 AX 树**：截屏直接按 `windowID` 走私有 WindowServer 接口和 `ScreenCaptureKit` 抓单窗口画面，就算被前台窗口完全遮挡也能截出干净图像，并支持把后台窗口以画中画（PIP）串流出来查看。为了不在二进制里留下 `SLS*`、`CGS*` 这类私有 API 的明文符号，它在运行时解析系统框架的 Mach-O `__LINKEDIT` 符号表，靠加盐 SipHash 去匹配函数指针；对于 Electron 或 Chrome 这类默认不构建无障碍树的软件，则在操作前临时设置 `AXManualAccessibility` 和 `AXEnhancedUserInterface` 强制开启无障碍树，用完再撤掉。
- **剪贴板还原、自动 settle 与锁屏熔断**：用 `paste` 往应用里贴富文本或 Markdown 时，借完系统剪贴板会自动还原用户原本的内容（浏览器端不做这一步）；动作后调 `get_app_state` 时默认先等约 1 秒，检测到界面仍在 loading 时最多延长到 5 秒，省去模型自己插 `sleep`；支持音频模态的模型还可录制系统回放音频（不碰麦克风，且禁止改动系统音量）；在锁屏后台运行场景下，`CUALockScreenGuardian.app` 会监听除 agent PID 之外的真实物理键鼠输入，一旦用户触碰电脑就立刻暂停自动解锁并重锁。

### 桌面端的 Grounding 是怎么做的

和早年“截一张全屏大图让模型盲猜 `(x, y)` 坐标”的 Computer Use Demo 不同，Codex 是严格**按 App 维度**来建模桌面对象的：模型可以通过应用名、路径或 Bundle ID 拿到一个和浏览器标签页结构一致的 `Target` 句柄，甚至不需要预先打开软件——直接请求状态时，后台会自动把目标应用透明拉起来。

桌面端的 Grounding 分两条确定性路径：

- **首选轨道：`element_index` 语义定位**：默认感知走带着数字索引的 Swift 无障碍树，同样只返回相对上一帧的增量 diff（传 `disableDiff: true` 才返回全量）。内存里的 `UIElementTreeRevision` 会把数字编号（比如 `42`）映射回原生的 `AXUIElementRef`。真正执行点击或改值前，运行时还会先查一遍控件实时的 `AXRole` 等属性做活体校验；一旦发现句柄因为页面刷新过期了，本地会自动重抓 AX 树重新对齐，不直接向上报错。定位到活体控件后，如果不在当前滚动区域内会先发 `AXScrollToVisible` 把它滚出来，并读取控件真实的 **`actualPID`**（像浏览器渲染进程或 WebKit WebView 里的控件，真实归属 PID 往往和宿主 App 主进程不一样）。落地执行时，能走无障碍语义的就不碰鼠标：`set_value` 直接调 `AXUIElementSetAttributeValue`，二级动作直接调 `AXUIElementPerformAction`（比如 `AXShowMenu`、`AXExpand`，且严禁模型猜测树里未列出的动作名）；而普通点击则在原生 `AXPress` 与“读取控件最新几何框中心点并构造窗口定向 `CGEvent`”之间按控件类型和策略切换。
- **兜底轨道：截图像素 `(x, y)` 坐标定位**：遇到游戏、Canvas 或自身缺失无障碍树的自绘界面时，模型会拉取单窗口 PNG 截图并改传像素坐标 `(x, y)`。本地拿到截图坐标后并不会直接拿去点屏幕，而是先按截图的 `scalingFactor` 还原缩放，再叠加目标窗口此刻最新的 `windowFrame` 原点，做完两步仿射变换反算出全局屏幕点；接着按窗口 Z 序遍历目标 App 的窗口列表确定归属（必要时配合 `AXUIElementCopyElementAtPosition` 查出落点下的具体子控件和 `actualPID`）；最后再减回窗口原点，处理 macOS 坐标系翻转，把窗口内相对坐标写入 `CGEvent` 走 `CGEventPostToPid` 精准投递。

基于同一个 `SkyComputerUseService` 产出的 Swift AX 事件流，Codex 还配套了两个插件：一个叫 `computer-history`（内部代号 `skysight`），在用户开启后会在后台把桌面活动按时间切片录成滚动的 `events.jsonl`，定期总结成 10 分钟和 6 小时粒度的 Markdown 记忆，让 agent 能回答“我刚才在干什么”；另一个叫 `record-and-replay`，用户亲自把一套跨应用操作演示一遍，后台把窗口归属、AX 树 diff 和键鼠操作录成事件流，结束后模型直接读取这份 `events.jsonl`，自动把它提炼成一个可复用的 `SKILL.md`——而且在生成技能时还会优先把步骤转成连接器或 CLI 调用，只有真正绕不开图形界面的地方才落回 Computer Use。

## 如果把自有 Chromium 搬到云端

云端浏览器最主流的做法以 `browser-use` 为代表：不改 Chrome 源码，直接在云端容器或微虚拟机里跑标准 Linux Chrome，外部经 CDP 驱动。

拿 `browser-use 1.0`（`1.0.11`）这个最新的 Code-Act 版本来对照最有参考价值。它已经删掉了 0.x 时代的三棵树 DOM 引擎和原子工具调用，改成了持久化 Python REPL 搭配 `browser-harness` 守护进程走纯 CDP 驱动：每次调用 `bu.state()` 读取页面时，外部并发请求 `Accessibility.getFullAXTree` 和 `Page.getFrameTree`，同时向页面注入 `MutationObserver` 做 settle，再注入 `TreeWalker` 遍历全页执行 `checkVisibility` 以过滤 `opacity: 0` 的隐藏文本；点击时再通过 `DOM.resolveNode` 注入脚本计算元素中心坐标和遮挡关系，然后发 `Input.dispatchMouseEvent`。在底层算力上，Browser Use Cloud 和 `kernel/kernel-images` 采用了 Unikraft Cloud：构建脚本先打一个标准的 `linux/amd64` Ubuntu 22.04 Docker 镜像（包含多进程 Chromium、`Xorg` 和 WebRTC 等组件），再压成只读 EROFS `initrd`，运行在 `base-compat` Linux 二进制兼容微虚拟机上（单实例需 8 GB 内存）。按操作系统定义它并不是经典的单地址空间 unikernel，它实现 10–20ms 唤醒和低空闲成本（约 0.30 美元/小时）靠的是平台层的有状态内存快照休眠和唤醒（`scale_to_zero.stateful: "true"`）。

在模型侧交互范式上，`browser-use 1.0` 和 Ego Lite 基本一致：两边都是 Code-Act（一个跑 Python REPL，一个跑嵌入式 Node JS），也都是以无障碍文本为主并按需截屏。把两者都放到云端单会话独占的 MicroVM（例如 Firecracker、Cloud Hypervisor 或 Unikraft）里对照，高并发触发和统一可复现的 Eval 环境是两边共有的收益；两套路线真正产生差异的，是 Ego Lite 在 C++ 内核层掌控 Chromium 所带来的四项优势：

- **更强的确定性安全隔离（外层 MicroVM + 进程内能力锁）**：把单次会话放进独占 MicroVM，本身就能得到硬件虚拟化隔离（降低 V8/Blink 漏洞波及宿主机的风险），网络网关层拦截私网段（RFC 1918 私网段与 `localhost`）与云元数据地址（`169.254.169.254`）防范 SSRF，受控文件系统隔离，以及按单次任务只注入目标站点加密状态子集的最小权限隔离。之所以拥有内核源码还能再多一层保障，是因为 `browser-use 1.0` 这类外部方案必须把原始 `cdp()` 和 `js()` 暴露给执行环境，防越权只能依赖外围域名规则和字符串脱敏；网页一旦通过 prompt injection 绕过外围检查，依然可以通过 CDP 读出 Cookie 或覆盖页面 JS 钩子。自有 Chromium 则直接在 C++ 浏览器进程层禁止控制通道读取原始 Cookie（`kAllowEgoNodeCdpCookieReads`），并在用户通过 WebRTC 接管时由内核进程直接拒绝 agent 的一切写操作，这些拦截不经过 JS 引擎，网页脚本和被诱导的模型都无法绕过。
- **更高的反爬隐蔽性与事件行为一致性**：外部自动化绕不开调试端口、`Runtime.enable` 以及频繁的脚本注入——像 `browser-use 1.0` 每步都要往页面注入 DOM 监听和全页遍历脚本，主流风控专门检测 `Runtime.consoleAPICalled` 侧信道与脚本注入痕迹。自有 Chromium 去掉了外部 9222 端口，改走内部 Named Mojo IPC，默认在私有域关闭会暴露自动化的调试侧信道，且快照直接在 C++ 浏览器进程提取，不向页面 JS 全局环境注入任何探针。同时它可以在虚拟显示下直接维持窗口可见状态并从进程内派发 `isTrusted: true` 事件，不必像外部无头 Chrome 方案那样绕路——例如 `browser-use 1.0` 源码里为了避开无头 Chrome 后台标签页卡顿，不得不在点击时刻意跳过 `mouseMoved`（防止 5 秒延迟），并在截屏前强制执行 `Target.activateTarget`（防止 10 秒超时）。
- **完整的跨进程 iframe（OOPIF）支持与低网络延迟**：外部 CDP 方案为了获取页面状态并完成单次操作，往往需要串行发起十几次 CDP 请求（经公网 WebSocket 连接云端 Chrome 时，RTT 会直接放大单步延迟），且对跨进程 iframe 很难做全覆盖（`browser-use 1.0` 的 `bu.state()` 会直接跳过跨进程 OOPIF），大页面上反复遍历全页 DOM 也会拖慢 JS 主线程。自有 Chromium 在浏览器进程里直接融合 AX 树、布局与视口边界，一次穿透 `Shadow DOM` 和跨进程 `iframe`，不占用页面 JS 主线程；再把 Code-Act 执行器放到同一台 MicroVM 内通过本地 IPC 跑完一整段脚本，服务端多租户 Agent 跨网络只需要一次请求-响应往返。
- **更高的单机资源密度与低延迟人工接管**：标准 Chrome 单实例空载即占用 500–700 MB 内存，叠加 Xorg 与 WebRTC 后通常按 2–8 GB 预留，外部方案降本主要依赖外层 MicroVM 的休眠快照和只读页共享。掌控 Chromium 源码后，一方面同样能配合 MicroVM 快照热池（唤醒时重置随机数种子与会话指纹，只把加密后的 Cookie 和站点存储核心子集持久化到对象存储，配合粘性住宅/ISP 代理自动对齐时区和语言）；另一方面可以在 C++ 层做面向 agent 的裁剪，例如省掉全页 JS 遍历开销、过滤无关媒体解码，并直接从 Viz 合成器（`FrameSinkVideoCapturer`）按脏矩形出帧推给 WebRTC，比外部 X11 截屏或 `Page.startScreencast` 明显降低 CPU 消耗与人工接管延迟。

这套路线的代价也比较清楚：一是需要专职 Chromium C++ 团队持续跟进每四周一次的上游版本与安全补丁，维护投入远高于 `browser-use` 这类外部 Python 封装（后者几乎没有内核负担，可以快速完成从 0.x 到 1.0 的整体重写）；二是把面向桌面的分支搬到云端微虚拟机，需要先剥离桌面 UI 壳和本地守护进程，维护精简的 Linux `x86_64` 构建，关闭内部 namespace 沙箱改由外层 KVM 提供硬件隔离，并实测 Named Mojo IPC（`ipcz` 依赖的 `SCM_RIGHTS` 和 `memfd_create`）在目标运行时下的系统调用兼容性——如果自建云端底座而不依赖商业控制面，用 Firecracker 或 Cloud Hypervisor 配合精简上游 Linux 内核与内存快照，通常比二进制兼容层更稳妥。

## 结

对比下来，有两点比较明确。

第一，在模型接口和核心主链路上，新一代 Browser Use 乃至桌面端 Computer Use 的方向已经比较一致：用极简的 Code-Act 取代几十个零散的原子工具，把原始网页或桌面窗口压缩成带编号的语义树或视口快照，再把跨 frame 定位和可信输入这类底层细节收归本地工程链路确定性处理，模型只负责决策和短代码编排。

第二，真正拉开架构差异的，其实是各自在技术栈里的位置。OpenAI 站在模型和 harness 协同设计的视角上，宁愿引入一个 20 MB 的 Swift Wasm，也要换取“浏览器与原生桌面共用同一套后训练 UI 语法”，同时避开自己维护一个浏览器分支的高昂成本；Ego Lite 作为一个专门做给 agent 用的独立浏览器，直接修改 Chromium 之后，换来的是没有调试端口的 IPC、内核级锁死的 cookie 与接管隔离，以及不依赖特定 MCP 协议且只要有 Shell 就能跑通的通用性。

最后说一种不成熟的猜想：本地浏览器和云端浏览器未必会一直分成两套，以后也许会出现由同一家厂商同时提供本地端和云端的 agent-native 浏览器。它可能不再以人类日常浏览为第一目标，而是优先让 agent 用得顺手、隔离足够强，人更多是在登录验证或需要人工接管时才用到它。

如果这种形态能跑通，本地和云端的 Cookie 与会话状态可以做完整同步。对 Personal Agent（PA）厂商来说，或许只需要接入这样一家浏览器基础设施，就能复用用户在本地的登录态；用户本地设备在线时，甚至可以顺带复用本地出口 IP；遇到高并发或无人值守任务时，再交给云端强隔离沙箱来跑。这只是众多可能性里的一种，具体会往哪个方向收敛还有待观察。

## License

- This article is licensed under [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/).
- Please contact me for commercial use.
