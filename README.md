# 裱花工作室 · 花边与螺旋淋面程序化生成

按参数实时生成裱花花边与螺旋淋面纹理的纯前端系统。
**原生 TypeScript + Web Components(零框架)+ Babylon.js**,无 UI 框架依赖。

## 启动

```bash
npm install
npm run dev        # 开发服务器(默认 http://localhost:5173)
npm run build      # 类型检查 + 生产构建
npm run test:geom  # 程序化几何核心的 Node 端不变量测试(13 项)
```

## 功能点对照

| # | 需求 | 实现位置 |
|---|------|----------|
| 1 | 选裱花嘴型号,从样册带出齿数与齿深 | `src/core/catalog.ts`(5 个真实花嘴)+ `StudioStore.selectTip` |
| 2 | 调旋转速度,花边密疏实时变化 | `src/core/border.ts` 弧长驱动自旋,滑块经 rAF 合并实时重建 |
| 3 | 调圈间距,相邻圈叠合量直接可见 | `src/ui/coil-overlap.ts` 横截面双圆 SVG,叠合/留缝文字判定 |
| 4 | 齿形截面沿螺旋路径扫掠成连续花边 | `src/core/sweep.ts` 通用扫掠器 + 平行移动标架 `math3d.ts` |
| 5 | 螺旋淋面中心往外绕,粗细随半径渐变 | `src/core/drizzle.ts`,管半径按半径线性插值 |
| 6 | 接缝自动错开半个齿距 | `border.ts` 每越过一圈相位叠加 π/N,可开关对比 |
| 7 | 色卡换色,花边与淋面分开上色 | `catalog.ts` 8 色色卡,两套 `StandardMaterial` 独立 |
| 8 | 侧面与俯视同时看,判断遮挡 | 单 Canvas 双 Viewport 双 ArcRotateCamera + 软阴影 |
| 9 | 存参数为季节新品样张,下次调出 | `src/state/storage.ts` localStorage 持久化 + 会话自动恢复 |

## 两个程序化核心

### ① 旋转速度 → 齿距重算

花嘴沿螺旋路径每走一整圈(按**弧长**计),自身旋转 `rotationSpeed` 圈:

```
齿距(r) = 该半径处一圈路径长度 / (rotationSpeed × 齿数 N)
```

自转角由累计弧长 `s` 驱动(`lengthAtRevolution` 用阿基米德螺线弧长解析公式),
而不是螺旋极角 θ——若用 θ,转速只会重排同一环顶点、几何不变(本仓库测试专门防此退化)。
速度越大,单位弧长内齿数越多,齿距越小,花边从疏到密。

### ② 齿深 → 截面轮廓

`src/core/section.ts` 用三种齿形波形(开放星形三角波 / 闭合星形宽窄齿 / 贝壳余弦)
生成 N 齿截面:

```
r(α) = baseRadius + toothDepth × wave(cos(N·α))
```

齿深即齿尖与齿谷的径向落差,调齿深轮廓振幅立即变化;
同一份截面数据同时供 3D 扫掠与左侧 2D SVG 预览使用。

## 架构

```
src/
├── core/            纯 TS 程序化几何(不依赖 DOM/Babylon,可 Node 单测)
│   ├── types.ts        类型与单位约定(全部 mm)
│   ├── catalog.ts      裱花嘴样册 + 糖霜色卡
│   ├── math3d.ts       向量运算、平行移动标架(RMF)
│   ├── spiral.ts       阿基米德螺线采样 + 弧长解析公式
│   ├── section.ts      齿形截面轮廓
│   ├── sweep.ts        通用截面扫掠(顶点/索引/面积加权法线/端盖)
│   ├── border.ts       花边:弧长自旋 + 接缝错位
│   ├── drizzle.ts      淋面:渐变半径圆管
│   └── defaults.ts     出厂参数
├── state/           响应式 Store + localStorage 样张/会话持久化
├── babylon/         StudioScene:双相机双视口、灯光阴影、Mesh 顶点复用
└── ui/              Web Components(Shadow DOM),每个面板一个自定义元素
tools/
├── geometry-check.ts   13 项几何不变量测试(tsx 直跑)
├── cdp-check.mjs       浏览器运行时/控制台诊断
└── cdp-interact.mjs    11 项交互链路测试(模拟真实操作)
```

### 关键工程决策

- **几何与渲染解耦**:核心模块只产出 `{positions, indices, normals, uvs}`,
  Babylon 仅负责上传;所有数学不变量都能在 Node 下断言。
- **rAF 合并重建**:拖动滑块每帧最多重建一次几何,避免高频抖动。
- **Mesh 实例复用**:参数变化只替换顶点数据,不销毁重建同名 Mesh
  (避免 `getMeshByName` 命中已释放旧网格的隐患,阴影投射体也无需重挂)。
- **平行移动标架**:平面螺线上副法向始终竖直,截面不会翻滚。
- **几何联动钳制**:内/外半径相互约束,始终保留 4mm 最小带宽。

## 浏览器验证

仓库内置 CDP 测试脚本(无需 puppeteer,Node 26 自带 WebSocket):

```bash
# 1. 启动带远程调试端口的无头浏览器
msedge --headless=new --remote-debugging-port=9222 \
  --enable-unsafe-swiftshader --use-angle=swiftshader about:blank
# 2. 跑交互链路(滑块→Store→几何→Babylon 材质/网格、色卡、样张、刷新恢复)
node tools/cdp-interact.mjs
```
