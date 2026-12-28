# 江城宣讲汇 · 武汉高校宣讲会聚合平台

一个以**手机 APP 为主**的武汉高校宣讲会聚合应用：把武汉十所高校官方就业信息网上的宣讲会，实时聚合成统一、清晰、可筛选的日程。

> 你提供的 `大学与信息来源网址.txt` 目前列出了 **10 所**高校：武汉理工大学、华中科技大学、华中农业大学、武汉大学、华中师范大学、中南财经政法大学、中国地质大学、武汉科技大学、湖北大学、中南民族大学；本项目十所全部接入。

## 抓取责任在用户手机里（当前方案）

手机 APP 内直接运行抓取引擎，不经过任何中心聚合服务器：

```text
各校官网
   ↑  HTTPS 原生 HTTP（CapacitorHttp：Android HttpURLConnection / iOS URLSession）
手机 APP 内的抓取引擎
   十所高校各自的抓取适配器并行抓取、解析
   ↓
手机本地缓存（WebView localStorage，10 分钟 TTL）
   ↓
原有 WebView 界面（搜索、筛选、下一场、详情、复制、分享）
```

关键事实：

- APP 安装后**不再依赖网页版后端**，联网时由手机直接访问十所高校官网并解析。
- APK 里打包了可离线运行的网页界面、图标、抓取器和纯 JS 解压库 `fflate`（用于同平台就业站的压缩页面），没有打包任何预置宣讲会数据。
- 手机端原生 HTTP 不受浏览器 CORS 限制；涉及 POST 的武汉理工、武大请求通过原生层发送。
- 每台手机各自缓存各自的最新快照（10 分钟 TTL）。过期后打开或回到页面会后台更新；点“立即刷新”会重新直连各校官网（20 秒冷却）。
- 单个学校失败时保留该来源上次成功的手机缓存；所有来源全部失败且无缓存时显示明确错误，不会展示假数据。
- 只访问公开页面/公开访客接口，不登录、不绕过验证码、不携带用户隐私信息。

### 安卓安装包

已构建好的调试签名安装包：

**[dist/JiangchengXuanjianghui-v2.1.0-debug.apk](dist/JiangchengXuanjianghui-v2.1.0-debug.apk)**（约 6.1 MB，Android 8.0+，已接入 10 所高校）

- 包名：`com.jiangcheng.xuanjianghui`；应用名：**江城宣讲汇**；版本名 1.0（调试包）。
- SHA-256：`B58D60F9574945E35CD8C06E4693AFBFE79A803A61C933FDA753F64958E7D781`
- 这是一份 **debug 签名**安装包，可直接侧载到安卓手机（需允许“安装未知来源应用”）；可用于真机测试和自用。要上架应用商店或长期分发，需用你自己的 release keystore 构建正式签名包。
- 用安卓手机浏览器或文件管理器下载 APK，安装后从桌面“江城宣讲汇”图标打开，首次打开保持联网即可直接抓取各校官网。
- **iPhone** 无 IPA 直接安装包（构建 IPA 需要 macOS + Xcode 签名）；在 iPhone 上可用 Safari 把同一套网页安装为 PWA，但按当前方案，PWA 网页模式仍需要服务器代理（原生 APP 模式才由手机直接抓取）。

Android 工程在 `mobile/`（Capacitor 9.2.1 + 原生 HTTP + 自定义图标/启动页）。重新构建：

```bash
cd mobile
npm install
npm run sync:android     # 把 ../public 同步到 android 工程
npm run build:android    # 需要 JDK 21 + Android SDK 37 + Gradle 9.8.2
```

构建产物位于 `mobile/android/app/build/outputs/apk/debug/app-debug.apk`。

### iOS（同一套 Capacitor 工程）

`mobile/package.json` 已包含 `@capacitor/ios`，在 macOS 上执行：

```bash
cd mobile
npm install
npm run sync:ios
npm run add:ios           # 首次创建 ios 工程
npm run open:ios          # 用 Xcode 打开并签名安装到 iPhone
```

原生 iOS 端（Capacitor WKWebView + CapacitorHttp）同样在手机里直接抓取；Web/PWA 模式仍属于网页版方案，需要服务器。

## 功能

