# 游戏公会运营门户（Vue 3 + Module Federation）

用一个门户入口整合三个**独立构建、独立部署、按需加载**的子系统：
赛季战榜、组队大厅、活动台账。共享登录态、当前选中赛季与公会；
各子系统样式与 CSS 变量互相隔离。

```
packages/
├── shared/              # 共享单例：响应式 store + API 客户端（globalThis 守卫）
├── shell/               # 门户壳 host（端口 5000）
├── remote-leaderboard/  # 赛季战榜 remote（端口 5001）
├── remote-team/         # 组队大厅 remote（端口 5002）
├── remote-activities/   # 活动台账 remote（端口 5003）
└── server/              # Express + node:sqlite 接口服务（端口 5005）
```

## 快速开始

```bash
npm install
npm run seed     # 初始化 SQLite 造数（packages/server/data/portal.db）
npm run dev      # 同时拉起接口服务 + 4 个前端应用
# 浏览器打开 http://localhost:5000 ，任选一个演示身份登录
```

生产形态（构建 + preview，同样固定端口）：

```bash
npm run build
npm run serve    # 接口服务 + 4 个 preview
```

端到端自动化验证（需先 `npm run dev` 或 `npm run serve`，并已 `npm run seed`）：

```bash
npm run test:e2e   # puppeteer 驱动 Chrome，29 项断言
```

## 架构关键决策

### 1. Module Federation：按需加载、不提前拉取

- 三个 remote 各自 `exposes` 一个根组件并产出 `mf-manifest.json` / `remoteEntry.js`。
- 门户壳**不声明静态 remotes**（静态 manifest remotes 会在宿主初始化时预取全部远程），
  而是在 `shell/src/remote-runtime.js` 持有一个 MF runtime，
  **仅当用户首次进入某子系统路由时**才 `registerRemotes()` + `loadRemote()`。
  首页阶段对 5001/5002/5003 零网络请求（E2E 有断言）。
- 加载结果带缓存；配合路由 `KeepAlive`，切走再回来不重新拉取、不重置状态。

### 2. 共享单例：登录态 / 赛季 / 公会

- `@portal/shared` 内部用 `globalThis.__PORTAL_SHARE_GLOBAL__` 守卫，
  保证无论模块被打包成几份，运行时只有一套 reactive 状态。
- `vue` 仍通过 MF `singleton` 共享，并在各应用 `optimizeDeps.exclude: ['vue']`，
  让 MF 以 ESM 源码而非预打包 CJS 代理形态共享（规避 dev 下 `reactive is not a function`）。
- 顶栏**切换身份只改 store**，不刷新页面、不卸载远程；子系统经 reactive 依赖自动刷新，
  每个远程组件用模块级“挂载次数”自证未被整体重载（E2E 断言切换前后均为 1）。

### 3. 样式与 CSS 变量隔离

- 所有组件 `<style scoped>`，类名与变量均带子系统前缀：
  壳 `--sh-*`、战榜 `--rlb-*`、组队 `--rtm-*`、台账 `--rac-*`。
- 变量只声明在各自根类（`.rlb-root` 等）上，不写 `:root`，因此不会跨子系统串值，
  也不污染全局。E2E 在每个远程挂载时读取计算样式，断言“自身有值、他人为空、:root 无泄漏”。

## 需求与实现对照

| 需求 | 实现 |
| --- | --- |
| 登录后进入门户首页 | `shell` 登录页 → `/api/auth/login`，会话持久化到 localStorage |
| 战榜按总积分/本周增量排名 | `GET /api/leaderboard?sortBy=total|weekly`，SQL ORDER BY |
| 榜单数据来自模拟接口 + 游标分页 | 接口返回 `nextCursor`（base64url 编码下一页），前端无限滚动 + 手动翻页 |
| 拉到第 5 页故意延迟 | 服务端 `page===5` 时 `setTimeout(2500)`；前端骨架屏兜底、不白屏 |
| 战榜选赛季后组队大厅自动带出 | 赛季写入共享 store，组队大厅 `watch(currentSeasonId)` 自动刷新 |
| 组队申请/审批走模拟接口 | `/api/team-posts/:id/apply`、`/api/applications/:id/review` |
| 重复点击只产生一条申请 | 前端 pending 锁 + `Idempotency-Key` 头 + 服务端 `UNIQUE(post_id,user_id)` 三重保险 |
| 超时重试 + 失败提示 | API 客户端 AbortController 8s 超时、指数退避重试；`/api/sim/flaky`、`/api/sim/slow` 演示 |
| 切身份已加载子系统不重载 | 只改共享 store + KeepAlive，挂载次数不变 |
| 未加载子系统不被提前拉取 | 运行时按需 `registerRemotes/loadRemote`，首页零远程请求 |
| 断网操作先排队、恢复按顺序补发 | 写操作离线入持久化 FIFO 队列，`online` 后 `flushQueue()` 顺序补发 |
| 冲突以服务端版本为准并标出 | 活动台账乐观锁 `version`；409 返回 `serverVersion`，前端覆盖本地草稿并黄色高亮 |
| 接口服务 Node + 数据落 SQLite | Express 5 + Node 内置 `node:sqlite`，WAL 模式，文件 `packages/server/data/portal.db` |

## 接口速览

- `POST /api/auth/login`、`GET /api/me`、`GET /api/meta`
- `GET /api/leaderboard`（第 5 页延迟 2.5s）
- `GET /api/team-posts`、`POST /api/team-posts/:id/apply`（幂等）、
  `GET /api/team-posts/:id/applications`、`POST /api/applications/:id/review`
- `GET /api/activities`、`PATCH /api/activities/:id`（version 乐观锁，冲突 409）
- `GET /api/sim/flaky`（前两次 503）、`GET /api/sim/slow`（10s 不返回，演示超时）
