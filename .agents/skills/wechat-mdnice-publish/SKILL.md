---
name: wechat-mdnice-publish
description: >-
  Format a Jekyll blog post or Markdown article with mdnice (editor.mdnice.com)
  and save it as a draft in WeChat Official Account (mp.weixin.qq.com), and
  import published WeChat Official Account articles into Xiaohongshu Creator
  Platform (creator.xiaohongshu.com) as long-article drafts with SEO/traffic
  copy and topic tags via ego-browser. Use when the user asks to typeset a blog
  post with mdnice, push or sync a post to WeChat Official Account drafts,
  migrate or cross-post WeChat articles to Xiaohongshu drafts, or automate
  WeChat/Xiaohongshu publishing prep.
---

# mdnice 排版保存公众号草稿 & 搬运公众号文章到小红书草稿箱

将 Jekyll 博客（或普通 Markdown 文章）通过 `mdnice` 排版，粘贴并保存为微信公众号**草稿**（绝不自动点“发表”或“群发”）；也可将已发表的公众号文章通过小红书创作服务平台「写长文 → 导入公众号文章」批量导入排版，配上站内高流量标题、导读配文和精准话题标签，统一保存到小红书**草稿箱**（绝不自动点“发布”）。整条链路使用 `ego-browser` 操作已登录的浏览器会话。

## 1. 预处理 Markdown 与校验图床

微信公众号编辑器会主动抓取粘贴内容里的外链图片并转存到 `mmbiz.qpic.cn`，因此所有图片必须是**无需登录、公网直连返回 `HTTP 200`** 的 HTTPS 地址。

1. 去掉 Jekyll YAML frontmatter（`--- ... ---`）以及文首的 `# H1` 标题（公众号有独立的标题输入框）。
2. 把 `<figure>` 或本地图片路径统一转换为标准 Markdown 图片语法，指向公网地址（例如 `https://gaocegege.com/Blog/images/...`）：

```python
import re

def convert_jekyll_to_mdnice(src_path, dst_path, base_url="https://gaocegege.com/Blog"):
    text = open(src_path, encoding="utf-8").read()
    body = re.sub(r"\A---\n.*?\n---\n+", "", text, flags=re.S)
    body = re.sub(r"\A\s*#\s+.*\n+", "", body)

    def fig_repl(m):
        img_path = m.group(1).strip()
        alt = m.group(2).strip()
        return f"![{alt}]({base_url}{img_path})"

    body = re.sub(
        r"<figure>\s*<img[^>]*src=\"\{\{\s*'([^']+)'\s*\|\s*relative_url\s*\}\}\"[^>]*alt=\"([^\"]*)\"[^>]*>\s*(?:<figcaption>.*?</figcaption>)?\s*</figure>",
        fig_repl,
        body,
        flags=re.S,
    )
    open(dst_path, "w", encoding="utf-8").write(body.strip() + "\n")
```

3. 用 `curl -sI <url>` 逐张检查返回 `HTTP/2 200` 或 `HTTP/1.1 200`。不要使用需要鉴权的链接（例如 Cloudflare Access 保护的域名），否则会 `302` 跳转到登录页导致微信服务端抓图失败。
4. 若图片是刚 push 到 GitHub Pages 的新文件，先确认线上已返回 `200` 再继续。

## 2. 用 `ego-browser` 打开 `mdnice` 与公众号后台

执行前先运行 `ego-browser skill` 读取当前版本的 API 指南。

- 在一个 TaskSpace（例如 `mdnice-wechat-publish`）中打开两个标签页：
  - `p1`：`https://editor.mdnice.com/`（使用 `{ timeout: 45000, waitUntil: "domcontentloaded" }`，避免因统计脚本或大 chunk 触发默认 `load` 超时）。
  - `p2`：`https://mp.weixin.qq.com/`（同样可用 `waitUntil: "domcontentloaded"`）。

## 3. 检查登录态，必要时交由用户扫码

- **`editor.mdnice.com`（`p1`）**：如果页面出现“微信扫码登录/注册”弹窗，或者 `.CodeMirror` 的 `readOnly === "nocursor"` 且右侧 `#nice` 不渲染，说明未登录。调用 `p1.cdp("Page.bringToFront")` 后执行 `await task.handOff()`，提示用户微信扫码登录 `mdnice`。
- **`mp.weixin.qq.com`（`p2`）**：如果未跳转到 `cgi-bin/home`，停在扫码登录页，同样切到前台并 `await task.handOff()`，提示用户扫码登录公众号后台。
- 用户确认完成后，先调用 `listTaskSpaces()` 判断状态，按 `agentDelegatedToUser` → `takeOverTaskSpace()`、`user` → `claimTaskSpace()`、`agent` → `useTaskSpace()` 恢复同一空间。