- **十校实时聚合**：武汉理工、华中科大、华中农大、武大、华中师大、中南财大、中国地大、武科大、湖大、中南民大。
- **统一字段**：公司/单位、宣讲主题、开始/结束时间、地点（含线上入口）、学校、形式、类型、官网原文链接。
- **不写死数据**：事件全部来自运行时抓取；页面 HTML/JS 中没有任何预置宣讲会记录。
- **手机端缓存**：快照保存在手机本地；10 分钟 TTL 过期后先展示旧快照并在后台刷新；页面停留时每 5 分钟检查更新。
- **容错**：单个学校失败时保留它上次成功抓取的内容并标记来源异常；所有来源全部不可用且无缓存时返回 503。
- **客户端缓存**：`localStorage` 保存最近一次成功快照（最多 24 小时），刷新页面时先展示再更新；断网时仍可查看。
- **实用交互**：搜索、按学校/状态/形式筛选、今天/线上快捷筛选、“下一场”卡片、近期速览、详情弹窗、复制宣讲信息、来源状态、加载更多。
- **响应式与无障碍**：桌面/平板/手机布局；语义化标签、键盘可用、减少动效偏好支持。
- **APP 运行不需要任何服务器**：十个适配器在手机 WebView 的独立 JS 运行环境里执行，直接走 CapacitorHttp。

## 可选：网页 / PWA 模式

原有 Node 服务端与网页保留下来，仅作为没有安装原生 APP 时的可选网页模式（需要 Node.js 20+）：

```bash
npm start
# 打开 http://localhost:3000
```

网页模式下由服务端抓取同样的十所高校；PWA、容器部署、反向代理等说明见前文“部署”，以及 [docs/MOBILE_APP.md](docs/MOBILE_APP.md)。

```bash
npm test                # 34 项离线自动化测试（手机引擎、Android 工程、服务端、缓存、API）
npm run verify:native   # 用手机端抓取引擎同一套代码真实访问十校官网
npm run verify:live     # 可选：服务端抓取引擎真实访问十校官网
```

## 页面预览

以下截图来自 4 校版本运行时的真实抓取结果（2026-12-28，共 120 场、其中 5 场可参加）；截图仅用于文档展示，不参与页面运行。当前 10 校版本实测共 219 场、其中 16 场可参加。

![桌面端首屏：下一场宣讲会与实时统计](docs/screenshots/desktop.png)

<p align="center"><img src="docs/screenshots/mobile.png" width="330" alt="手机端首屏：响应式布局"></p>

## 信息来源与抓取方式

| 学校 | 你提供的来源 | 实际读取方式 | 取多少 |
| --- | --- | --- | --- |
| 武汉理工大学 | `https://scc.whut.edu.cn/#/preachMeeting` | 调用官网页面使用的公开 JSON 接口：先取得访客令牌，再分别读取线下（`isair=1`）与空中（`isair=2`）宣讲会 | 两个分组各取最新 50 条 |
| 华中科技大学 | `https://job.hust.edu.cn/searchJob_5.do?fbsj=&sdate=&edate=&q=&type=0` | 官网分页是“旧 → 新”，`_5` 只是第 5 页（历史数据）。程序先读 `_1` 页获取总数与总页数，再抓最后 3 页 | 当前最新 3 页（约 35–40 条） |
| 华中农业大学 | `https://hzau.91wllm.cn/teachin` | 页面里的列表可能经过 `Base64(deflate(...))` 多层包装，用内置 fflate 解压后解析；也可能返回纯 HTML 移动列表（自动兼容）；列表只有活动名称，所以再访问详情页补全公司全称 | 最新一页 20 条 |
| 华中师范大学 | `https://ccnu.91wllm.cn/teachin` | 与华中农大同平台，复用压缩列表与详情解析，详情链接按本域名生成 | 最新一页约 20 条 |
| 中国地质大学 | `https://cug.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 武汉科技大学 | `https://wust.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 湖北大学 | `https://hubu.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 中南民族大学 | `https://scuec.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 武汉大学 | `https://xsjy.whu.edu.cn/frontpage/whu/html/recruitmentFairList.html?` | 先从官网 `getToken` 取得页面令牌，再 POST `f/recruitmentFair/ajax_frontRecruitfair` | 最新 50 条 |
| 中南财经政法大学 | `https://jyzx.zuel.edu.cn/home/career?type=1` | Vue SPA 的公开 JSON 接口：并行读取 `/api/publicly/preach/list`、`/api/publicly/outer/preach/list`、`/api/publicly/preach/cloud/list`，结果按时间倒序 | 三类各取最新 100 条 |

说明与细节：

