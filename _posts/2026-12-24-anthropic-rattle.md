---
layout: post
title: "Anthropic 实验性语言 Rattle"
description: "梳理 Anthropic 开源的实验性系统编程语言 Rattle 与定理证明器 AnTT 的设计思路、代码案例、作者背景以及信任边界和局限。"
headline:
modified: 2026-12-24
category: "genai"
tags: ["genai", "pl"]
section: tech
imagefeature:
mathjax: false
chart: false
comments: true
---

Anthropic 在 GitHub 上开源了 [`anthropics/rattle`](https://github.com/anthropics/rattle)，这是一门类 Rust 的实验性系统编程语言，内置形式化验证。主要作者有三位：

- **Sujay Jayakar**：在 Dropbox 工作了八年，参与用 Rust 重写核心同步引擎 Nucleus（当时大量用 QuickCheck 和模糊测试保证并发正确性）；后来联合创立了数据库平台 Convex；2025 年 5 月到 2026 年 2 月在 Anysphere（Cursor）做基础设施工程，之后加入 Anthropic。他早年面试就习惯用 Haskell，平时做事一直偏重类型系统和并发可靠性，在 Cursor 期间又直接面对 coding agent 大规模生成代码的场景。
- **Benjamin Driscoll**：斯坦福 Alex Aiken 实验室的博士。他在个人主页上直接写着最喜欢的编程语言是 Rust，最喜欢的定理证明器是 Agda。读博期间做了纯函数式语言 Morphic，核心兴趣是用静态编译优化让高层抽象跑出接近手写 Rust 的性能；他的观点是哪怕大模型降低了写代码的常数成本，好的抽象依然重要。在 Rattle 项目里，他设计并实现了 AnTT。
- **Rohan Yadav**：CMU 本科期间做并行函数式语言，在 Cockroach Labs 写过数据库，后来同样在斯坦福 Alex Aiken 门下读博，参与过 Legion 和分布式张量编译器 DISTAL，也在 NVIDIA 做过 GPU 编译器研究。加入 Anthropic 后专注应用形式化方法，此前还在个人博客写过用大模型辅助形式化证明的实践。

rattle 是一个把 Rust 的性能、形式化验证和面向 agent 的工具链做到一起的尝试，但是这个方式是不是适合大多数应用开发，哪怕是 Infra 的场景，我自己很有疑问，分享一些我的观察和思考。

## 什么是形式化验证

业界的质量保证依靠的是 code review 和单元测试。形式化验证做法不一样，是先用数学表达式写出函数必须满足的条件，再写一份证明交给编译器检查。检查通过，说明在模型假设成立的前提下，所有合法输入都不会违反这个条件。

过去很少在普通业务和通用系统代码里用形式化验证，主要因为写证明和维护证明的工作量比写代码本身大很多。实现改十行，对应的证明可能要跟着改几十行，维护成本太高，所以以前除了航天、密码学库和少数内核模块，大部分团队不会采用。

这里先区分两个概念：**形式化验证**是一种保证程序正确性的方法，核心是给代码补上数学证明（即**形式化证明**）；**定理证明器**（如 Lean、Coq、AnTT）是做这件事的工具软件，负责让你把数学命题和推理过程写成代码，再由程序自动检查推导有没有逻辑漏洞。

大模型出现后，写证明的人力成本下降了。agent 可以在几分钟内生成几千行底层代码，但人工逐行审完越来越不现实，单测也很难覆盖所有边界。Rattle 尝试换一种分工：人主要看和确认相对简短的契约（contract）和规范（spec），agent 负责同时写出实现和对应的证明，检查器负责判定证明对不对。仓库根目录还直接放了给 agent 读的 [`skills/rattle/SKILL.md`](https://github.com/anthropics/rattle/blob/main/skills/rattle/SKILL.md) 和 [`skills/antt/SKILL.md`](https://github.com/anthropics/rattle/blob/main/skills/antt/SKILL.md)，教模型怎么查现成的定理、怎么用占位符看还差哪一步没证完，以及证明超时的时候怎么把大目标拆小。

之前也有几条相关路线。Verus 可以直接在普通 Rust 上写验证契约，通过 SMT 求解器（Z3）证明功能正确性，但证明检查完会被擦除，最终还是交给未验证的 rustc 和 LLVM 生成机器码。CompCert 是一个经过 Coq 证明的 C 编译器，确保源码语义和汇编等价，但并不面向日常的现代并发系统开发。Lean 是目前学术界最活跃的交互式定理证明器（proof assistant），Mathlib 生态很成熟，不过它最初是给人交互式写数学证明设计的，不是为了大量 agent 并发生成和增量验证。

## Rattle 写起来长什么样

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/anthropic-rattle/rattle-pipeline.png' | relative_url }}" alt="Rattle 从源码契约到机器码与硬件模型的验证链路" width="1344" height="756">
	<figcaption>Rattle 从源码契约到机器码与硬件模型的验证链路</figcaption>
</figure>

Rattle 的 `.rt` 源码和契约会先经过前端，降级成中间表示 MIR（和 Rust 一样，可以理解成展开语法糖之后的控制流图）。从 MIR 往后分成两条路：一条交给借用检查器和证明生成器产出证明义务，再送进 AnTT 内核核验；另一条交给经过验证的 O3 后端，把 MIR 编译成 x86-64 机器码，同时证明编译结果和 MIR 语义一致。最后机器码的行为落在形式化的 x86-64 和 Linux 进程模型上。

前端从源码到 MIR 这一步目前没有形式化证明，属于 TCB（Trusted Computing Base，必须假设它本身没有 bug 的那部分代码）。真正有定理保证的范围是从 MIR 到 x86-64 机器码这一段。

具体到单个 crate 的目录组织，Rattle 把实现、规范和证明拆放在三个目录里：

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/anthropic-rattle/rattle-crate-boundary.png' | relative_url }}" alt="单个 Rattle crate 内部的人工审查范围与自动核验边界" width="1344" height="756">
	<figcaption>单个 Rattle crate 内部的人工审查范围与自动核验边界</figcaption>
</figure>

`src/*.rt` 放代码和函数上的 `requires`、`ensures` 契约，`specs/*.antt` 放契约用到的数学定义，`proofs/*.antt` 放证明过程。想确认一个库对外承诺了什么，审查者只需要看 `src/` 里的契约和 `specs/` 里的规范；`proofs/` 里面的证明由 AnTT 自动检查，不需要人逐行读。

### 从普通 Rust 方言渐进过渡

为了让已有的 Rust 代码不用一上来就写证明，Rattle 支持 `#![dialect(Rust)]` 方言模式，直接写 `.rs` 文件也会默认启用它。在方言模式下，整数溢出、除零和数组越界会自动插入检查并 panic 中止，类型也自动支持 drop。Rattle 编译器能据此自动证明程序没有内存未定义行为，基本不需要手写证明，代价是它仍然可能 panic 或死循环。

切回纯 Rattle 后，规则就严格多了。整数加法、索引访问和 `as` 转换在运行期不做自动检查，而是各自变成一条编译期证明义务，必须证明不会溢出或越界。同时类型默认是线性的（linear），一个值离开作用域前必须被显式消耗掉，想沿用 Rust 的习惯需要自己写 `#[derive(Drop)]`。函数的副作用和终止性也靠属性标记：`#[never_panics]` 表示不会 panic，`#[total]` 表示不 panic 且一定终止（不能做可能阻塞的 I/O），需要打印日志或者退出的函数则必须标成 `#[unconfined]`。

### Case 1：数组查找 `find`

先看一个最日常的小例子：在 `u32` 切片里顺序查找一个数（摘自 `skills/rattle/SKILL.md`）。

```rust
#[total]
pub fn find(items: &[u32], key: u32) -> Option<usize>
    ensures hit  { (i : ℕ) → result ≡ Some i → item_at items.now i ≡ Some key }
    ensures miss { result ≡ None → (i : ℕ) → item_at items.now i ≢ Some key }
{
    let mut i = 0;
    while i < items.len() {
        if items[i] == key {
            return Some(i);
        }
        i += 1;
    }
    None
}
```

这个函数写的逻辑和普通 Rust 一模一样，区别在于函数头多了两条 `ensures` 和一个 `#[total]`：

- `hit` 规定：如果返回了 `Some(i)`，数组下标 `i` 上的元素一定等于 `key`。
- `miss` 规定：如果返回了 `None`，遍历所有下标 `i`，数组里都不存在 `key`。
- `#[total]` 要求它不能 panic，也一定会停下来。循环里直接写 `items[i]` 不需要运行期越界检查，因为前面的 `while i < items.len()` 已经让检查器能确认下标不会越界。

因为代码里有 `while` 循环，检查器没法凭空猜出“循环每一轮维持了什么性质”和“循环为什么不会一直跑下去”，所以开发者（或 agent）要在 `proofs/Invariants.antt` 里补两条提示：

- **循环不变量**：`j < i` 范围内的所有元素都不等于 `key`（这样循环结束走到 `return None` 时，刚好证明了 `miss`）。
- **递减量**：`length items - i`（每轮循环 `i` 加 1，这个数严格变小且不会小于 0，证明循环一定能结束）。

如果有人手滑把 `i < items.len()` 改成 `i < items.len() - 1` 漏掉最后一个元素，或者没查完就提前 `return None`，哪怕编译期没有跑任何单元测试，AnTT 也会直接报错拒绝。

### Case 2：`Vec::at` 与经过验证的 `unsafe`

再看一个更贴近系统编程的例子，来自 `rattle/tests/programs/vec/vec/src/lib.rt` 的 `Vec::at`：

```rust
#[total]
pub fn at(&self, index: usize) -> &T
    requires { index < length self.now }
    ensures { specs.IsAt self.now index result.now }
{
    unsafe { &*self.buffer.as_ptr().add(index) }
}
```

`requires` 是前置条件，要求调用方在编译期自己证明 `index < length self.now`；`ensures` 是后置条件，承诺返回值指向对应位置的元素。因为 `&self` 是只读引用，契约里用 `.now` 表示它当前指向的值；到了 `push(&mut self, value: T)` 这类可变引用方法里，则会用 `.old` 表示调用前的值，`.new` 表示借用结束时的值，写成 `self.new ≡ self.old ++ [ value ]`。

函数体里直接用了 `unsafe` 做裸指针偏移解引用，没有任何运行期边界检查。在普通 Rust 里，`unsafe` 意味着把安全责任交给开发者自行保证；在 Rattle 里，`unsafe` 代码同样要提交证明给 AnTT 核验（`tests/programs/vec/vec/proofs/Methods.antt` 用分离逻辑证明 `Vec` 各方法，共 511 行；分离逻辑可以简单理解成一种专门用来说明“哪块内存归谁管、互相不重叠”的逻辑）。只要编译通过，就既省掉了运行期越界检查，又保证裸指针不会读越界。

### Case 3：exprc 和 zlib 里的 twin 模式

再看两个完整例子：`exprc`（把算术表达式编译成 Linux x86 可执行文件的编译器）和 `zlib`（压缩解压库）。目前 AnTT 契约里还不能直接调用 Rattle 函数，所以这两个例子都用了叫 `twin` 的写法。

以 `exprc/src/lib.rt` 为例，开发者先用普通 Rattle 写一个解释器 `interpret`，再在 `specs/Twins.antt` 里用 AnTT 抄一份数学定义 `twin.interpret`，然后让 `interpret` 的契约证明两者等价：

```rust
pub fn interpret(expr: &Expr) -> String
    ensures { result ≡ twin.interpret expr.now }
{ ... }

pub fn compile(expr: Expr) -> Vec<u8>
    ensures { Prints result (twin.interpret expr) }
{
    link(&evaluate(expr))
}
```

官方在 README 里也承认这种双写有点丑（"a little ugly"），但 `twin` 本身不需要被信任：一旦 `twin.interpret` 和 Rattle 写的解释器在任何一个表达式上结果不一致，第一条契约就会证明失败。至于 `compile` 契约里的 `Prints`，定义在 `exprc/specs/Process.antt`，它直接引用了 x86 模型里的 `Correct`，含义是：只要 Linux 正常加载这份生成的字节文件且标准输出允许写入，每次公平执行都只会向 stdout 输出这段文本，然后以状态码 0 退出。

`zlib` 的规模更大一些。它用大约 500 行照着 RFC 写的参考实现作为规范，然后给出了三套不同的实现来满足同一份契约：直接翻译自 `lean-zip` 的版本、调优后的新算法，以及带有六段手写内联 AVX-512 汇编的 `assembly` 版本。压缩器里的启发式搜索函数甚至连 `ensures` 都可以不写，因为真正往输出流写字节的 `Blocks::repeat` 接口要求调用方证明“这段距离和长度确实匹配前面出现过的字节”——启发式写得再差也顶多压缩率变低，不会压出解压错误的数据。至于内联 AVX-512 汇编，Rattle 通过 `asm fn` 同时附上机器码指令和一份 Rattle 等价函数体，两边都证明等于同一份 `twin`，证明通过后调用方不需要知道里面用了汇编。

关于 `zlib` 的性能数字，我在 `rattle/examples/zlib/benchmark/README.md` 里核对了一下原始测试方法：他们在 AMD EPYC 9R45（Zen 5）上用未参与调优的 42 个公开文件测了 zlib 格式（不是网上有些文章误传的“不带头和校验和的 raw 格式”，raw 只用来和 `lean-zip-pgo` 对比）。在热进程解压场景下，`rattle-faster` 和 `rattle-assembly` 的速度分别是 `libdeflate 1.26` 的 1.51 倍和 1.56 倍，level 6 压缩分别是 1.69 倍和 2.10 倍。文档也标明了限制：只针对 Zen 5 调优过，还不支持流式解压和预设字典，测试机器上同时还有其他负载，只能算初步结果。

看完 Rattle 的代码和契约，接下来的问题是：`specs/` 和 `proofs/` 里的 `.antt` 文件具体是怎么验证的，为什么 Anthropic 不直接复用 Lean？

## 定理证明器是怎么工作的

在介绍 AnTT 的具体设计之前，先用最小例子看一下 Lean 这类定理证明器的基本工作方式。

在定理证明器里，一条数学命题（比如“如果 `a = b`，那么 `a + a = b + b`”）被表示成一个**类型**，证明这条命题就是写出一个符合这个类型的**表达式或函数**。类型检查通过，证明就成立；通不过，证明就有问题。

如果不用任何辅助工具，直接手写这个类型的底层证明表达式，哪怕只是证一个最简单的等式，写法也会变成这样：

```lean
-- 直接手写底层证明项：显式调用等式替换函数 Eq.subst
theorem double_eq (a b : Nat) (h : a = b) : a + a = b + b :=
  Eq.subst (motive := fun x => x + x = b + b) h.symm (Eq.refl (b + b))
```

这还只是一行等式；真要证一个排序或解压算法，手写出来的底层表达式人基本没法读。

所以 Lean 提供了 `:= by` 和 **tactic（证明策略）**。`by` 的作用是告诉 Lean：“我不自己手拼底层证明项了，后面跟着的是一步步操作指令，你照着这些步骤帮我化简目标，最后在后台替我生成上面的底层表达式。”

把同一条定理改写成 `by` 脚本，每一步的变化就很清楚了：

```lean
theorem double_eq (a b : Nat) (h : a = b) : a + a = b + b := by
  -- 初始目标（goal）：a + a = b + b，已知条件 h : a = b
  rw [h]
  -- 执行 rw [h]（按等式 h 把 a 换成 b）后，目标变成：b + b = b + b
  rfl
  -- rfl 表示等号两边已经完全相同，当前目标清空，证明结束
```

每执行一条指令，工具都会更新剩余还没证完的待办清单，这个清单就是 **goal state（目标状态）**。等所有目标都被清空，Lean 就会把这串操作翻译成完整的底层证明项，交给内层检查器核验。

写到一半不知道第二步怎么写时，可以在代码里先放一个**占位符（hole，常叫“留洞”）**，作用类似 Rust 里的 `todo!()`。比如在 AnTT 里写成 `todo a b p = rw p ?rest`，检查器碰到 `?rest` 不会直接报错退出，而是打印出这个位置上已知有哪些变量（`a : ℕ`、`b : ℕ`、`p : a ≡ b`），以及经过 `rw p` 之后还剩什么目标要证（`⊢ b + b ≡ b + b`）。写证明的人或者 agent 再照着提示把剩下的部分补进去。

架构上，定理证明器通常会拆成两层：外层的 **elaborator** 和内层的 **kernel（内核）**。这里的“内核”不是操作系统内核，而是定理证明器内部最底层的验证核心。

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/anthropic-rattle/prover-layers.png' | relative_url }}" alt="定理证明器中 Elaborator 与 Kernel 的分层结构" width="1344" height="756">
	<figcaption>定理证明器中 Elaborator 与 Kernel 的分层结构</figcaption>
</figure>

举个直观的例子：假设外层负责解不等式的 tactic（比如 `omega`）或者 41 万行的 `elaborator` 出了一个 bug，在某个边界条件下误生成了一条证明 `1 = 2`（或者跳过了某条越界检查）的底层表达式。因为这份表达式最终必须送进内层的 `kernel` 验算，而 `kernel` 不管你是用什么 tactic 搜出来的，只按最基础的逻辑规则逐条检查，发现这一步推不出来就会直接拒掉。

这样分层有两个直接的价值：一是大幅缩小真正需要信任的代码范围（TCB），审阅或者二次验证时只需要重点盯住 1.7 万行的小内核（Lean 的内核更小，只有几千行），不用把 40 多万行的外层全部证明一遍；二是外层可以放心地迭代各种简写语法、类型推导和自动化策略，就算偶尔写出了 bug，也不容易立刻破坏底层验证的可靠性。

## AnTT：为什么不直接用 Lean

AnTT（读作 "ant"）是 Rattle 配套的定理证明器，写成一个独立的纯 Rust workspace，第三方依赖很少，整个 `Cargo.toml` 里只允许四个外部依赖：`libc`、`mimalloc`、`serde_json` 和 `num-bigint`。官方 Releases 里没有预编译二进制，但在 Apple M5 macOS 上直接执行 `cargo build --release -p antt -p antt-core` 就可以编出来，用时 7 分 49 秒。

相比 Lean 4，AnTT 在工程上做了几处明显面向 agent 和大规模并行验证的改动。

### 没有可变 goal 状态的战术和反例输出

前面看到，Lean 的 `by` 脚本会维护一个不断变化的全局目标状态（goal state），人一边敲代码一边看面板很方便，但让程序并行检查和保持行为稳定会比较麻烦。AnTT 里没有 `by` 证明脚本，`rw`、`simp`、`omega` 和 `grind` 本身就是普通的表达式项，在目标位置按类型检查规则直接求值。

我故意在本地写了一个错误的边界条件引理 `bad-bound : (i len : ℕ) → i ≤ len → i < len`（模拟写数组访问契约时把 `<` 错写成 `≤`），交给 `omega` 证明。0.03 秒后它直接给出了反例：

```text
src/Lib.antt:5:21: TacticRefused: in `bad-bound`: `omega`: the goal does not follow from what it read. All of that holds, and the goal fails, at `i` = 0, `len` = 0.
```

对写证明的 agent 来说，看到 `i = 0, len = 0` 这组具体数字，比看一行抽象的类型不匹配更容易立刻判断是契约写错了，还是循环不变量漏了条件。

前面提到的留洞工作流在 AnTT 里也可以直接跑。在 `todo a b p = rw p ?rest` 上执行 `antt check --allow-holes --goals src` 或 `antt info src/Lib.antt:6:19`，输出直接列出了上下文 `a : ℕ`、`b : ℕ`、`p : a ≡ b` 以及剩下的目标 `⊢ b + b ≡ b + b`。`antt report` 还能输出 JSON，记录每个声明的 `elab_micros`、`kernel_micros` 和步数（我的小 demo 整份文件 elaborator 用了 774 微秒，内核用了 442 微秒）。

### 默认不透明和受控展开

在很多定理证明器里，定义了一个函数 `f` 之后，后续证明在检查类型时往往会自动把 `f` 的实现体一路展开成大段表达式。这会带来两个直接的问题：一是表达式越滚越大，类型检查越来越慢；二是增量缓存很难做好——假设 A 的证明调用了 B，A 其实只用到了 B 的函数签名和契约，并不关心 B 里面怎么写的，但如果检查器默认会展开 B，那么哪怕你只重构了一下 B 的内部实现（签名和契约完全没变），缓存系统也得把 A 以及后面几百个依赖 A 的证明全部重跑一遍。

AnTT 把默认行为反了过来：所有定义默认都是“关闭的”，哪怕在同一个文件里也不会自动展开计算。如果某个证明确实需要看到函数内部怎么写的，必须在签名下面显式写一行 `unfolding 函数名`。

这样平时不展开的调用在检查时只比较函数名和参数，开销很小；每个证明到底依赖了哪些函数的内部实现，全都是显式声明的，编译器可以放心地把声明拆成任务并行跑，并做细粒度的增量缓存。

我在本地用 AnTT 官方文档里的 `Bag` 测了一下（下一节会解释 `Bag` 是什么）。证明 `sum (7 ∷ 8 ∷ 9 ∷ []) ≡ 24` 时，如果不加 `unfolding sum`，运行 `antt check src` 会直接拒绝：

```text
src/Lib.antt:18:19: TypeMismatch: in `total-no-unfold`: write the line `unfolding sum` under the signature, as its one such line: a trial run with it got past this refusal
  `sum` does not unfold here: if the body needs it, name it on an `unfolding` line under this declaration's signature ...
  expected type `sum (7 ∷ 8 ∷ 9 ∷ []) ≡ 24`, but this has type `sum (7 ∷ 8 ∷ 9 ∷ []) ≡ sum (7 ∷ 8 ∷ 9 ∷ [])`
src/Lib.antt:17:1: note: a trial run of this declaration was admitted by the kernel. (in `total-no-unfold`)
  That run had the line `unfolding sum` under its signature.
```

AnTT 报错时还在内部自己试跑了一次加上 `unfolding sum` 的版本，确认能通过，就直接告诉用户（或者 agent）在签名下面补上哪一行。补上之后重新跑，0.17 秒通过。

用 `antt print src/Lib.antt total-ok` 查看它生成的底层核心项，可以看到这个依赖跟踪是怎么落地的：

```text
symbol "demo.@{sum}" ≤ ⊤
symbol "demo.@{total-ok}" ≤ Υ "demo.@{sum}"
"demo.total-ok.@unfolding" : [Υ "demo.@{sum}"] → ...
sealed "demo.total-ok" : Sub (...) [Υ "demo.@{total-ok}" ↦ "demo.total-ok.@unfolding" *]
```

这几行里的核心信息是：AnTT 给 `sum` 和 `total-ok` 各打了一个内部标记（`symbol`），然后把 `total-ok` 的实现封起来（`sealed`），同时在内核数据结构里记了一条 `demo.@{total-ok} ≤ Υ "demo.@{sum}"`——意思是 `total-ok` 的证明里打开过 `sum` 的函数体。以后做增量编译和缓存时，不需要靠外部构建脚本按文件粗暴猜依赖；如果 `sum` 的实现变了，缓存可以精准知道哪些声明打开过 `sum`（需要重查），哪些只用了 `sum` 的签名（直接复用旧结果）。

### 双内核设计

回到前面画的分层图，AnTT 在验证内核这一层放了两套实现：日常 `antt check` 用的是追求速度的主内核（`kernels/judge`，约 1.7 万行代码，带字节码编译和解释器）；最终复核时还有一个独立的慢速内核 `antt-core`（`kernels/proved`），作者把它的规则通过 Charon 和 Aeneas 翻译到 Lean 里证明过无公理情况下的自洽性（这个 Lean 证明本身尚未开源）。

主内核的速度表现不错。即使在 macOS 上（缺少 Linux 的 `/proc/self/exe`，自动退回无缓存模式），在 M5 上直接 `antt check` 官方库，`lib/src`（85 个模块、2,178 个声明）只用了 0.40 秒，`lib/native/src`（36 个模块、1,423 个声明）用了 0.41 秒，`lib/reals/src`（74 个模块、1,352 个声明）用了 0.84 秒。用 `antt print` 导出核心项再交给 `antt-core --kernel new` 复核 `next-in-bounds`，0.028 秒完成检查并打印完整传递闭包上的类型和公理信息（`axioms: none`、`passed`）。目前 `antt-core` 的经证明慢速内核（`--kernel proved`）只支持在 Linux 上运行。

### 进阶特性：立方类型论与 `Bag`

如果你之前看过 AnTT 的 README，可能会被“直谓性笛卡尔立方类型论（Cartesian cubical type theory）”这个名词劝退。它解决的问题其实很具体：

在 Rust 或 Python 这类普通语言里，`[1, 2]` 和 `[2, 1]` 是两个不同的列表，因为元素排列顺序不一样。但写数学规范时，我们经常需要把不同顺序或不同存储方式的表示看成同一个东西，比如“无序集合”或“有理数（2/4 和 1/2 应该是同一个数）”。在传统的定理证明器里，要定义这种“忽略顺序或重复的集合”，要么额外引入公理，要么在后续所有函数和证明里手动带着一条等价关系到处传，写起来非常繁琐。

立方类型论（以及它配套的高阶归纳类型，HIT）允许你在定义数据类型时，直接把“哪两种构造方式算相等”写进类型本身；同时在证明里，如果两个类型结构同构（一一对应），可以直接当成等价的来用，不会破坏计算。下面就是前面测试用到的 `Bag`（无序集合）定义：

```antt
data Bag : Type 0 where
  [] : Bag
  ◌∷◌ : ℕ → Bag → Bag
  swap : (x y : ℕ) (xs : Bag) → x ∷ y ∷ xs ≡ y ∷ x ∷ xs
```

前两行就是普通的链表定义：空集合 `[]`，以及往集合前面放一个元素 `x ∷ xs`。第三行 `swap` 多了一条相等规则，规定把相邻两个元素 `x` 和 `y` 交换顺序后，得到的依然是**同一个 `Bag`**。

有了这条规则以后，任何想操作 `Bag` 的函数都会被类型检查器强制约束：你必须证明“交换相邻两个元素不会改变函数的返回值”。比如写求和函数 `sum`，因为加法满足交换律，`swap` 的情况就能证过去；如果你试图写一个“取第一个元素”的函数，因为交换前两个元素会改变返回值，类型检查直接就会拒绝。

## 编译速度和验证后端的 tradeoff

<figure>
	<img loading="lazy" decoding="async" src="{{ '/images/anthropic-rattle/rattle-vs-verus.png' | relative_url }}" alt="普通 Rust、Rust 加 Verus 与 Rattle 的验证与编译路径对比" width="1344" height="756">
	<figcaption>普通 Rust、Rust 加 Verus 与 Rattle 的验证与编译路径对比</figcaption>
</figure>

普通 Rust 靠单测和 `rustc` / LLVM；Verus 在源码或 MIR 阶段做完 SMT 验证后擦除证明，后面还是交给未验证的 `rustc` 和 LLVM；Rattle 自己写了一套不依赖 LLVM 的后端，分为 `dev` 和 `O3` 两档（外加一套用于自举和测试的 `baseline`），共用同一条语义保持定理。

编译速度方面，Rattle 借鉴了 Swift 的做法：泛型单态化（把泛型函数针对每种具体类型都复制一份代码出来编译）不再是强制要求，只是一种优化手段。在 `dev` 和 `baseline` 构建里，编译器可以把泛型函数只编译一份，运行时动态传入类型大小和方法表（witness table），避免像 Rust 那样在 Debug 模式下生成大量重复代码。官方给出的目标是 Debug 构建比 Rust 快约 10 倍，增量模式下从改代码到产出二进制控制在 100 毫秒以内。到了发布构建，再切到经过验证的 `O3` 后端做特化和优化，不管哪一档，泛型函数本身都只需要验证一次。

代价也比较明显。目前 Rattle 只支持 x86-64 Linux（不依赖 glibc），构建体系绑定在 Bazel 的 monorepo 工作流里，没有独立的包管理器和生态。而且 Rattle 编译器本体是用 Rattle 语言自己写的，仓库没有提供预编译二进制，所以必须通过自举来构建——先用 AnTT 运行一个简化版引导编译器编出第一代 `rattle`，再让它反复编译自己直到两次 O3 产物字节完全一致。官方给出的要求是带 AVX2 的 x86-64 Linux 和 32 GiB 内存，12 核机器上跑四到六个小时，上手门槛比装 `rustup` 高不少。

## 信任边界和现阶段的坑

`rattle/docs/THREAT_MODEL_DETAILS.md` 和 `antt/docs/overview.md` 里把已知的漏洞和信任边界列得很详细。

先解释一下定理证明器里最怕的一类 bug。检查器的职责是判断一份证明对不对；如果检查器自己写出了 bug，把原本正确的证明误拦下来顶多是编译不过，真正严重的是**把错误的证明放了过去**（文档里叫 `wrong yes`，学术上叫 soundness bug），极端情况下甚至能让 `1 = 2` 这类假命题也通过检查。一旦检查器会出现误放，验证通过的结论就靠不住了。

而且这种误放不一定只出在最底层的内核里。外层和工程配套同样会出错：比如增量缓存没发现某条依赖或公理已经改过，直接复用旧结果放行；或者外层 elaborator 解析语法时理解偏了，开发者以为自己在证明条件 A，内核实际验算的是更弱的条件 B。

AnTT 的时间还很短，发布前几天又刚为了提速重写了内核和 41 万行的 elaborator。Anthropic 用 AI agent 持续构造各种边界输入去测试自己的仓库，从 2026 年 8 月底到发布前一共发现了 591 次违规放行，其中 31 次严重到让假命题通过了检查——21 次出在增量缓存上，内核本身 5 次（主内核 4 次、旧内核 1 次），elaborator 5 次，发布时还有 8 个已知问题未修。文档同时列出了 Lean、Agda 和 Verus 在 2026 年被 AI 找出的同类漏洞，说明这不是 AnTT 独有的问题。不过 Lean 已经迭代了十多年，社区还有二十多个独立开发的外部检查器可以交叉复核，而 AnTT 目前既没经过外部审计又刚大改完，现阶段还不能用于生产环境。

验证通过也不代表程序一定能跑出结果。Rattle 的后端定理允许任意函数调用发生栈溢出，也允许程序因堆内存耗尽而 abort，并且把“直接溢出中止”视为满足任何契约。`THREAT_MODEL_DETAILS.md` 里直接给了一段永远会触发 OOM 的代码：

```rust
let mut all = std::vec::from_elem(0u8, !0);
all.push(0);
let _count = all.len();
0
```

这段代码哪怕标成 `#[total]`，也满足任意 `ensures` 契约，因为它根本跑不到返回那一步。所以过了验证之后，还是得实际运行可执行文件才能知道它会不会栈溢出或者内存耗尽。另外，调用 C 的 FFI 函数时，外部函数的契约会直接作为公理引入，只要有一条写错了，整份程序的内存安全保证都会失效。

写弱契约或者写错契约，检查器也不会帮你纠正。`THREAT_MODEL_DETAILS.md` 里列了一批容易误写的情况，最典型的比如在模式匹配里写 `Some LIMIT`：读者以为是在匹配常量 `LIMIT`，其实在 AnTT 语法里这会绑定一个名叫 `LIMIT` 的新变量，从而匹配任意 `Some(...)`，必须写成 `result ≡ Some types.LIMIT`。还有像 `--` 跟在 tab 后面不算 AnTT 注释、结构体的存在量词会忽略不变量这类边界情况。

底层 x86-64 和 Linux 模型本身是靠测试和真实环境对齐的，不是数学证明出来的，而且假设处理器和内核没有 bug、没有挂载调试器、程序不会通过 `/proc/self/mem` 改写自己内存。如果让 agent 来写实现和证明，最后留在人手上的工作并没有消失：你不用逐行读 1 万行实现代码了，但必须读懂并确认 `specs/` 和 `requires`/`ensures` 确实表达了预期的行为，而不是一份存在漏洞的弱契约。

## 业务代码能用上形式化验证吗

对上层业务来说，这套东西真的可行吗，会不会折腾半天写契约和验证，结果还不如直接跑端到端测试、把完整的 user journey 录成视频回放验收来得靠谱？

我觉得对绝大多数业务代码来说，形式化验证确实不 work。业务需求本身很难写成数学规范。像 `zlib` 解压、`Vec::at` 这类模块，对错是封闭且长期稳定的，几百行参考实现就能把规范定义完。但普通业务里混着大量模糊且经常变动的预期：页面布局有没有错位，弱网下加载提示合不合理，某个异常文案产品能不能接受，下周改了规则以后旧数据怎么兼容。这些很难用无歧义的数学公式表达。

前面提到，大模型可以把写实现和写证明的成本降低，但最后确认“这份契约写的是不是我真正想要的产品”的人还是开发者或产品经理。让人去审几百行逻辑公式确认一个业务流程没问题，心智负担和出错概率都远高于直接看一段录制好的 user journey 视频。

更合理的用法还是分层。形式化验证真正有价值的是规范高度明确、长期复用，而且一旦出内存越界或逻辑 bug 代价极大的基础组件，比如编解码、解析器、密码库或者沙箱。大模型降低了写证明的门槛后，这些底层组件可能会率先用起来；至于上层业务和前端交互，大概率还是继续靠自动化 E2E、录屏回放和线上监控来验收。

## 结

Rattle 现在显然还不能拿去写业务项目。官方置顶写了它只是一个 Research Preview，不维护、不接受外部贡献、也没有经过安全审计，完整自举还需要一台大内存的 x86-64 Linux 机器跑几个小时。

不过仓库里不少设计思路值得参考：默认不透明配合受控展开换取声明级并行和缓存，报错时自动试跑并给出具体反例，把 Rust 的内存安全通过分离逻辑接到经过验证的 `O3` 后端上，再通过 `#![dialect(Rust)]` 提供渐进迁移入口。至于怎么让形式化契约足够简短清晰、让普通工程师也能快速确认没有漏掉边界条件，仓库在 Open Questions 里也还没给出答案。后面如果有人把这些思路往 Verus、Lean 或者更轻量的工具链上迁移，可能会比 Rattle 本体更快走到能用的阶段。

## License

- This article is licensed under [CC BY-NC-SA 3.0](https://creativecommons.org/licenses/by-nc-sa/3.0/).
- Please contact me for commercial use.
