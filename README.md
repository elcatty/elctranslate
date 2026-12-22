# elctranslate · Edge 双语翻译

`elctranslate` 是基于你提供的 `Lume-Translate(1).zip` 做的 Edge 版双语阅读扩展。原包的核心能力被保留，品牌、图标、Edge 适配和几个常用功能做了增强。

- 扩展目录：`E:\工作\tools\翻译工具\elctranslate`
- GitHub：[elcatty/elctranslate](https://github.com/elcatty/elctranslate)
- 发布包：[Release v1.2.2](https://github.com/elcatty/elctranslate/releases/tag/v1.2.2)
- 安装与使用：[使用说明.md](./使用说明.md)
- 当前版本：`1.2.2`
- 已验证环境：Microsoft Edge `159.0.4402.72`（Windows）

## 1. 原压缩包是做什么的

原包是 **Lume Translate v1.0.0**，一个 Manifest V3 浏览器扩展，不是独立软件。解压后包含约 44.6 MB 的扩展源码和资源，主要能力：

- 英文网页英中双语对照翻译，原文保留，译文插入原文下方；
- 划词翻译、划词解释、术语提示、双语复制；
- 右侧悬浮球和阅读侧边栏；
- 本地 PDF 双语阅读器，支持原页预览、搜索、OCR、导出 PDF/Markdown/HTML；
- 网页图片 OCR 翻译；
- 内置 Bergamot 英中离线模型（约 43.8 MB 的 `model.enzh.intgemm.alphas.bin`）；
- 可选 OpenAI 兼容接口、DeepL、LibreTranslate；
- 术语库、网站规则、缓存、用量统计、配置导入导出。

原包里的 `manifest.json` 申请了 `storage`、`offscreen`、`sidePanel`、`tabs`、`unlimitedStorage` 权限和 `https://*/*`、`http://*/*` 主机权限。原包代码里没有发现硬编码的远程上报地址；在线请求只会在用户配置并启用相应服务后发往配置的 API。API Key 存在本机扩展存储中，未单独加密。

本版新增了词典详解，因此开启“在线词典详解”时，选中的英文单词会发送到有道词典查询；关闭该开关或把网站设为“仅限本地”后，不会发起词典查询。

原包没有找到同名公开 GitHub 仓库；它更像是内部或定制构建的 Lume Translate 版本。包内保留了 Bergamot、PDF.js、Tesseract 等第三方许可证文件。

## 2. 这一版复用了什么

为了保留成熟能力，以下核心直接复用原包实现，并保留第三方资源原样：

- 网页 DOM 双语注入、滚动跟随、动态内容处理；
- 翻译调度、缓存、术语保护、站点规则；
- Bergamot 离线翻译 worker、WASM、模型和词表；
- PDF.js 阅读器、版面重排、导出逻辑；
- Tesseract OCR 及英文语言包；
- OpenAI / DeepL / LibreTranslate 服务适配。

核心第三方资源做了哈希比对，`mt/`、`reader/pdfjs/`、`ocr/` 下的模型、WASM、PDF.js、Tesseract 文件均未改动。

## 3. 这一版改了什么

### Edge 适配

- 品牌改为 `elctranslate`，重新生成 16/32/48/128 图标。
- 文案中的 Chrome 改为 Edge；快捷键页面改为 `edge://extensions/shortcuts`。
- 侧边栏打开增加降级：`chrome.sidePanel.open` 失败时打开独立的 `ui/panel.html?tabId=...` 页面，仍能读取原标签页的选文。
- 本地引擎文案区分“Edge 原生语言包”和“内置离线模型”；没有原生语言包时继续使用内置模型。
- 保留 `mime_types_handler`；即使 Edge 没有接管 PDF，仍可通过“打开 PDF”选择文件。

### 功能增强

- **右键菜单**：选中文字后右键可“用 elctranslate 翻译…”，直接打开侧边栏并带入选中文本；页面右键可打开阅读助手。
- **侧边栏朗读**：翻译结果支持“朗读译文 / 停止朗读”，调用 Edge 的 `speechSynthesis`。
- **侧边栏导出**：可把当前原文和译文导出为 Markdown。
- **品牌视觉**：新的蓝绿渐变图标、新的强调色和页面配色。
- **侧边栏降级页**：支持通过 `tabId` 固定读取指定标签页，避免降级为普通标签页后丢失选文来源。
- **词典详解**：选中英文单词或短语后，工具条出现“词典”，显示音标、按词性分组的多个义项、词形变化、短语搭配、双语例句、同义词、派生词、英文释义、词源和考试标签；结果缓存 7 天。
- **独立词典页**：扩展图标 → “词典”，或侧边栏“查词典”，可输入单词查询，支持复制/导出 Markdown 和朗读单词。
- **词典开关与隐私**：设置 → 阅读偏好 → “在线词典详解”可关闭；网站规则为“仅限本地”时跳过在线词典。
- **修复搜索结果漏译（1.2.1）**：短标题链接不再被误判为按钮；带 `line-clamp` / `ellipsis` 的摘要会把译文插到原文块后面；屏幕内可见但 `IntersectionObserver` 未标记为 near 的段落也会优先翻译。
- **补充 GitHub 术语（1.2.2）**：`commit/commits` → 提交、`repository` → 仓库、`pull request` → 拉取请求、`issue` → 议题、`insights` → 洞察等，避免把 GitHub 的 Commits 译成“承诺”。

## 4. 目录结构

```text
E:\工作\tools\翻译工具\
├─ elctranslate\                 ← 在 Edge 中加载这个文件夹
│  ├─ manifest.json
│  ├─ background.js
│  ├─ content.js
│  ├─ dictionary.js               ← 词典查询与解析
│  ├─ engine.js
│  ├─ services.js
│  ├─ cache.js
│  ├─ terms.js
│  ├─ icons\
│  ├─ mt\                        ← 离线 Bergamot 模型
│  ├─ ocr\                       ← 本地 Tesseract OCR
│  ├─ reader\                    ← PDF 阅读器
│  └─ ui\                        ← 弹窗、设置、侧边栏、词典页
├─ 使用说明.md
├─ 项目简报.md
└─ README.md
```

过程脚本和测试文件在 `E:\工作\ai相关内容\elctranslate\`，不放进扩展目录。

## 5. 已验证的项目

使用独立 Edge 配置目录加载未打包扩展后，完成了以下验证：

- 扩展成功加载，后台 Service Worker 正常启动；
- 打开英文测试网页，自动翻译出中文段落，原文保留；
- 侧边栏页面正常渲染，显示“朗读译文”“导出”等新增按钮；
- 通过侧边栏调用本地离线模型，返回 `我们评估该模型在三个数据集上的准确性。`；
- 打开本地测试 PDF，PDF.js 解析成功，2 段英文均翻译为中文；
- 弹出面板和设置页正常渲染；
- `chrome.contextMenus.update` 验证右键菜单项已创建；
- 词典独立页查询 `attention`：显示 6 个详细义项、27 条短语，包含音标、词形、例句、同义词、派生词、英文释义和词源；
- 词典独立页查询 `run`：显示 46 个详细义项、27 条短语，覆盖 v. / n. / 人名等多个分组；
- 划词选中 `Attention`：工具条出现“词典”按钮，点击后在页面浮窗内显示完整词条；
- 词典结果缓存命中（第二次查询显示“本机缓存”）；
- 英文版 Bing 搜索页首屏结果标题和摘要翻译完整，带 `line-clamp` 的摘要译文显示在原文块下方；
- GitHub 提交活动页的 `Commits` 显示为“提交”，`Insights` 显示为“洞察”；
- 扩展脚本全部通过 `node --check`，`manifest.json` 通过 JSON 解析。

测试脚本位于 `E:\工作\ai相关内容\elctranslate\scripts\`。

## 6. GitHub 上类似的插件

以下按“与 elctranslate 的接近程度”排列，信息核对时间：2026-12-21。

| 项目 | 类型 / 许可证 | 与 elctranslate 的关系 | 链接 |
| --- | --- | --- | --- |
| KISS Translator（简约翻译） | 开源，GPL-3.0，约 1.38 万 stars | 最接近。支持 Chrome/Edge、网页双语对照、划词、输入框翻译、网页图片与截图翻译、PDF/EPUB、离线本地 AI、术语库、快捷键等。 | [fishjar/kiss-translator](https://github.com/fishjar/kiss-translator) |
| FluentRead（流畅阅读） | 开源，GPL-3.0，约 1.16 万 stars | 功能覆盖很广：网页双语、划词、PDF/EPUB/Office 文档、OCR、字幕、离线模型、Anki 等。适合想要“大而全”的用户。 | [FluentRead/FluentRead](https://github.com/FluentRead/FluentRead) |
| Edge Translate | 开源，约 2900 stars | 老牌浏览器翻译扩展，支持划词、网页翻译、截图 OCR、PDF、朗读，提供侧边翻译面板。更偏“翻译工具”，不是完整双语阅读器。 | [EdgeTranslate/EdgeTranslate](https://github.com/EdgeTranslate/EdgeTranslate) |
| Traduzir-paginas-web（TWP） | 开源，MPL-2.0，约 6100 stars | 支持 Chrome/Edge/Firefox，使用 Google/Bing/Yandex 做网页实时翻译。更偏整页替换式翻译，PDF 和双语阅读能力弱一些。 | [FilipePS/Traduzir-paginas-web](https://github.com/FilipePS/Traduzir-paginas-web) |
| 沉浸式翻译（Immersive Translate） | 当前仓库只发布版本和收集反馈，**不是开源软件** | 网页双语、PDF、字幕、AI 翻译等体验成熟，用户量大；如果重视开源和本地可改，优先看 KISS Translator / FluentRead。 | [immersive-translate/immersive-translate](https://github.com/immersive-translate/immersive-translate) |

补充说明：

- 原包 `Lume-Translate` 没有找到同名公开 GitHub 仓库；搜索结果里的 `lumehq/lume`、`lumeland/lume` 是其它项目，不是这个翻译扩展。
- 如果只想要现成、维护活跃、功能比这一版更全的插件，首选 **KISS Translator** 或 **FluentRead**。
- 如果希望继续维护自己的 Edge 版本，当前 `elctranslate` 的优势是：体积和功能可控、离线模型随包、可读源码、右键菜单/朗读/导出等交互已按你的使用习惯调整。

## 7. Android 手机上的可行性

能做到，但当前这个文件夹不是“复制到手机就能装”的形态。原因是 Edge Android 的扩展运行环境和桌面 Edge 不同：

- Edge Android 稳定版以微软的移动扩展目录为主，支持的是经过适配的特定扩展；Edge Canary 有按扩展 ID 安装的实验入口，但并不是任意本地未打包扩展都能直接加载。参考：[Microsoft Q&A：Edge Android 扩展说明](https://learn.microsoft.com/zh-cn/answers/questions/2337658/edge)、[Edge 移动扩展目录说明](https://mefmobile.org/installing-extensions-on-microsoft-edge-for-android-is-now-possible-with-limits/)。
- 当前扩展使用了 `sidePanel`、`offscreen`、`mime_types_handler`、`contextMenus` 等桌面扩展能力；Android 版对这些 API 的支持情况需要逐项适配和实测。网页双语注入和词典浮窗可以复用，但侧边栏、悬浮球、PDF 接管和右键菜单需要移动端交互方案。

可行路线：

| 路线 | 能保留什么 | 代价 |
| --- | --- | --- |
| **Tampermonkey 用户脚本版（最快）** | 网页双语、划词词典、悬浮翻译；通过 `GM_xmlhttpRequest` 查有道和在线翻译 | 需要 Edge Android 能安装 Tampermonkey；离线 Bergamot、PDF 阅读器、侧边栏不保留 |
| **Edge 移动扩展上架** | 接近完整功能 | 需要打包提交 Edge Add-ons、开发者账号和审核；要移除或降级桌面专用 API，并做触摸界面 |
| **独立 Android 应用 / PWA** | 词典和文本翻译体验最好，可内置离线词库 | 网页双语注入需要独立浏览器/WebView；工作量和维护成本最高 |
| **Lemur Browser / Firefox Android 侧载** | 可运行部分扩展或 WebExtension | 当前扩展使用 Chrome API，需要移植；移动端侧栏/悬浮球要重做；浏览器本身不是 Edge |

建议：

- 只想在手机 Edge 里查词：先做一个 **Tampermonkey 用户脚本版**，保留划词词典和悬浮翻译，最快能用。
- 想在手机 Edge 里完整双语阅读：需要做 **移动扩展适配并上架/测试**，或者做 **独立 Android 应用**。
- 当前 `elctranslate` 的 `ui/dictionary.html` 已经是响应式页面，后续可以直接作为 PWA/Android WebView 的词典界面基础。

## 8. 第三方组件与许可

原包及本扩展保留了以下组件的许可证文件：

- Bergamot / Marian 离线翻译相关：`mt/LICENSE.txt`
- PDF.js：`reader/pdfjs/LICENSE`、`reader/pdfjs/cmaps/LICENSE`
- Tesseract / tesseract.js / tessdata：`ocr/LICENSE*`、`ocr/NOTICE.txt`
- 各 WASM 组件的许可证：`reader/pdfjs/wasm/LICENSE_*`

本扩展是在用户提供的 Lume-Translate 包基础上做的本地改造；二次分发前请同时核对原包和上述第三方组件的许可要求。