- **只访问公开页面/公开访客接口**，不登录、不绕过任何认证，不保存访客令牌。
- 武汉理工使用页面自身公开请求里的学校标识并获取临时访客锁；令牌每次刷新实时获取，不写入磁盘。
- 六所 `91wllm.cn` 高校共用一套 `fetch91wllm()` 适配器，按各自域名生成列表与详情链接；页面可能带 `.substr(n)` 包装或单/多页嵌套，`decodeHzauPage()` 用视图标记剥离数据；也可能返回纯 HTML 移动列表，`parseHzauList()` 会自动识别；详情页支持桌面版 `title-message` 与移动版 `/company/view/id/...` 两种公司标记；空公司链接使用保守的标题回退，并始终保留原始主题与来源链接。列表偶发 404 时会额外重试一次，详情页失败只影响该公司名补全。
- **中南财大列表只给出开始时间**，没有结束时间，因此结束时间留空；线上入口地址放在 `placeUrl`，地点显示“线上宣讲（入口见来源详情）”。三类宣讲会分别映射到校内、校外、空中宣讲会详情页链接。
- **华中科大列表只给出开始时间**，没有结束时间。平台在卡片上标注“结束待定”，详情/复制文本写“来源未公布结束时间”，不会编造时长。
- 华科列表本身包含招聘会与宣讲会，统一归入“招聘会/宣讲会”；公司一栏使用列表标题（外部 `/zjob/` 活动的列表标题通常是活动名而不是工商全称）。

### 时间与状态

- 所有日期时间按 **Asia/Shanghai** 解析并存储为带 `+08:00` 的 ISO 时间。
- 状态（即将开始/进行中/已结束）**不写死**，而是在每次 API 响应和前端渲染时重新计算。
- 没有结束时间的活动：在开始后的当天保持“进行中”，到次日按北京时间记为“已结束”。
- 页面保留 **全部未来场次 + 近 30 天内已结束的场次**（各来源按上面的抓取上限取最新数据）。

## 数据更新与缓存策略

以下为手机 APP 当前使用的策略（可选的服务端模式在下方列出，原理相同但缓存属于服务器）：

| 层级 | 行为 |
| --- | --- |
| 手机端直接抓取 | 十个适配器并发直连各校；单次请求 20 秒超时，网络错误/5xx 重试 1 次；单个来源有独立错误信息 |
| 手机端内存 | 正常数据缓存 10 分钟，期间不重复请求学校官网 |
| 手机本地持久化 | 快照保存在 WebView `localStorage`（`wuhan-campus-talks.native-snapshot.v2`，学校数变化时会升级缓存版本），关闭 APP 后再次打开可复用 |
| 过期处理 | 先返回手机端旧快照（`meta.refreshing=true`），后台只发起一次刷新；界面自动重新拉取 |
| 部分来源失败 | 保留失败来源的上次场次，`meta.degraded=true`；失败后约 2 分钟重试 |
| 全部来源失败 | 有旧快照则继续展示并标记异常；无缓存时提示暂时无法获取，不显示假数据 |
| 手动刷新 | 手机端 `POST /api/refresh` 等价流程；并发请求合并；20 秒冷却防止连续点击 |
| 页面停留 | 每 5 分钟检查一次过期缓存并后台更新；切回前台时也会检查 |

可选的**服务端网页模式**保留原有策略（仅执行 `npm start` 时生效）：

| 层级 | 行为 |
| --- | --- |
| 上游抓取 | 并发抓取十校；单次请求 20 秒超时，对网络错误/5xx 重试 1 次；单个来源有独立错误信息 |
| 服务端内存 | 正常数据缓存 10 分钟，期间所有访客复用同一份快照，不重复请求学校网站 |
| 磁盘快照 | `data/cache.json`（原子写入）；服务重启后可继承未过期缓存 |
| 过期处理 | stale-while-revalidate：新访客先得到旧快照（`meta.refreshing=true`），后台只发起一次刷新；前端随后自动重新拉取 |
| 部分来源失败 | 保留失败来源的上次场次，`meta.degraded=true`；失败后约 2 分钟就会在下次检查时重试 |
| 全部来源失败 | 有旧快照则继续展示并标记异常；冷启动且无任何缓存时返回 503 |
| 手动刷新 | 浏览器 `POST /api/refresh`；同一时刻的并发请求会合并；全局 20 秒冷却，防止连续点击/滥用 |
| 定时检查 | 进程内每 60 秒检查一次是否到期，到期自动在后台更新（即使没人打开页面） |
| 浏览器本地缓存 | `localStorage` 保存最近一次成功快照，最大使用 24 小时；先展示缓存再请求服务端；页面停留时每 5 分钟轮询一次；断开时保留内容并提示 |

