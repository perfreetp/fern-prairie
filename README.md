# 星穹公会 · 团本场地排期台

面向游戏公会的团本排期系统：**Vue 3 + Pinia + Vue Router** 前端，本地 **Node 零依赖模拟接口服务 + SQLite**（Node 内置 `node:sqlite`）落库。

核心是一张**按资源分行的周历**：训练室、语音频道、带练员各占一行；团长在日历上拖出时间段排团本，左右拖改起止、上下拖换资源；拖拽过程实时检测同一资源重叠，标红并在旁边列出冲突活动与负责人；松手前给出「放 / 不放」判定。

## 快速开始

```bash
# 1. 安装依赖（仅前端构建需要 vue/pinia/vue-router/vite）
npm install

# 2. 构建前端
npm run build

# 3. 启动服务（同时托管 dist 与 /api，SQLite 首次自动建库播种）
npm start
# 浏览器打开 http://127.0.0.1:8791
```

Windows 下也可以直接双击 `start.cmd`（自动安装依赖、构建、启动）。

开发模式（热更新，两个进程）：

```bash
npm run serve:all
# 前端 http://127.0.0.1:5173 （/api 由 Vite 代理到 8791）
# 接口 http://127.0.0.1:8791
```

## 三种演示身份（顶栏右上角切换）

| 身份 | 账号 | 权限 |
|---|---|---|
| 团长 | 林远征（一团团长）/ 顾长歌（二团团长） | 拖拽排期、建/改/删系列、单场取消恢复、报名管理 |
| 带练员 | 夜小猫 / 铁壁阿盾 / 风语者 | 查看周历/月历/名单、模拟报名；不可排期 |
| 公会管理员 | 苏管事 | 全部能力 + 调整带练员可用时段 + 冲突复审 + 重置数据 |

种子数据按**启动当天**相对生成：默认周历包含本周三/周六的「每周三+周六连开四周」旗舰系列、周五训练室重叠对、周六语音频道重叠对、跨时区（纽约规则）联动团、隔周硬核团，以及一场「周六晚超出带练员阿盾可用时段」的待改活动和一个满员场次。

## 功能对照

- **资源分行周历**：7 类资源行（2 训练室 / 2 语音频道 / 3 带练员），横轴为整周 168 小时墙钟坐标，15 分钟吸附； sticky 资源列与表头、当前时间线。
- **拖拽排期**：空白处按下拖动生成候选块；垂直移动切换资源行、水平调整起止；支持边缘自动滚动；点击空白格按 1 小时默认槽打开表单；拖动已有色块可**只移动该实例**（写 override，不动规则）。
- **实时冲突判定**：拖拽中用绝对时间区间计算同资源重叠，幽灵块变红/绿/黄，跟随指针的判定卡列出冲突活动标题、负责人、时间；松手有冲突时弹「仍然放置 / 不放了」确认。已保存的冲突块红色脉冲 + 悬停小卡列出对方与负责人，顶栏与「冲突检测」抽屉汇总本周冲突对并可定位。
- **重复规则**：不重复 / 每周 / 隔周；每周可多选星期（如周三+周六）；结束条件支持持续 N 周、截止日期、总场次（如连开四周 = 8 场）。服务端 `shared/schedule-core.js` 按月展开全部实例；单实例可取消/恢复（`instance_overrides`），不影响规则与其他场次；也支持单场改期/换资源。
- **跨时区**：所有时间存 UTC；规则带 `rule_tz`（重复按规则时区墙钟展开），查看时区可在顶栏切换（北京/东京/伦敦/纽约/洛杉矶/UTC 等）；周历坐标按查看时区墙钟计算，DST 也不漂移；同一活动切换时区后起止与所在日期列正确重算（种子「美服联动团」纽约周六 20:00 = 北京周日 09:00，是直观验证样例）。
- **场次详情与报名**：点击任意色块/月历芯片/系列行打开详情：时间（查看时区 + UTC）、规则描述、负责人、人数上限进度条、坦克/治疗/输出名单、报名/移除、满员自动候补；满员场有明确标记与提示。
- **管理员时段与复审**：管理员台按带练员编辑每周可用时段（30 分钟粒度、多段），保存后服务端立即重算未来 8 周：资源重叠对 + 活动落在可用窗口外的场次，汇总为「需要改的活动清单」，每条可一键跳转周历并定位高亮；支持重置演示数据与查看操作日志。
- **数据一致性**：所有写操作走 `/api/*` 落 SQLite（`server/data/raid.db`，WAL），写后重新拉取当前范围；Pinia 为唯一前端数据中枢，路由切换（周历/月历/系列/管理员）后数据均来自同一接口与库。

## 验证脚本

服务启动后可运行（`test:ui` / `test:crossrow` 依赖 `puppeteer-core` 与本机 Chrome，已在 devDependencies）：

```bash
npm run test:api       # 35 项接口/规则/时区/写入闭环断言（结束会重置演示数据）
npm run test:ui        # 25 项真实浏览器交互验收：渲染、时区重算、详情名单、冲突拖拽→放/不放、建活动落库、管理员保存
npm run test:crossrow  # 垂直跨资源行拖拽换资源 + 可用时段预警 + 表单预填
```

验收截图输出在 `.ui-check/`（已 gitignore）。

## 目录结构

```
shared/schedule-core.js   前后端共享：时区换算、周坐标、重复展开、重叠/可用时段判定
server/db.js              node:sqlite 表结构 + 相对今天的演示种子
server/server.js          HTTP API + 静态托管 dist（端口 8791）
src/
  api.js                  fetch 封装
  stores/                 Pinia：calendar（数据中枢）、auth（身份）、ui（弹窗）、toast
  router.js               /calendar /month /activities /admin
  components/             AppTopBar、WeekCalendar（拖拽核心）、EventBlock、
                          EventDetailModal、EventFormModal、ConfirmDialog、ToastHost、TypeIcon
  views/                  CalendarView、MonthView、ActivitiesView、AdminView
scripts/dev-all.js        并行启动 API + Vite
```

## 主要 API

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 |
| GET | `/api/state` | 用户/资源/可用时段/系列规则 |
| GET | `/api/instances?from=YYYY-MM-DD&to=YYYY-MM-DD&tz=Asia/Shanghai` | 展开范围内全部有效实例（含报名数、状态） |
| GET | `/api/audit?weeks=8` | 冲突复审：重叠对 + 可用时段违规 |
| PUT | `/api/availability/:boosterId` | 整组替换带练员周可用时段，返回最新复审 |
| POST | `/api/events` / PUT `/api/events/:id` / DELETE `/api/events/:id` | 系列增改删 |
| POST | `/api/instances/:eventId/:key/cancel` | 单实例取消/恢复 |
| PUT | `/api/instances/:eventId/:key` | 单实例改期/换资源 |
| POST | `/api/signups` / DELETE `/api/signups/:id` | 报名（满员转候补）/移除 |
| POST | `/api/seed/reset` | 重置演示数据 |
| GET | `/api/audit-log` | 操作日志 |
```