## 4. 在 `mdnice` 创建文章并排版

1. 点击文件夹顶部 `+` 按钮新建文章，填入文章标题并点击“新增”，等待 `.CodeMirror` 变为可编辑（`readOnly === false`）。
   - 如果直接对空状态页面做 `cm.setValue()`，虽然文字能写进去，但 React 状态未必刷新，右侧 `#nice` 会保持为空。
2. 点击 `css=.CodeMirror`，依次执行 `ControlOrMeta+a`、`Backspace`，再用 `keyboard.paste(md)` 粘贴预处理好的 Markdown。
3. 保留用户当前默认的 `mdnice` 主题，除非用户明确指定切换主题。
4. 等待 `#nice` 渲染完成，并确认所有图片加载成功：
   ```js
   await p1.waitForFunction(() => {
     const imgs = [...document.querySelectorAll("#nice img")];
     return imgs.length === expectedCount && imgs.every(i => i.complete && i.naturalWidth > 0);
   }, undefined, { timeout: 25000 });
   ```

## 5. 打开公众号编辑器并粘贴排版结果

1. 在 `p2` 上监听弹窗并用**可信点击**打开新建文章页面（不要在 `page.evaluate()` 里调用 `.click()`，否则会被弹窗拦截）：
   ```js
   const popupPromise = p2.waitForEvent("popup", { timeout: 10000 });
   await p2.click("css=.new-creation__menu-item >> nth=0");
   const p3 = await popupPromise;
   await p3.waitForLoadState("domcontentloaded");
   ```
   确认 `p3` URL 包含 `media/appmsg_edit_v2`。
2. 切回 `p1`，点击 `#nice-sidebar-wechat`（`.nice-btn-wechat`），等待出现“已复制，请到微信公众平台粘贴”提示。
3. 切回 `p3`（微信公众号新版编辑器使用 **ProseMirror**）：
   - **标题**：点击 `css=.ProseMirror >> nth=0`（`data-placeholder="请在这里输入标题"`），执行 `ControlOrMeta+a` 后用 `keyboard.insertText(title)` 填入。注意 `#title` 是隐藏的 `<textarea>`，不要直接对它 `waitForSelector` 或 `fill`。
   - **正文**：点击 `css=.ProseMirror >> nth=1`，按 `ControlOrMeta+v` 直接粘贴剪贴板中的 `mdnice` 富文本 HTML。
   - **摘要**：如果 `#js_description` 为空，填入一句简短摘要。
4. 校验图片转存：只检查正文编辑器内的 `img.wxw-img`（**忽略** ProseMirror 自带的空节点 `img.ProseMirror-separator`）：
   ```js
   const wxImgs = [...document.querySelectorAll(".ProseMirror")[1].querySelectorAll("img.wxw-img")]
     .map(i => ({ w: i.naturalWidth, h: i.naturalHeight, ok: i.complete && i.naturalWidth > 0, qpic: /qpic\.cn/.test(i.src) }));
   ```
   确认数量与文章一致，且全部 `ok: true`、`qpic: true`。

## 6. 保存草稿并保留编辑页

1. 点击 `保存为草稿`（精确匹配，**严禁**点击 `发表`、`继续发表` 或 `群发`）。
2. 等待 URL 变为包含 `appmsgid=<id>`（例如 `media/appmsg_edit&action=edit&...&appmsgid=100000367`），再次读取标题、正文字数、小标题数和 `img.wxw-img` 状态确认持久化成功。
3. 调用 `await task.finish({ keep: ["p3"] })` 保留草稿编辑页，提醒用户在浏览器里目视确认排版、选择封面图和原创声明，再自行决定何时发表。

## 7. 常见坑

- **未登录 `mdnice` 时预览区为空**：`readOnly: "nocursor"` 时修改 CodeMirror 不会触发渲染，直接交由用户扫码登录即可。
- **鉴权图片无法自动转存**：确认图床 URL 未被 Cloudflare Access / 登录页拦截（`curl -sI` 应返回 `200` 而非 `302`）。
- **弹窗被拦截**：打开公众号“文章”编辑页必须用 `page.click()` 可信点击，不能在 `evaluate()` 里调用 DOM `.click()`。
- **隐藏标题框**：`#title` 存在但不可见，实际输入需操作第一个 `.ProseMirror`。
- **误判空图片**：ProseMirror 会在正文插入多个 `src=""` 的 `img.ProseMirror-separator`，统计与等待时必须过滤 `img.wxw-img`。
- **保存状态判断**：不要只等“已保存”toast 文案，检查 URL 出现 `appmsgid=\d+` 最可靠。
- **后台截图帧可能空白**：如果 `screenshot()` 返回纯灰帧，可在回复中明确说明，并保留 `p3` 标签页让用户直接在浏览器中目视复核。

