# Mobilyze Lite · 头像渐隐与模块化视觉中心 (`mobilyze-lite-moonlit` v1.3.0)

面向手机端 **Luker (Android)** 与桌面端 **SillyTavern** 的轻量立绘羽化、绿紫双辉毛玻璃消息头卡片、云端可视化 Git 字体仓库、点击 `#楼层` 内容预览与直跳面板、外框流光输入栏、融合磁贴菜单、内置输入提示器与 AI 模型徽章扩展。

## v1.3.0 更新要点

- **接入云端 Git 字体仓库 + 可视化字体预览画廊（`https://github.com/CNAkria/moonlit-font-vault`）**：
  - 集成 **231 款云端 Git 字库** + **10 款中文全字库分片 WebFont** + **13 款内置离线字库** + **3 款系统栈**（共 **257 款**），支持多镜像自动降级加载（`jsDelivr CDN` -> `GitHub Pages` -> `GitHub Raw`）与本地 `IndexedDB` 二进制离线缓存；字体配置项以 `GIT:fv_...` ID 存入 `extensionSettings` 磁盘配置，重启 Luker 永不丢失。
  - 每个模块的字体选择行旁均新增 **`[✦ 字库]`** 快捷按钮（模块 `⑧` 同步提供主入口与自定义 Git 仓库源输入框），点击展开全屏暗黑毛玻璃可视化字体画廊：支持实时编辑预览句、分类筛选（全部 / ★收藏 / 支持中文 / 科幻机甲 / 暗黑哥特 / 像素终端 / 漫画波普 / 西文艺术 / 内置离线）、关键词搜索、视口按需并发加载与一键跨模块套用。
- **点击 `#楼层` 号展开楼层内容预览与快速直跳面板（[floor-navigator.js](file:///C:/Users/a1722/.gemini/antigravity/scratch/moonlit-avatar-port/mobilyze-lite-moonlit/floor-navigator.js)）**：
  - 点击聊天区内任意楼层左下角的 `#楼层` 号（如 `#18`、`#19`、`#125`），即可展开 **楼层预览与快速跳转面板**（可在模块 `⑤` 开关或手动呼出）。
  - 自动读取 `SillyTavern.getContext().chat` 全量历史楼层，默认以清爽 3 行摘要预览每层正文（自动剥除 `<thinking>`、`<style>` 与 HTML 外壳标签）；点击单层右下角 **`展开全文 ▾ / 收起全文 ▴`** 可在面板内就地阅读完整楼层内容。
  - 支持输入 `#楼层号` 回车直跳、台词关键词过滤、`全部 / 仅看我 / 仅看AI` 筛选、`正序 / 倒序` 与 `⇈ 顶楼 #0` / `⇊ 尾楼` 快捷按钮；若目标早年楼层尚未挂载进当前 `#chat` DOM，自动调用宿主 `showMoreMessages()` 补齐历史后平滑滚动直达并高亮脉冲提示。

## 安装与更新地址（Luker / SillyTavern 扩展）

```text
https://github.com/CNAkria/mobilyze-lite-moonlit
```

配套云端 Git 字体仓库：

```text
https://github.com/CNAkria/moonlit-font-vault
```
