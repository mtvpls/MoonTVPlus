# MoonTV+ LG webOS 客户端

面向 LG webOS 电视的独立轻量客户端。基于 React + Vite 构建为单文件 IIFE 产物（目标 `chrome79`，兼容经典 `<script defer>` 加载），专门适配 webOS `file://` 容器无 Cookie 的运行环境，通过 JSON Bearer Token 鉴权与现有 MoonTVPlus 服务端零改动兼容。

## 界面预览

| 首页精选与横向片单 | 影片详情与长剧集选集 |
| --- | --- |
| ![首页预览](./docs/screenshots/home.jpg) | ![详情页预览](./docs/screenshots/detail.jpg) |

| 点播播放与控制条 | 直播单屏预览与频道列表 |
| --- | --- |
| ![点播播放页预览](./docs/screenshots/player.jpg) | ![直播页预览](./docs/screenshots/live.jpg) |

## 主要功能

- **1080p 电视端界面**：深色大屏布局，覆盖首页精选 Hero（支持智能回顶视野）、继续观看、我的收藏、电影 / 剧集 / 动漫 / 综艺分区浏览、聚合搜索与历史记录、详情与选集（长剧集分页及正倒序）、个人中心历史与收藏架，以及服务器连接诊断与账号管理。
- **播放能力**：
  - HLS 播放优先走 `hls.js`，支持服务端代理 Bearer 鉴权、401 自动续期（`/api/auth/refresh`）、局域网 HTTP 与 HTTPS 协议修正以及 `MEDIA_ERROR` 自动恢复；
  - 特殊编解码或非 M3U8 直链自动降级至原生 `<video>` 播放；
  - 点播支持多线路按服务端权重排序与故障自动转移、手动换源，兼容 Emby / OpenList / 网盘播放地址解析，并在暂停、定时、离开页面及应用隐藏时自动同步观看进度；
  - 直播支持多直播源切换、频道分组与搜索、最近与收藏快捷入口、源级自定义 UA 走服务端 M3U8 代理，以及直播流预检（`/api/live/precheck`）。
- **封面加载**：豆瓣、Bangumi、Emby 及直播台标等受保护图片统一通过 Bearer Token 拉取，内置 6 路并发控制队列与引用计数 LRU Blob 缓存（上限 180 条），直连加载失败时自动降级服务端图片代理。
- **电视遥控器适配**：内置方向键空间导航、弹窗与全屏焦点作用域隔离、无死焦兜底、横向内容行焦点约束、92px 吸顶导航栏安全滚动、分层返回键与首页退出交回（`webOSSystem.platformBack()`）、点播隐藏态快捷键与可聚焦进度时间轴、直播单屏预览 + 二次 OK 全屏 + 全屏频道抽屉，以及 LG 实体媒体键与 `CH+ / CH-` 切台支持。

## 遥控器按键说明

