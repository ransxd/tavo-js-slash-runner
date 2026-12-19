# JS-Slash-Runner (Tavo 版)

面向 [Tavo](https://docs.tavoai.dev/) 的 **SillyTavern `JS-Slash-Runner`（酒馆助手 / Tavern Helper 4.13.1）兼容层插件**，包名 `io.github.tavo-jsr.runner`。

> **来源说明**：本仓库为非官方 Tavo 社区适配重实现，参考上游项目 [`N0VI028/JS-Slash-Runner`](https://github.com/N0VI028/JS-Slash-Runner)（[文档](https://n0vi028.github.io/JS-Slash-Runner-Doc/)），遵循上游 **PolyForm Noncommercial License 1.0.0**（详见 [LICENSE](./LICENSE) 与 [NOTICE.md](./NOTICE.md)），仅供学习交流与非商业使用。

## 下载与安装

1. 前往 [Releases](https://github.com/ransxd/tavo-js-slash-runner/releases/latest) 下载 `tavo-js-slash-runner.tpg`。
2. 打开 Tavo → `更多` → `插件` → 右上角 `安装` → `从文件导入插件`，选择 `tavo-js-slash-runner.tpg`。
3. 导入后在插件列表中**手动打开「JS-Slash-Runner (Tavo版)」开关**（新导入插件默认关闭）。
4. 如曾安装单独的「Meowssiah 面板兼容」，请先关闭旧插件开关，避免重复接管同一代码块。

**适用版本**：`minAppVersion: 1.11.0`，已在 **Tavo v1.17.0（Android，标准渲染器）** 上完成实机验证。

## 核心功能

- **前端 HTML/JS 消息渲染**：自动识别消息代码块中的 `html>` / `<head>` / `<body` 并在消息气泡内渲染为自适应高度的隔离 `iframe`，兼容 Tavo 全部 4 种 JS 执行模式（自动 / Script / Code Block / 禁止）；支持渲染深度、折叠代码块、`min-height: ...vh` 转换与离线 `tailwindcss.min.js`。
- **`TavernHelper` API 兼容层（对齐 `4.13.1` 顶层导出）**：
  - **变量与 Schema**：`global` / `chat` / `character` / `preset` / `message` / `script` / `extension` 全作用域同步镜像 + Tavo `tavo.variable` 持久化 + `registerVariableSchema`（内置轻量 Zod 子集）。
  - **事件总线**：`tavern_events`、`iframe_events`、`eventOn` / `Once` / `MakeFirst` / `MakeLast` / `Emit` / `EmitAndWait` / `RemoveListener` / `ClearAll` / `eventOnButton`。
  - **实体与数据 CRUD**：消息（含 swipe / variant 映射）、角色卡、用户身份、预设、世界书/词条（新旧命名双别名）、酒馆正则（`formatAsTavernRegexedString` 支持 `$<name>` 命名捕获组）。
  - **Macro / Prompt 注入 / 生成 / STScript**：内置 `{{get_*_variable::...}}`、`{{format_*_variable::...}}`、`registerMacroLike`；`injectPrompts` 映射至 `generation:prepare` 的 `event.addContext()`；`generate` / `generateRaw` 对接 `tavo.text.generate` 或自定义 OpenAI 兼容端点；内置管道式 STScript 斜杠命令解析器。
  - **后台脚本库与隔离层**：将 `lib/predefine.js` 内联注入 `srcdoc` iframe（规避 Android WebView 下 `about:srcdoc` 相对路径解析失败），提供 `SillyTavern.getContext()`、`YAML`、`toastr`、`z`、`EjsTemplate`、离线轻量 `$` 回退及宿主 `lodash` / `showdown` 复用。
- **控制台面板**：聊天页可拖动 `JSR` 悬浮按钮（同时注册侧边栏与输入框 `+` 菜单入口），含「脚本 / 变量 / 终端与日志 / 音频与探测 / 渲染」5 个标签页。
- **Meowssiah 预设兼容增强**（设置项可开关）：修复小猫之神神谕面板交互、思维链卡片顶部空白行、`$<tag>` 占位符残留与头像回退。

## 权限与安全提醒

- 声明权限：`message`、`chat`、`character`、`persona`、`preset`、`lorebook`、`regex`、`variable`、`input`、`generate`、`file`、`tts`。
- 本插件本身不收集、不上传任何账号、密码、Token 或 API Key；安装包内为未混淆明文代码，欢迎自行审查。
- **切勿导入或运行来源不明的第三方 JS 脚本**：恶意脚本可能读取聊天记录、变量或通过网络请求外传数据。
- 设置项「按需加载外部 CDN (jQuery)」默认从 `testingcf.jsdelivr.net` 加载 jQuery；如需纯离线运行，请在插件设置中关闭该选项。
- `generate` / `generateRaw` / `getModelList` 仅在脚本主动传入 `custom_api` 时直连对应接口，请警惕诱导填写 Key/Token 的第三方脚本。

## 已知限制

- Tavo v1.17 的 `tavo.preset.all()` / `tavo.character.all()` 不暴露 `extensions` 字段，预设/角色卡 JSON 内附带的 `tavern_helper.scripts` 无法直接从 Tavo 数据库自动读取，请在 `JSR 面板 → 脚本 → 导入 JSON` 中手动粘贴导入一次。
- 受限于 Tavo Flutter 宿主与插件沙箱，SillyTavern 桌面专属 DOM（如 `#completion_prompt_manager`、`#qr--bar`）、原始请求体事件（`CHAT_COMPLETION_SETTINGS_READY` 字段级改写）及动态安装/卸载外部 ST 扩展（`installExtension` 等）仅提供存根或等价桥接。

## 本地构建与测试

```bash
python build.py
node --check dist/entry.js
node --check dist/lib/predefine.js
node --check dist/ui/panel.js
node test_jsr.js
```

构建产物默认输出到 `release/tavo-js-slash-runner.tpg`（也可通过环境变量 `TPG_OUT` 指定输出路径）。

## 免责声明

本插件仅供学习交流与非商业使用，安装、导入第三方脚本及使用所产生的风险由使用者自行承担。
