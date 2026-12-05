# Mobilyze Lite · 头像渐隐与模块化视觉中心 (`mobilyze-lite-moonlit` v1.2.4)

面向手机端 **Luker (Android)** 与桌面端 **SillyTavern** 的轻量立绘羽化、绿紫双辉毛玻璃消息头卡片、外框流光输入栏、融合磁贴菜单、内置输入提示器与 AI 模型徽章扩展。

## v1.2.4 更新要点

- **尾楼发光外框防遮挡还原（对标原版 CSS【18】/【23】视觉关系）**：
  - 保持 `.last_mes` 外层 `width: 100%` 零外边距紧贴屏幕两侧与输入框上沿，同时在楼层内部恢复头像与毛玻璃头部卡的 `6px` 顶边与外侧内衬边距，使尾楼圆角发光外框完整包在头像与头部卡外侧，不再被贴角头像或头部绿紫辉光遮盖。
  - 将 `.last_mes::before` 提升至 `z-index: 12` 并在尾楼内缩进警戒条两端，强化内向 `inset` 辉光，确保四边流光清晰完整。
- **自上传模型图标跨 Luker 重启永久保存（[model-badge.js](file:///C:/Users/a1722/.gemini/antigravity/scratch/moonlit-avatar-port/mobilyze-lite-moonlit/model-badge.js)）**：
  - 修复手机端 Luker 重启后动态端口或 WebView `IndexedDB` 清理导致自传模型图标消失的问题：自传图标（SVG / GIF 原样无损、超大图自动压缩）现直接持久化至服务端磁盘 `extensionSettings.mobilyze_moonlit.customModelIcons`（`settings.json`），并同步内嵌进快捷预设且在恢复默认参数时完整保留。
- **头像大小档位、原图比例自适应盛满玻璃面板与一键恢复默认比例（模块 `②`）**：
  - 默认开启「自动盛满玻璃面板高度」：当长角色名或多行模型栏使右侧/左侧毛玻璃面板增高时，头像自动同步等高贴底，彻底消除头像下方的断层留空。
  - 新增「比例模式」切换（默认 `2:3 (1.50)` 立绘比例 / **按原图自身比例自适应 + 盛满玻璃面板旁** / `1:1` 正方形比例）、手机端大小快捷档位（`86px / 100px / 116px / 132px`）以及模块 `②` 内置的「↺ 恢复默认比例与大小」一键复位按钮（升级 `v1.2.4` 自动将误调的高宽比复位至默认 `1.50`）。

## 安装与更新地址（Luker / SillyTavern 扩展）

```text
https://github.com/CNAkria/mobilyze-lite-moonlit
```
