---
layout: post
title: "再看 Perplexity：想得远不如 pivot 得快"
description: "按 2022 到 2026 年的时间线梳理 Perplexity 的三次 pivot 与财务变化，聊聊它怎么从 -219% 毛利切到企业 agent 与按量计费，以及 CobbleDB、SPACE 沙箱、Code Mode 与精简 harness 等底层重写。"
headline:
modified: 2026-12-29
category: "genai"
tags: ["genai", "agent", "infra"]
section: tech
imagefeature:
mathjax: false
chart: false
comments: true
---

2026 年 12 月 17 日，Perplexity 发了一篇博客《The Emerging Computer Architecture of Intelligence》，整理过去半年重写 agent harness 的做法：把工具砍成十来个基础原语，让模型写一段 JS 自己组合调用，把大块中间数据留在上下文之外，减少不必要的 token 消耗。

几乎同一周，CEO Aravind Srinivas 公布了年底进展：估值 350 亿美元，Nvidia 重点参投，ARR 跨过 10 亿美元，员工超过 1300 人。现在的收入结构和外界印象里的“免费 AI 搜索引擎”差别很大：48% 来自企业客户，超过一半改成按用量计费，全年处理的 1000 万亿 token 里有 74% 消耗在后台替人跑任务的 `Computer` 和 `Teammates` 上。

四年前刚上线时，大家对它的印象基本就是“GPT 套壳”。其实它最早连搜索引擎都不是，只是用来查 Twitter 数据的小工具；后面几年它连续转过三次方向，产品形态和底层架构都换了好几轮。

## 2022–2024：从查表工具到自建搜索

Perplexity 这几个创始人认识的过程还挺巧的。2020 年疫情那会儿，Denis Yarats 在纽约大学（NYU）读博，发了一篇强化学习数据增强的论文（DrQ）；结果才隔了两天，在 UC Berkeley 读博的 Aravind Srinivas 发了一篇思路几乎撞车的论文。两人都没介意，反而发邮件聊了起来，断断续续当了两年网友。

Denis 读博之前在 Quora 写过代码，早就认识也在 Quora 待过的 Johnny Ho。Johnny Ho 在算法竞赛圈里很有名，拿过 2012 年国际信息学奥林匹克（IOI）的满分第一，后来去 Tower Research 做过量化。2022 年夏天三人准备创业，同样出自 UC Berkeley 的 Databricks 联合创始人 Andy Konwinski 也加入进来，成了公司的第四位联合创始人。

<img loading="lazy" decoding="async" src="{{ '/images/perplexity/founders.jpg' | relative_url }}" alt="三位联合创始人在旧金山总部合影（左起：Johnny Ho、Aravind Srinivas、Denis Yarats）" width="1000" height="500">

2022 年 8 月公司在旧金山注册，最早他们拿 OpenAI 的 Codex 试着把英文直接转成 SQL 语句，帮不会写代码的人查数据库，根本没打算做搜索引擎。12 月中旬放出来一个叫 `Bird SQL` 的小工具，专门查 Twitter 上的公开数据，当时连 Twitter 创始人 Jack Dorsey 都转发了。

那时候团队刚起步，融种子轮没什么名气。Denis 之前在 NYU 读博、又在 Meta AI（FAIR）当过研究员，跟 Yann LeCun 在同一个圈子里。他和 Aravind 打听到 LeCun 刚从法国休假回到曼哈顿的办公室，午饭也没吃，在门口等了五个小时。等 LeCun 走出来，他们现场拿 LeCun 自己的 Twitter 账号演示查询，比如查哪些账号回复他最多。演示完，LeCun 答应投了种子轮。

<img loading="lazy" decoding="async" src="{{ '/images/perplexity/early-product.png' | relative_url }}" alt="2023 年初的 Bird SQL 界面" width="3454" height="1998">

同一周（12 月 7 日），他们顺手把类似的思路套到网页上，上线了 Perplexity Ask。两个月后的 2023 年 2 月，Twitter 收紧并关停免费 API，`Bird SQL` 的数据源中断。当时 ChatGPT 刚爆发，早期投资人 Elad Gil 也建议他们转向更大的市场。团队做了第一次转向，放弃查表工具，全力做带引用的联网问答。Aravind 后来在斯坦福访谈里提过，刚开始做产品时他们基本是新手，坚持每句话后面挂引用编号，纯粹是写学术论文留下的习惯。

