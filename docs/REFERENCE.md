# 技术参考

本文件收录 [README](../README.md) 之外的实现细节：各校抓取方式、缓存策略、HTTP API、部署与环境变量。面向想修改或复用代码的开发者。

- [信息来源与抓取方式](#信息来源与抓取方式)
- [数据更新与缓存策略](#数据更新与缓存策略)
- [HTTP API](#http-api)
- [部署](#部署)
- [环境变量](#环境变量)
- [测试与验证](#测试与验证)

## 信息来源与抓取方式

| 学校 | 来源 | 实际读取方式 | 取多少 |
| --- | --- | --- | --- |
| 武汉理工大学 | `https://scc.whut.edu.cn/#/preachMeeting` | 调用官网页面使用的公开 JSON 接口：先取得访客令牌，再分别读取线下（`isair=1`）与空中（`isair=2`）宣讲会 | 两个分组各取最新 50 条 |
| 华中科技大学 | `https://job.hust.edu.cn/searchJob_5.do?fbsj=&sdate=&edate=&q=&type=0` | 官网分页是"旧 → 新"，`_5` 只是第 5 页（历史数据）。程序先读 `_1` 页获取总数与总页数，再抓最后 3 页 | 当前最新 3 页（约 35–40 条） |
| 华中农业大学 | `https://hzau.91wllm.cn/teachin` | 列表可能经过 `Base64(deflate(...))` 多层包装，用内置 fflate 解压后解析；也可能返回纯 HTML 移动列表（自动兼容）；列表只有活动名称，再访问详情页补全公司全称 | 最新一页 20 条 |
| 华中师范大学 | `https://ccnu.91wllm.cn/teachin` | 与华中农大同平台，复用压缩列表与详情解析，详情链接按本域名生成 | 最新一页约 20 条 |
| 中国地质大学 | `https://cug.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 武汉科技大学 | `https://wust.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 湖北大学 | `https://hubu.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 中南民族大学 | `https://scuec.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 武汉工程大学 | `https://wit.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 武汉纺织大学 | `https://wtu.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 武汉轻工大学 | `https://whpu.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 湖北工业大学 | `https://hbut.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 湖北中医药大学 | `https://hbtcm.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 江汉大学 | `https://jhun.91wllm.cn/teachin` | 同上 | 最新一页约 20 条 |
| 武汉大学 | `https://xsjy.whu.edu.cn/frontpage/whu/html/recruitmentFairList.html?` | 先从官网 `getToken` 取得页面令牌，再 POST `f/recruitmentFair/ajax_frontRecruitfair` | 最新 50 条 |
| 中南财经政法大学 | `https://jyzx.zuel.edu.cn/home/career?type=1` | Vue SPA 的公开 JSON 接口：并行读取 `/api/publicly/preach/list`、`/api/publicly/outer/preach/list`、`/api/publicly/preach/cloud/list`，结果按时间倒序 | 三类各取最新 100 条 |

说明与细节：

- **只访问公开页面／公开访客接口**，不登录、不绕过任何认证，不保存访客令牌。
- 武汉理工使用页面自身公开请求里的学校标识并获取临时访客锁；令牌每次刷新实时获取，不写入磁盘。
- 十二所 `91wllm.cn` 高校共用一套 `fetch91wllm()` 适配器，按各自域名生成列表与详情链接；页面可能带 `.substr(n)` 包装或单/多页嵌套，`decodeHzauPage()` 用视图标记剥离数据；也可能返回纯 HTML 移动列表，`parseHzauList()` 会自动识别；详情页支持桌面版 `title-message` 与移动版 `/company/view/id/...` 两种公司标记；空公司链接使用保守的标题回退，并始终保留原始主题与来源链接。列表偶发 404 时会额外重试一次，详情页失败只影响该公司名补全。
- **中南财大列表只给出开始时间**，因此使用预计结束时间；线上入口地址放在 `placeUrl`，地点显示"线上宣讲（入口见来源详情）"。三类宣讲会分别映射到校内、校外、空中宣讲会详情页链接。
- **华中科大列表只给出开始时间**，同样使用预计结束时间。
- 华科列表本身包含招聘会与宣讲会，统一归入"招聘会/宣讲会"；公司一栏使用列表标题（外部 `/zjob/` 活动的列表标题通常是活动名而不是工商全称）。

### 时间与状态

- 来源日期时间按 **Asia/Shanghai** 解析；时间字段使用带时区的 ISO 8601（来源时间带 `+08:00`，预计结束时间带 `Z`），界面统一显示北京时间。
- 状态（即将开始／进行中／已结束）**不写死**，而是在每次 API 响应和前端渲染时重新计算。
- 来源提供了有效且晚于开始的结束时间时沿用原值；否则按 **开始时间 + 2 小时** 得出预计结束时间（可跨午夜），并在界面标注。旧快照缺少结束时间时也按同一规则处理，不必重新抓取才能显示。
- 从开始到结束（含结束时刻）为进行中，超过结束时刻为已结束。页面保留 **全部未来及进行中的场次 + 近 30 天内已结束的场次**，以实际或预计的结束时间判断窗口（各来源按上面的抓取上限取最新数据）。

## 数据更新与缓存策略

手机 APP 当前使用的策略（服务端网页模式原理相同，但缓存属于服务器）：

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

服务端网页模式（仅执行 `npm start` 时生效）：

| 层级 | 行为 |
| --- | --- |
| 上游抓取 | 并发抓取十六校；单次请求 20 秒超时，对网络错误/5xx 重试 1 次；单个来源有独立错误信息 |
| 服务端内存 | 正常数据缓存 10 分钟，期间所有访客复用同一份快照，不重复请求学校网站 |
| 磁盘快照 | `data/cache.json`（原子写入）；服务重启后可继承未过期缓存 |
| 过期处理 | stale-while-revalidate：新访客先得到旧快照（`meta.refreshing=true`），后台只发起一次刷新；前端随后自动重新拉取 |
| 部分来源失败 | 保留失败来源的上次场次，`meta.degraded=true`；失败后约 2 分钟在下次检查时重试 |
| 全部来源失败 | 有旧快照则继续展示并标记异常；冷启动且无任何缓存时返回 503 |
| 手动刷新 | 浏览器 `POST /api/refresh`；同一时刻的并发请求会合并；全局 20 秒冷却 |
| 定时检查 | 进程内每 60 秒检查一次是否到期，到期自动在后台更新（即使没人打开页面） |
| 浏览器本地缓存 | `localStorage` 保存最近一次成功快照，最大使用 24 小时；先展示缓存再请求服务端；页面停留时每 5 分钟轮询一次；断开时保留内容并提示 |

可调环境变量见[下文](#环境变量)。所有缓存内容都可以随时删除 `data/cache.json` 重建。

## HTTP API

以下接口属于可选的网页 / PWA 服务端模式。原生手机 APP 不经过这些接口，直接使用 `public/native/` 抓取十六所高校官网。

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
      "endAtEstimated": false,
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
- `events[].company`：公司／单位名称；华科来源无独立公司字段时使用列表标题。
- `events[].title`：活动主题；与 `company` 相同时前端不重复展示。
- `events[].startAt` / `endAt`：带时区的 ISO 8601；`endAt` 是实际用于状态和时间窗口的结束时间。
- `events[].endAtEstimated`：布尔值；`true` 表示结束时间按开始时间加 2 小时推算，`false` 表示来源公布的结束时间。
- `events[].place`：线下场地或线上说明；`placeUrl` 为可选的线上入口链接。
- `events[].mode`：`online` / `offline`；`events[].url` 为官网原文详情。
- `events[].status`：基于服务器当前时刻计算，读取时应视为动态值。
- `sources[]` 同时包含最近一次抓取的状态、错误和覆盖数量。
- `meta.stale` 在数据过期或来源异常时为 `true`；`meta.degraded` 表示部分来源失败；`meta.refreshing` 表示有后台刷新正在进行。

### `POST /api/refresh`

立即让服务端重新抓取十六校，响应结构与 `GET /api/events` 相同。成功后再在 20 秒内触发会返回 `429`：

```json
{
  "error": { "code": "RATE_LIMITED", "message": "刚刚已经刷新过，请稍后再试", "retryAfterSeconds": 18 },
  "current": { "events": [], "stats": {}, "sources": [], "meta": {} }
}
```

响应带 `Retry-After` 头；`current` 是当前可展示的快照。

### `GET /api/health`

轻量健康检查，不会等待上游抓取。`status` 为 `warming` / `ok` / `degraded`。

### `GET /api/update`

网页 / PWA 模式专用：转发仓库根目录的 `update.json`（`versionCode`、`versionName`、`apkUrl`、`sha256`、`notes` 等），便于前端比对版本；原生 APP 直接用 CapacitorHttp 读取同一份清单，不经过此接口。另外 `GET /version.json` 返回当前构建写入的版本号，由 `mobile/scripts/prepare-web.mjs` 从 `build.gradle` 生成。

### 错误约定

| HTTP | `error.code` | 场景 |
| --- | --- | --- |
| 404 | `NOT_FOUND` | 未知 API 路由或静态文件不存在 |
| 405 | `METHOD_NOT_ALLOWED` | 方法不支持 |
| 429 | `RATE_LIMITED` | 手动刷新冷却中，附带 `retryAfterSeconds` 与 `Retry-After` |
| 502 | `UPDATE_UNAVAILABLE` | 更新清单暂时无法获取或格式无效 |
| 503 | `ALL_SOURCES_FAILED` | 冷启动且所有来源全部失败，`sources` 给出各来源错误 |
| 500 | `INTERNAL_ERROR` | 未预期错误，不泄露堆栈/令牌 |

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

- 让代理把 `Host`／路径按默认方式转发到本服务即可；它是单进程 Node HTTP 服务。
- 如果放在 Nginx 后，本项目当前没有依赖 `X-Forwarded-For`，只按全局冷却限流，无需额外代理头。
- 启用 HTTPS 后，`navigator.clipboard` 复制可正常使用；本地 `localhost` 也被浏览器视为安全上下文。

## 环境变量

复制 [`.env.example`](../.env.example) 为 `.env`，或在托管平台直接配置。项目不会自动加载 `.env` 文件；本地可在 shell 中导出，或使用 Node 20.6+ 的 `node --env-file=.env server.mjs`。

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

- `tests/native-engine.test.mjs`：手机端抓取引擎、fflate 解压、CapacitorHttp 适配器、十六校抓取合并、手机端缓存/过期刷新/限流，以及 91wllm 纯 HTML 列表与移动版详情变体。
- `tests/mobile-shell.test.mjs`：Capacitor 配置（原生 HTTP、SystemBars 构图）、手机端模块无 Node 依赖、原生资源打包及前端自动路由到本地引擎。
- `tests/sources.test.mjs`：各校解析与抓取逻辑（使用真实响应样本，不访问外网）；包括华科末页定位、91wllm 压缩块解压/详情补全/标题回退、武大线上入口、武汉理工访客令牌与线下/空中合并。
- `tests/aggregator.test.mjs`：时间窗口、状态计算、首次抓取、缓存命中、过期后台刷新、部分失败保留旧数据、冷启动全失败、磁盘缓存重启继承、手动刷新冷却。
- `tests/server.test.mjs`：API 响应结构与响应头、静态页不含事件数据、路径穿越防护、手动刷新限流、503/429 映射。
- `tests/pwa.test.mjs`：PWA 清单、图标、Service Worker、安装引导等网页模式回归。
- `scripts/verify-native.mjs`：用手机端抓取引擎同一套代码真正请求十六校官网并校验每条字段；需要外网。最近一次运行（2026-12-29）十六校全部成功，303 场记录（其中 19 场可参加，284 场近 30 天已结束）。
- `scripts/verify-live.mjs`：可选的服务器抓取引擎真实校验。

测试样本位于 `tests/fixtures/`，是某次真实响应的快照。若学校改版，先更新解析器与 fixtures；线上是否仍可用请以 `npm run verify:native` 为准。