| 场景 | 按键 | 行为说明 |
| --- | --- | --- |
| **全局** | 方向键 `↑ / ↓ / ← / →` | 空间导航移动焦点；横向海报架与工具行内 `← / →` 锁定行内移动 |
| **全局** | 确认键 `OK / Enter` | 触发当前聚焦按钮、卡片或选项 |
| **全局** | 返回键 `Back (461) / Esc` | 输入框聚焦时先退出输入；否则逐层关闭弹窗/返回上一页；位于首页时交回系统退出 |
| **首页 / 浏览 / 搜索 / 我的** | 方向键 `↑ / ↓ / ← / →` | 在顶部导航栏、精选 Hero、横向书架、分区网格与设置项间切换；首页聚焦顶部或首行可见区时自动回顶 |
| **首页 / 浏览 / 搜索 / 我的** | 确认键 `OK / Enter` | 打开影片详情（“继续观看”卡片与 Hero 主按钮直接起播）；再次点击顶栏“首页”回顶并聚焦主按钮 |
| **详情页** | 方向键 + `OK / Enter` | 在立即播放/继续观看、收藏、正倒序、选集分页与剧集网格间切换并起播；`Back` 返回并恢复原聚焦卡片 |
| **点播播放页** | `OK / Enter` | 控制栏隐藏时唤醒控制栏并聚焦播放/暂停；控制栏显示时触发聚焦控件（进度条上切换播放/暂停） |
| **点播播放页** | `← / →` | 控制栏隐藏或焦点在进度条上时直接快退/快进 10 秒（连续按压自动加速至 30 秒）；控制栏其他按钮上横向切焦点 |
| **点播播放页** | `↑ / ↓` | 控制栏隐藏时唤醒控制栏；控制栏显示时在顶栏（返回/换源）、进度条与底栏控制行间切换 |
| **点播播放页** | `Play / Pause / PlayPause` (`415 / 19 / 179`) | 直接播放、暂停或切换播放状态 |
| **点播播放页** | `Rewind / FastForward` (`412 / 417`) | 直接后退 / 前进 15 秒 |
| **点播播放页** | `Stop` (`413`) | 停止播放并返回详情页 |
| **点播播放页** | `Back` | 逐层关闭换源/选集弹窗 → 取消下一集倒计时 → 播放中先隐藏控制栏 → 再次按返回退出播放页 |
| **直播（单屏预览）** | `OK / Enter` | 首次按选中并预览频道；对当前正在播放的频道再按一次 `OK` 进入全屏 |
| **直播（单屏与全屏）** | `CH+ / CH-` (`427 / 428` / `PageUp / PageDown`) | 在当前频道分组内快速切换到下一台 / 上一台并显示频道 OSD |
| **直播（全屏）** | `↑ / ↓` | 全屏频道抽屉关闭时，直接切换到上一台 / 下一台并显示频道 OSD |
| **直播（全屏）** | `← / →` | 唤醒底部控制条并聚焦播放/暂停或退出全屏按钮 |
| **直播（全屏）** | `OK / Enter` | 未聚焦底部控制条时打开全屏频道抽屉，便于选台 |
| **直播（全屏）** | `Play / Pause / PlayPause` | 控制直播播放或暂停 |
| **直播（全屏）** | `Back` | 逐层关闭直播源弹窗 → 关闭全屏频道抽屉 → 退出全屏 → 返回首页 |

## 本地开发预览

在 `apps/webos/` 目录下安装依赖并启动 Vite 开发服务器（默认监听 `4173` 端口）：

```bash
cd apps/webos
npm install
WEBOS_DEV_SERVER_URL=http://127.0.0.1:3000 npm run dev
```

`WEBOS_DEV_SERVER_URL` 用于指定本地或局域网中的 MoonTVPlus 服务端地址（例如 `http://192.168.1.10:3000`，未设置时默认 `http://127.0.0.1:3000`）。

> **说明**：开发模式下 Vite 会通过 `/__moontvplus_proxy` 转发请求，仅用于本地浏览器开发预览以绕过 CORS 限制；构建打包为 `.ipk` 安装到 webOS 电视后，应用会直接连接用户在“我的”页面中配置的服务器地址。

## 构建与打包 `.ipk`

### 前置条件

- Node.js 20.19+ 或 22.12+ 与 npm
- LG webOS CLI 工具（`@webos-tools/cli`，提供 `ares-package`、`ares-setup-device`、`ares-install`、`ares-launch`）：

```bash
npm install -g @webos-tools/cli
```

### 构建与打包命令

```bash
cd apps/webos

# 1. 仅构建静态产物到 dist/
npm run build

# 2. 构建、同步 appinfo.json 并打包生成 .ipk
npm run package:ipk
```

执行完成后，会在 `apps/webos/` 目录下生成 `com.moontvplus.webos_<version>_all.ipk`（版本号与 `appinfo.json` 保持一致）。

## GitHub Actions 在线打包

仓库提供了手动触发工作流 [`.github/workflows/webos.yml`](../../.github/workflows/webos.yml)（**Build webOS IPK**），无需本地安装 `@webos-tools/cli` 即可在线构建 `.ipk` 安装包：

1. 在 GitHub 仓库打开 **Actions** → 选择 **Build webOS IPK** → 点击 **Run workflow**（`workflow_dispatch`）。
2. 按需填写可选参数（留空或保持默认即可直接构建）：

| 参数 | 是否必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `app_title` | 否 | `MoonTV+` | webOS 应用显示名称（单行文本） |
| `app_id` | 否 | `com.moontvplus.webos` | webOS 应用 ID（小写反向域名格式，例如 `com.moontvplus.webos`） |
| `version` | 否 | 留空（沿用 `appinfo.json`） | 应用版本号（`MAJOR.MINOR.PATCH` 格式，例如 `0.1.5`） |