可调环境变量见 `.env.example`。所有缓存内容都可以随时删除 `data/cache.json` 重建。

## 项目结构

```text
.
├── server.mjs                 # 入口：HTTP 服务、定时检查、预热与优雅退出
├── dist/
│   └── JiangchengXuanjianghui-v2.1.0-debug.apk  # 已构建安卓安装包（10 校）
├── mobile/                    # Capacitor 安卓/iOS 工程（原生 HTTP + 图标/启动页 + 打包脚本）
│   ├── capacitor.config.json  # 应用 ID、名称、CapacitorHttp、SystemBars
│   ├── www/                   # 由 ../public 同步生成
│   └── android/               # 可构建的 Android Studio/Gradle 工程
├── src/
│   ├── sources.mjs            # 网页模式入口：复用 public/native 的十校抓取器
│   ├── aggregator.mjs         # 内存/磁盘缓存、单飞刷新、stale-while-revalidate、限流
│   └── server.mjs             # 无依赖 HTTP 路由：API + 静态文件 + 安全响应头
├── public/
│   ├── index.html             # 页面外壳（仅骨架/默认文案，无宣讲会记录）
│   ├── app.js                 # 原生 ES Module 前端逻辑
│   ├── native/                # 手机端抓取引擎（http/sources/aggregator/runtime）
│   ├── styles.css             # 响应式视觉样式
│   ├── vendor/fflate.js       # 手机端解压华中农大页面所用纯 JS 库
│   ├── favicon.svg
│   ├── manifest.webmanifest   # 可添加到主屏幕的 PWA 元信息
│   └── robots.txt
├── tests/                     # node:test 离线测试 + 真实响应样本 fixtures
├── scripts/verify-native.mjs  # 手机端抓取引擎真实校验脚本
├── scripts/verify-live.mjs    # 服务端抓取引擎真实校验脚本
├── data/cache.json            # 运行时生成（已 gitignore）
├── Dockerfile / .dockerignore # 可选容器部署
└── 大学与信息来源网址.txt      # 原始输入
```

## HTTP API（后续 App 可直接复用）

以下接口属于可选的网页/PWA 服务端模式。原生手机 APP 不经过这些接口，直接使用 `public/native/` 抓取十校官网。

### `GET /api/events`

返回当前快照（触发按需刷新逻辑后）：

```json
{
  "events": [
    {
      "id": "928de6d2b00c4c65a11cc42877a3f588",
      "key": "whu:928de6d2b00c4c65a11cc42877a3f588",
      "schoolId": "whu",
      "schoolName": "武汉大学",
      "schoolShort": "武大",
      "company": "深圳桃李未来教育集团有限公司",
      "title": "桃李未来2027届教师岗春招提前批空中宣讲会",
      "startAt": "2026-12-29T16:00:00+08:00",
      "endAt": "2026-12-29T18:00:00+08:00",
      "place": "腾讯会议：#腾讯会议：410-980-642",
      "placeUrl": "",
      "mode": "online",
      "type": "空中宣讲会",
      "url": "https://xsjy.whu.edu.cn/f/recruitmentFair/show?recruitmentFairId=...",
      "fetchedAt": "2026-12-28T08:18:47.265Z",
      "status": "upcoming"
    }
  ],
  "stats": { "total": 120, "active": 5, "upcoming": 5, "ongoing": 0, "ended": 115, "today": 2 },
  "sources": [
    {
      "id": "whu",
      "name": "武汉大学",
      "shortName": "武大",
      "listingUrl": "https://xsjy.whu.edu.cn/frontpage/whu/html/recruitmentFairList.html",
      "note": "取最新 50 条宣讲会信息",
      "status": "ok",
      "stale": false,
      "error": null,
      "fetchedAt": "2026-12-28T08:18:47.265Z",
      "count": 42,
      "availableTotal": 938
    }
  ],
  "meta": {
    "updatedAt": "2026-12-28T08:18:47.265Z",
    "lastAttemptAt": "2026-12-28T08:18:47.265Z",
    "nextRefreshAt": "2026-12-28T08:28:47.265Z",
    "serverNow": "2026-12-28T08:19:01.405Z",
    "timezone": "Asia/Shanghai",
    "windowDays": 30,
    "ttlSeconds": 600,
    "refreshCooldownSeconds": 20,
    "refreshing": false,
    "degraded": false,
    "stale": false,
    "cacheVersion": 1
  }
}
```