## 8. 搬运已发表公众号文章到小红书草稿箱（`creator.xiaohongshu.com`）

### 8.1 获取已发表公众号文章链接与原文

1. 在已登录的 `mp.weixin.qq.com` 页面中（URL 含 `token=<token>`），用 `page.fetch()` 调用：
   ```
   /cgi-bin/appmsgpublish?sub=list&search_field=null&begin=0&count=20&query=&type=101_1&free_publish_type=1&sub_action=list_ex&token=<token>&lang=zh_CN&f=json&ajax=1
   ```
   循环分页解析 `publish_page` → `publish_list[].publish_info` → `appmsgex[]`，提取 `title`、`link`、`digest`、`create_time`，过滤 `is_deleted: true` 以及重复或非目标文章。
2. 撰写小红书标题和配文前，先抓取目标公众号文章页面，提取 `#js_content` 正文文本，确保所有数字、案例、引用和技术细节真实准确，不要仅凭标题发挥。

### 8.2 检查小红书登录态与公众号关联

1. 打开 `https://creator.xiaohongshu.com/publish/publish` → 切换 **`写长文`** → 点击 **`管理已关联公众号`**，确认目标公众号在关联列表中状态为 **`生效中`**。
2. 若关联列表为空，且该公众号此前已绑定到另一个旧小红书账号：
   - 可直接在已登录的微信公众平台后台（`设置与开发 → 账号设置 → 授权管理`，即 `component_unauthorize?action=list`）找到 **`小红书长文助手`** → **`查看平台详情`** → **`取消授权`** → **`确定`**，省去登出切换旧小红书账号的麻烦。
   - 解绑后回到目标小红书账号点击 **`新增关联账号`** → **`确认并前往关联`**，将页面切到前台（`cdp("Page.bringToFront")`）并 `await task.handOff()`，提示用户用公众号管理员微信扫码完成授权。
   - 用户确认完成后恢复同一 TaskSpace，先重新点击 `管理已关联公众号` 确认目标公众号显示 **`生效中`**，再开始导入（注意授权回调常会在新标签页打开，确认成功后可关闭多余回调页）。

### 8.3 一键导入与 Stage 1 长文排版校验

1. 在 `写长文` 页面点击 **`导入文章`** → 在 `css:textarea[placeholder="在输入框内粘贴链接"]` 填入公众号文章 URL → 保持 **`保留原样式`** 勾选 → 点击 **`一键排版`**。
2. 轮询等待（最多 120s），直到 `排版中` 消失且 `textarea[placeholder="输入标题"]` 出现；若页面出现明确平台错误，提前抛错退出：
   ```js
   const err = document.body.innerText.match(/该公众号尚未完成关联|导入失败|获取失败|排版失败|已达.*上限/)?.[0];
   ```
   **不要**用宽泛词（如单独的 `上限`）匹配整页 `innerText`，否则文章正文里包含该词会误触发中断。
3. 等待 `图片上传中` 提示消失后，校验 `[role="textbox"][aria-label="长文正文"] img` 的总数和 `complete && naturalWidth > 0`，并记录分页数（如 `1 / 28`）。**不要修改 Stage 1 长文正文内容**，确认后点击 **`下一步`** 进入 Stage 2。

### 8.4 Stage 2 标题、配文与差异化话题标签

1. **标题**（`css:input[placeholder="填写标题会有更多赞哦"]`）：
   - 小红书上限为 **20 个全角字符**（中文/全角标点计 1，ASCII 字母数字计 0.5），建议控制在 `≤ 19.5`，填写后必须校验 `input.value === expectedTitle` 未被截断。
   - 用**具体数字、真实反差、项目/公司名**吸引点击（例如：`10亿美金ARR！Modal如何靠AI沙箱逆袭`、`从-219%毛利到10亿ARR！Perplexity翻盘史`），避免平铺直叙的“XXX 全解析”，也不要写成夸张震惊体。
