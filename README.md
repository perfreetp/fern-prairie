# CampFit · 露营装备搭配协作平台

给露营装备门店「搭配师」和「店长」共用的搭配协作平台：搭配师从装备库挑选 **帐篷 / 睡袋 / 天幕 / 炉具** 组成搭配单，填写适用人数、季节档位、重量与预算上限，系统实时核算并明确标出超限项；同一装备被多张单引用时给出占用提示；提交后进入待审核，店长在审核台查看 **版本对比快照**，可整单通过或勾选装备逐项退回并写明原因；搭配师按退回意见改版重提，单据保留 **版本号、改动人与时间**。

- 前端：Vue 3 + Element Plus + Pinia + Vue Router + Vite（按设计稿还原，桌面 / 平板 / 手机三档断点）
- 后端：Node.js + Express 模拟接口服务
- 数据库：SQLite（Node 内置 `node:sqlite`，**零原生依赖、无需编译**），首次启动自动建库并写入演示数据

## 快速开始

要求 Node.js ≥ 22.5（开发机实测 v26.13.1 可直接运行；`node:sqlite` 在新版 Node 中无需启动参数）。

```bash
# 1. 安装 server / web 两套依赖
npm run setup

# 2A. 单端口模式（推荐验收）：先构建前端，再由 API 服务同源托管 web/dist
npm start
#   打开 http://127.0.0.1:4180  ——  /api/* 与页面同源

# 2B. 开发模式（热更新）：一键同时启动 API(4180) 与 Vite(4181)，/api 自动代理
npm run dev
#   打开 http://127.0.0.1:4181

# 2C. 或分两个终端
npm run server   # API，默认 4180（node --watch）
npm run web      # Vite，默认 4181
```

端口可用环境变量覆盖（本机多任务并行时 3001/5173 常被占用，故默认使用 4180/4181）：

```bash
PORT=47893 WEB_PORT=47894 npm run dev     # Git Bash / macOS / Linux
$env:PORT="47893"; $env:WEB_PORT="47894"; npm run dev   # PowerShell
```

其他环境变量：`HOST`（默认 `127.0.0.1`）、`DB_PATH`（默认 `server/data.sqlite`）。
启动后自动写入种子数据：**19 件装备**（5 帐篷 / 5 睡袋 / 4 天幕 / 5 炉具）+ **3 张演示搭配单**。
`POST /api/reset-demo` 可随时把数据重置回初始种子（冒烟 / 演示用）。

## 角色切换（模拟身份，无登录）

右上角头像下拉切换：

- **搭配师 · 林小满**：装备库勾选加入搭配单、编辑参数与明细、保存草稿、提交 / 改版重提
- **店长 · 周砚**：审核台可见「整单通过 / 整单退回 / 逐项退回」操作（搭配师身份只显示「仅店长可审核」）

身份持久化在 `localStorage.campfit.user`，刷新不丢失。

## 演示数据（可直接走完整闭环）

| 单号 | 标题 | 初始状态 | 看点 |
|---|---|---|---|
| PL-2026-0001 | 周末双人三季轻徒步 | 待审核 v1 | 重量 5.00/8.00kg 未超；预算 ¥4,295/¥4,000 **超预算**，累计越线的天幕 / 炉具行红色标出 |
| PL-2026-0002 | 四人家庭露营·秋 | 已退回 v1 | 16.00/15.00kg **超重**、¥5,553/¥5,000 **超预算**；2 个装备项带店长退回原因；可改版（睡袋 4→2、移除家庭大帐与卡式炉、加入蜂鸟气炉）后重提为 **v2** |
| PL-2026-0003 | 冬季雪山两日·重装 | 草稿 | 另一搭配师「阿澈」的草稿单 |

推荐验收路径：打开 PL-2026-0002 → 按退回原因改版 →「提交审核（v2）」→ 切店长进审核台 → 选 PL-2026-0002 看 `v1 → v2` 对比（数量 4→2 / 新增 / 移除逐行标注）→ 整单通过；再对 PL-2026-0001 勾选超预算行、填写原因做逐项退回。

## 需求实现对照