3. 工作流会在 `ubuntu-latest`（Node.js 20）中自动执行依赖安装、`npm run package:ipk` 打包以及产物语法与完整性校验，并将构建结果上传为名为 `moontvplus-webos-ipk` 的 Artifact（保留 30 天）。
4. 构建完成后，在本次运行详情页的 **Artifacts** 区域下载 `moontvplus-webos-ipk` 并解压获取 `.ipk` 文件，再按下方步骤通过 `ares-install` 安装到电视。

## 安装到 LG webOS 电视

1. 在电视的 **LG Content Store** 安装并打开 **Developer Mode** 应用，登录 LG 开发者账号，开启 **Dev Mode Status** 与 **Key Server**，记下界面中的电视 IP 和 Passphrase。
2. 在电脑终端配置并配对电视设备（示例设备名 `tv`，SSH 端口默认 `9922`，用户名 `prisoner`）：

   ```bash
   ares-setup-device
   ares-novacom --device tv --getkey
   ```

3. 安装 `.ipk` 包并启动应用（请将 `<version>` 和 `<tv>` 替换为实际版本号与设备名）：

   ```bash
   ares-install com.moontvplus.webos_<version>_all.ipk -d <tv>
   ares-launch com.moontvplus.webos -d <tv>
   ```

4. 在电视端打开 **MoonTV+** 后，进入顶部导航栏的 **我的** 页面，填写 MoonTVPlus 服务端地址（如 `http://192.168.1.10:3000` 或 `https://example.com`），保存后可点击测试连接并登录账号。

## 项目结构

```text
apps/webos/
├── appinfo.json                     # webOS 应用元数据（ID、1920x1080 分辨率、图标及返回键配置）
├── index.html                       # 应用 HTML 入口
├── package.json                     # 依赖与开发、构建、打包脚本
├── postcss.config.cjs               # 独立 PostCSS 配置，与主仓库构建隔离
├── vite.config.mjs                  # Vite 单文件 IIFE 构建（chrome79）与本地开发代理配置
├── docs/
│   └── screenshots/                 # 1920x1080 电视端界面预览图（home / detail / player / live）
├── public/                          # 应用图标资源（icon.png、largeicon.png、logo.png）
├── scripts/
│   └── stage-webos-package.mjs      # 打包前将 appinfo.json 复制到 dist/
└── src/
    ├── main.jsx                     # React 应用挂载入口
    ├── App.jsx                      # 应用壳层（全局状态、页面路由、返回栈与焦点/滚动生命周期）
    ├── data.js                      # 顶部导航栏目定义
    ├── styles.css                   # 1080p 电视端深色视觉、焦点轮廓与安全滚动样式
    ├── components/
    │   └── Common.jsx               # 通用 TV 组件（CoverImage、Poster、TopNav、Hero、Shelf 等）
    ├── hooks/
    │   ├── useMediaSource.js        # HLS / 原生视频播放管线、Bearer 代理鉴权与 401 续期恢复
    │   └── useResolvedImage.js      # 鉴权封面图片异步解析与自动回退 Hook
    ├── lib/
    │   ├── index.js                 # 工具模块统一出口
    │   ├── api.js                   # Bearer Token 鉴权、401 续期、点播/直播/用户库 API 与地址解析
    │   ├── image-loader.js          # 鉴权图片 6 路并发队列与引用计数 LRU Blob 缓存
    │   └── platform.js              # webOS 检测、空间导航、焦点作用域、分层返回键与遥控器按键映射
    └── pages/
        ├── HomePage.jsx             # 首页 Hero 精选、继续观看、收藏与多分类推荐片单
        ├── BrowsePage.jsx           # 电影 / 剧集 / 动漫 / 综艺分区浏览页
        ├── SearchPage.jsx           # 订阅源聚合搜索与搜索历史页
        ├── DetailPage.jsx           # 影片详情、收藏切换与长剧集正倒序分页选集
        ├── PlayerPage.jsx           # 点播全屏播放器、多线路换源、进度条与续播同步
        ├── LivePage.jsx             # 直播 1080p 单屏预览、二次 OK 全屏、全屏频道抽屉与直播源管理
        └── MyPage.jsx               # 服务器连接诊断、账号登录管理与个人历史/收藏架
```