字段约定：

- `events[].key`：`schoolId:id`，跨 API 调用稳定，可用作唯一键。
- `events[].company`：公司/单位名称；华科来源无独立公司字段时使用列表标题。
- `events[].title`：活动主题；与 `company` 相同时前端不重复展示。
- `events[].startAt` / `endAt`：带时区的 ISO 8601；`endAt` 可能为 `null`（来源未公布）。
- `events[].place`：线下场地或线上说明；`placeUrl` 为可选的线上入口链接。
- `events[].mode`：`online` / `offline`；`events[].url` 为官网原文详情。
- `events[].status`：基于服务器当前时刻计算，读取时应视为动态值。
- `sources[]` 同时包含最近一次抓取的状态、错误和覆盖数量。
- `meta.stale` 在数据过期或来源异常时为 `true`；`meta.degraded` 表示部分来源失败；`meta.refreshing` 表示有后台刷新正在进行。

### `POST /api/refresh`

立即让服务端重新抓取十校，响应结构与 `GET /api/events` 相同。成功后再在 20 秒内触发会返回 `429`：

```json
{
  "error": { "code": "RATE_LIMITED", "message": "刚刚已经刷新过，请稍后再试", "retryAfterSeconds": 18 },
  "current": { "events": [], "stats": {}, "sources": [], "meta": {} }
}
```

响应带 `Retry-After` 头；`current` 是当前可展示的快照。

### `GET /api/health`

轻量健康检查，不会等待上游抓取。`status` 为 `warming` / `ok` / `degraded`。

### 错误约定

| HTTP | `error.code` | 场景 |
| --- | --- | --- |
| 404 | `NOT_FOUND` | 未知 API 路由或静态文件不存在 |
| 405 | `METHOD_NOT_ALLOWED` | 方法不支持 |
| 429 | `RATE_LIMITED` | 手动刷新冷却中，附带 `retryAfterSeconds` 与 `Retry-After` |
| 503 | `ALL_SOURCES_FAILED` | 冷启动且四个来源全部失败，`sources` 给出各来源错误 |
| 500 | `INTERNAL_ERROR` | 未预期错误，不泄露堆栈/令牌 |

> 原生 APP 不需要这些 HTTP API；它直接通过 `public/native/` 的抓取引擎访问学校官网。以下 API 只服务于可选的网页/PWA 模式。

## 部署

### 方式 A：任意 Node 20+ 托管平台

1. 把整个目录放到支持 Node.js 20+ 的服务（Render、Zeabur、Railway、阿里云/腾讯云轻量服务器等均可）。
2. 构建命令：留空或 `npm install --omit=dev`（没有依赖）；启动命令：`npm start`。
3. 平台注入 `PORT` 时服务会自动监听；访问平台给出的 HTTPS 地址即可。
4. 建议选择能稳定访问各高校官网的部署区域；部分境外机房可能访问较慢。
5. `data/` 目录可选地挂载持久化磁盘以保留缓存；不挂载也能运行，重启后重新抓取即可。

### 方式 B：Docker

```bash
docker build -t wuhan-campus-talk-hub .
docker run --rm -p 3000:3000 -v wuhan-talk-cache:/app/data wuhan-campus-talk-hub
# http://localhost:3000
```

镜像只包含运行所需文件，没有 `npm install` 步骤。容器内设置了 `NODE_ENV=production` 与 `PORT=3000`。

### 反向代理提示

- 让代理把 `Host`/路径按默认方式转发到本服务即可；它是单进程 Node HTTP 服务。
- 如果放在 Nginx 后并希望保留真实访客区分，本项目当前没有依赖 `X-Forwarded-For`，只按全局冷却限流，无需额外代理头。
- 启用 HTTPS 后，`navigator.clipboard` 复制可正常使用；本地 `localhost` 也被浏览器视为安全上下文。

## 环境变量