回头看 2022 到 2023 年那批同期做 AI 搜索的公司，结局分化非常明显。前 Google 广告负责人 Sridhar Ramaswamy 创办的 Neeva，想靠“无广告、按月收订阅费”做一个干净的搜索引擎，2023 年初也加了 AI 摘要；但普通用户早习惯了在 Chrome 和 iPhone 上免费用默认搜索，很难专门改设置再花钱买一个新引擎。做了几年付费用户一直起不来，2023 年 5 月直接关掉消费级搜索，作价约 1.85 亿美元卖给了 Snowflake（Sridhar 本人后来成了 Snowflake CEO）。同期做 YouChat 的 You.com 在 C 端竞争压力很大，2023 到 2025 年转成企业级搜索和 AI 基础设施，C 轮估值 15 亿美元，活了下来但体量小很多。2023 年初在程序员圈子很火的 Phind，在通用问答工具和 Cursor、Claude Code 的夹击下，2026 年 1 月 16 日突然宣布关停。

同一批做搜索的公司里，除了 Perplexity，另一家涨得很快的是 Exa。它 2021 年起步时叫 Metaphor，不用传统关键词匹配，用神经网络直接按意思找网页。2024 年初团队改名 Exa，干脆不做给普通人用的搜索框，专卖给大模型和 agent 调的搜索 API。

这步 pivot 赶上了 2025 到 2026 年 coding agent 和各类 agent 放量：Cursor、Cognition 和 Vercel 这些平台都在后台接了它的接口，月查询量做到 20 亿到 34 亿次。Exa 的 ARR 在 2025 年底还只有约 1000 万美元，2026 年底就跨过了 1 亿美元；估值从 2025 年 9 月 B 轮的 7 亿美元，一路涨到 2026 年 5 月 C 轮（a16z 领投）的 22 亿美元，12 月 Menlo Ventures 领投 5 亿美元 D 轮直接到 70 亿美元。

<img loading="lazy" decoding="async" src="{{ '/images/perplexity/exa-growth.png' | relative_url }}" alt="Exa 月度搜索查询量（2023 年 5 月到 2026 年 9 月）" width="2400" height="1350">

早期 Perplexity 就是调 Bing Search API 加 GPT-3.5。2024 年 1 月拿到 Nvidia 和 Jeff Bezos（个人天使）参投的 B 轮（估值约 5.2 亿美元）之后，查询量涨得很快，继续调外部搜索 API 成本太高，而且随时可能被上游停服（微软后来确实逐步下线了旧版 Bing Search API）。这一年他们把检索和推理收归自研：检索侧基于开源搜索引擎 `Vespa` 建了超过 2000 亿 URL 的网页索引，把关键词匹配和向量语义检索合在同一套节点上，直接召回具体段落；推理侧在默认高速路径上用 `Llama 3.3 70B` 微调出 `Sonar` 模型，跑在 `Cerebras` 芯片上，输出速度做到约 1200 tokens/s，成本远低于直接调闭源模型。

年底公司估值涨到了约 90 亿美元，但《The Information》后来披露的 2024 年财报其实不太好看：全年实际营收约 3400 万美元，光 AWS 云服务和 OpenAI、Anthropic 这些模型接口费就花了至少 5700 万，其中 3300 万全花在了免费和试用用户身上。如果只算付费用户的直接成本，毛利率能写到约 60%；一旦把免费用户的算力摊进来，整体就是负毛利。

2024 年消费级 AI 应用基本都长这样。GPT-4 和 Claude 3.5 Sonnet 当时还很贵，产品为了拉用户又得给免费额度，ChatGPT 自己也是免费用户占大头。单看付费会员，不少公司能做到 50% 到 60% 的毛利，把免费用户的算力摊进来，整体立刻就负了。那会儿投资人不太在意当期亏钱，押的是模型推理单价每年都在降，先把人留住再说。

差不多同期，几家大媒体和它闹起了版权纠纷。`Forbes` 指责它直接改写独家报道，`Wired` 曝光爬虫不遵守 `robots.txt`，道琼斯等媒体陆续把它告上了法庭。

