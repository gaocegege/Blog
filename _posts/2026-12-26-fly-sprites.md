---
layout: post
title: "为什么 Agent 需要持久化运行环境，从 Fly.io Sprites 说起"
description: "从 Muse、Instinct 和 Today 等个人 Agent 的运行需求出发，聊聊为什么我看好持久化运行环境与 Fly.io Sprites 2.0，介绍 Inside-out 编排、JuiceFS 到 SBD 块设备、跨宿主机唤醒与 Connectors 的底层实现。"
headline:
modified: 2026-12-26
category: "genai"
tags: ["genai", "infra"]
section: tech
imagefeature:
mathjax: false
chart: false
comments: true
---

最近仔细看了一遍 Fly.io 的 Sprites。我个人非常看好“持久化运行环境”这个方向，也非常看好 Fly.io 这家公司。

过去一年聊 agent sandbox，大家的注意力主要集中在 [Modal]({{ '/genai/modal' | relative_url }}) 和 e2b 这类高并发短命沙箱上。Modal 线上沙箱的中位存活时间只有约 8 秒，做 RL rollout 或者一次性代码执行确实非常合适。但只要 agent 开始长期替人做事，不管是 coding agent 还是个人 agent，这种用完就销毁的环境就很难满足需求了。未来任何长期运行的 agent，都需要一个稳定、持久化的运行环境：文件和依赖能一直保留，空闲时自动休眠且不产生算力费用，需要时几秒内就能唤醒继续执行。

