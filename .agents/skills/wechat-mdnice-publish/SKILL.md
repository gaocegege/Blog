---
name: wechat-mdnice-publish
description: >-
  Format a Jekyll blog post or Markdown article with mdnice (editor.mdnice.com)
  and save it as a draft in WeChat Official Account (mp.weixin.qq.com) via
  ego-browser. Use when the user asks to typeset a blog post with mdnice, push
  or sync a post to WeChat Official Account drafts, or automate WeChat MP
  article formatting.
---

# mdnice 排版并保存到微信公众号草稿箱

将 Jekyll 博客（或普通 Markdown 文章）通过 `mdnice` 排版，粘贴并保存为微信公众号**草稿**（绝不自动点“发表”或“群发”）。整条链路使用 `ego-browser` 操作已登录的浏览器会话。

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
