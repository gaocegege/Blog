---
layout: post
title: "Tool Calling 与 Code Mode"
description: "梳理 Programmatic Tool Calling（Code Mode）从 PAL、CodeAct 到 Bash/CLI、V8 Isolate、In-process Python Sandbox 与 Anthropic/OpenAI 原生 API 的演进与工程取舍。"
headline:
modified: 2026-12-27
category: "genai"
tags: ["genai", "agent", "infra"]
section: tech
imagefeature:
mathjax: false
chart: false
comments: true
---

Cloudflare 测算过，如果把自家 2594 个 API 端点直接展开成标准 MCP 工具，还没发第一条用户消息，工具定义就会用掉 117 万 token，接近 200K 上下文窗口的六倍。换成让模型写一段 TypeScript 代码按需查接口并执行，同样的能力只需要 2 个工具、1069 个 token。

让模型写一段短代码在沙箱里完成循环、并发调用和数据过滤，最后只把结果还给上下文，这套做法现在通常叫 **Programmatic Tool Calling（PTC）**，也常被称为 **Code Mode** 或 **CodeAct**。

<img loading="lazy" decoding="async" src="{{ '/images/tool-calling-code-mode/pydantic-scale-curves.png' | relative_url }}" alt="Pydantic 在五类批量任务上测得的代码模式与传统工具调用耗时及成本对比（数据规模 N=5 至 200）" width="1920" height="1292">

## Function Calling 的两个瓶颈

2023 年 6 月 OpenAI 推出 Function Calling 之后，主流 agent 基本沿用同一套交互模型：宿主先把所有工具的 JSON Schema 放进提示词，模型每轮返回一个结构化工具调用，宿主执行后把原始返回值拼进对话历史，再发起下一次模型推理。

工具数量少、调用链路短的时候这套模式很清晰，但接入真实业务和 MCP 之后，有两个问题很快出现。

一个是工具定义太占上下文。接入三五个常规 MCP Server，几十上百个工具的 JSON Schema 很容易就用掉数万 token，模型还没开始干活，上下文里已经先占掉一大段位置。

另一个是中间数据全进上下文，轮次多延迟也高。比如要查 20 个部门的报销记录再找出超预算的条目，传统做法要么串行来回 20 轮，要么并行调完 20 次接口，把几千行原始 JSON 全部放进上下文，再让模型去挑出结果。

<img loading="lazy" decoding="async" src="{{ '/images/tool-calling-code-mode/ptc-traditional-vs-ptc.png' | relative_url }}" alt="传统多轮工具调用与 Programmatic Tool Calling 执行链路对比" width="1344" height="756">

换成 PTC 之后，查 20 个部门报销就变成模型写一段循环代码，在沙箱里一次性查完并筛出超预算条目，最后只把命中的那几条返回给上下文。

## 从 PAL 到 CodeAct

用可执行代码作为模型调用外部能力的介质，最早并不是为通用 agent 设计的。