| 需求 | 实现 |
|---|---|
| 装备库四类挑选并加入搭配单 | `EquipmentView` 分类筛选 / 搜索 / 卡片勾选；底部操作条「加入搭配单」支持加入草稿·退回态已有单或新建单；`PlanEditView` 明细区还有「＋ 从装备库添加」下拉 |
| 适用人数 / 季节档位 / 重量上限 | 搭配参数表单（含预算上限），列表新建对话框同样可填 |
| 实时算整单重量与预算、标出超限项 | 前端按明细实时合计；`ItemsTable` 按行**累计**判定越线行，红底 + `超重` / `超预算` 深色标签；顶部统计芯片变红显示 `实际 / 上限`；另有帐篷容纳人数、季节档位不足校验 |
| 同一装备被多单引用的占用提示 | `GET /api/equipment` 附带 `occupied_by`（被**待审核 / 已通过**单引用的单据号、标题、数量、状态）；装备卡显示「⚠ 被 N 张单占用」，悬停看明细并可跳转；编辑页下拉项与加入时也提示 |
| 提交 → 待审核 | `POST /plans/:id/submit`，空单 / 非可编辑状态 409；超限提交弹二次确认 |
| 店长看对比快照 | `ReviewView` 对比快照表：版本下拉切换任意历史版本，`GET /versions/:v` 返回快照与上一版 diff（新增 / 移除 / 数量变化 / 参数变化） |
| 整单通过 / 逐项退回写明原因 | `POST /plans/:id/approve`；`POST /plans/:id/return` 支持 `items:[{equipment_id,reason}]` 逐项退回（原因必填，缺原因 400）或整单 `reason`；退回原因在搭配单明细表与横幅中展示 |
| 退回后改版重提、版本号 +1 | 退回单可编辑；保存后回到草稿，再次提交检测历史提交记录自动 `version+1`，生成新快照 |
| 版本号 / 改动⼈ / 时间 | `plan_versions`（version、changed_by、change_note、created_at 与完整 JSON 快照）+ `plan_events` 操作流水；详情页「版本与时间线」抽屉展示 |
| 按设计稿还原 + 三档断点 | 桌面 1440 / 平板 820（≤1024 单栏堆叠、审核对比表横向滑）/ 手机 390（≤768 头部换行、装备网格单列、统计条两列、表格横滑）；已用 Playwright 在三档实测 |
| 亮色 / 暗色 × 两套品牌主题 | `data-mode="light|dark"` × `data-brand="ridge(山脊绿)|ember(岩橙)"` 共 4 套；颜色 / 圆角 / 间距全部定义在 `web/src/styles/tokens.css` 并映射到 Element Plus 变量 |
| 统一变量管理、运行切主题不闪烁 | 所有颜色 / 圆角 / 间距 / 字号走 CSS 变量；`index.html` 内联引导脚本在挂载前读取 `campfit.theme` 写入 `data-*`，刷新与切换均无白屏闪烁；运行时仅切换变量 + 0.25s 颜色过渡，不重载组件 |
| 勾选与缩放状态不丢 | Pinia `ui` store 持久化到 `localStorage.campfit.ui`：装备库勾选 / 筛选关键词、对比表勾选（按装备 id 跨单恢复）与缩放、搭配明细表缩放；切主题、跨导航、刷新均保持（已自动化验证） |
| 平板对比快照横向滑看 | 对比表列宽合计超出容器时由 Element Plus 表格滚动容器横向滑动（实测 820px 下溢出 140px+，390px 同样可滑） |
| 超重 / 超预算条目明确标出 | 表内红底行 + 标签 + 红色数值 + 统计芯片 + 队列卡片角标，多处一致，不会「直接放过」 |

## 目录结构

```
workspace/
├─ package.json            # setup / dev / build / start / smoke 脚本
├─ scripts/
│  ├─ dev.mjs              # 零依赖一键并发启动 API + Vite（跨平台）
│  └─ smoke-api.mjs         # API 全流程冒烟（Node 全局 fetch，32 项断言）
├─ server/
│  ├─ package.json
│  └─ src/
│     ├─ index.js          # Express 路由、CORS、JSON、静态托管 web/dist、/api/reset-demo
│     ├─ db.js             # SQLite 表结构、合计、快照、版本与事件写入
│     └─ seed.js           # 19 件装备 + 3 张演示单（幂等）
└─ web/
   ├─ package.json  vite.config.js
   ├─ index.html           # 主题预置引导脚本（防闪烁）
   └─ src/
      ├─ main.js  App.vue  api.js  router.js
      ├─ stores/           # theme.js（主题）/ user.js（角色）/ ui.js（勾选·缩放持久化）
      ├─ styles/
      │  ├─ tokens.css     # 设计令牌：颜色 / 圆角 / 间距 / EP 变量映射 / 4 套主题
      │  └─ base.css      # 骨架、卡片、标记、三档断点布局
      ├─ utils/format.js  # 分类 / 季节 / 状态字典与重量金额格式化
      ├─ components/ItemsTable.vue   # 带超限标记的通用明细表
      └─ views/
         ├─ EquipmentView.vue  # 装备库
         ├─ PlansView.vue      # 搭配单列表 + 新建
         ├─ PlanEditView.vue   # 搭配参数 + 明细编辑 + 版本时间线
         └─ ReviewView.vue      # 店长审核台 + 对比快照
```

## 主要接口

```
GET    /api/health                       健康检查
POST   /api/reset-demo                   重置为初始种子
GET    /api/equipment?category=&q=       装备列表（含 occupied_by 占用信息）
GET    /api/plans?status=                搭配单列表（含实时合计 / 件数）
POST   /api/plans                        新建搭配单
GET    /api/plans/:id                    单详情（明细 + 合计 + 退回状态）
PUT    /api/plans/:id                    编辑元信息与整单明细（draft / returned 可编辑）
POST   /api/plans/:id/submit            提交审核（退回后重提自动版本 +1）
POST   /api/plans/:id/approve            整单通过（仅 pending）
POST   /api/plans/:id/return            整单退回 {reason} 或逐项退回 {items:[{equipment_id,reason}]}
GET    /api/plans/:id/versions           版本列表
GET    /api/plans/:id/versions/:v        版本快照 + 与上一版 diff
GET    /api/plans/:id/events             操作时间线
```

## 自动化验证

- **API 冒烟**：启动服务后执行 `npm run smoke`（默认打 `http://127.0.0.1:4180`，也可 `node scripts/smoke-api.mjs http://127.0.0.1:PORT`）。
  覆盖健康检查、19 件装备与占用口径、种子双超限数据、退回缺原因 400、逐项退回、改版重提 v2、diff 三类变更、时间线、整单通过与编辑锁 409、新建闭环、重置；当前 **32 项断言全部通过**。
- **UI 端到端**：使用 Playwright + 本机 Chrome 对构建产物（单端口模式）跑完整闭环，**68 项断言全部通过，0 个 pageerror / 0 条 console.error / 0 个失败网络请求**；
  覆盖四套主题运行切换与刷新保持、装备勾选跨主题跨导航保持、搭配区 / 对比表缩放与勾选持久化、PL-0002 改版→v2→对比→通过、逐项退回原因校验与落库、820/390 横滑与三档布局、空态与时间线、新建单闭环，并留存 18 张关键流程截图。
