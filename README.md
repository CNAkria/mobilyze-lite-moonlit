# Mobilyze Lite · 头像渐隐与模块化视觉中心 (`mobilyze-lite-moonlit` v1.2.3)

面向手机端 **Luker (Android)** 与桌面端 **SillyTavern** 的轻量立绘羽化、绿紫双辉毛玻璃消息头卡片、外框流光输入栏、融合磁贴菜单、内置输入提示器与 AI 模型徽章扩展。

## v1.2.3 更新要点

- **尾楼发光外框恢复原版 100% 紧贴边缘与输入框布局**：
  - 移除 `v1.2.2` 的四边外缩留白，恢复与原版 CSS【18】完全一致的 `width: 100%` + 左右/底部 `0px` 边距，尾楼外框紧贴屏幕两侧与底部输入框上沿，边框默认粗细回归 `1px`（`0.5–5px` 可调）。
- **修复手机端 Luker 点击左下角三横杠 `☰` 变绿但面板不显示的定位问题**：
  - 兼容 Luker 移动端 `html { -webkit-transform: translateZ(0) }` + `body { position: fixed }` 导致 `<html>` 零高度包含块将 `position: fixed` 菜单推至负坐标的问题，自动切换为挂在全屏 `body` 下的 `position: absolute`（`z-index: 30000`）。
  - 拆包魔法棒 `#extensionsMenu` 的 `.extension_container` 容器与会话菜单 `#options` 的 `.option-impersonate-row` 包装行，确保每个磁贴直接触发内部真实功能按钮。

## v1.2.2 更新要点

- **全宽警戒条发光引擎（模块 `③`）**：支持独立发光开关、发光颜色、扩散半径、不透明度与滚动周期（`0s=静止`）。
- **独立「★ 尾楼发光与流光灯效引擎」面板**：6 种流光/追光/全彩 OKLCH/呼吸/常亮模式、双色取色器、「仅生成时点亮」开关与辉光调节。
- **内置输入提示器原位替换**：锁定左侧 `☰` 原位（`order: 1`），中间居中替换原输入框文字（`order: 2`），仅保留最右侧单个「框 ↔ 圆」变形图标（`order: 3`）。
- **用户楼层三等分总上传 Token（模块 `⑤`）**：中间格实时记录并持久化本轮请求上传的总上下文 Token（`#楼层 | ↑总上传Token | 单条Token`）。

## 安装与更新地址（Luker / SillyTavern 扩展）

```text
https://github.com/CNAkria/mobilyze-lite-moonlit
```
