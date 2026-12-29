# 江城宣讲汇

> 武汉十六所高校的宣讲会，一处看全。抓取跑在你自己的手机里，不需要账号，也不需要中心服务器。

![高校](https://img.shields.io/badge/universities-16-2f6f4f) ![Android](https://img.shields.io/badge/Android-8.0%2B-3DDC84) ![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933)

**江城宣讲汇**（Wuhan Campus Talk Hub）把武汉十六所高校官方就业信息网上的宣讲会，聚合成一份统一、清晰、可搜索可筛选的日程：单位、主题、时间、地点、线上入口和官网原文链接都收在一张卡片里。

项目以 **手机 APP（Capacitor 9）** 为主要形态：APP 内直接运行抓取引擎，通过原生 HTTP 访问各校官网，数据只缓存在本机。同时保留一套可选的 **Node.js 网页 / PWA 模式**，方便在电脑上或不想安装 APP 时使用。所有场次都来自运行时抓取，仓库里没有预置数据。

> 本项目只整合公开页面与公开访客接口，不登录、不绕过验证码；信息以各校官网原文为准。

## 缘起

秋招那阵子为了找宣讲会，得在一所所高校的就业信息网之间来回翻、手动记时间地点，实在麻烦，于是做了这个聚合平台，把学校的日程收进一个页面。

一个人做下来，能力有限、精力（以及 token）也有限：目前覆盖武汉十六所高校，解析器还会随学校改版而失效。所以特别欢迎：

- **补充与完善** —— 修解析器、加测试、改进界面与交互，或接入尚未被覆盖的高校；
- **其他城市的版本** —— fork 出去换成本地的学校名单与来源适配器，做成属于你自己城市的「宣讲汇」。

具体参与方式见[贡献](#贡献)。

## 目录

- [缘起](#缘起)
- [预览](#预览)
- [特性](#特性)
- [快速开始](#快速开始)
- [工作原理](#工作原理)
- [数据来源](#数据来源)
- [项目结构](#项目结构)
- [测试](#测试)
- [文档](#文档)
- [已知限制](#已知限制)
- [贡献](#贡献)
- [许可与致谢](#许可与致谢)

## 预览

以下截图为真实抓取结果的界面渲染，仅用于文档展示，不参与页面运行。

![桌面端首屏：下一场宣讲会与实时统计](docs/screenshots/desktop.png)

<p align="center"><img src="docs/screenshots/mobile.png" width="330" alt="手机端首屏：响应式布局"></p>

## 特性

- **十六校实时聚合** —— 武汉理工、华中科大、华中农大、武大、华中师大、中南财大、中国地大、武科大、湖大、中南民大、武汉工程、武汉纺织、武汉轻工、湖北工业、湖北中医、江汉大学，一次看完。
- **统一字段** —— 单位、主题、起止时间、地点（含线上入口）、学校、形式、类型、官网原文链接。
- **不写死数据** —— 事件全部来自运行时抓取，页面 HTML/JS 中没有任何预置记录。
- **本地缓存** —— 快照存在手机本地，10 分钟 TTL；过期后先展示旧快照再后台刷新，断网仍可查看。
- **容错降级** —— 单个来源失败时保留它上次成功的场次并标记异常；全部失败且无缓存时明确报错，不展示假数据。
- **实用交互** —— 搜索、按学校/状态/形式筛选、今天/线上/线下快捷筛选、"下一场"卡片、近期速览、详情弹窗、复制宣讲信息、设置中的连接状态、加载更多。
- **响应式与无障碍** —— 桌面／平板／手机布局，语义化标签、键盘可用、支持"减少动效"偏好。
- **APP 无需服务器** —— 十个适配器在手机 WebView 的独立 JS 环境中执行，直接走 CapacitorHttp。

## 快速开始

### 方式一：安装安卓 APK（最快）

1. 下载 [JiangchengXuanjianghui-v1.3-debug.apk](dist/JiangchengXuanjianghui-v1.3-debug.apk)（约 6.0 MB，Android 8.0+，已接入 16 所高校）。
2. 传到手机后用文件管理器打开，按系统提示允许"安装未知来源应用"。
3. 从桌面 **江城宣讲汇** 图标启动，首次打开保持联网即可。

包名 `com.jiangcheng.xuanjianghui`。这是一份 **debug 签名** 的安装包，适合真机测试和自用；上架应用商店或长期分发需要用你自己的 release keystore 打正式包。iPhone 没有可直接侧载的 IPA（构建需要 macOS + Xcode 签名），可用 Safari 把同一套网页装为 PWA，但网页模式需要服务端代理。

<details>
<summary>校验安装包</summary>

```
SHA-256: 8C22C73F11D5F5A64803B7DC71A024EA6DF19467CF065372C2A6EF424660185D
```

</details>

### 方式二：本地运行网页 / PWA（Node.js 20+）

```bash
git clone https://github.com/tcymx/WHxuanjh_app.git
cd WHxuanjh_app
npm start
# 打开 http://localhost:3000
```

网页模式没有第三方运行时依赖，服务端代为抓取同样的十六所高校，并可直接安装为 PWA。容器部署与反向代理说明见[技术参考](docs/REFERENCE.md#部署)。

### 方式三：从源码构建 APP

安卓工程位于 `mobile/`（Capacitor 9.2.1 + 原生 HTTP + 自定义图标与启动页）：

```bash
cd mobile
npm install
npm run sync:android     # 把 ../public 同步到 android 工程
npm run build:android    # 需要 JDK 21 + Android SDK 37 + Gradle 9.8.2
```

产物：`mobile/android/app/build/outputs/apk/debug/app-debug.apk`。

同一套 Capacitor 工程也可在 macOS 上构建 iOS：

```bash
cd mobile
npm install
npm run sync:ios
npm run add:ios          # 首次创建 ios 工程
npm run open:ios         # 用 Xcode 打开、签名并安装到 iPhone
```

> 原生 iOS 端（WKWebView + CapacitorHttp）同样在手机内直接抓取；Web/PWA 模式属于网页方案，仍需服务器。

## 工作原理

手机 APP 的数据流：

```text
各校官网
   ↑  CapacitorHttp 原生 HTTP（Android HttpURLConnection / iOS URLSession）
手机 APP 内的抓取引擎
    十六所高校各自的适配器并发抓取、解析
   ↓
手机本地缓存（WebView localStorage，10 分钟 TTL）
   ↓
界面（搜索、筛选、下一场、详情、复制、分享）
```

- 安装后**不依赖网页版后端**：联网时由手机直接访问十六所高校官网并解析。
- APK 内打包了可离线运行的网页界面、图标、抓取器和纯 JS 解压库 [`fflate`](public/vendor/fflate.js)（用于同平台就业站的压缩页面），不含任何预置宣讲会数据。
- 原生 HTTP 不受浏览器 CORS 限制；涉及 POST 的武汉理工、武大请求也通过原生层发送。
- 每台手机各自缓存最新快照；过期后打开或回到页面会在后台更新，点"立即刷新"会重新直连各校官网（20 秒冷却）。
- 只访问公开页面／公开访客接口，不登录、不绕过验证码、不携带用户隐私信息。

完整的缓存策略与失败处理见[技术参考](docs/REFERENCE.md#数据更新与缓存策略)。

## 数据来源

| 学校 | 官方来源 | 读取方式 |
| --- | --- | --- |
| 武汉理工大学 | [宣讲会](https://scc.whut.edu.cn/#/preachMeeting) | 页面公开 JSON 接口，线下／空中两个分组 |
| 华中科技大学 | [招聘/宣讲会列表](https://job.hust.edu.cn/searchJob_5.do?fbsj=&sdate=&edate=&q=&type=0) | 官网分页（最新条目在末页） |
| 华中农业大学 | [宣讲会](https://hzau.91wllm.cn/teachin) | 91wllm 平台列表 + 详情页补全单位 |
| 华中师范大学 | [宣讲会](https://ccnu.91wllm.cn/teachin) | 91wllm 平台列表 + 详情页补全单位 |
| 中国地质大学 | [宣讲会](https://cug.91wllm.cn/teachin) | 91wllm 平台列表 + 详情页补全单位 |
| 武汉科技大学 | [宣讲会](https://wust.91wllm.cn/teachin) | 91wllm 平台列表 + 详情页补全单位 |
| 湖北大学 | [宣讲会](https://hubu.91wllm.cn/teachin) | 91wllm 平台列表 + 详情页补全单位 |
| 中南民族大学 | [宣讲会](https://scuec.91wllm.cn/teachin) | 91wllm 平台列表 + 详情页补全单位 |
| 武汉工程大学 | [宣讲会](https://wit.91wllm.cn/teachin) | 91wllm 平台列表 + 详情页补全单位 |
| 武汉纺织大学 | [宣讲会](https://wtu.91wllm.cn/teachin) | 91wllm 平台列表 + 详情页补全单位 |
| 武汉轻工大学 | [宣讲会](https://whpu.91wllm.cn/teachin) | 91wllm 平台列表 + 详情页补全单位 |
| 湖北工业大学 | [宣讲会](https://hbut.91wllm.cn/teachin) | 91wllm 平台列表 + 详情页补全单位 |
| 湖北中医药大学 | [宣讲会](https://hbtcm.91wllm.cn/teachin) | 91wllm 平台列表 + 详情页补全单位 |
| 江汉大学 | [宣讲会](https://jhun.91wllm.cn/teachin) | 91wllm 平台列表 + 详情页补全单位 |
| 武汉大学 | [招聘会列表](https://xsjy.whu.edu.cn/frontpage/whu/html/recruitmentFairList.html?) | 页面令牌 + 公开 AJAX 接口 |
| 中南财经政法大学 | [就业信息网](https://jyzx.zuel.edu.cn/home/career?type=1) | Vue SPA 的三类公开 JSON 接口 |

各校的解析细节、取数上限与已知差异见[技术参考](docs/REFERENCE.md#信息来源与抓取方式)。时间统一按 **Asia/Shanghai** 解析和显示。缺少有效结束时间时，按开始时间加 2 小时计算预计结束时间；状态（即将开始／进行中／已结束）在每次响应与渲染时按此规则重新计算。

> 请礼貌使用：不要把缓存或刷新间隔调得过短，避免给各校官网带来额外压力。

## 项目结构

```text
.
├── server.mjs                 # 网页模式入口：HTTP 服务、定时检查、优雅退出
├── dist/                      # 已构建的安卓安装包
├── mobile/                    # Capacitor 安卓 / iOS 工程
│   ├── capacitor.config.json  # 应用 ID、名称、CapacitorHttp、SystemBars
│   ├── www/                   # 由 ../public 同步生成
│   └── android/               # Android Studio / Gradle 工程
├── src/                       # 网页模式：抓取复用、缓存聚合、无依赖 HTTP 路由
├── public/
│   ├── index.html             # 页面外壳（仅骨架，无宣讲会记录）
│   ├── app.js                 # 原生 ES Module 前端逻辑
│   ├── native/                # 抓取引擎与共享核心（http/sources/event-time/core-aggregator/aggregator/runtime）
│   ├── styles.css             # 响应式视觉样式
│   ├── vendor/fflate.js       # 解压库
│   └── manifest.webmanifest   # PWA 元信息
├── scripts/                   # 真机校验、图标生成脚本
├── tests/                     # node:test 离线测试 + 真实响应样本
├── docs/                      # 使用指南、截图与技术参考
├── Dockerfile / .env.example
└── 大学与信息来源网址.txt      # 最初的来源清单
```

## 测试

```bash
npm test                # node:test 离线测试，使用 tests/fixtures/ 的真实响应样本
npm run verify:native   # 用手机端引擎同一套代码真实访问十六所高校官网（需联网）
npm run verify:live     # 可选：服务端抓取引擎真实校验（需联网）
```

最近一次 `verify:native`（2026-12-29）十六校全部成功，共 303 场记录（其中 19 场可参加）。若某校改版，先更新解析器与 fixtures，再以 `npm run verify:native` 的结果为准。各测试文件的覆盖范围见[技术参考](docs/REFERENCE.md#测试与验证)。

## 文档

- [手机 APP 使用与发布指南](docs/MOBILE_APP.md) —— 安装、PWA、联网/离线行为、正式签名
- [技术参考](docs/REFERENCE.md) —— 抓取细节、缓存策略、HTTP API、部署与环境变量
- [.env.example](.env.example) —— 网页模式的可调参数

## 已知限制

- **学校改版会让解析器失效**：目前是针对各站 HTML／公开 JSON 的定向解析；失败时页面会标记来源异常并保留旧数据，不会白屏。
- **每校只取最新一页／几页**，再按 30 天窗口保留，不是全量历史档案；手机快照仅存本机，不跨设备同步。
- **少数来源缺少结束时间**（如中南财大、华中科大），展示的预计结束时间不是学校公告，实际安排以来源详情为准。
- **debug 签名 APK** 适合试用；正式发布需 release keystore，iOS 需 macOS + Xcode 签名。
- **网页 / PWA 模式** 仍需 Node 服务端代理，与"抓取在手机 APP 里"互不影响。
- **暂无用户系统、收藏与推送**，后续可考虑订阅提醒、一键加入日历等。

## 贡献

欢迎 issue 与 PR。若发现某校数据缺失或解析失效，通常的修复路径是：更新 `public/native/sources.js` 中对应的 `fetchXxx`／parser，补充 `tests/fixtures/` 样本与测试，再运行 `npm test` 和 `npm run verify:native`。请勿把刷新间隔调短或高频请求来源网站。

## 许可与致谢

仓库目前未包含 `LICENSE` 文件，尚未指定开源许可证；如需再分发或商用，请先与维护者确认。第三方组件：手机端解压使用 [`fflate`](public/vendor/fflate.LICENSE)（MIT），APP 基于 [Capacitor](https://capacitorjs.com/) 9（许可证见 `mobile/node_modules/@capacitor/*/LICENSE`）。感谢各高校就业信息网提供公开信息。
个人联系方式：1625563552(qq)
