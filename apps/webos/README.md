# MoonTV+ LG webOS 客户端

这是 MoonTVPlus 的独立 LG webOS 电视客户端首轮实现，按 `design/DESIGN.md` 中选定的 Netflix 风格方向搭建。

当前实现包含：

- 深色 Netflix 风格首页：精选背景、MoonTVPlus 推荐、继续观看、收藏
- 一级内容入口包含电影、剧集、动漫、综艺；远端页面按 MoonTVPlus Web 端同款热门、高分、地区和类型分区填充
- 影视浏览、聚合搜索、详情、选集、换源面板
- 点播播放器交互：进入播放页后自动尝试播放；播放期间控制栏 5 秒无操作自动隐藏，方向键或指针操作后重新显示；支持播放／暂停、10 秒前进后退、分集选择、进度保存和线路失败自动回退
- 直播频道浏览与切台；支持频道分组、频道搜索、最近／收藏快捷入口、最近频道恢复、重试和频道收藏
- 直播播放会识别服务端返回的 `ua`、`userAgent` 或 `user-agent` 字段；源级 HLS 线路有自定义 UA 时优先走服务端现有的 M3U8 代理，让清单、子清单、密钥和分片请求都带上该 UA，频道级 UA 则通过 HLS.js 请求配置附加
- 我的页面：服务器地址、连接诊断、账号登录、退出账号、播放记录和收藏入口
- webOS 返回键（461）、方向键空间导航和基础键盘焦点支持

填写服务器地址并登录后，首页读取 MoonTVPlus web 端的热门电影、热门剧集、新番放送、热门综艺、热播短剧和即将上映接口；电影、剧集、动漫和综艺 tab 读取电视模式同款 `/api/douban` 分区，搜索优先调用 web 端同款 `/api/search?q=...` 聚合接口（保留源权重排序），旧版服务端再回退到逐源 `/api/source-search/search`。列表页不展示订阅源选择，也不包含本地测试数据。直播调用 `/api/live/sources` 与 `/api/live/channels`。点进影片后会按聚合结果的源权重和可播放状态自动选一条默认线路，进入播放页后才显示当前线路和手动换源面板；缺少分集地址的源会在切换时调用 `/api/source-detail` 补全。点播播放失败时会按权重顺序自动尝试尚未尝试的线路，全部失败后再提示手动选择；每条线路先尝试原始地址，HLS 加载失败时再尝试服务端代理。点播结果中的分集 URL 会交给原生 video 播放；收藏和观看记录通过 `/api/favorites`、`/api/playrecords` 同步，播放页会在暂停、定时、离开页面和应用隐藏时保存进度。登录请求使用 JSON Token，接口返回 401 时会尝试 `/api/auth/refresh` 后重试。搜索页保留最近搜索，长剧集按 20 集分页并支持正逆序。

切换服务器地址会清除上一个服务器的本地 Token，避免把凭据带到另一台服务器。当前登录采用服务端 `/api/login` 返回的 JSON Token，适配了 file scheme 应用不能依赖 Cookie 的 webOS 场景。

本地 `npm run dev` 预览会通过 Vite 的 `__moontvplus_proxy` 转发到 `WEBOS_DEV_SERVER_URL`（默认 `http://127.0.0.1:3000`），用于测试未开放 CORS 的局域网服务；打包后的 webOS 应用仍按服务器地址直连。

## 本地预览

```bash
npm install
npm run dev
```

## webOS 自装准备

安装 LG Developer Mode，并使用 webOS CLI 的 `ares-package` 打包 `dist/` 与 `appinfo.json`。当前 `appinfo.json` 的应用 ID 为 `com.moontvplus.webos`，真机连接、平台 SDK 版本和图标资源仍需在 C4 上确认。

方案文档和效果图位于 `design/`，已加入本机 `.git/info/exclude`，不会随正常提交或推送上传。