复制 `.env.example` 为 `.env` 或在托管平台直接配置（本项目不会自动加载 `.env` 文件；本地可在 shell 中导出，或使用 Node 20.6+ 的 `node --env-file=.env server.mjs`）：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 监听端口（1–65535） |
| `HOST` | `0.0.0.0` | 监听地址；只想本机访问可设为 `127.0.0.1` |
| `CACHE_TTL_SECONDS` | `600` | 正常数据有效期（秒） |
| `REFRESH_CHECK_SECONDS` | `60` | 定时检查是否到期的间隔（秒） |
| `CACHE_FILE` | `./data/cache.json` | 磁盘快照路径 |

> 间隔设置过短会给学校官网带来额外压力；除非有明确需要，建议保持默认值或更长。手动刷新也有 20 秒冷却。

## 测试与验证

```bash
npm test
npm run verify:native
npm run verify:live
```

- `tests/native-engine.test.mjs`：手机端抓取引擎、fflate 解压、CapacitorHttp 适配器、十校抓取合并、手机端缓存/过期刷新/限流，以及 91wllm 纯 HTML 列表与移动版详情变体。
- `tests/mobile-shell.test.mjs`：Capacitor 配置（原生 HTTP、SystemBars 构图）、手机端模块无 Node 依赖、原生资源打包及前端自动路由到本地引擎。
- `tests/sources.test.mjs`：各校解析与抓取逻辑（使用真实响应样本，不访问外网）；包括华科末页定位、91wllm 压缩块解压/详情补全/标题回退、武大线上入口、武汉理工访客令牌与线下/空中合并。
- `tests/aggregator.test.mjs`：时间窗口、状态计算、首次抓取、缓存命中、过期后台刷新、部分失败保留旧数据、冷启动全失败、磁盘缓存重启继承、手动刷新冷却。
- `tests/server.test.mjs`：API 响应结构与响应头、静态页不含事件数据、路径穿越防护、手动刷新限流、503/429 映射。
- `tests/pwa.test.mjs`：PWA 清单、图标、Service Worker、安装引导等网页模式回归。
- `scripts/verify-native.mjs`：用手机端抓取引擎同一套代码真正请求十校官网并校验每条字段；需要外网。最近一次运行十校全部成功，219 场记录（其中 16 场可参加，203 场近 30 天已结束）。
- `scripts/verify-live.mjs`：可选的服务器抓取引擎真实校验。

测试样本位于 `tests/fixtures/`，是某次真实响应的快照。若学校改版，先更新解析器与 fixtures；线上是否仍可用请以 `npm run verify:native` 为准。

## 已知边界与后续建议

- **学校改版会让解析器失效**：当前是针对性解析 HTML/公开 JSON；若某校更换系统，需要更新 `public/native/sources.js` 中对应 `fetchXxx`/parser，然后重新同步并打包 APK。失败时页面会显示来源异常并继续保留旧数据，不会白屏。
- **华中农大有双重页面形态**：压缩 Base64(deflate) 与纯 HTML 移动列表都可能出现，详情也有桌面/移动两套标记；手机端与网页端解析器均已兼容这两种形态。
- **华科分页排序不常见**：官网把最新条目放在末页，且页码可能变化；程序已动态计算末页，但仍建议优先关注 `verify:native` 的输出。
- **公司名回退是启发式的**：只影响华中农大少数旧详情没有公司链接的场次；原始主题与官网链接始终保留。
- **抓取上限**：每校只取最新一页/几页再按 30 天窗口保留，这不是全量历史档案。手机端快照仅存于本机，不跨设备同步。
- **没有用户系统/收藏/推送**：当前定位是稳定可复用的宣讲会 APP；后续可加入登录、订阅提醒、一键加入日历、专业/年级筛选。
- **正式发布**：当前 APK 是 debug 签名，可用于真机测试和自用；上架或长期分发需创建 release keystore 并打正式包。iOS 需在 macOS 上用 Xcode 对 `mobile/ios` 工程签名。
- **网页/PWA 模式**：若用户不安装原生 APP 而直接用浏览器打开，网页模式仍需 Node 服务端代理；与“抓取在手机 APP 里”互不影响。
- **合规与礼貌**：仅整合公开信息，不替代学校官方发布；请勿将刷新间隔调得过短或高频反复请求来源网站。页面已注明“以官网原文为准”。

## 许可

本项目为你的私有项目脚手架。手机端解压库使用 `fflate`（MIT），许可证见 `public/vendor/fflate.LICENSE`；Capacitor 依赖见 `mobile/node_modules/@capacitor/*/LICENSE`。可自由修改用于你的平台。