Fly.io 在 2026 年 12 月 15 日发布了 [Sprites 2.0 GA](https://fly.io/blog/sprites-2/)，面向的正是这个场景。为了支持长周期运行与跨宿主机休眠唤醒，他们把底层编排、存储和安全边界都重写了一遍。

<img loading="lazy" decoding="async" src="{{ '/images/fly-sprites/fly-sprites2-cover.jpg' | relative_url }}" alt="Fly.io Sprites 2.0 官方插图" width="2121" height="1222">

## 从 Muse、Instinct 和 Today 看真实需求

像 [Meta 的 Muse]({{ '/genai/muse-network' | relative_url }})、Instinct 和 [Today](https://today.ai) 这类 Personal Agent，底层都需要给每个用户配一台长期存在的云端虚拟机，用来保存记忆、登录态和定时任务。一旦 agent 需要跨天甚至跨周持续工作，运行环境就不能每次清零，并且要能随时唤醒。

coding agent 也有同样的需求。Fly.io 创始人 Kurt Mackey 在[博客](https://fly.io/blog/code-and-let-live/)里分享过他自己的用法：他想管理家里孩子的手机和电脑，就让 Claude Code 在一台 Sprite 上写了一个 Go 加 SQLite 的设备管理后台（MDM），把苹果的 APNS 推送证书也配好了，直接挂在 Sprite 自带的 Anycast HTTPS 域名上用。跑了一个多月，平时改功能和线上服务都在这台机器上完成。

<img loading="lazy" decoding="async" src="{{ '/images/fly-sprites/fly-kurt-mdm.png' | relative_url }}" alt="Kurt Mackey 在 Sprite 上用 Claude 开发的家庭设备管理后台" width="1304" height="958">

用完即毁的只读沙箱很难应付这类场景：每次改动都要重新装依赖，状态也只能靠外部存储或 `plan.md` 这类文件来回同步。coding agent 在调试过程中经常把环境改乱，更需要一个硬件隔离、能快速回滚且保留磁盘数据的长期环境。

这也是 Sprites 和传统沙箱的区别。它的设计目标很明确：1 到 2 秒内创建完成，没有最长运行时限，自带 100GB 持久化盘，空闲时自动休眠且不计算力费。Simon Willison 在 1 月刚体验 Sprites 时[写过](https://simonwillison.net/2026/Jan/9/sprites-dev/)，以前他在本地给 Claude Code 开 `--dangerously-skip-permissions` 总是很担心误删文件或泄露密钥，Sprites 把个人开发机和代码执行沙箱合在了一起。

## Fly.io 这家公司

Fly.io 创立于 2017 年，长期只有 50 到 70 人，全远程分布在十几个国家。招人不看简历也不刷算法题，主要靠不限时的实际工程题和 Slack 文字面试来筛选。团队里有不少社区知名工程师，比如安全研究员 Thomas Ptacek（`@tqbf`）、BoltDB 和 Litestream 作者 Ben Johnson，以及 Phoenix 框架作者 Chris McCord。他们绕开 Kubernetes，基于 Firecracker 做了 **Fly Machines**（2022 年发布，300 毫秒左右启动），也把早期依赖的 Consul、Nomad 和 Vault 逐个重写替换掉了。

2023 到 2024 年他们也做过带显卡的 Fly GPU Machines。为了保留微虚拟机的毫秒级启动，他们甚至打开十六进制编辑器手动改过 NVIDIA 的闭源宿主机驱动，让它把 Intel Cloud Hypervisor 识别成 QEMU。最后还是切分不了 GPU，而且普通开发者只想调现成大模型 API，Kurt 在 2025 年 2 月发了篇[《We were wrong about GPUs》](https://fly.io/blog/wrong-about-gpu/)（HN 921 赞），直接承认判断失误并收缩了这条业务线，避开了和 Modal 等公司在 GPU 推理上的正面竞争。

2025 年 10 月团队还出过一件挺有意思的事。他们找了个年轻人运营 `@flydotio` 官推发开发者梗图，几位年纪大点的老板其实看不懂那些梗，但数据很好就一直让他发。结果有天 Kurt 收到一封伪装成 X 官方警告的钓鱼邮件，刚好引用了他们发过的一条梗图。Kurt 第一反应是“这小子又发啥违规东西了”，点开了链接，官推随即被盗去发 `$FLY` 假币空投。Thomas 第一时间把 Kurt 踢出账号权限，随后就在官方博客发了篇[《Kurt Got Got》](https://fly.io/blog/kurt-got-got/)，把钓鱼邮件截图放上去公开复盘。

<img loading="lazy" decoding="async" src="{{ '/images/fly-sprites/fly-kurt-phish.png' | relative_url }}" alt="让 Kurt Mackey 中招的 @flydotio 钓鱼邮件截图" width="792" height="1278" style="max-width: 440px;">

真正的产品 pivot 发生在 2025 年下半年。`Phoenix.new` 让 agent 可以直接读取同机运行的应用日志来排查问题，但 Fly Machines 拉取自定义 Docker 镜像动辄一分钟以上，挂载磁盘后又和物理宿主机强绑定。同时 Kurt 发现老业务的两条前提也在变化：越来越多的定制小软件不需要全球边缘多节点；agent 可以直接把服务部署到 AWS，不再像人类开发者那样依赖封装得顺手的 CLI。

2026 年 1 月，Kurt 带几个人先小范围上线了 [`sprites.dev`](https://sprites.dev/)，当时连主站首页都没有放入口。直到年中，YouTube 博主 Theo Browne 在托管平台横评里说 Fly.io 是他最不确定到年底还在不在的厂商，虽然公司刚连续创下最好财务季度，Kurt 还是决定不再同时兼顾两边。[7 月 24 日，他卸任 CEO](https://fly.io/blog/kurt-scott-money-sprites/)，请来前 Docker CEO Scott Johnston 接任，拿到 Dell 和 Intel 联合领投的 2500 万美元 D 轮融资，把公司重心全部转向 Sprites。

## Inside-out 编排

传统 Fly Machines 本身启动很快，创建慢是因为需要拉取并解压用户的自定义 Docker 镜像，换一台宿主机还得重新拉一遍。Sprites 的做法很直接：1.0 阶段去掉用户自定义镜像，所有机器统一用同一份标准基础镜像，每台宿主机上预先维护一批空闲的 Firecracker 微虚拟机作为热池。用户执行 `sprite create` 时，平台不用现场拉镜像，直接从热池里分配一台唤醒，1 到 2 秒就能进入 root shell。

一般的云平台都是由宿主机上的守护进程（比如 Fly.io 的 `flyd`）在外部管理虚拟机。改一次存储或者日志相关的平台代码，往往要重启宿主机上的 `flyd`，影响面是整台物理机上的所有租户。

Sprites 的做法是在 Firecracker 虚拟机里再包一层容器 namespace。用户的进程和 agent 跑在内层容器里，存储（`sbd`）、服务管理、日志以及端口代理则留在虚拟机的 root namespace 里。监听 `*:8080` 后，由 root namespace 里的代理通过 Corrosion 同步到边缘节点，直接对外提供 HTTPS 访问。

<img loading="lazy" decoding="async" src="{{ '/images/fly-sprites/sprites-inside-out-arch.png' | relative_url }}" alt="Firecracker 微虚拟机内部的 Inside-out 编排结构" width="1344" height="756">

这样拆开有两个直接收益。一是平台升级只影响新创建的虚拟机，不需要重启宿主机上的 `flyd`。二是快照恢复非常快：不需要重启 Linux 内核和 Firecracker，只需停掉内层容器、回退磁盘状态，再重新拉起内层容器即可。在终端里的使用流程如下：

```text
$ sprite create my-box                  # 约 1 秒拿到 root shell
$ sprite checkpoint create              # 秒级打一个系统快照 v1
$ rm -rf /important/stuff               # agent 操作失误把环境改坏
$ sprite checkpoint restore v1          # 约 1 秒重启内层容器回到 v1
```

## 从 JuiceFS 到 SBD

Sprites 最复杂的部分在存储。

为什么不直接给虚拟机挂一块本地 NVMe 硬盘？Fly Machines 的 Fly Volumes 采用的就是本地 NVMe 方案。性能很好，但磁盘挂载后，虚拟机就和这台物理宿主机强绑定了。宿主机故障时只能从上次备份恢复；如果机器休眠三个月后唤醒，原宿主机内存不足，系统就不得不迁移整块磁盘。Thomas Ptacek 说他们花了三年都没彻底解决带盘迁移的复杂度。

Sprites 把 100GB 持久化盘的数据放在了 S3 兼容的对象存储里（官方在[架构说明](https://fly.io/blog/design-and-implementation/)里的说法叫 “the durable state of a Sprite is simply a URL”）。宿主机上的 100GB 稀疏本地 NVMe 只作为本地读缓存，丢失也不影响持久化数据。

不过 Linux 程序经常需要随机覆写文件中间的几个 KB，而对象存储里的对象不能原地修改，改一个字节也要重写整个对象，中间需要一层文件系统或块设备来做转换。

<img loading="lazy" decoding="async" src="{{ '/images/fly-sprites/fly-pasta-robot.jpg' | relative_url }}" alt="Fly.io SBD 工程博客插图：自制意大利面与袋装意大利面" width="1525" height="855">

### 1.0 的 JuiceFS 为什么会丢快照

[JuiceFS](https://juicefs.com/docs/zh/community/architecture/) 是一个开源的分布式文件系统，用来把对象存储封装成支持 POSIX 接口的文件系统。它的核心架构是**数据与元数据分离**：文件切块后的真实数据存在 S3 或 OSS 这类对象存储里；目录结构、文件属性和块位置映射等元数据，则单独存放在 Redis、PostgreSQL 或 TiKV 这类元数据库里。客户端同时维护本地元数据缓存和数据缓存，再通过 FUSE 或各语言 SDK 暴露给上层应用。

<img loading="lazy" decoding="async" src="{{ '/images/fly-sprites/juicefs-arch.png' | relative_url }}" alt="JuiceFS 数据与元数据分离的架构" width="1880" height="1400">

Sprites 1.0 上线时，Kurt 基于 JuiceFS 做了定制修改。他们没有用它直接存零散文件，而是把元数据后端重写成 SQLite 并通过 Litestream 持续同步到对象存储，在 JuiceFS 里只放**一个** 100GB 的磁盘镜像文件，再通过 Linux 的 loop 设备挂载成 `ext4` 给虚拟机使用。Sprites 的全局控制面也采用类似思路：用 Elixir/Phoenix 实现，每个账户分配一个独立的 SQLite 数据库，同样靠 Litestream 同步到对象存储。

这套方案读写很快，创建快照只需要复制元数据。但 1.0 的磁盘状态被拆成了三处分别持久化：对象存储里的数据块、Litestream 同步的 JuiceFS SQLite 元数据，以及记录快照列表的 `checkpoints.db`。

为了追求写入速度，JuiceFS 开的是 writeback 模式，顺序是先在 SQLite 元数据里记下新数据块，再异步把数据字节上传到对象存储。中间一旦崩溃就会出问题：

1. 虚拟机刚写完文件，元数据里已经记录了块 X，但数据还在本地缓存里没来得及上传到 S3。
2. 此时虚拟机崩溃或被强杀。
3. 下次开机时，JuiceFS 根据元数据去 S3 读取块 X，返回 `404`。
4. 上层 `ext4` 读到一个校验失败的目录块，直接把整个文件系统切成了只读。
5. 因为 JuiceFS 的快照是共享底层数据块的 CoW 克隆，块 X 丢了，同一个 Sprite 的所有历史快照都会受影响。

发现这类偶发问题后，Fly.io 写了套压力测试脚本，驱动 400 台 JuiceFS Sprite 循环执行写入、快照和休眠恢复，跑了大约 5000 轮并逐字节校验。结果有一部分 Sprite 永久丧失了打快照的能力。他们一度想靠加对账和修复脚本去修复这三处状态的不一致，但维护成本越来越高，最后决定重做。

另外 1.0 底层还绑定在具体的 Fly Machine 上，休眠几个月后唤醒，如果原宿主机内存不足，依然需要等整块磁盘迁移完成才能启动。

### 2.0 的 SBD

2026 年 10 月，Ben Johnson（Litestream 作者）和 Tim Newsham 去掉 JuiceFS，重写了 **[SBD（Sprites Block Device）](https://fly.io/blog/sprites-block-device/)**，并在 12 月 15 日随 Sprites 2.0 上线。

<img loading="lazy" decoding="async" src="{{ '/images/fly-sprites/sprites-v1-vs-v2-storage.png' | relative_url }}" alt="Sprites 1.0 和 2.0 的存储对比：从三处分开存改为同一对象存储桶加原生 ext4" width="1344" height="756">

SBD 不再在用户态实现一套分布式文件系统，也去掉了独立的外部 SQLite 元数据库，直接利用 Linux 内核自带的 **NBD（Network Block Device）** 协议，把对象存储桶作为一块块设备（`/dev/nbd0`）交给内核。

虚拟机里的 `sbd serve` 进程负责处理内核发来的块读写并维护本地缓存，在后台把脏块异步传到对象存储，需要强持久化保证时按需 flush。**描述块位置的元数据和真正的数据块，现在都放在同一个对象存储桶里**，不再分成三处各自保存。上层直接挂载 Linux 内核原生的 `ext4`。

为了防止静默损坏，SBD 每次从对象存储读回数据块都会校验数据一致性；要是 `sbd` 进程自己异常退出了，整个 Sprite 会直接重启，不会带着一块可能有问题的盘继续跑。快照相应变成了一个带版本号的整卷块级快照，创建大约 300 毫秒；恢复就是卸载文件系统，将卷版本回退到目标版本再重新挂载，官方测算恢复速度比 1.0 快了约一倍。

两个月前的 2026 年 10 月，Modal 上线基于 Cloud Hypervisor 的 [VM 沙箱](https://modal.com/blog/vm-sandbox-filesystem)时也遇到过类似的问题。他们最开始用 `virtio-fs` 把宿主机的 ImageFS 透传进虚拟机，结果包管理器做大量小文件 `stat` 和改权限时反复跨虚拟机边界往返，`bun install` 耗时翻了三倍。后来 Modal 改成了走 `virtio-blk` 的 `ImageFS-blk`，把目录和权限全交回给 guest 内核原生的 `ext4`，速度快了近 12 倍。两家公司面对的场景不一样，但得出了相同的结论：在微虚拟机里，不要跨边界模拟 POSIX 文件系统，直接给一块虚拟块设备配上原生 `ext4`，性能和一致性都更有保障。

配合 SBD，2.0 把编排器也改成了不绑宿主机的设计。Sprite 唤醒时可以调度到任意有余量的物理机上启动，再挂载对应的 SBD 磁盘。新编排器因此多了一个必须保证的约束：绝不能让同一台 Sprite 同时在两台物理机上开机，否则两边同时写同一块 `ext4` 盘会损坏文件系统。

块级快照稳定后，2.0 补上了用户呼声很高的 **Fork**：把一台装好工具和代码库的 Sprite 打一个快照，就能瞬时派生出成百上千台独立 Sprite（复制磁盘和配置，不复制父机当时的内存和进程）。2.0 同时重新支持自定义容器镜像，并增加了冷启动自动重置的临时盘，方便跑 CI 和测试。虚拟机内部现在运行完整的 `systemd`，可以直接用 `apt` 安装 Docker，也支持原生 SSH（`ssh my-org@sprites.dev`，可以直接用 `scp` 和 `git`）以及内置 Cron 定时唤醒。

## 安全边界

以前的常见做法是把 `GITHUB_TOKEN` 或数据库密码放进沙箱环境变量。放在一台长期存活、还经常跑不可信代码的电脑里，一旦遇上 prompt injection，密钥就可能被泄露出去。

Sprites 2.0 不信任虚拟机里面的任何代码。所有出站网络策略都放在宿主机层执行，按域名、路径和 HTTP 方法放行或拦截并记录日志，即使虚拟机内部拿到 root 权限也无法修改。第三方凭据则由外部 **Connectors** 网关（目前已支持 61 个服务）在宿主机校验后注入，明文密钥不进入虚拟机：

<img loading="lazy" decoding="async" src="{{ '/images/fly-sprites/sprites-connectors-flow.png' | relative_url }}" alt="宿主机出站策略与 Connectors 网关注入凭据流程" width="1344" height="756">

Fly Connector 对自家内网也用了同一套办法。过去一台机器只要接入组织的 6PN 私网，就能看到网内所有资源；现在连接 Fly Machines 和托管 Postgres 的 WireGuard 私钥留在 VM 外面，而且可以精确授权到单个应用或单个数据库，agent 可以正常访问数据库，但读不到私钥本身。

## 面向 Agent 的接口

2.0 允许任何 Sprite 给自己的 TCP 服务命名，并通过 grant 授权给其他 Sprite 发现和连接。Fly.io 博客里举了个实际案例：有客户希望多台 Sprite 之间能共享文件，Fly.io 没有开发共享卷功能，客户直接让 agent 在一台 Sprite 上起个 `rclone`，授权给其他机器只读访问。存文件的那台平时自动休眠，收到连接请求就会自动唤醒。

2026 年 11 月，新任 CEO Scott Johnston 发文[《Holding the Door for Agents》](https://fly.io/blog/holding-the-door-for-agents/)，把注册和付款也改成了面向 agent 的接口。通过 [`fly.io/auth.md`](https://fly.io/auth.md) 规范，agent 可以自己发起注册，人点链接确认邮箱后发给它一个 24 小时可续期的受限 token；余额不够时，接口返回 HTTP `402 Payment Required`，agent 附带一段给人类看的说明，通过 Stripe `link-cli` 发起充值审批；在 Sprite 内还能经 Link Connector 申请一张 12 小时内有效且限额的单次虚拟卡去买域名或 API，网关会拦截任何由 agent 自行审批的请求。

## 账单与 Hermes Cloud

2026 年 12 月 23 日公布的 [Sprites 2.0 计费规则](https://fly.io/blog/a-penny-for-your-bots/)如下（默认 8 核 8 GB，最高 16 核 32 GB）：

- CPU 按实际占用时间计费，每核每小时 `$0.0385`（agent 等待大模型返回时 CPU 空转不收钱）。
- 内存按实际触碰的量计费，每 GB 每小时 `$0.021875`（超过 16 GB 后按预留量计费）。
- 磁盘在唤醒态每 GB 每月 `$0.50`，休眠态每 GB 每月 `$0.02`。
- 对象存储请求每 20 万次收 1 美元。

看几个官方测算的例子：一台 Sprite 连续 6 小时自主升级老项目（2 核忙，4 GB 内存，10 GB 盘，中途误删开发库后快照回滚一次），总花费 1.03 美元（8 核 8 GB 满载 6 小时为 2.94 美元）；把 30 个各 10 GB 的客户项目长期存在休眠的 Sprite 里，每月 6 美元，唤醒一台 8 核满载干 3 小时为 1.47 美元；跑一次 20 分钟的 8 核 C++ 全量构建花费 0.17 美元。

Nous Research 的工程负责人 Ben Barclay 在[内测 Sprites 2.0 后的访谈](https://fly.io/blog/raising-agents-with-nous-research/)中表示，如果今天重做托管版 `Hermes Cloud`（开源 `Hermes Agent` 有超过 26 万 Star），他们会直接选 Sprites 2.0 而不是 Fly Machines。以前基于 Fly Machines，虽然能避免用户合上笔记本后任务中断，但机器休眠后为了继续接收 Telegram 和 Slack 推送，团队不得不自研很难维护的 `gateway-gateway` 多租户代理，而且新建一台机器要等 1 到 2 分钟初始化。切到 Sprites 2.0 之后，每个用户一台按需休眠的 Sprite，会话级任务用 Fork 派生带临时盘的子机，第三方授权走外部 Connectors，定时任务交给内置 Cron。

<img loading="lazy" decoding="async" src="{{ '/images/fly-sprites/fly-hermes-sprites2.png' | relative_url }}" alt="Hermes Cloud 在 Sprites 2.0 上的目标架构" width="1600" height="900">

## 结

看完 Sprites 之后，我更确信一件事：未来几乎每个真正替人干活的 agent，都需要一个 **always-on** 且**持久化**的运行环境。

agent 已经不只是发一条 prompt、跑几秒就结束的工具。它需要在后台一直在线，持续接收外部消息和触发定时任务，不能因为合上笔记本或会话结束就中断；同时它需要持久化，跨周甚至跨月保留文件系统、工具链和登录态，不用每次重装，也不必在无状态沙箱外面再拼一套外部存储。

Sprites 2.0 在工程上把这件事做到了成本可控：空闲时自动休眠不计算力费，有请求或定时任务时几秒钟唤醒，底层用 SBD 把 100GB 持久化盘从单台物理宿主机上解耦出来。这也是我非常看好这个方向，同时看好 Fly.io 的原因。

## License

- This article is licensed under [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/).
- Please contact me for commercial use.