## 2025：渠道扩张、并购与广告失败

到了 2025 年，ChatGPT Search 和 Google AI Overviews 都已铺开，纯网页搜索的获客越来越难。Perplexity 没钱跟 Google 在应用商店和广告位直接竞争，首席商务官 Dmitry Shevelenko（曾在 Uber、Meta 和 LinkedIn 负责商业化）推动了运营商和硬件捆绑的分发路线。

这些合作方式按合作方的诉求分成三类：

- 股权加产品互换（SK Telecom、SoftBank 和 Deutsche Telekom）。2024 年 6 月，韩国最大的运营商 SK Telecom 直接向 Perplexity 投了 1000 万美元，换取自家 AI 助手 `A.` 接入 Perplexity 搜索、3200 万用户免费用一年 Pro，同时提供韩语语料帮模型微调，Perplexity 反过来也投了 SKT 在硅谷的 AI 子公司。SoftBank 和 Deutsche Telekom 则在 2024 年 4 月随融资进场，把 Pro 绑进日本和欧洲的手机套餐；2025 年 3 月 MWC 上，Deutsche Telekom 联合推出定价不到 1000 美元的 AI Phone，把 Perplexity 嵌进系统并附送 12 到 18 个月 Pro。
- 硬件系统级预装（Motorola 和 Samsung）。2025 年 4 月起，Motorola 在新款 Razr 折叠屏和 Edge 手机上全球预装 Perplexity，专门适配了 Razr 折叠后的外屏，买手机送 3 个月 Pro。Samsung 的合作更深，先在 Galaxy Store 送一年 Pro、进智能电视，随后在 Galaxy S26 系列里做到系统级集成，长按侧键或喊“Hey Plex”可以直接调用并操作备忘录、日历和相册，连 Samsung 自家 Bixby 后台的搜索与推理也接了 Perplexity 接口。
- 大流量池赠阅换转化（Airtel 和 PayPal）。印度运营商 Airtel 给旗下手机、宽带和电视用户送 12 个月免费 Pro，用来稳住套餐留存；PayPal 和 Venmo 也在美国 App 里给绑定账户的用户送一年 Pro。Perplexity 靠这批渠道几乎没花广告费就铺开了数千万海外用户，打算在免费期结束后通过话费或账户代扣转成续费订阅。

<img loading="lazy" decoding="async" src="{{ '/images/perplexity/telekom-aiphone.png' | relative_url }}" alt="Deutsche Telekom 展示内置 Perplexity 助手的 AI Phone" width="1200" height="800">

