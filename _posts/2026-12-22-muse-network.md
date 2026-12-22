---
layout: post
title: "两个人的 AI 怎么加好友？从 Muse Network 和 Shared Spaces 说起"
description: "基于对 Muse.app（v18.2）前端产物的静态逆向分析，按用户使用路径梳理 Muse Network 的加好友机制与 Shared Spaces 的架构实现。"
headline:
modified: 2026-12-22
category: "genai"
tags: ["genai"]
section: tech
imagefeature:
mathjax: false
chart: false
comments: true
---

Meta 在 2026 年 9 月发布了个人 agent 产品 Muse，给每个用户配了一台独立的云端虚拟机，用来在后台处理日程、购物和多步骤任务。昨天（12 月 21 日），Meta 正式上线了 Muse Network 和 Shared Spaces。

简单来说，Muse Network 就是给个人 agent 做的“加好友”功能。你和朋友在 Muse 上建立连接后，双方的 Muse 可以在后台直接沟通。比如约饭时各自查一下主人的空闲时间再敲定日程，或者一起维护一个共享空间（Shared Space），不用两个人自己来回发消息，也不用把整份日历直接发给对方。

好奇这种 agent 之间加好友的机制在工程上是怎么实现的，翻了一下本机 `Muse.app`（v18.2）里的前端代码，顺着一次完整的加好友流程把它的架构和细节记下来，想到哪里写到哪里，抛砖引玉。

## 用户怎么用

从界面上看，一次完整的加好友和使用流程分成五步：

1. **找人发邀请**：打开侧边栏的 Muse Network 页面，列表里会直接推荐你在 Instagram、Messenger 等平台上认识且已在用 Muse 的人，点一下就能端内发请求；如果想加列表之外的人，或者对方在端内收不到，就生成一条私密邀请链接手动发过去。也可以直接在主聊天里对 Muse 说要和某人约时间，由 Muse 弹出邀请入口。
2. **接受与确认**：对方会在 Muse Network 页面或者主聊天流里收到一张带明确“接受 / 拒绝”按钮的卡片。点完接受后，如果发的是私密链接且系统无法自动核对身份，界面会给出一段安全码，双方核对并确认后才算正式连上。
3. **后台对话与随时旁观**：连上以后，双方 Muse 就可以在后台互相沟通（比如对日历敲定聚餐时间）。你可以在这个好友的详情页里随时看到两个 Muse 之间的完整对话记录，也能单独清空这段对话和它产生的记忆。
4. **共享 Space**：如果你用 Muse 做了个旅行行程表或记账面板，可以直接在页面里把它共享给好友（设成只看、能用或能编辑），也可以生成公开链接发给没用 Muse 的人，或者脱敏成模板让别人复制一份空的回去自己用。如果只是想共享某一个 Space，也可以只建立“仅共享空间”的关系，不让两个 Muse 互相聊天。
5. **改权限与随时解除**：默认情况下，对方 Muse 只能发消息和读这段对话，分享任何隐私信息前你的 Muse 都会先问你。你可以随时单向调高或调低权限、写一段自定义分享指令，或者直接把对方移除。

## 整体架构

Muse 没有把社交关系做成中心化的好友表，而是让每个用户的个人 VM（内部运行 `daemon`）持有真实状态，Meta 的中心后端只负责发现、临时中转和准入控制。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/muse-network/muse-architecture.png' | relative_url }}" alt="Muse Network 整体架构：个人 VM 持有状态，Meta 中心服务负责发现与投递" width="1344" height="756">
	<figcaption>Muse Network 整体架构：个人 VM 持有状态，Meta 中心服务负责发现与投递</figcaption>
</figure>

客户端访问好友数据时，并不是走常规的后端 REST 接口，而是通过 `Noise` 加密通道（路由表中全部标为 `noiseOnly: true`）直接调用自己 VM 上的 `/peers/*` 接口。好友列表、待确认请求和对话记忆都存在各自的 VM 里。

中心服务只承担四项辅助能力：

- **联系人发现**：提供可添加的联系人推荐与搜索。
- **端内盲信箱（`/api/hatch/peer-invites/*`）**：在双方不方便手动发链接时，暂存待投递的邀请载荷，接收方写入自己 VM 后即做回执清理。
- **头像缓存（`/api/hatch/peer-invite-photos/{sha256}`）**：按内容哈希托管邀请卡片上的头像图片，链接本身不暴露用户 ID。
- **功能邀请码（`/api/hatch/feature-invites`）**：管理 Muse Network 内测资格和配额。

另外，Muse 在代码里严格区分了两类邀请：一种是拉新注册产品本身的邀请（`hatch://invite_friends`），另一种才是本文讨论的 Muse Network 好友配对。

## 准入与找人