2022 年底，CMU 团队发表了 [**PAL（Program-aided Language Models）**](https://arxiv.org/abs/2211.10435)，同期也有 Program of Thoughts（PoT）。当时大家针对的是数学和符号推理，让模型生成 Python 程序再交给解释器算结果，避免模型靠自然语言一步步心算出错。2023 年 3 月的 **ViperGPT** 把这个做法扩展到了视觉领域，让模型写 Python 代码把多个视觉子模型拼成流水线。

把代码明确当作通用 agent 动作空间来设计的，是 2024 年 2 月 UIUC 团队提出的 [**CodeAct**](https://arxiv.org/abs/2402.01030)（随后发表于 ICML 2024）。论文直接对比了文本、JSON 和可执行 Python 代码三种动作空间，结果模型用代码写循环并组合已有库函数时，任务成功率比传统 JSON 工具调用高出最多 20%，所需交互轮数也明显减少。这套设计后来成了 OpenDevin（今天的 OpenHands）的默认架构。

<img loading="lazy" decoding="async" src="{{ '/images/tool-calling-code-mode/codeact-fig1.png' | relative_url }}" alt="CodeAct 论文中传统 JSON 动作与代码动作的对比示例" width="2036" height="857">

2024 年 11 月，Anthropic 发布了 **MCP（Model Context Protocol）**，很快统一了外部工具的接入方式。不过接入的 MCP Server 一多，工具 Schema 占满上下文和原始数据反复回传的问题也跟着出现。同一时期，Hugging Face 开源了 [**`smolagents`**](https://github.com/huggingface/smolagents)，直接以 `CodeAgent` 作为核心形态，在开源模型上验证了用代码替代 JSON 调工具可以明显减少交互步数。

2025 年 9 月，Cloudflare 的 Kenton Varda 和 Sunil Pai 发文[《Code Mode: the better way to use MCP》](https://blog.cloudflare.com/code-mode/)，指出模型在预训练阶段看过大量 TypeScript 代码，却很少见过合成出来的工具调用格式，据此提出把 MCP 工具翻译成 TypeScript API，让模型写代码交给 V8 沙箱执行。

两个月后的 2025 年 11 月初，Anthropic 工程团队发表[《Code execution with MCP》](https://www.anthropic.com/engineering/code-execution-with-mcp)，把 MCP 工具按目录树暴露成代码模块供模型按需读取和脚本调用。在他们演示的 Google Drive 会议纪要同步到 Salesforce 任务里，token 消耗从 150,000 降到 2,000，降幅达到 98.7%。同月下旬，Anthropic 在开发者平台上线了原生 [Programmatic Tool Calling](https://www.anthropic.com/engineering/advanced-tool-use) 公测（`advanced-tool-use-2025-11-20`），并在 2026 年 2 月 17 日随 `code_execution_20260120` 正式 GA。在复杂研究类任务中，平均 token 消耗从 43,588 降到 27,297，减少了 37%。

到了 2026 年上半年，配套的运行时和 API 陆续补齐。2 月，Pydantic 开源了用 Rust 写的极简 Python 解释器 [**Monty**](https://github.com/pydantic/monty)。3 月，Cloudflare 发布基于 V8 Isolate 的 [**Dynamic Workers**](https://blog.cloudflare.com/dynamic-workers/)，把自家 2500 多个 API 压缩成 `search` 和 `execute` 两个工具，静态定义压在 1000 token 左右。OpenAI 也在 Responses API 和 Agents API 里加入了原生 `programmatic_tool_calling`，底层采用无状态的 V8 运行时。

## 不同的技术路线

把市面上的框架、插件、MCP 桥接工具和模型厂商 API 放在一起看，PTC 目前大致分成四条技术路线，差异主要落在语言选择、隔离运行时以及外部工具的桥接方式。

<img loading="lazy" decoding="async" src="{{ '/images/tool-calling-code-mode/ptc-four-routes.png' | relative_url }}" alt="四条技术路线在执行环境、工具调用方式与冷启动上的对比" width="1344" height="756">

### Bash 与 CLI

这条路线在 coding agent 和本机个人 agent 里普及最快。模型对 Shell 语法和 `jq`、`grep`、`awk` 这套 Unix 文本处理工具非常熟悉，与其发明一套新的工具编排协议，不如直接把工具封装成命令行程序。

在插件和工具层，常见有三种做法：

- **动态把 MCP 转成 CLI**：代表项目是 Peter Steinberger 为 OpenClaw 生态做的 `mcporter`，以及社区的 `mcp2cli`。它们不再把所有工具 Schema 预装进系统提示词，只保留极简的发现入口，模型需要时自己跑 `--list` 或 `--help` 查参数，再通过管道把输出交给 `jq` 裁剪或落到临时文件，实际能省掉 96% 以上的静态 Schema 开销。
- **Coding Agent 原生 Bash 加临时脚本**：Claude Code 和极简内核 `pi` 默认只给极少数基础工具（如文件读写加 `bash`），遇到批量操作时模型直接拼一段 Shell 或临时 Python 脚本跑完。
- **进程内虚拟 Bash**：如果跑在服务端又不想为了每条命令拉起完整的 Linux 容器，Vercel 开源了纯 TypeScript 实现的 **`just-bash`**，在进程内模拟 Bash 解释器和内存或 SQLite 虚拟文件系统，让模型继续写熟悉的管道命令，同时隔离宿主机。

Bash 路线的优势是零学习门槛、复用已有 CLI 生态的成本最低，缺点也很直接：文本流缺乏强类型约束，复杂并发和错误重试写起来不如高级语言干净，一旦落到真实宿主机 Shell 上，进程和网络隔离的负担就转嫁给了沙箱层。

### V8 Isolate 与 Code Mode

这条路线最初由 Cloudflare 在服务端推动成形（代表实现是 `@cloudflare/codemode` 和 Dynamic Workers），社区也有 UTCP（`universal-tool-calling-protocol/code-mode`）等插件。核心做法是把 MCP 工具的 JSON Schema 自动生成带注释的 TypeScript 类型定义（或者只暴露 `search` 和 `execute` 两个入口让模型按需查 OpenAPI 片段），再由模型写一段 TypeScript 代码交给沙箱执行。

<img loading="lazy" decoding="async" src="{{ '/images/tool-calling-code-mode/cf-codemode-diag1.png' | relative_url }}" alt="Cloudflare 传统 MCP 与 Code Mode 架构对比" width="1999" height="1967">

如果每次工具编排都要拉起一个 Linux 容器，几百毫秒的冷启动和内存开销在高频调用下划不来。V8 Isolate 几毫秒就能启动，默认切断外网、磁盘和环境变量，脚本只能通过宿主显式注入的 RPC Binding 访问外部 MCP 或 API。下图是 Cloudflare Dynamic Workers 官方演示的冷启动耗时，加载加执行在 5 毫秒左右。

<img loading="lazy" decoding="async" src="{{ '/images/tool-calling-code-mode/cf-dynamic-workers-diag.png' | relative_url }}" alt="Cloudflare Dynamic Workers 冷启动耗时实测界面" width="1999" height="1163">

OpenAI 的 [**Codex**](https://github.com/openai/codex) 也在客户端走了同一条 V8 Code Mode 路线。翻 `codex-rs` 源码可以看到，Codex 支持按模型配置在 `Direct`、`CodeMode` 和 `CodeModeOnly` 之间切换。开启 `CodeModeOnly` 后，模型顶层只能看到 `exec` 和 `wait` 两个工具，原本的命令执行和 MCP 工具全部收进了 JS 环境里的全局 `tools` 对象。

<img loading="lazy" decoding="async" src="{{ '/images/tool-calling-code-mode/codex-code-mode-arch.png' | relative_url }}" alt="Codex 独立 V8 进程 codex-code-mode-host 的执行流程" width="1344" height="756">

为了把权限和安全边界理清楚，Codex 没有直接在主进程里跑 Node，而是用 Rust 嵌入 V8（`rusty_v8`）单独拆出一个常驻的 `codex-code-mode-host` 进程，通过 gRPC 或 stdio 和主进程通信：

- **干净的隔离环境**：每次 `exec` 都起一个新的 V8 Isolate，没有 Node、磁盘和外网，源码里还删掉了 `console` 和 `WebAssembly`，脚本唯一能碰外界的出口就是回调主进程去执行 `tools` 里的方法。
- **按需查工具**：常用工具的 Schema 会转成 TypeScript 声明写进 `exec` 描述里；延迟加载的工具则放进全局数组 `ALL_TOOLS`，模型需要时自己在代码里按名字检索。
- **跨轮传状态与超时挂起**：脚本用 `text()` 或 `image()` 输出结果，用 `store()` 和 `load()` 在同一会话的多次 `exec` 之间共享数据。如果一段脚本跑得比较久，超过了 `yield_time_ms`，`exec` 会先返回已有输出和一个 `cell_id`，模型后面再用 `wait` 接着等结果或者停掉它。

V8 路线的边界同样明确：只适合做工具编排和轻量数据处理，一旦任务需要 `pandas`、`numpy` 或本地 C 扩展工具链，还是得落回完整的 Linux 容器或宿主机命令。

### In-process Python Sandbox

这条路线主要面向 Python 生态，从 CodeAct 和 Hugging Face `smolagents` 演化而来。早期 `smolagents` 的 `CodeAgent` 有个很实际的问题：在宿主机直接 `exec()` 模型生成的 Python 代码不安全，每次拉起 Docker 或远程 E2B、Modal 容器又太慢（本地 Docker 往往要近 200 毫秒，远程沙箱超过 1 秒）。

2026 年 2 月 Pydantic 开源的 [**Monty**](https://pydantic.dev/docs/monty/) 给出了另一种实现（官方定位是 *A secure Python sandbox, written in Rust, for code written by AI*）。他们直接用 Rust 从零写了一个极简的 Python 子集沙箱，装成普通依赖包在进程内直接跑：

- 从进程池取出一个全新沙箱耗时不到 1 毫秒（官方基准约 0.8 毫秒，加上一次完整 agent 执行约 1.2 毫秒），比本地 Docker 和 Pyodide 快几个数量级。
- 沙箱内部没有文件系统、环境变量和网络访问，所有外部能力只能通过宿主显式传入的函数和挂载接口暴露给脚本。
- 因为虚拟机的堆和调用栈完全可控，整个执行状态可以序列化成几 KB 的快照，方便在挂起等待外部工具或人工审批后原地恢复。

<img loading="lazy" decoding="async" src="{{ '/images/tool-calling-code-mode/monty-startup-latency.png' | relative_url }}" alt="Pydantic 官方测试的 Monty 与 Docker、WASI、Pyodide 等沙箱启动加运行耗时对比" width="1520" height="576">

Pydantic 在 2026 年 10 月公布的 [Code Mode 基准](https://pydantic.dev/articles/why-code-mode-is-the-future)里，把 agent 切换到基于 Monty 的 Code Mode 后，AIOps 长任务的成本下降了 26% 到 32%，`smolagents` 也已经直接集成了 `MontyExecutor`。代价同样明显：它是受限的 Python 子集，只适合做工具编排和轻量数据处理，不能直接装第三方 C 扩展包。

### 模型厂商原生 API

前面三条路线都需要应用侧自己维护沙箱和代码执行循环。2025 年底之后，Anthropic 和 OpenAI 直接把执行环境放进了推理 API 里。

<img loading="lazy" decoding="async" src="{{ '/images/tool-calling-code-mode/anthropic-ptc-flow.png' | relative_url }}" alt="Anthropic 官方 Programmatic Tool Calling 暂停与恢复时序" width="1999" height="1491">

调用一次原生 PTC 请求，大致走五步：

1. 客户端在请求里声明代码执行能力和自定义业务工具，并标出哪些工具允许从代码里调用。
2. 模型生成一段调用这些工具的脚本，直接在厂商托管的运行时里启动。
3. 脚本执行到某个自定义工具时挂起，API 把这次工具调用（连同 `caller` 来源标识）返回给业务后端。
4. 业务后端在自己内网里执行真实查询（数据库密码和业务凭据不离开业务侧），把 `tool_result` 发回 API。
5. API 把结果注回挂起中的脚本继续跑，中间数据不进入模型上下文，等脚本跑完后只把最终输出交回模型。

## Anthropic 与 OpenAI 的原生 API

<img loading="lazy" decoding="async" src="{{ '/images/tool-calling-code-mode/ptc-anthropic-vs-openai.png' | relative_url }}" alt="Anthropic 托管 Python 容器与 OpenAI 无状态 V8 运行时对比" width="1344" height="756">

Anthropic 底层用的是**托管 Python 容器**。请求里开启 `code_execution_20260120`，并在工具定义里加上 `allowed_callers`：

```json
{
  "name": "get_employee_expenses",
  "description": "返回部门报销 JSON 数组，单次约 50 到 100 行",
  "input_schema": { "type": "object", "properties": { "department_id": { "type": "string" } } },
  "allowed_callers": ["code_execution_20260120"]
}
```

模型在容器里写异步 Python 脚本，用 `asyncio.gather` 并发调用多个工具。因为容器跨轮次保留 REPL 状态和临时文件，适合顺手做复杂数据处理，但 Anthropic 官方文档明确列出了两条限制：一是 `allowed_callers` 只是对模型的引导，不是硬性的 API 权限拦截，业务后端仍然要处理模型直接调用工具的情况；二是容器和中间状态会在服务端保留，不兼容 Zero Data Retention（ZDR）和 HIPAA 合规场景。

OpenAI 在 Responses API 和 Agents API 里用的是**无状态 V8 JavaScript 运行时**，和前面提到的 Codex 本地 `code-mode-host` 是一套接口思路：

```json
{
  "tools": [
    { "type": "programmatic_tool_calling" },
    { "type": "function", "name": "get_flight_status", "allowed_callers": ["programmatic"] }
  ]
}
```

每次执行拉起一个全新的 V8 实例，支持标准 JavaScript 和顶层 `await`（比如用 `Promise.all` 并发查 12 个航班状态再筛出延误记录），最后通过内置的 `text(...)` 或 `image(...)` 返回精简结果。环境里没有 Node.js API、本地磁盘、console 和外网访问，只能调用当前请求注册的工具，没有持久化残留，原生支持 ZDR。如果任务确实需要完整文件系统和 Shell，OpenAI 把那部分拆到了单独的 Hosted Shell 容器工具（`container_auto`）。

## 工程上的 tradeoff

### 小任务反而更贵更慢

如果一次请求只是查一下天气或者读一条记录，让模型先写代码、起沙箱、再把结果送回模型，反而多了一层开销。Pydantic 在 8 个模型、1200 次运行里测过不同任务规模下的表现：处理对象只有 5 条（`N=5`）时，开启代码模式在日历、聊天和看板任务上的成本反而涨了 21% 到 38%，耗时多了 15% 到 31%；任务规模到几十条以上，或者需要并发查多个接口、过滤大段返回数据时，才开始省钱省时间。

<img loading="lazy" decoding="async" src="{{ '/images/tool-calling-code-mode/pydantic-payoff-matrix.png' | relative_url }}" alt="Pydantic 实测代码模式在不同任务规模 N 下的成本、耗时与模型请求数变化矩阵" width="1920" height="884">

### 写代码前看不到返回值

直接调工具的时候，模型先拿到原始 JSON，看着实际字段再决定下一步怎么处理。换成 PTC 之后，模型在还没见到返回值之前就得把解析代码写出来。如果工具的 `description` 里没写清楚返回字段名、嵌套格式和大致体量，脚本很容易因为字段取错或类型不对直接报错，最后还得重跑一轮。

### 排查和写操作回滚变麻烦

以前一次 trace 里，每次工具调用的入参、出参和模型推理全摊在对话历史里，算错了数字顺着记录一眼就能定位。跑进沙箱脚本后，排查就得把脚本源码、每次挂起注入的原始工具数据和标准错误一起落盘才查得清楚。

另外，循环里放 20 次只读查询基本没风险，但如果夹着发邮件、改数据库或扣款这类写操作，脚本跑到第 13 次抛了异常，线上状态就会停在半截。实际做 harness 时，一般只把只读查询和幂等接口放给代码模式，带副作用的高风险写操作还是走单次调用加确认。

## 结

在我看来，以后不太需要把所有工具都硬切到代码模式。很多请求本来就只查一次接口或者读一条记录，用 tool search 按需找到对应工具直接调就够了，既不用把几百个工具定义提前放进提示词，也不用多绕一圈去起沙箱写脚本。真遇到要翻几十页、并发调一堆接口，或者从大段原始数据里筛几条记录的时候，再让模型写代码进沙箱跑，这样才划算。

至于一次请求到底该直接调还是写代码，没必要在 harness 里写一堆规则替模型做决定。模型完全可以通过后训练自己判断哪种方式更合适。现在 Anthropic 和 OpenAI 的原生 API 都允许同一个工具同时支持直接调用和代码调用，Codex 也保留了共存模式，走的也是同一条思路。

## License

- This article is licensed under [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/).
- Please contact me for commercial use.
