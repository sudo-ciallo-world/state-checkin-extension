# Reuse Report

## Reuse Gate

- Scope: Build。现有扩展内新增动态字段、固定时刻多提醒、迁移与历史编辑。
- Local reuse: 保留 MV3 壳、图标、原生 HTML/CSS/JS 和暖色极简视觉；替换硬编码表单、8 小时间隔提醒与 v1 数据结构。
- Decision: 使用 Chromium 官方 API 和示例模式，不引入运行时依赖或构建框架。
- Boundary: 自定义业务数据和 UI；不联网、不使用主机权限、不触碰浏览器页面内容。

## Candidates checked (2026-07-22)

| Candidate | Maintenance signal | License | Decision |
|---|---|---|---|
| [GoogleChrome/chrome-extensions-samples](https://github.com/GoogleChrome/chrome-extensions-samples) | pushed 2026-07-20 | Apache-2.0 | Copy official MV3/API patterns |
| [mozilla/webextension-polyfill](https://github.com/mozilla/webextension-polyfill) | pushed 2026-02-04 | MPL-2.0 | Not needed for Chromium-only target |
| [wxt-dev/wxt](https://github.com/wxt-dev/wxt) | pushed 2026-07-21 | MIT | Not used; build framework is unnecessary here |

Official references: [service worker lifecycle](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle), [alarms](https://developer.chrome.com/docs/extensions/reference/api/alarms), [notifications](https://developer.chrome.com/docs/extensions/reference/api/notifications), [contextMenus](https://developer.chrome.com/docs/extensions/reference/api/contextMenus), [storage](https://developer.chrome.com/docs/extensions/reference/api/storage), [Edge API support](https://learn.microsoft.com/en-us/microsoft-edge/extensions-chromium/developer-guide/api-support).