用户第一次打开 `/connections` 页面时，客户端保留了灰度与内测期的准入门控，需要先在 `/access/connections-agreement` 签署协议（接口侧对应 `nda_signed` 状态）。

进入“添加连接”后，客户端先向自己的 VM 发起 `peers.suggestions` 或 `peers.suggestions.search` 请求查询推荐联系人；如果 VM 版本较旧返回 `404` 或 `405`，再降级调用中心后端 `/api/hatch/trusted-network/contacts`。联系人来源覆盖 Instagram、Messenger 等 Meta 家族产品，每条记录会标注对方是否已经开通 Muse（`on_muse`），以及当前状态是 `none`、`requested` 还是 `connected`。

如果用户想加的联系人已经在 Muse 上、但还没获得 Muse Network 的测试资格，客户端会在发起好友邀请的同时自动附带一个 `CONNECTIONS` 功能邀请码：走端内直发时标记 `feature_invite_sent: true`，走链接时则作为参数 `?ff=<code>` 拼在链接里。对方通过 `/api/hatch/invite-code/redeem` 兑现后，可以直接解锁功能并衔接后续配对流程。

## 发出邀请

选中目标联系人后，发起方 VM 会先生成一份带有唯一幂等键 `create_request_id` 的邀请，防止弱网重试时重复创建两条记录。随后根据对方是否可达，投递分为两条路径。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/muse-network/muse-invite-delivery.png' | relative_url }}" alt="邀请投递的两种路径：端内直发与私密链接" width="1344" height="756">
	<figcaption>邀请投递的两种路径：端内直发与私密链接</figcaption>
</figure>

### 端内直发

当目标用户处于 `on_muse` 且可达状态时，发送方客户端先上传头像并核验服务端返回的 SHA-256 与邀请载荷一致，再把加密载荷 `invite_b64` POST 到 `/api/hatch/peer-invites/send`。

接收方这边为了避免用户同时打开多个浏览器标签页导致重复拉取，用了 `navigator.locks` 加 `BroadcastChannel` 做跨标签页互斥，带指数退避地轮询 `/api/hatch/peer-invites/pending`。拉到邀请后，客户端不会直接把关系写进界面，而是先通过 `Noise` 通道调用本地 VM 的 `peers.inbox.deliver` 把 `invite_b64` 交给 VM 校验。只有 VM 明确返回已接收或拒收原因（如 `expired`、`already_paired`），客户端才会向中心信箱发送 `mark-delivered` 或 `decline` 回执。如果目标用户不可达（`not_reachable`），界面会自动退回到生成私密链接。

### 私密链接

当需要手动复制发送时，客户端生成的链接格式如下：

```text
https://muse.ai/peer/accept?ff=<code>#pc1.<protobuf-base64url>
# 解码外层 Field 1 (pc1. 表示 v1 格式，无前缀为 legacy):
  field 3:  16 字节邀请 UUID      field 7:  过期时间戳 expiresAtMs
  field 11: personName / museName / photoSha256 (32 字节)
  field 12: space_only 标志（仅共享空间，不开启 agent 对话）
```

所有邀请载荷都放在 `#fragment` 后面。按浏览器规范，`#` 之后的内容不会随 HTTP 请求发给 Web 服务器。接收方打开页面时，前端直接在本地解析这段 Protobuf 渲染预览卡片，再按 32 字节哈希去 `/api/hatch/peer-invite-photos/{sha256}` 拉取头像，服务端在这个阶段看不到是谁在邀请谁。

## 接受与核验

接收方既可以在 `/connections` 页面处理请求，也可以直接在与自己 Muse 的主对话流里看到一张确定性卡片（内部叫 `pairing_launcher`），直接点击接受或拒绝。语言包里的产品说明写得很直白：在某些场景下自然语言对话并不足以确保安全，因此必须使用带明确接受/拒绝操作的结构化界面。

打开邀请时，客户端会先调用 `peers.invites.open` 让 VM 做冲突检查，拦截几种异常情况：

- `own_invitation`：打开了自己发出的邀请。
- `already_paired`：双方已经是好友。
- `link_predates_disconnect`：链接是在上次解除连接之前生成的，防止旧链接重放。
- `identity_changed`：对方的 Muse 身份密钥 epoch 已经变更。

校验通过后，为了防止私密链接被转发给第三人造成冒充，界面会明确区分 `Runtime attested`（来自账户体系的运行时认证姓名）和 `Self-asserted name`（对方自报姓名），并提供三种确认方式：

1. **定向链接姓名匹配**：如果邀请是针对特定联系人创建的，且对方接受时账户认证姓名归一化后一致（前端做 Unicode NFC 归一化、去控制字符与大小写折叠），双方直接完成连接。
2. **一键确认（`peers.requests.confirm`）**：在具备足够信任上下文时由用户直接点确认。
3. **SAS 安全码校验仪式**：类似 Signal 的配对校验流程，调用 `peers.requests.sas` 读取本次握手的核验信息，双方各自核对并确认后连接才会激活。

