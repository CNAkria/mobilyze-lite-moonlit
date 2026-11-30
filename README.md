# Mobilyze Lite · Moonlit Avatar (Isolated Build)

基于 `Mobilyze Lite`（ZapoVerde）的独立隔离衍生扩展，完整保留聊天消息全宽排版、头像旁文字环绕与点击大图缩放功能，并从 `Moonlit Echoes Theme`（RivelleDays/SillyTavern-MoonlitEchoesTheme）移植 **Ripple（涟漪）** 头像样式。

## 隔离与兼容性说明

- 扩展名、配置命名空间（`extensionSettings.mobilyze_moonlit`）、DOM ID（`#mlm-settings`、`#mlm-floating-avatar`）与 CSS 类名（`.mlm-*`）全部独立隔离，不会改动或覆盖原有 `mobilyze-lite` 文件与存档设置。
- 若手机端 Luker 仍保留原版 `Mobilyze Lite`，启用本扩展前请先在扩展面板中取消勾选原版 `Mobilyze Lite`，避免两套文字环绕规则同时作用于同一条消息。

## 新增的 Moonlit 涟漪头像能力

- **2:3 竖版立绘比例**：默认桌面端 `180px`、移动端 `100px`、高宽比 `1.5`（可在扩展设置面板实时拖动滑块调节并一键复位）。
- **右侧与底部羽化渐隐**：通过双轴 `mask-image` 交集遮罩实现右侧 `30%` 与底部 `40%` 平滑渐隐，与左上角 `15px` 圆角及底部的 `#ID / 耗时 / Token` 居中排布保持一致。
- **原图高清头像升级**：自动将 `/thumbnail?type=avatar|persona&file=...` 通过 `srcset` 提升至 `/characters/...` 与 `/User Avatars/...` 原图，加载失败时自动回退缩略图，解决竖版放大模糊或方形裁剪问题。
- **保留文字环绕与点击放大**：启用文字环绕时，消息正文紧邻渐变头像右侧并在头像底部以下恢复全宽流动；点击头像即可在独立浮层中拖拽、捏合/滚轮缩放原图。

## 许可

依据原项目协议继续采用 **AGPL-3.0** 开源。