与此同时，除了递交合并 TikTok 美国业务方案、趁反垄断案开出 345 亿美元买 Chrome 这类高曝光动作，它还悄悄完成了一串瞄准产品短板的收购：2024 年 12 月买下 Carbon 拿到对接 Google Docs 和 Notion 的企业连接器，2025 年 1 月收 Read.cv 补设计团队，5 月买下 Chromium 浏览器公司 Sidekick（两个月后发布的自有浏览器 `Comet` 正是基于 Sidekick 改造出来的），10 月买下红杉投资的 Visual Electric。2025 年 6 月，[Bloomberg 报道](https://www.businesstimes.com.sg/companies-markets/telcos-media-tech/meta-discussed-buying-perplexity-investing-scale)称 Meta 私下找它谈过整体收购，扎克伯格也想直接挖 Aravind 去新建的超级智能团队；双方没谈拢，Meta 转头花 143 亿美元拿下了 Scale AI 49% 的股份。

同一时间，广告测试也没跑出来。2024 年底 Perplexity 开始在答案下方试水赞助追问，2025 年 4 月 Aravind 在 TechCrunch 采访里还说过，做浏览器是为了拿站外浏览数据，以后卖更精准的信息流广告。实际跑了近一年，广告收入占总营收不到 0.1%，用户反感答案里掺推广，媒体也没分到钱，继续起诉。

8 月底公司做了第二次转向：彻底停掉广告，推出 `Comet Plus`。Aravind 把它类比成“AI 时代的 Apple News+”：单独订阅每月 5 美元，Pro 和 Max 会员免费包含。Perplexity 先垫了 4250 万美元启动池，后续把这项订阅收入扣掉算力成本后的 80% 放进分账池分给合作媒体，自己留 20%。

这套机制最有意思的地方在结算方式。以前网站靠人点进来看广告赚钱，AI 直接给答案后点击量暴跌，旧的商业模式走不通了。`Comet Plus` 把分账拆成三块：用户通过 `Comet` 直接点进媒体网站的人工访问、AI 总结里引用了该媒体的搜索引用，以及后台 AI agent 读取网页内容替用户干活时的“agent 行为”。思路上很像用 Spotify 或 Apple News+ 的订阅分账池，在 AI 时代重新搭一套内容生态，让内容方即便没人点链接、只是被 agent 读了也能拿到钱。靠这套方案，此前发过律师函的 Condé Nast，以及华盛顿邮报和 CNN 等一批大媒体都签了进来。不过目前进池子的主要还是传统大媒体集团，离 YouTube 那种普通个人创作者都能进来分钱的社区还有距离，而且《纽约时报》和道琼斯依然拒绝合作，继续打官司。

## -219% 毛利与社区风波

运营商大规模送会员叠加免费搜索，很快反噬了财务账单。免费用户和渠道试用用户高频调用昂贵的闭源模型，收入转化又需要周期。虽然 2025 年底 ARR 冲到了 2 亿到 2.32 亿美元，财务副总裁 Daniel Kwak 向 Bloomberg 透露，**2025 年第四季度整体毛利率跌到了 -219%**，每收 1 美元，光直接算力和模型成本就要倒贴 3.19 美元。

后台为了省钱开始悄悄把部分付费请求路由到便宜模型。最先发现这件事的是 Reddit `r/perplexity_ai` 社区的重度用户：明明手动选了 Claude Sonnet 或 Opus，回答却瞬间刷出且质量明显变浅，显然被切到了便宜的 `Sonar`。社区里很快流行起两种核对办法，要么在自定义提示词里逼模型先报真实身份，要么在书签 URL 末尾拼 `#?model=claude-sonnet` 强行锁路由。

这些投诉在 2026 年 6 月演变成了加州的付费用户集体诉讼，原告指控它未充分告知就大砍 `Deep Research` 每日额度并暗中降级模型。目前这起案子还没有和解，仍处在加州北区联邦法院法官 William H. Orrick 审理的程序动议阶段。Perplexity 提交了驳回起诉动议（质疑原告申请禁令救济的诉讼资格）和强制仲裁动议，双方在秋天完成了书面答辩，法院排定的视频听证会就在 2027 年 1 月 6 日。

同一时期，`Comet` 浏览器也连续暴露出权限和隐私问题。浏览器里的 AI 助手天然继承了用户所有已登录标签页的权限，传统同源策略在自然语言指令面前几乎失效：Brave 安全团队演示过在一条普通的 Reddit 折叠评论里放进隐藏指令，用户点一下总结页面，助手就会跨标签页打开 Gmail 读出一次性验证码并外传；LayerX 披露了靠单条 URL 参数外传邮件和日历的 `CometJacking`；Zenity Labs 的 `PleaseFix` 更是做出了零点击日历邀请劫持本地文件和 1Password 的攻击链。2026 年 11 月底，`Comet` 还因关闭浏览历史开关后仍回传完整 URL 遭遇隐私集体诉讼。

## 2026：企业 GTM 与按量计费

广告跑不起来，20 美元包月又覆盖不了算力开销。2026 年，Perplexity 做了第三次 pivot，开始做能替人连续干活的 agent，主要卖给愿意付高价的企业和重度用户。

最核心的是 2 月上线的 `Perplexity Computer`。它和问答框完全不同：你直接给一个要交付的目标，比如拉取几家竞品财报做对比表，或者搭一个数据看板，系统会把目标拆成子任务，在隔离云端环境里并行拉起多个子 agent，自己操作文件系统、无头浏览器以及 Slack 和 GitHub 等 400 多个外部工具，在后台跑几小时甚至几天。界面右侧能实时看到执行步骤和云端桌面，碰到需要扫码或人工登录时点一下接管就行。不同子任务还会按擅长领域分给不同厂商的模型。8 月他们又补了本地版 `Portable Computer`，跑在用户自己的 24GB 显存 GPU 或 NVIDIA `DGX Spark` 上，常规步骤跑本地开源权重，遇到复杂步骤弹窗确认后再发给云端模型。

<img loading="lazy" decoding="async" src="{{ '/images/perplexity/perplexity-computer.png' | relative_url }}" alt="Perplexity Computer 生成的咖啡期货研究报告与执行卡片" width="1640" height="1476">

11 月他们在 `Computer` 之上推出了 `Teammates`。`Computer` 偏一次性交办任务，`Teammates` 则是给 AI 定一个常驻岗位，比如每天盯着 GitHub PR 做代码评审、追踪市场动态或跟进账单。它会记住之前干过的活，持续盯着 Slack、Linear 这类办公工具，有变动就主动处理，需要做决定时再来找人。12 月加上多人协作后，几个同事和几个 AI 角色可以在同一个项目空间或频道里共用上下文。

<img loading="lazy" decoding="async" src="{{ '/images/perplexity/perplexity-teammates.png' | relative_url }}" alt="Perplexity Teammates 官方宣传图" width="1200" height="630">

这两个产品直接拉起了 2026 年的营收。2025 年底 Perplexity 的 ARR 还在 2 亿到 2.32 亿美元；2 月底上线 `Computer` 后，《金融时报》披露其 3 月单月营收环比跳涨 50%，ARR 冲到 4.5 亿美元，8 月过 7.5 亿美元，11 月底跨过 10 亿美元，一年涨了约 4.5 倍。

单月能跳这么高，主要因为收费结构改成了席位费加按量 credit（约 100 credit 折合 1 美元），把存量重度用户的消费上限直接打开了。以前卖 20 美元包月，做到 10 亿美元 ARR 得维持四百多万付费用户，重度用户越活跃公司越亏。现在套餐只含基础额度，跑一次完整的研报或小应用经常花掉几千 credit，超出就按量加购；加上面向开发者的 Search API、Sonar API 和监测网页变化的 Monitor API，超过一半收入很快转成了按量计费。

<img loading="lazy" decoding="async" src="{{ '/images/perplexity/pricing-math.png' | relative_url }}" alt="固定包月与按量计费的营收模型对比" width="1344" height="756">

2026 年 OpenAI、Anthropic 和 Google 都在推自己的搜索和云端 agent，竞争已经很挤，Perplexity 还是把企业收入做到了总营收的 48%（覆盖 52 家财富 100 强，包括 NVIDIA、PayPal 以及律所 Latham & Watkins 和咨询公司 AlixPartners）。

它切进大公司主要靠两块。一块是把闭源商业数据和企业内部系统接进同一套工作流：2026 年它打通了 FactSet 和 PitchBook 这类金融商业数据库，也接上了 Microsoft 365、Snowflake 和 Databricks。投行、咨询和律所团队原本要在几个终端和文档库之间手动拼材料，现在一条任务就能并行拉取并带引用出报告，预算直接从研究软件里切出来，客单价比普通问答工具高得多；全年 1000 万亿 token 里有 74% 消耗在 `Computer` 和 `Teammates` 上。另一块是模型中立：几家大厂只会主推自家模型，但前沿模型隔几个月就轮流领先，Perplexity 把约 20 个主流模型打包在一份合同里，企业 IT 部门不必反复走采购和安全审批。

获客成本也压得很低。2024 到 2025 年烧钱换来的上亿级 C 端月活并没有白费，不少员工早就自己用顺手再带进团队，外部再配合 HP、Zoom 和 Stripe 推企业试用。首席商务官 Dmitry Shevelenko 提到，早期只靠个位数销售就签下几万家企业账户；整个 2026 年营收涨了 4.5 倍，团队人数只扩了 10% 到 20%。不过按量计费占比过半，意味着这个 10 亿美元 ARR（按近期月收入乘 12 计算）和传统年度订阅 SaaS 不同，客户缩减用量或切回模型原厂时，收入回落也会更快。

营收放量的同时，利润表和现金流也明显好转。按 Bloomberg 披露的数据，财务副总裁 Daniel Kwak 提到含免费用户算力的**整体毛利率从 2025 年第四季度的 -219% 扭正到 2026 年第三季度的 +17%**，剔除免费用户后的**付费侧毛利率在 50% 到 56%**。之所以能扭正，除了高毛利的按量计费占比拉高，成本端还有一个关键改动：Aravind 透露他们把绝大多数常规快搜流量从昂贵的闭源前沿 API 切到了基于 `DeepSeek` 和 `GLM` 后训练的自研模型上，一年直接省下 1 亿到 2 亿美元，只把高价前沿模型留给复杂的 agent 步骤。

到 2026 年 12 月，Aravind 更新全年进展称整体毛利率同比提升了 19 个百分点，现金消耗下降了 47%，做到 10 亿美元 ARR 累计烧掉的现金约只有 Anthropic 的五分之一；Daniel Kwak 预计按这个节奏，公司有望在 2027 年底或 2028 年初实现整体盈利。年底这轮 350 亿美元估值融资（比 2025 年高点 200 亿美元涨了 75%）由 Nvidia 重点参投，双方约定 Perplexity 在企业 agent 上的后训练成果反哺 Nvidia 的开源模型 `Nemotron`。

## 支撑转型的底层工程

单靠涨价和切企业客户还不足以让长周期 agent 跑出正毛利。2026 年 6 月到 12 月，Perplexity 密集重写了几层底层，每一块都直接对应前面提到的成本、延迟和长周期任务稳定性问题。

### 用 Rust 数据库换掉 DynamoDB

2026 年 9 月 14 日的工程博客介绍了他们自研的 `CobbleDB`。此前这块线上热数据放在 Amazon DynamoDB 上，但 AI 搜索的读取模式和普通 KV 业务差别很大：在线峰值超过 20 万 RPS，一次搜索经常要同时拉回 100 到 120 个网页的内容；每条记录除了切好的网页段落还带着稠密向量，单条体积约 50 KB。按量计费下存储和流量账单涨得很快。更麻烦的是，后台换分块策略或重训 embedding 模型时要全量重索引，大流量写入直接打进同一个托管库，会拖慢前台查询，尾延迟抖动也没法精细控制。

<img loading="lazy" decoding="async" src="{{ '/images/perplexity/cobbledb-arch.png' | relative_url }}" alt="CobbleDB 读写分离架构" width="1344" height="756">

`CobbleDB` 把写入和在线读拆成了两条互不干扰的链路。离线侧用 `Pillar`（基于 `YTsaurus` 和机械硬盘）承接爬虫更新和重索引的原子写入，无状态服务 `Lorry` 定期按分区把更新打包传到 Amazon S3。在线侧的 `CobbleDB` 热节点用 Rust 编写，去掉了分布式事务和同步共识协议，每个分区放三个副本，各自按独立节奏从 S3 异步拉取批次文件写入本地 NVMe 上的 `RocksDB`，旧版本交给后台 compaction 清理。某个副本同步慢了一拍，也不会卡住前台查询或其他副本。

读取路径上，前端无状态路由器按一致性哈希定位分区，优先访问同可用区（AZ）的副本以降低延迟和跨区流量费。热节点内部调用 RocksDB 原生 `MultiGet` 一次拉上百条 key；遇到主副本因磁盘忙或 compaction 响应变慢时，路由器不等超时就向备副本补发一次试探读（hedged read），谁先返回用谁。切过去之后，热数据批量读 P50 从 31.4 ms 降到 5.60 ms，P90 从 56.7 ms 降到 9.77 ms，P99 从 123 ms 降到 24.2 ms，整体存储和服务成本至少降了 20%。

### 自建长周期沙箱 SPACE

7 月 15 日公开、10 月开源的 `SPACE`（Rust 编写，Apache 2.0，自带 E2B Python SDK 兼容层）专门用来跑 `Perplexity Computer`。普通容器共享宿主机内核，隔离和长周期状态保存都不够干净。`SPACE` 给每个任务起一台独立的 Firecracker 微虚拟机，密钥和网络出站策略全部留在虚拟机外面；宿主机靠 `Btrfs` 写时复制克隆模板，把创建中位延迟从 185 ms 压到约 60 ms，并支持挂起释放主机、按脏页做增量快照，以及从同一时间点分叉出并行环境测试不同方案。9 月和 11 月团队用 12 个前沿模型对它做了两轮红队测试，虚拟化边界 0 逃逸，修补了几处借 DNS 和共享 CDN 绕过网络白名单的漏洞。

### Code Mode 与精简 Harness

传统的 tool calling 在广度检索时很费时间，token 也烧得快。每搜一次或抓一个网页都要完整往返一轮模型推理，查几十个对象就得来回十几轮，返回的原始网页和 JSON 又会全量写进上下文窗口。

Perplexity 分两步改掉了这套做法。2026 年 6 月先试了 `Search as Code`，让模型生成 Python 代码丢进独立 Linux 容器里调检索 SDK，轮次少了，但每次起容器的开销偏大。12 月初在 Agent API 里正式上线的 `Code Mode`（通过 `programmatic_tool_calling` 开启）干脆去掉独立容器，在 agent 主循环内直接嵌入轻量的 QuickJS WebAssembly 运行时跑 JavaScript。

网页搜索、金融搜索以及各类 MCP server 和沙箱工具都统一挂在强类型的 `tools.*` 对象下，异步任务通过非阻塞的 `exec_wait` 等待。模型一次性写一段短脚本，在本地运行时里并发拉取和去重过滤，只把筛好的结果返回给上下文：

```js
const results = await Promise.all(
  queries.map(q => tools.web_search({ query: q }))
);
const filtered = results.flat().filter(r => r.year >= 2025).slice(0, 10);
return filtered.map(r => ({ title: r.title, url: r.url, snippet: r.snippet }));
```

在衡量广度发现与证据核验的 WANDR 基准上，`Code Mode` 拉高了得分，测试成本比旧预设最多降了 53%。

<img loading="lazy" decoding="async" src="{{ '/images/perplexity/harness-arch.png' | relative_url }}" alt="Perplexity Harness 与 Code Mode 执行架构" width="1344" height="756">

12 月 17 日的《The Emerging Computer Architecture of Intelligence》把这套机制并进了重写的通用 harness。早期模型不太会自己组合步骤，工具列表堆到了 42 个复合工具；新版本只保留十来个基础原语（不到 Claude Code 等方案的四分之一），复杂逻辑统一让模型用 `Code Mode` 写 JS 现场组合。A/B 测试里，单这一项改动就把输入 token 压低了 21% 到 29%，总成本降了 8% 到 12%，任务可靠性也有所提升。

线上日志里，部分默认放进会话的平台反射工具调用率不到 1%。新版把内置 skill 改成按需加载，单会话激活数中位数从 41 个降到 15 个。为了让推理层尽量命中 prefix caching，前缀稳定性被定成硬性接口契约，新状态一律向后追加，不原地改写前面的历史。长任务运行数小时迟早会触发上下文上限，压缩（compaction）因此移到后台异步执行，前台继续推进，每次压缩的阻塞时间从 39 秒降到 2.2 秒。

## 结

Aravind 在《Invest Like the Best》里说过一句话：

> In AI, adaptability outweighs foresight. How many iterations on your initial idea? How many interactions with reality? How fast can you change?

把 Perplexity 的业务变化和工程博客串起来看，这家公司确实不太在跑不通的方向上耗着，产品和收费方式换得快，底层的数据库、沙箱和 harness 也愿意直接重写。

不过看完这几轮转向，一个很现实的问题是：ToC 这条路其实一直没真正跑通。单靠消费级搜索，普通人一个月愿意付 20 美元基本就到顶了，广告一加进去既影响体验又赚不到钱，ARPU 覆盖不了推理成本和免费流量。最后还是得靠企业客户和按量计费把收入拉到 10 亿美元，把整体毛利从负值拉回 17%。

现在大家都在做的 personal agent，往前走也得面对几道现实挑战。相比单次搜索，agent 跑的是多步长周期任务，token 和沙箱开销高得多，C 端能不能靠直接交付结果把付费意愿拉出 20 美元月费的上限，还需要更多高频场景来验证。定价上同样两难：低价包月容易因为重度用户导致毛利转负，改成按量计费又会抬高普通人的使用门槛，想把单客成本压下来，除了等模型继续降价，大小模型路由和精简 harness 这类工程优化基本少不了。另外，personal agent 要替人办完事，天然需要接触邮件、日历和各类已登录账号，前面 `Comet` 暴露出的提示词注入和权限隔离问题，在这个方向上同样绕不开。

## License

- This article is licensed under [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/).
- Please contact me for commercial use.