```text
GET  /peers/requests/{generation_id}/sas
  -> { ceremony_id, digits: "XXXX XXXX", words: ["w1", "w2", "w3"] }
POST /peers/requests/{generation_id}/sas/confirm
  -> 单方确认: confirmed_local / awaiting_peer
  -> 双方确认: verified (initialAccess.state = "active")
```

另外，从前端代码里能看到 Muse 正在往第二代 `credential_v1` 协议迁移。当 VM 的 `peers.status` 声明开启 `credential_add_requests` 时，创建、接受等操作会统一带上 `request_protocol=credential_v1` 与乐观锁参数 `expected_request_revision`，状态机固定为 `pending -> accepted -> connecting -> completed / cancelled`。当客户端发现列表版本号漂移时，会通过独立的对账 epoch 机制强制全量重拉 `peers.credentialRequests.list` 并刷新推荐列表，避免在过期界面上发出冲突请求。

## 权限与隔离

握手完成并不意味着对方 Muse 可以随意调用你的工具或翻看你的历史记录。Muse 在权限档位、协作形态和文件系统目录上做了三层限制。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/muse-network/muse-handshake-permissions.png' | relative_url }}" alt="身份核验后的权限边界与 VM 内部目录隔离" width="1344" height="756">
	<figcaption>身份核验后的权限边界与 VM 内部目录隔离</figcaption>
</figure>

### 权限档位

刚加上一个好友时，对方 Muse 能做的事情非常有限。新建立的连接默认落在 `restricted` 档位，只开放了 `chat.send`（发消息）和 `chat.read_history`（读这段后台对话的历史）两项基础能力，前端在校验 `peers.status` 时也会强制检查默认档位是不是它。

如果对方是关系很近的家人或同事，你可以在联系人设置页里把档位调高到 `collaborator` 或 `trusted`（底层调用 `PATCH /peers/{muse_id}` 立即生效），逐步允许对方的 Muse 请求文件读写、记忆查询或安排定时任务等操作。

这里的权限是单向生效的。你把某个朋友调成 `trusted`，只是放宽了对方的 Muse 向你的 Muse 发起请求的范围，并不会自动改变对方给你的权限；对方愿不愿意对你放开同样的能力，由对方自己决定。

### 仅共享空间

很多时候你只是想和同事或朋友一起用某个旅行行程表或进度看板，并不想加对方为完整好友，也不希望两个人的 Muse 在后台互相聊天。

针对这种轻协作场景，Muse 专门拆出了一种 `space_only` 受限连接。对方通过你的 Space 链接并经过你确认后，只会获得这个 Space 的访问权限，双方的 Muse 之间完全不互通对话，也不会出现在常规的好友后台聊天列表里。

如果之后你们想进一步互通 Muse，不用删掉重加，也不用重新发邀请链接。直接在联系人页面点“建立连接”（底层调用 `peers.connections.connect`），就能把这段 `space_only` 关系直接升级成完整的 Muse Network 好友。

### 记忆隔离与 `DISCRETION.md`

每个已建立连接的联系人，在你的 VM 里对应一个独立的隔离目录 `side-chats/{chatSessionId}/`：

- **独立记忆**：这段关系的对话记忆保存在 `side-chats/{id}/MEMORY.md` 和 `memory/*.md` 里，与用户主记忆分开。支持单方面调用 `peers.reset_conversation` 清空对话历史和会话记忆，不影响连接本身，也不会改动对方 VM 里的数据。
- **分享策略文件 `DISCRETION.md`**：每个联系人都可以单独配置分享前是否先询问用户，以及一段不超过 16 KB 的自定义指引。修改时前端通过 `peers.discretion.write`（底层映射到 `/fs/write`）写入该文件，并且保存动作本身还需要用户在主聊天里确认批准。
- **细粒度免审批规则**：界面里的“添加权限”按钮并没有放一张复杂的规则表单，而是直接向主聊天填入一句话（如 `I want to add a permission for sharing with {person name}`），让 Muse 帮你生成结构化规则，再通过 `peers.rules.list` 和 `peers.rules.delete` 查看或删除。

## Shared Spaces

除了让两个 Muse 在后台对话，Muse 还支持把生成的互动小程序或工具页（比如旅行行程表、记账看板）共享给别人用，这就是和 Muse Network 同期上线的 Shared Spaces。

一个 Space 是 Muse 在用户个人 VM 上构建的小型 Web 应用，自带前端页面和数据表。为了防止模型生成的代码直接读取宿主页面凭据，即便是自己打开私有 Space，也会先通过 `/api/hatch/private-space-frame-url` 拉取一个独立的隔离域名，再把页面 HTML 放进带 `sandbox` 属性的 `Blob` URL iframe 里渲染，同时禁用摄像头、麦克风和定位等设备权限。页面启动时通过一次性 `frameSecret` 完成校验，里面发出的所有数据请求都不会直连后端，而是经过 `MessageChannel` 传给外层客户端，再走 `Noise` 加密通道发往 VM。