2. **配文**（页面中存在**两个** `.tiptap.ProseMirror`，`nth=0` 是隐藏的 Stage 1 正文，**必须操作 `css:.tiptap.ProseMirror >> nth=1`**）：
   - **说人话，对齐 `gaocegege-blog-writing` 文风**：保持平实的工程师口吻，讲事实、给具体数据和问题，像真人发帖一样自然，总字数控制在 250–500 字即可（上限 1000 字）。
   - **禁用自媒体与 AI 营销腔**：
     - 不要堆 emoji（不要每条前挂 `📌`、`🔥`、`💬`、`👇`），尽量不用或极少使用。
     - 禁用自媒体高频套话和感叹号轰炸（如「硬核拆解」「强烈建议先收藏」「先码住慢慢看」「收藏级干货」「彻底掀翻」「杀疯了」「顺带吃个瓜」「评论区聊聊👇」）。
     - 禁用破折号 `——` 夹塞解释以及「不是 A，而是 B」「本质上是一场……」等 AI 句式。
   - **推荐结构**：开头 1–2 句直接抛一个真实事实、数字或遇到的问题；中间用 3–4 行简洁平铺的 `- ` 分点说明这篇长文具体写了什么；结尾可以自然带一句和同行交流的问题，不刻意催收藏。
   - **合规红线**：严禁出现「微信」「公众号」「公号」「博客」「私信领资料」或任何外链 URL，避免触发小红书站外引流限流或违规。
3. **话题标签（5–6 个差异化精准标签）**：
   - 按每篇文章主题挑选高浏览量垂直标签（例如 `#Anthropic` `#Claude` `#DeepSeek` `#OpenAI` `#Codex` `#Meta` `#Perplexity` `#Rust` `#Kubernetes` `#VibeCoding` `#大模型微调` `#RAG`），避免所有文章套用同一组泛标签。
   - 配文末尾按两次 `Enter` 空行后，逐个执行 `keyboard.type("#" + tag)`，等待 `1200ms` 出现候选下拉项（`#creator-editor-topic-container .item`、`.topic-dropdown .item` 等）后按 `Enter` 绑定为正式 `<a class="tiptap-topic">` 标签；若无候选则补一个空格。

### 8.5 仅存草稿、批量节奏与验收

1. 点击 **`暂存离开`** 保存草稿（**严禁**点击 `发布`、`立即发布` 或 `定时发布`，除非用户明确要求定时排期）。
2. 多篇批量搬运时，先将每篇的 URL、标题、配文、标签写入本地临时 JSON 文件，由 `ego-browser nodejs` 通过 `await import("node:fs/promises")` 读取，避免 shell 转义问题。每批 2–3 篇**严格串行执行**，严禁对同一 TaskSpace 并发启动多个 `ego-browser nodejs` 脚本。
3. 修改已有草稿时，先点击 `草稿箱(N)` 打开抽屉，再在 `.draft-list .draft-item` 中按 `.draft-title-text` 精确匹配目标草稿并点击该行内的 `编辑`（不要直接用 `text="编辑" >> nth=0`，会被抽屉遮罩层拦截）。进入编辑页后若可见 `下一步` 先点 `下一步`，再覆盖 Stage 2 标题/配文/标签并点 `暂存离开`。
4. 全部完成后：
   - 打开 `草稿箱(N)` 截图并用 `read_file` 目视确认 `长文笔记(N)` 数量与标题清单。
   - 新开临时标签页访问 `https://creator.xiaohongshu.com/new/note-manager` 确认已发布总数与最新笔记未变化（确认零误发），然后关闭该临时页。
   - 调用 `await task.finish({ keep: ["p1"] })` 将草稿箱抽屉留给用户目视复核。

### 8.6 小红书搬运常见坑

- **两个 `.tiptap.ProseMirror` 混淆**：Stage 2 DOM 中 `nth=0` 是隐藏的 Stage 1 长文正文，`nth=1` 才是笔记配文框，必须显式用 `>> nth=1`。
- **隐藏重试按钮误判裂图**：Stage 1 每个图片容器都内置了隐藏的 `图片加载失败，点击重试` 按钮，不能用按钮数量判断失败，应检查 `img.complete && img.naturalWidth > 0`。
- **正文关键词误触发早退**：轮询 `排版中` 期间若用宽泛词（如 `上限`）正则扫整页 `innerText`，导入完成后正文命中该词会被误判为报错。
- **代码块截断或图片懒加载**：文章含大量代码块或复杂排版时，一键排版偶发分页明显偏少，或刚进编辑页时部分图片仍处于懒加载（`naturalWidth === 0`）。必须在最终汇报中主动标出异常页数或未解码图片篇目，提醒用户打开草稿复核。
- **重开草稿会导致 `#话题` 降级为纯文本**：从草稿箱重新点「编辑」打开已保存草稿时，小红书会把 `<a class="tiptap-topic">` 降级成纯文本 `#xxx[话题]#`。因此**发布前**必须检查 `.tiptap.ProseMirror >> nth=1` 中的 `.tiptap-topic` 数量；若为 0，选中末尾纯文本话题段落删除后重新敲 `#tag` + 等待 `1200ms` + `Enter` 绑定，确认恢复 `<a class="tiptap-topic">` 再点 `发布`。
- **草稿仅存浏览器本地**：小红书长文草稿保存在当前浏览器本地（上限 100 篇），提醒用户发布前勿清理站点数据。