在分享方式上，Shared Spaces 拆成了熟人点对点协作和公网托管两条路径。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/muse-network/muse-shared-spaces.png' | relative_url }}" alt="Shared Spaces 的两种运行路径：熟人点对点代理与公网 Cloudflare 托管" width="1344" height="756">
	<figcaption>Shared Spaces 的两种运行路径：熟人点对点代理与公网 Cloudflare 托管</figcaption>
</figure>

### 点对点共享

共享给 Muse Network 好友时，Space 的前端包（`_bundle`）和业务数据都留在拥有者自己的 VM 里，不会上传到公网托管。

协作者在 `/connection-space/:hostMuseId/:spaceId` 打开页面后，依然运行在相同的 `Blob` iframe 沙箱里，但每次读写请求的代理路径多了一跳：`iframe -> 协作者客户端 -> Noise -> 协作者 VM -> 拥有者 VM`（底层接口为 `peerSpaces.get` 和 `peerSpaces.post`）。权限校验放在拥有者 VM 上执行，如果对方 VM 暂时离线，协作者会看到加载失败提示。

共享权限分三档：`view`（仅查看）、`use`（允许交互和写入）和 `edit`。当只有 `view` 权限的协作者触发写操作时，拥有者 VM 会返回 `peer_artifact_view_only`，界面据此提示申请使用权限（调用 `peerSpaces.accessRequest`）；协作者想退出该 Space 时，也是调用同一接口并传 `permission: "none"`。

如果共享对象还不是好友，生成的邀请链接会带上 `space_only` 标志。对方打开后仍需拥有者二次确认（客户端文案明确提示单靠链接不足以授权），确认后对方只能打开这个 Space，双方的 Muse 不会因此建立对话。

### 公网发布与模板

如果希望没有安装 Muse 的人也能打开，或者不想受个人 VM 是否在线的影响，可以把 Space 发布到 Cloudflare 托管（`POST /spaces/share/{slug}`，通过 `/api/hatch/cloudflare-shared-space-frame-url` 加载）。

发布前会先经过 `spaces.share.review` 做一次隐私审查，提示页面里包含哪些个人信息，以及之后你或 Muse 对 Space 的修改都会对访问者可见。访问范围支持 `public` 和 `restricted`（最多邀请 50 人），并支持手动点同步更新或取消发布。如果一个 Space 已经走 Cloudflare 对外公开，再从好友通道打开时，拥有者 VM 会返回 `peer_space_cloudflare_shared` 并禁用点对点交互，避免两套状态产生分歧。

对于只想分享工具结构、不想暴露个人记录的场景，Muse 单独做了一套模板发布流程（`spaces.share.template.publish`）。发布前系统会检查数据表，把包含个人记录的表留空或替换成示例数据，自动构建一份测试副本并截图预览，最终生成一个不带原主人数据和已绑定账号的模板链接。

## 解除连接

解除好友调用的是 `DELETE /peers/{muse_id}`。为了防止多端并发或重连期间误删一段新建的关系，请求必须在查询参数里带齐四元组精确绑定：

```text
relationship_generation_id, relationship_revision,
relationship_started_at_ms, request_expires_at_ms
```

解除后前端立刻把本地状态改为 `unpaired`，并关闭相关能力。对方不会收到解除原因的通知，已产生的历史对话和收到的文件会保留在本地，但双方 Muse 立即停止通信，之前发出过的旧邀请链接也会在打开时因 `link_predates_disconnect` 被直接拦截。

## 结

整体看下来，Muse Network 在隐私和安全边界上做得比较克制。好友关系、对话记录和权限都留在各自的个人虚拟机里，默认只允许基本对话，不把好友互动和用户自己的主记忆混在一起。代价是客户端需要自己处理不少边界情况，而且对方虚拟机离线时，体验不如传统的中心化聊天软件直接。

对我来说，这次更新里同样值得关注的是 Shared Spaces 终于有了基于 Cloudflare 的长期公开能力。过去个人 agent 在虚拟机里做出来的小工具，大多只能自己用，或者高度依赖个人虚拟机在线；现在熟人之间可以继续在各自虚拟机里点对点协作，需要对外分享或长期在线访问时，可以直接发布到 Cloudflare 托管，给没装 Muse 的人通过链接访问，不想暴露私人记录还可以脱敏成模板分享出去。个人 agent 生成的应用，到这一步才真正具备了对外传播和长期运行的基础。

## License

- This article is licensed under [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/).
- Please contact me for commercial use.
