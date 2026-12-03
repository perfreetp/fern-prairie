/* =====================================================================
 * 投喂车后台通道避让演示
 * PixiJS v8 + pixi-viewport v7（经典 UMD 全局构建，本地 vendor 目录）
 *
 * 模型约定（真实计算，非动画脚本）：
 *  - 世界坐标单位 u；10 u = 1 m（SCALE_M = 0.1）
 *  - 投喂车 = 有朝向的矩形碰撞体（半长 hl / 半宽 hw）
 *  - 动物   = 圆形碰撞体（bodyR），另有行为半径 behaviorR（虚线圆）
 *  - 每帧做 矩形↔圆 最近点距离判定，输出表面净距 gap
 *  - 速度由加速度/制动限幅积分；里程按 speed*dt 累加
 *  - 避让路径由几何 waypoint 规划，实际走线/里程/到达时刻全部来自仿真积分
 * ===================================================================== */
(function () {
  'use strict';

  const PIXI = window.PIXI;
  const VPNS = window.pixi_viewport;
  const ViewportCtor = VPNS && VPNS.Viewport;
  const fatalEl = document.getElementById('fatal');
  if (!PIXI || !ViewportCtor) {
    fatalEl.style.display = 'grid';
    fatalEl.textContent = '依赖库加载失败：请确认 vendor/pixi.min.js 与 vendor/pixi-viewport.umd.js 存在，且通过本地服务器或直接打开 index.html 运行。';
    return;
  }

  /* ---------------- 常量 / 布局 ---------------- */
  const WORLD_W = 1760, WORLD_H = 1080;
  const SCALE_M = 0.1;                 // 1 世界单位 = 0.1 m
  const FONT = '"Segoe UI","Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';

  const ROUTE_Y = 540;                 // 后台通道中心线
  const COR = { x0: 120, x1: 1700, northY: 440, southY: 640 }; // 两侧围栏线
  const START = { x: 172, y: ROUTE_Y };
  const GATE_X = 300;                  // 后台通道口（门架/警戒条纹）

  const TRUCK = { L: 68, W: 40, hl: 34, hw: 20 };   // 6.8m × 4.0m 简化矩形
  const BAND_MIN_Y = COR.northY + TRUCK.hw + 4;     // 464 车辆中心可行带
  const BAND_MAX_Y = COR.southY - TRUCK.hw - 4;     // 616

  const CRUISE = 46;          // u/s  ≈ 16.6 km/h
  const ACCEL = 26;           // u/s²
  const BRAKE = 78;           // u/s²
  const TURN_RATE = 3.2;      // rad/s
  const ARRIVE_R = 21;        // 到点判定半径 u
  const DWELL_T = 2.6;        // 投喂停留 s
  const PLAN_CUSHION = 56;    // 触发绕行的 body 表面裕度
  const PLAN_MARGIN = 24;     // 规划绕行希望保持的表面净距
  const WP_ACCEPT = 26;       // 航点到达半径
  const MIN_CAM = 0.42, MAX_CAM = 3.0;

  // 5 个投喂点位（严格顺序）；side=-1 展区在通道北侧，+1 在南侧
  const POINTS = [
    { n: 1, name: '鹿苑投喂点',   ex: '鹿苑',     x: 530,  y: ROUTE_Y, side: -1, pen: { x: 372, y: 104, w: 316, h: 292 } },
    { n: 2, name: '犀牛馆投喂点', ex: '犀牛馆',   x: 852,  y: ROUTE_Y, side: -1, pen: { x: 708, y: 104, w: 288, h: 292 } },
    { n: 3, name: '熊山投喂点',   ex: '熊山',     x: 1092, y: ROUTE_Y, side: -1, pen: { x: 1002, y: 84,  w: 288, h: 312 } },
    { n: 4, name: '猴馆投喂点',   ex: '猴馆',     x: 1232, y: ROUTE_Y, side:  1, pen: { x: 1002, y: 688, w: 288, h: 286 } },
    { n: 5, name: '禽鸟湖投喂点', ex: '禽鸟湖',   x: 1520, y: ROUTE_Y, side:  1, pen: { x: 1332, y: 684, w: 372, h: 330 } }
  ];
  const HERB_PEN = { x: 300, y: 720, w: 320, h: 300 }; // 南侧草食区

  // 动物定义：bodyR 为碰撞圆半径；behaviorR 为行为半径（减速触发 + 虚线圆）
  // walkR 为随机游走相对窝点的半径；bounds 为展区围栏内边界（可选）
  const ANIMAL_DEFS = [
    { id: 'dazhuang', name: '大壮·犀牛（预置挡路）', species: 'rhino',   x: 332,  y: ROUTE_Y, homeX: 332,  homeY: ROUTE_Y, bodyR: 27, behaviorR: 150, walkR: 8,  speed: 4,  blocker: true },
    { id: 'deer1',  name: '梅花鹿', species: 'deer',    x: 530,  y: 372,  homeX: 530,  homeY: 372,  bodyR: 15, behaviorR: 172, walkR: 34, speed: 16, bounds: { x0: 392, y0: 124, x1: 668, y1: 388 } },
    { id: 'deer2',  name: '梅花鹿', species: 'deer',    x: 640,  y: 215,  homeX: 640,  homeY: 215,  bodyR: 14, behaviorR: 96,  walkR: 42, speed: 20, bounds: { x0: 392, y0: 124, x1: 668, y1: 388 } },
    { id: 'rhino2', name: '白犀牛', species: 'rhino',   x: 852,  y: 372,  homeX: 852,  homeY: 372,  bodyR: 26, behaviorR: 175, walkR: 30, speed: 10, bounds: { x0: 728, y0: 124, x1: 976, y1: 388 } },
    { id: 'bear1',  name: '棕熊',   species: 'bear',    x: 1092, y: 352,  homeX: 1092, homeY: 352,  bodyR: 24, behaviorR: 196, walkR: 30, speed: 12, bounds: { x0: 1022, y0: 104, x1: 1270, y1: 372 } },
    { id: 'bear2',  name: '棕熊幼崽', species: 'bear',  x: 1212, y: 205,  homeX: 1212, homeY: 205,  bodyR: 17, behaviorR: 110, walkR: 38, speed: 16, bounds: { x0: 1022, y0: 104, x1: 1270, y1: 372 } },
    { id: 'monkey1', name: '猕猴',  species: 'monkey',  x: 1232, y: 706,  homeX: 1232, homeY: 706,  bodyR: 12, behaviorR: 165, walkR: 24, speed: 22, bounds: { x0: 1022, y0: 708, x1: 1270, y1: 954 } },
    { id: 'monkey2', name: '猕猴',  species: 'monkey',  x: 1108, y: 835,  homeX: 1108, homeY: 835,  bodyR: 11, behaviorR: 96,  walkR: 38, speed: 24, bounds: { x0: 1022, y0: 708, x1: 1270, y1: 954 } },
    { id: 'crane',  name: '丹顶鹤', species: 'crane',   x: 1520, y: 708,  homeX: 1520, homeY: 708,  bodyR: 14, behaviorR: 178, walkR: 28, speed: 12, bounds: { x0: 1352, y0: 704, x1: 1684, y1: 996 } },
    { id: 'duck',   name: '水鸟',   species: 'bird',    x: 1420, y: 885,  homeX: 1420, homeY: 885,  bodyR: 10, behaviorR: 100, walkR: 46, speed: 18, bounds: { x0: 1352, y0: 704, x1: 1684, y1: 996 } },
    { id: 'zebra',  name: '斑马',   species: 'zebra',   x: 430,  y: 835,  homeX: 430,  homeY: 835,  bodyR: 16, behaviorR: 120, walkR: 52, speed: 18, bounds: { x0: 320, y0: 740, x1: 600, y1: 1000 } },
    { id: 'antelope', name: '羚羊', species: 'antelope', x: 545, y: 785,  homeX: 545,  homeY: 785,  bodyR: 14, behaviorR: 110, walkR: 48, speed: 22, bounds: { x0: 320, y0: 740, x1: 600, y1: 1000 } }
  ];

  /* ---------------- 工具 ---------------- */
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
  function angleDiff(a, b) { let d = a - b; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; }
  function approach(v, target, maxDelta) { return v < target ? Math.min(v + maxDelta, target) : Math.max(v - maxDelta, target); }
  function fmtTime(t) { const m = Math.floor(t / 60); const s = t - m * 60; return String(m).padStart(2, '0') + ':' + (s < 10 ? '0' : '') + s.toFixed(1); }
  function mulberry32(seed) { return function () { let t = seed += 0x6D2B79F5; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  // 矩形（中心 tx,ty，朝向 h，半长 hl，半宽 hw）与圆（cx,cy,r）的实时判定
  // 返回表面净距 gap（>0 分离，<0 穿透）、矩形上最近点 Q、以及 矩形->圆 的单位法向 n
  function rectCircleInfo(tx, ty, h, hl, hw, cx, cy, r) {
    const dx = cx - tx, dy = cy - ty;
    const ch = Math.cos(h), sh = Math.sin(h);
    const lx = dx * ch + dy * sh;          // 圆中心在矩形局部「前向」轴坐标
    const ly = -dx * sh + dy * ch;         // 局部「左向」轴坐标（h=0 时指向屏幕下方）
    const qlx = clamp(lx, -hl, hl);
    const qly = clamp(ly, -hw, hw);
    const dlx = lx - qlx, dly = ly - qly;
    const dl = Math.hypot(dlx, dly);
    const qx = tx + qlx * ch - qly * sh;   // 最近点世界坐标
    const qy = ty + qlx * sh + qly * ch;
    let gap, nx, ny;
    if (dl > 1e-6) {
      gap = dl - r;
      const ulx = dlx / dl, uly = dly / dl;
      nx = ulx * ch - uly * sh;
      ny = ulx * sh + uly * ch;
    } else {
      gap = -r;                          // 圆心落在矩形内
      const d = Math.hypot(dx, dy) || 1;
      nx = dx / d; ny = dy / d;
    }
    return { gap, nx, ny, qx, qy, dist: dl };
  }

  /* ---------------- DOM ---------------- */
  const stageEl = document.getElementById('stage');
  const logEl = document.getElementById('log');
  const routeListEl = document.getElementById('routeList');
  const el = {
    speedVal: document.getElementById('speedVal'), speedBar: document.getElementById('speedBar'),
    gapVal: document.getElementById('gapVal'), gapSub: document.getElementById('gapSub'),
    pointVal: document.getElementById('pointVal'), targetSub: document.getElementById('targetSub'),
    clockVal: document.getElementById('clockVal'), odoVal: document.getElementById('odoVal'), extraVal: document.getElementById('extraVal'),
    statusPill: document.getElementById('statusPill'), statusText: document.getElementById('statusText'),
    btnPlay: document.getElementById('btnPlay'), btnReset: document.getElementById('btnReset'),
    mulGroup: document.getElementById('mulGroup'),
    chkDebug: document.getElementById('chkDebug'), chkTrail: document.getElementById('chkTrail'),
    zoomIn: document.getElementById('zoomIn'), zoomOut: document.getElementById('zoomOut'),
    zoomFit: document.getElementById('zoomFit'), zoomGate: document.getElementById('zoomGate')
  };

  // 点位列表
  POINTS.forEach((p, i) => {
    const li = document.createElement('li');
    li.id = 'rp-' + i;
    li.innerHTML = '<span class="rn">' + p.n + '</span>' +
      '<div class="rm"><b>' + p.name + '</b><small class="rt">待到达</small></div>' +
      '<span class="rt-meta"></span>';
    routeListEl.appendChild(li);
  });

  /* ---------------- 仿真状态 ---------------- */
  let rand = mulberry32(20261204);
  const rr = (a, b) => a + rand() * (b - a);

  const sim = {
    time: 0, timeScale: 1, odo: 0, detourExtra: 0, collisions: 0,
    trail: [], particles: [], pulses: [], logs: [],
    mission: { next: 0, phase: 'run', dwell: 0, arrivals: [], legOdo0: 0 },
    truck: { x: START.x, y: START.y, heading: 0, speed: 0 },
    animals: [], plan: null, planFailUntil: 0,
    minGapEver: Infinity,
    lastCollisionLog: -9
  };
  const ctrl = { autoplay: true, dragging: false, dragX: START.x, dragY: START.y };
  const viewOpts = { showDebug: true, showTrail: true };
  let lastGapInfo = null;
  // 动态绘制层 Graphics（boot 中创建，帧渲染函数在外层作用域使用）
  let gTrail = null, gPlan = null, gRadius = null, gGap = null, gFx = null;

  ANIMAL_DEFS.forEach((d) => {
    sim.animals.push(Object.assign({}, d, {
      heading: rand() * Math.PI * 2, wanderT: 0.4 + rand() * 1.6,
      zoneLogged: false, view: null, label: null, warn: null
    }));
  });
  const animalById = (id) => sim.animals.find((a) => a.id === id);

  /* ---------------- Pixi 初始化 ---------------- */
  const app = new PIXI.Application();
  let viewport, L = {};
  const chipRegistry = [];

  function makeChip(text, opts) {
    opts = opts || {};
    const c = new PIXI.Container();
    const txt = new PIXI.Text({
      text: text,
      style: { fontFamily: FONT, fontSize: opts.fontSize || 16, fontWeight: opts.weight || '700', fill: opts.fg != null ? opts.fg : 0x2b2618 }
    });
    txt.anchor.set(0.5);
    const bg = new PIXI.Graphics();
    const chip = { c, bg, txt, opts, w: 10, h: 10 };
    chip.redraw = function () {
      bg.clear();
      const w = txt.width + (opts.padX || 10) * 2;
      const h = txt.height + (opts.padY || 4) * 2;
      chip.w = w; chip.h = h;
      const r = opts.radius != null ? opts.radius : 8;
      bg.roundRect(-w / 2, -h / 2, w, h, r).fill({ color: opts.bg != null ? opts.bg : 0xffffff, alpha: opts.bgAlpha != null ? opts.bgAlpha : 0.85 });
      if (opts.border != null) bg.roundRect(-w / 2, -h / 2, w, h, r).stroke({ width: 1.5, color: opts.border, alpha: opts.borderAlpha != null ? opts.borderAlpha : 0.9 });
    };
    chip.setLabel = function (s) { if (txt.text !== s) { txt.text = s; chip.redraw(); } };
    chip.redraw();
    c.addChild(bg, txt);
    chipRegistry.push(chip);
    return chip;
  }

  // 虚线（每段独立 stroke，兼容 v8 Graphics）
  function dashedSeg(g, x1, y1, x2, y2, width, color, alpha) {
    g.moveTo(x1, y1).lineTo(x2, y2).stroke({ width: width, color: color, alpha: alpha == null ? 1 : alpha, cap: 'round' });
  }
  function dashedLine(g, x1, y1, x2, y2, dash, gap, width, color, alpha) {
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) return;
    const ux = dx / len, uy = dy / len;
    let d = 0;
    while (d < len) {
      const e = Math.min(d + dash, len);
      dashedSeg(g, x1 + ux * d, y1 + uy * d, x1 + ux * e, y1 + uy * e, width, color, alpha);
      d += dash + gap;
    }
  }
  function dashedCircle(g, cx, cy, r, dash, gap, width, color, alpha) {
    const circ = 2 * Math.PI * r;
    let d = 0;
    while (d < circ) {
      const e = Math.min(d + dash, circ);
      const a0 = d / r, a1 = e / r;
      g.arc(cx, cy, r, a0, a1).stroke({ width: width, color: color, alpha: alpha == null ? 1 : alpha, cap: 'butt' });
      d += dash + gap;
    }
  }
  function polyline(g, pts, width, color, alpha, close) {
    if (pts.length < 2) return;
    g.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]);
    if (close) g.closePath();
    g.stroke({ width: width, color: color, alpha: alpha == null ? 1 : alpha, cap: 'round', join: 'round' });
  }

  async function boot() {
    await app.init({
      resizeTo: stageEl,
      background: 0x101722,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: 'webgl'
    });
    stageEl.appendChild(app.canvas);

    viewport = new ViewportCtor({
      screenWidth: stageEl.clientWidth || 1200,
      screenHeight: stageEl.clientHeight || 800,
      worldWidth: WORLD_W,
      worldHeight: WORLD_H,
      events: app.renderer.events
    });
    app.stage.addChild(viewport);
    viewport.drag({ threshold: 6 });
    viewport.wheel({ percent: 0.14 });
    viewport.pinch();

    // 图层（按渲染顺序）
    ['map', 'route', 'radius', 'fence', 'labels', 'station', 'trail', 'plan', 'gap', 'fx', 'animal', 'truck'].forEach((name) => {
      L[name] = new PIXI.Container();
      viewport.addChild(L[name]);
    });
    const gMap = new PIXI.Graphics(); L.map.addChild(gMap);
    const gRoute = new PIXI.Graphics(); L.route.addChild(gRoute);
    gRadius = new PIXI.Graphics(); L.radius.addChild(gRadius);
    const gFence = new PIXI.Graphics(); L.fence.addChild(gFence);
    gTrail = new PIXI.Graphics(); L.trail.addChild(gTrail);
    gPlan = new PIXI.Graphics(); L.plan.addChild(gPlan);
    gGap = new PIXI.Graphics(); L.gap.addChild(gGap);
    gFx = new PIXI.Graphics(); L.fx.addChild(gFx);

    buildMap(gMap, gRoute, gFence);
    buildStationMarkers();
    buildAnimals();
    const truck = buildTruck();

    setupCamera();
    setupInput(truck);
    wireUI();
    resetAll(true);

    // 自适应
    const ro = new ResizeObserver(() => {
      viewport.resize(stageEl.clientWidth || 1200, stageEl.clientHeight || 800);
      constrainCam();
    });
    ro.observe(stageEl);

    app.ticker.add((ticker) => frame(ticker.deltaMS));

    window.__DEMO__ = {
      ready: true,
      snapshot,
      truckClient,
      canvasRect: () => { const r = app.canvas.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; },
      reset: () => resetAll(false),
      focusGate, fitView: () => startCam(fitTransform(), 0.7),
      zoomBy
    };
  }

  /* ---------------- 场景：地面 / 地形高差 ---------------- */
  function buildMap(gMap, gRoute, gFence) {
    // 基底地面
    gMap.rect(-40, -40, WORLD_W + 80, WORLD_H + 80).fill({ color: 0xe9e2cd });
    // 淡网格（尺度感）
    for (let x = 0; x <= WORLD_W; x += 80) dashedSeg(gMap, x, 0, x, WORLD_H, 1, 0xc9c0a4, 0.30);
    for (let y = 0; y <= WORLD_H; y += 80) dashedSeg(gMap, 0, y, WORLD_W, y, 1, 0xc9c0a4, 0.30);

    // 北侧高台地（波浪南缘）
    const northEdge = [[0, 410], [180, 420], [300, 404], [420, 418], [540, 402], [660, 416], [780, 400], [900, 414], [1020, 398], [1140, 418], [1260, 404], [1380, 424], [1500, 412], [1620, 428], [1760, 420]];
    gMap.poly([0, 0, WORLD_W, 0].concat(northEdge.flat())).fill({ color: 0xd4c28c });
    // 台地等高线
    polyline(gMap, [[0, 352], [160, 344], [320, 356], [480, 340], [640, 352], [800, 338], [960, 350], [1120, 336], [1280, 350], [1440, 342], [1600, 354], [1760, 346]], 2, 0xa08c58, 0.7);
    polyline(gMap, [[0, 262], [180, 254], [360, 268], [540, 250], [720, 264], [900, 248], [1080, 262], [1260, 246], [1440, 260], [1620, 252], [1760, 258]], 2, 0xa08c58, 0.5);
    // 熊山堆高地（同心等高环）
    gMap.ellipse(1145, 225, 128, 86).fill({ color: 0xc2b078, alpha: 0.9 });
    [1.0, 0.72, 0.46].forEach((k) => gMap.ellipse(1145, 225, 128 * k, 86 * k).stroke({ width: 2, color: 0x8f7c48, alpha: 0.8 }));

    // 南侧低洼湿地（波浪北缘）
    const southEdge = [[0, 672], [180, 662], [300, 678], [420, 660], [540, 676], [660, 658], [780, 674], [900, 656], [1020, 672], [1140, 652], [1260, 668], [1380, 650], [1500, 672], [1620, 656], [1760, 668]];
    gMap.poly([0, WORLD_H, WORLD_W, WORLD_H].concat(southEdge.slice().reverse().flat())).fill({ color: 0xc4d6bd });
    polyline(gMap, [[0, 730], [180, 720], [360, 738], [540, 722], [720, 740], [900, 724], [1080, 742], [1260, 726], [1440, 740], [1620, 728], [1760, 736]], 2, 0x8fb3a6, 0.7);
    polyline(gMap, [[0, 830], [200, 820], [400, 838], [600, 822], [800, 840], [1000, 824], [1200, 842], [1400, 826], [1600, 840], [1760, 832]], 2, 0x8fb3a6, 0.5);

    // 展区地面色块
    POINTS.forEach((p) => {
      const b = p.pen;
      gMap.roundRect(b.x, b.y, b.w, b.h, 22).fill({ color: p.id === 5 ? 0xc9dcc0 : 0xcddcae, alpha: 0.92 });
    });
    gMap.roundRect(HERB_PEN.x, HERB_PEN.y, HERB_PEN.w, HERB_PEN.h, 22).fill({ color: 0xbcd09e, alpha: 0.95 });
    // 禽鸟湖水面
    gMap.ellipse(1520, 884, 152, 96).fill({ color: 0x8fc2cb });
    gMap.ellipse(1480, 860, 60, 30).stroke({ width: 2, color: 0xe3f4f6, alpha: 0.6 });
    gMap.ellipse(1560, 905, 70, 34).stroke({ width: 2, color: 0xe3f4f6, alpha: 0.5 });

    // 后台通道铺装（设计标高 ±0.0）
    gMap.roundRect(110, 432, 1600, 216, 10).fill({ color: 0xb6b3a8 });
    gMap.roundRect(110, 432, 1600, 216, 10).stroke({ width: 2, color: 0x9a978c, alpha: 0.8 });
    // 车道中央白色虚线（路面标线）
    dashedLine(gRoute, 150, ROUTE_Y, 1680, ROUTE_Y, 26, 20, 3, 0xf7f3e3, 0.85);
    // 计划路线（琥珀色虚线，经过全部点位）
    dashedLine(gRoute, START.x, ROUTE_Y, POINTS[POINTS.length - 1].x, ROUTE_Y, 22, 15, 4.5, 0xff9f1c, 0.95);
    // 方向箭头
    [250, 690, 960, 1280, 1460].forEach((ax) => drawArrow(gRoute, ax, ROUTE_Y, 0, 13, 0xff9f1c, 0.95));

    // 投喂平台 + 饲料堆
    POINTS.forEach((p) => {
      const py = p.side < 0 ? 396 : 640;
      gFence.roundRect(p.x - 46, py, 92, 44, 8).fill({ color: 0xd9c49a }).stroke({ width: 2, color: 0xa08555 });
      gFence.roundRect(p.x - 15, p.side < 0 ? py + 5 : py + 27, 30, 14, 3).fill({ color: 0x8d6e63 });
      gFence.circle(p.x, p.side < 0 ? py + 30 : py + 14, 9).fill({ color: 0xc9a227 });
    });

    // 饲料车库（西端起点）
    gFence.roundRect(20, 470, 92, 140, 8).fill({ color: 0x8d7c63 }).stroke({ width: 3, color: 0x5f513d });
    for (let ry = 486; ry < 600; ry += 18) dashedSeg(gFence, 26, ry, 106, ry, 2, 0x6f5f4c, 0.7);
    gFence.rect(100, 508, 12, 64).fill({ color: 0x4a3f30 });
    const depotChip = makeChip('饲料车库 · 起点', { fontSize: 15, bg: 0x5f513d, fg: 0xfff4e0, padX: 9, padY: 4 });
    depotChip.c.position.set(66, 540); L.labels.addChild(depotChip.c);

    // 通道围栏（两侧长线 + 立柱）
    fenceLine(gFence, COR.x0, COR.northY, COR.x1, COR.northY);
    fenceLine(gFence, COR.x0, COR.southY, COR.x1, COR.southY);
    // 展区围栏
    POINTS.forEach((p) => { const b = p.pen; rectFence(gFence, b.x, b.y, b.w, b.h); });
    rectFence(gFence, HERB_PEN.x, HERB_PEN.y, HERB_PEN.w, HERB_PEN.h);

    // 通道口门架 + 警戒条纹
    gFence.roundRect(GATE_X - 8, COR.northY - 12, 16, 26, 3).fill({ color: 0xc1121f }).stroke({ width: 2, color: 0x7a0c14 });
    gFence.roundRect(GATE_X - 8, COR.southY - 14, 16, 26, 3).fill({ color: 0xc1121f }).stroke({ width: 2, color: 0x7a0c14 });
    gFence.roundRect(GATE_X + 12, COR.northY + 2, 16, 20, 3).fill({ color: 0xe63946 }).stroke({ width: 2, color: 0x9d1b26 });
    // 横跨通道的红/白警戒条纹（地面）
    for (let i = 0; i < 10; i++) {
      const yy = 450 + i * 18.4;
      gFence.rect(GATE_X - 5, yy, 10, 15).fill({ color: i % 2 ? 0xf1faee : 0xd62828, alpha: 0.92 });
    }
    const gateChip = makeChip('后台通道口', { fontSize: 17, bg: 0xb02a30, fg: 0xffffff, border: 0xffd166, padX: 12, padY: 5 });
    gateChip.c.position.set(GATE_X, 402); L.labels.addChild(gateChip.c);

    // 地形 / 区域文字标注
    const labels = [
      ['北侧台地 · 高差 +1.8 m', 520, 172, { fontSize: 17, bg: 0xe7d7a6, fg: 0x5c4d22 }],
      ['熊山高地 +2.4 m', 1145, 104, { fontSize: 15, bg: 0xe0d0a0, fg: 0x5c4d22 }],
      ['缓坡草甸 +0.4 m', 460, 950, { fontSize: 15, bg: 0xd3e4b6, fg: 0x3c5226 }],
      ['南侧低洼湿地 −0.6 m', 1120, 1000, { fontSize: 16, bg: 0xd2e2cf, fg: 0x2f5246 }],
      ['禽鸟湖水面 −0.8 m', 1520, 884, { fontSize: 14, bg: 0xd7eef2, fg: 0x27606b }],
      ['后台通道 · 设计标高 ±0.0 m', 1255, 418, { fontSize: 13, bg: 0x3a3f47, bgAlpha: 0.62, fg: 0xf3f0e6 }]
    ];
    labels.forEach(([t, x, y, o]) => { const ch = makeChip(t, o); ch.c.position.set(x, y); L.labels.addChild(ch.c); });
    // 展区名
    POINTS.forEach((p) => {
      const ch = makeChip(p.ex + '展区', { fontSize: 15, bg: 0x2f4a33, bgAlpha: 0.78, fg: 0xeaf7e2, padX: 9, padY: 3 });
      ch.c.position.set(p.x, p.side < 0 ? p.pen.y + 20 : p.pen.y + p.pen.h - 18);
      L.labels.addChild(ch.c);
    });
  }

  function drawArrow(g, x, y, ang, size, color, alpha) {
    const c = Math.cos(ang), s = Math.sin(ang);
    const tip = [x + c * size, y + s * size];
    const l = [x - c * size * 0.7 - s * size * 0.55, y - s * size * 0.7 + c * size * 0.55];
    const r = [x - c * size * 0.7 + s * size * 0.55, y - s * size * 0.7 - c * size * 0.55];
    g.poly([tip[0], tip[1], l[0], l[1], r[0], r[1]]).fill({ color, alpha });
  }
  function fenceLine(g, x1, y1, x2, y2) {
    g.moveTo(x1, y1).lineTo(x2, y2).stroke({ width: 5, color: 0x8a6a45, cap: 'round' });
    const len = dist(x1, y1, x2, y2);
    const n = Math.floor(len / 44);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const x = lerp(x1, x2, t), y = lerp(y1, y2, t);
      g.circle(x, y, 4).fill({ color: 0x5d442c });
    }
  }
  function rectFence(g, x, y, w, h) {
    g.roundRect(x, y, w, h, 22).stroke({ width: 4, color: 0x7a5c3e, alpha: 0.95 });
    for (let px = x + 20; px < x + w - 10; px += 46) { g.circle(px, y, 3.6).fill({ color: 0x5d442c }); g.circle(px, y + h, 3.6).fill({ color: 0x5d442c }); }
    for (let py = y + 24; py < y + h - 10; py += 46) { g.circle(x, py, 3.6).fill({ color: 0x5d442c }); g.circle(x + w, py, 3.6).fill({ color: 0x5d442c }); }
  }

  /* ---------------- 投喂点位标记 ---------------- */
  const stationViews = [];
  function buildStationMarkers() {
    POINTS.forEach((p, i) => {
      const c = new PIXI.Container();
      c.position.set(p.x, p.y);
      const badge = new PIXI.Graphics();
      const num = new PIXI.Text({ text: String(p.n), style: { fontFamily: FONT, fontSize: 21, fontWeight: '800', fill: 0xffffff } });
      num.anchor.set(0.5);
      c.addChild(badge, num);
      L.station.addChild(c);
      // 名称标签（交替放在道路另一侧）
      const chip = makeChip(p.name, { fontSize: 15, bg: 0x101722, bgAlpha: 0.72, fg: 0xffe9c7, border: 0xff9f1c, borderAlpha: 0.55, padX: 9, padY: 3 });
      chip.c.position.set(p.x, ROUTE_Y + (p.side < 0 ? 64 : -64));
      L.station.addChild(chip.c);
      const sv = { c, badge, num, chip, state: 'wait' };
      stationViews.push(sv);
      paintStation(i, 'wait');
    });
  }
  function paintStation(i, mode) {
    const sv = stationViews[i];
    sv.state = mode;
    sv.badge.clear();
    const col = mode === 'done' ? 0x2e9e5b : mode === 'active' ? 0xff9f1c : 0x1d6f5c;
    sv.badge.circle(0, 0, 20).fill({ color: col });
    sv.badge.circle(0, 0, 20).stroke({ width: 3, color: 0xffffff, alpha: 0.95 });
    sv.num.text = mode === 'done' ? '✓' : String(POINTS[i].n);
    sv.num.style = { fontFamily: FONT, fontSize: mode === 'done' ? 22 : 21, fontWeight: '800', fill: mode === 'active' ? 0x241503 : 0xffffff };
  }

  /* ---------------- 动物视图 ---------------- */
  function buildAnimals() {
    sim.animals.forEach((a) => {
      const view = new PIXI.Container();
      view.position.set(a.x, a.y);
      const g = new PIXI.Graphics();
      // 阴影
      g.ellipse(2, a.bodyR * 0.25, a.bodyR * 1.12, a.bodyR * 0.52).fill({ color: 0x000000, alpha: 0.16 });
      drawAnimalArt(g, a);
      // 碰撞圆（简化模型的真实判定轮廓）
      g.circle(0, 0, a.bodyR).stroke({ width: 1.6, color: 0xff5a5f, alpha: 0.7 });
      view.addChild(g);
      L.animal.addChild(view);
      a.view = view;

      const label = makeChip(a.name, { fontSize: a.blocker ? 14 : 12.5, bg: a.blocker ? 0x7a1f26 : 0x101722, bgAlpha: a.blocker ? 0.85 : 0.6, fg: 0xffffff, padX: 7, padY: 2.5, radius: 7 });
      L.animal.addChild(label.c);
      a.label = label;

      if (a.blocker) {
        const warn = new PIXI.Container();
        const wg = new PIXI.Graphics();
        wg.poly([0, -13, 13, 11, -13, 11]).fill({ color: 0xff3b30 });
        wg.poly([0, -13, 13, 11, -13, 11]).stroke({ width: 2, color: 0xffffff, alpha: 0.9 });
        const wt = new PIXI.Text({ text: '!', style: { fontFamily: FONT, fontSize: 17, fontWeight: '900', fill: 0xffffff } });
        wt.anchor.set(0.5); wt.position.set(0, 3);
        warn.addChild(wg, wt);
        warn.position.set(a.x, a.y - a.bodyR - 54);
        warn.visible = false;
        L.animal.addChild(warn);
        a.warn = warn;
      }
    });
  }

  function drawAnimalArt(g, a) {
    const r = a.bodyR;
    switch (a.species) {
      case 'rhino': {
        g.ellipse(0, 0, r * 1.02, r * 0.78).fill({ color: 0x8d8378 });
        g.ellipse(r * 0.78, -r * 0.08, r * 0.52, r * 0.46).fill({ color: 0x9a9085 });
        g.poly([r * 1.12, -r * 0.18, r * 1.42, -r * 0.42, r * 1.18, -r * 0.02]).fill({ color: 0xe8e2d0 }); // 角
        g.circle(r * 0.95, -r * 0.34, r * 0.12).fill({ color: 0x5d564d }); // 耳
        g.rect(-r * 0.55, r * 0.5, 7, 12).fill({ color: 0x6f665c });
        g.rect(r * 0.25, r * 0.52, 7, 12).fill({ color: 0x6f665c });
        g.circle(r * 0.92, -r * 0.12, 2.2).fill({ color: 0x1c1c1c }); // 眼
        break;
      }
      case 'deer': {
        g.ellipse(0, 0, r * 1.05, r * 0.68).fill({ color: 0xc98a4b });
        g.circle(-r * 0.3, -r * 0.2, 2.2).fill({ color: 0xf2e2c4 });
        g.circle(r * 0.05, r * 0.18, 2).fill({ color: 0xf2e2c4 });
        g.circle(r * 0.35, -r * 0.15, 1.8).fill({ color: 0xf2e2c4 });
        g.rect(r * 0.7, -r * 0.5, 6, r * 0.7).fill({ color: 0xb5763c }); // 颈
        g.circle(r * 0.98, -r * 0.62, r * 0.4).fill({ color: 0xc98a4b }); // 头
        g.circle(r * 1.1, -r * 0.68, 1.8).fill({ color: 0x1c1c1c });
        dashedSeg(g, r * 0.9, -r * 0.95, r * 0.75, -r * 1.45, 2.4, 0x6b4a2b, 1); // 角
        dashedSeg(g, r * 1.05, -r * 0.95, r * 1.2, -r * 1.45, 2.4, 0x6b4a2b, 1);
        g.rect(-r * 0.5, r * 0.45, 4, 12).fill({ color: 0x8a5a30 });
        g.rect(r * 0.2, r * 0.45, 4, 12).fill({ color: 0x8a5a30 });
        break;
      }
      case 'bear': {
        g.ellipse(0, 0, r * 1.02, r * 0.88).fill({ color: 0x7a5230 });
        g.circle(r * 0.72, -r * 0.5, r * 0.46).fill({ color: 0x83593a });
        g.circle(r * 0.5, -r * 0.86, r * 0.18).fill({ color: 0x7a5230 });
        g.circle(r * 0.92, -r * 0.82, r * 0.18).fill({ color: 0x7a5230 });
        g.circle(r * 0.86, -r * 0.46, r * 0.16).fill({ color: 0xc9a98a }); // 吻部
        g.circle(r * 0.82, -r * 0.6, 2.2).fill({ color: 0x1c1c1c });
        g.circle(r * 0.98, -r * 0.44, 2.4).fill({ color: 0x2b1d12 });
        g.rect(-r * 0.55, r * 0.6, 8, 11).fill({ color: 0x5f3f24 });
        g.rect(r * 0.25, r * 0.62, 8, 11).fill({ color: 0x5f3f24 });
        break;
      }
      case 'monkey': {
        g.circle(0, 0, r * 0.95).fill({ color: 0x9c6b3f });
        g.circle(r * 0.62, -r * 0.55, r * 0.55).fill({ color: 0x9c6b3f });
        g.circle(r * 0.72, -r * 0.5, r * 0.34).fill({ color: 0xe3c39b }); // 脸
        g.circle(r * 0.66, -r * 0.6, 1.8).fill({ color: 0x1c1c1c });
        g.circle(r * 0.82, -r * 0.58, 1.8).fill({ color: 0x1c1c1c });
        g.circle(r * 0.42, -r * 0.95, r * 0.2).fill({ color: 0x8a5c33 });
        g.circle(r * 0.85, -r * 0.92, r * 0.2).fill({ color: 0x8a5c33 });
        g.moveTo(-r * 0.8, r * 0.2).quadraticCurveTo(-r * 1.7, r * 0.2, -r * 1.5, -r * 0.7).stroke({ width: 3, color: 0x7a4f2c, cap: 'round' });
        break;
      }
      case 'crane': {
        g.ellipse(0, 0, r * 1.05, r * 0.62).fill({ color: 0xf2f2ee });
        dashedSeg(g, r * 0.7, -r * 0.2, r * 1.05, -r * 1.15, 4, 0xf2f2ee, 1); // 颈
        g.circle(r * 1.12, -r * 1.2, r * 0.26).fill({ color: 0xf2f2ee });
        g.circle(r * 1.12, -r * 1.38, r * 0.1).fill({ color: 0xd62828 }); // 红顶
        g.poly([r * 1.34, -r * 1.22, r * 1.7, -r * 1.14, r * 1.34, -r * 1.08]).fill({ color: 0xe8a33d }); // 喙
        dashedSeg(g, -r * 0.2, r * 0.5, -r * 0.25, r * 1.5, 2.4, 0x3a3a3a, 1);
        dashedSeg(g, r * 0.25, r * 0.5, r * 0.3, r * 1.5, 2.4, 0x3a3a3a, 1);
        g.circle(r * 1.16, -r * 1.22, 1.8).fill({ color: 0x1c1c1c });
        break;
      }
      case 'bird': {
        g.ellipse(0, 0, r * 1.05, r * 0.75).fill({ color: 0x6b8f71 });
        g.circle(r * 0.8, -r * 0.5, r * 0.42).fill({ color: 0x7ba382 });
        g.poly([r * 1.15, -r * 0.52, r * 1.5, -r * 0.44, r * 1.15, -r * 0.38]).fill({ color: 0xe8a33d });
        g.circle(r * 0.9, -r * 0.56, 1.7).fill({ color: 0x1c1c1c });
        break;
      }
      case 'zebra': {
        g.ellipse(0, 0, r * 1.05, r * 0.7).fill({ color: 0xe8e6df });
        for (let i = -2; i <= 2; i++) dashedSeg(g, i * r * 0.32, -r * 0.6, i * r * 0.32 + 3, r * 0.6, 3, 0x33333a, 0.9);
        g.rect(r * 0.72, -r * 0.55, 6, r * 0.7).fill({ color: 0xe8e6df });
        g.circle(r * 1.0, -r * 0.6, r * 0.4).fill({ color: 0xe8e6df });
        g.circle(r * 1.12, -r * 0.66, 1.8).fill({ color: 0x1c1c1c });
        g.rect(-r * 0.5, r * 0.45, 4, 12).fill({ color: 0x33333a });
        g.rect(r * 0.2, r * 0.45, 4, 12).fill({ color: 0x33333a });
        break;
      }
      case 'antelope': {
        g.ellipse(0, 0, r * 1.05, r * 0.66).fill({ color: 0xb08968 });
        g.rect(r * 0.7, -r * 0.5, 6, r * 0.66).fill({ color: 0x9c7454 });
        g.circle(r * 0.98, -r * 0.6, r * 0.38).fill({ color: 0xb08968 });
        dashedSeg(g, r * 0.9, -r * 0.9, r * 0.7, -r * 1.5, 2.2, 0x4a3524, 1);
        dashedSeg(g, r * 1.06, -r * 0.9, r * 1.24, -r * 1.5, 2.2, 0x4a3524, 1);
        g.circle(r * 1.08, -r * 0.64, 1.8).fill({ color: 0x1c1c1c });
        g.rect(-r * 0.5, r * 0.42, 4, 12).fill({ color: 0x7d5c40 });
        g.rect(r * 0.2, r * 0.42, 4, 12).fill({ color: 0x7d5c40 });
        break;
      }
    }
  }

  /* ---------------- 投喂车视图 ---------------- */
  function buildTruck() {
    const view = new PIXI.Container();
    const g = new PIXI.Graphics();
    // 阴影
    g.ellipse(0, 6, 38, 19).fill({ color: 0x000000, alpha: 0.20 });
    // 车轮（最外沿 y≈±20，与碰撞半宽一致）
    [[-18, -15], [-18, 15], [16, -15], [16, 15]].forEach(([wx, wy]) => {
      g.roundRect(wx - 6, wy - 5.5, 12, 11, 3).fill({ color: 0x22252a });
      g.circle(wx, wy, 2.4).fill({ color: 0x9aa0a6 });
    });
    // 后部料箱
    g.roundRect(-31, -12, 31, 24, 5).fill({ color: 0xc26a1e });
    g.roundRect(-31, -12, 31, 24, 5).stroke({ width: 2, color: 0x8a4a12 });
    for (let rx = -25; rx <= -8; rx += 6) dashedSeg(g, rx, -10, rx, 10, 2, 0x9a4f12, 0.9);
    // 前部驾驶室
    g.roundRect(-1, -12, 30, 24, 6).fill({ color: 0xf4a259 });
    g.roundRect(-1, -12, 30, 24, 6).stroke({ width: 2, color: 0xb5651d });
    g.roundRect(15, -9, 11, 18, 3).fill({ color: 0xbfe0ea });           // 挡风玻璃
    g.roundRect(27, -10, 5, 20, 2).fill({ color: 0x6b7280 });          // 前保险杠
    g.circle(31, -8, 2.6).fill({ color: 0xfff3c4 });                     // 大灯
    g.circle(31, 8, 2.6).fill({ color: 0xfff3c4 });
    view.addChild(g);
    // 车顶警示灯
    const beacon = new PIXI.Graphics();
    beacon.circle(10, 0, 4.2).fill({ color: 0xff3b30 });
    view.addChild(beacon);

    // 碰撞矩形轮廓（调试层）
    const dbg = new PIXI.Graphics();
    dbg.roundRect(-TRUCK.hl, -TRUCK.hw, TRUCK.L, TRUCK.W, 5).stroke({ width: 2, color: 0x00e5ff, alpha: 0.95 });
    dbg.rect(-TRUCK.hl - 3, -2, 5, 4).fill({ color: 0x00e5ff });
    dbg.rect(TRUCK.hl - 2, -2, 5, 4).fill({ color: 0x00e5ff });
    view.addChild(dbg);

    // 顶部跟随标签（不随朝向旋转）
    const tag = makeChip('投喂车', { fontSize: 13, bg: 0xf08a24, fg: 0x241503, border: 0x00e5ff, padX: 8, padY: 2.5, radius: 7 });
    L.truck.addChild(tag.c);

    view.eventMode = 'static';
    view.cursor = 'pointer';
    view.hitArea = new PIXI.Rectangle(-50, -34, 100, 68);
    L.truck.addChild(view);
    return { view, dbg, beacon, tag };
  }
  let truckParts = null;

  /* ---------------- 相机 ---------------- */
  let camTween = null;
  function fitTransform() {
    const w = stageEl.clientWidth || 1200, h = stageEl.clientHeight || 800;
    const s = Math.min(w / WORLD_W, h / WORLD_H) * 0.985;
    return { s, x: (w - WORLD_W * s) / 2, y: (h - WORLD_H * s) / 2 };
  }
  function constrainCam() {
    if (!viewport) return;
    const w = stageEl.clientWidth || 1200, h = stageEl.clientHeight || 800;
    const s = clamp(viewport.scale.x, MIN_CAM, MAX_CAM);
    if (Math.abs(viewport.scale.x - s) > 1e-6 || Math.abs(viewport.scale.y - s) > 1e-6) viewport.scale.set(s);
    const ww = WORLD_W * s, hh = WORLD_H * s;
    let x = viewport.position.x, y = viewport.position.y;
    if (ww <= w) x = (w - ww) / 2; else x = clamp(x, w - ww, 0);
    if (hh <= h) y = (h - hh) / 2; else y = clamp(y, h - hh, 0);
    viewport.position.set(x, y);
  }
  function startCam(to, dur) { camTween = { t: 0, dur: dur || 0.85, fs: viewport.scale.x, fx: viewport.x, fy: viewport.y, ts: to.s, tx: to.x, ty: to.y }; }
  function updateCam(dt) {
    if (camTween) {
      camTween.t += dt;
      const k = clamp(camTween.t / camTween.dur, 0, 1);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      viewport.scale.set(lerp(camTween.fs, camTween.ts, e));
      viewport.position.set(lerp(camTween.fx, camTween.tx, e), lerp(camTween.fy, camTween.ty, e));
      if (k >= 1) camTween = null;
    }
    constrainCam();
  }
  function zoomBy(f) {
    camTween = null;
    const w = stageEl.clientWidth || 1200, h = stageEl.clientHeight || 800;
    const cx = w / 2, cy = h / 2;
    const before = viewport.toWorld(cx, cy);
    const ns = clamp(viewport.scale.x * f, MIN_CAM, MAX_CAM);
    viewport.scale.set(ns);
    viewport.position.set(cx - before.x * ns, cy - before.y * ns);
    constrainCam();
  }
  function focusGate() {
    const w = stageEl.clientWidth || 1200, h = stageEl.clientHeight || 800;
    const s = clamp(Math.min(w / 820, h / 580), 1.05, 2.3);
    const cx = GATE_X + 24, cy = ROUTE_Y;
    startCam({ s, x: w / 2 - cx * s, y: h / 2 - cy * s }, 0.9);
  }
  function setupCamera() {
    const f = fitTransform();
    viewport.scale.set(f.s);
    viewport.position.set(f.x, f.y);
    constrainCam();
    app.canvas.addEventListener('pointerdown', () => { camTween = null; });
  }

  /* ---------------- 输入：拖动投喂车 ---------------- */
  function worldFromClient(clientX, clientY) {
    const r = app.canvas.getBoundingClientRect();
    return viewport.toWorld(clientX - r.left, clientY - r.top);
  }
  function onDragMove(ev) {
    const w = worldFromClient(ev.clientX, ev.clientY);
    ctrl.dragX = clamp(w.x, 140, 1670);
    ctrl.dragY = clamp(w.y, BAND_MIN_Y, BAND_MAX_Y);
  }
  function onDragUp() {
    ctrl.dragging = false;
    truckParts.view.cursor = 'pointer';
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragUp);
    window.removeEventListener('pointercancel', onDragUp);
    updateStatusPill();
  }
  function setupInput(parts) {
    truckParts = parts;
    parts.view.on('pointerdown', (e) => {
      e.stopPropagation();              // 阻止 pixi-viewport 进入平移
      camTween = null;
      ctrl.dragging = true;
      truckParts.view.cursor = 'grabbing';
      const w = worldFromClient(e.nativeEvent.clientX, e.nativeEvent.clientY);
      ctrl.dragX = clamp(w.x, 140, 1670);
      ctrl.dragY = clamp(w.y, BAND_MIN_Y, BAND_MAX_Y);
      window.addEventListener('pointermove', onDragMove);
      window.addEventListener('pointerup', onDragUp);
      window.addEventListener('pointercancel', onDragUp);
      updateStatusPill();
    });
  }

  /* ---------------- UI 接线 ---------------- */
  function log(msg, kind) {
    const line = document.createElement('div');
    line.className = 'line ' + (kind || 'info');
    const t = document.createElement('span');
    t.className = 'lt';
    t.textContent = 'T+' + fmtTime(sim.time);
    line.appendChild(t);
    line.appendChild(document.createTextNode(msg));
    logEl.appendChild(line);
    while (logEl.children.length > 46) logEl.removeChild(logEl.firstChild);
    logEl.scrollTop = logEl.scrollHeight;
    sim.logs.push({ t: sim.time, msg, kind: kind || 'info' });
  }

  function wireUI() {
    el.btnPlay.addEventListener('click', () => {
      if (sim.mission.phase === 'done') { resetAll(false); ctrl.autoplay = true; }
      else ctrl.autoplay = !ctrl.autoplay;
      updateHUD();
    });
    el.btnReset.addEventListener('click', () => resetAll(false));
    el.zoomIn.addEventListener('click', () => zoomBy(1.28));
    el.zoomOut.addEventListener('click', () => zoomBy(1 / 1.28));
    el.zoomFit.addEventListener('click', () => startCam(fitTransform(), 0.7));
    el.zoomGate.addEventListener('click', focusGate);
    el.mulGroup.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-mul]');
      if (!b) return;
      sim.timeScale = Number(b.dataset.mul);
      el.mulGroup.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    });
    el.chkDebug.addEventListener('change', () => { viewOpts.showDebug = el.chkDebug.checked; });
    el.chkTrail.addEventListener('change', () => { viewOpts.showTrail = el.chkTrail.checked; });
    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !/BUTTON|INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) {
        e.preventDefault();
        if (sim.mission.phase === 'done') { resetAll(false); ctrl.autoplay = true; }
        else ctrl.autoplay = !ctrl.autoplay;
        updateHUD();
      }
    });
  }

  function updateStatusPill() {
    const pill = el.statusPill;
    pill.className = 'hud-pill' + (ctrl.dragging ? ' drag' : !ctrl.autoplay ? ' paused' : sim.mission.phase === 'done' ? ' done' : '');
    el.statusText.textContent = ctrl.dragging ? '手动引导中' : sim.mission.phase === 'done' ? '任务完成' : ctrl.autoplay ? '自动播放中' : '已暂停';
  }

  /* ---------------- 重置 ---------------- */
  function resetAll(silent) {
    rand = mulberry32(20261204);
    sim.time = 0; sim.odo = 0; sim.detourExtra = 0; sim.collisions = 0;
    sim.trail.length = 0; sim.particles.length = 0; sim.pulses.length = 0; sim.logs = [];
    sim.mission = { next: 0, phase: 'run', dwell: 0, arrivals: [], legOdo0: 0 };
    sim.truck.x = START.x; sim.truck.y = START.y; sim.truck.heading = 0; sim.truck.speed = 0;
    sim.plan = null; sim.minGapEver = Infinity; sim.lastCollisionLog = -9; sim.planFailUntil = 0;
    ctrl.autoplay = true; ctrl.dragging = false;
    sim.timeScale = 1;
    el.mulGroup.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.mul === '1'));
    sim.animals.forEach((a) => {
      a.heading = rand() * Math.PI * 2;
      a.wanderT = 0.4 + rand() * 1.6;
      a.zoneLogged = false;
      a.cooldownUntil = 0;
      a.x = a.homeX; a.y = a.homeY;
      if (a.view) { a.view.position.set(a.x, a.y); a.view.rotation = a.heading; }
      if (a.label) a.label.c.position.set(a.x, a.y - a.bodyR - 18);
      if (a.warn) a.warn.visible = false;
    });
    stationViews.forEach((_, i) => paintStation(i, i === 0 ? 'active' : 'wait'));
    logEl.innerHTML = '';
    if (!silent) {
      log('演示已重置：路线依次经过 5 个投喂点，车辆从饲料车库出发', 'info');
      log('预置布局：动物「大壮·犀牛」正好挡在后台通道口（300 号门内侧）', 'warn');
      log('自动播放已开始；也可按住投喂车拖动，或用右下角按钮聚焦通道口', 'info');
    }
    updateHUD();
    startCam(fitTransform(), 0.6);
  }

  /* ---------------- 动物随机游走 ---------------- */
  function stepAnimals(dt) {
    for (const a of sim.animals) {
      a.wanderT -= dt;
      if (a.wanderT <= 0) {
        // 预置挡路动物以极小幅度原地徘徊，保证通道口布局稳定、避让剧情可复现
        if (a.blocker) { a.heading += rr(-0.35, 0.35); a.wanderT = 2.6 + rand() * 4.0; }
        else { a.heading += rr(-0.85, 0.85); a.wanderT = 0.7 + rand() * 2.3; }
      }
      const sp = a.speed * (0.55 + 0.45 * Math.sin(sim.time * 0.8 + a.bodyR));
      let nx = a.x + Math.cos(a.heading) * sp * dt;
      let ny = a.y + Math.sin(a.heading) * sp * dt;
      // 行为/游走半径约束：超出窝点 walkR 则转向回窝
      if (dist(nx, ny, a.homeX, a.homeY) > a.walkR) {
        a.heading = Math.atan2(a.homeY - a.y, a.homeX - a.x) + rr(-0.4, 0.4);
        nx = a.x + Math.cos(a.heading) * sp * dt;
        ny = a.y + Math.sin(a.heading) * sp * dt;
      }
      // 展区围栏约束
      if (a.bounds) {
        if (nx < a.bounds.x0 || nx > a.bounds.x1 || ny < a.bounds.y0 || ny > a.bounds.y1) {
          a.heading = Math.atan2(a.homeY - a.y, a.homeX - a.x) + rr(-0.5, 0.5);
        }
        nx = clamp(nx, a.bounds.x0, a.bounds.x1);
        ny = clamp(ny, a.bounds.y0, a.bounds.y1);
      }
      a.x = nx; a.y = ny;
      a.view.position.set(a.x, a.y);
      a.view.rotation = a.heading;
      const bob = Math.sin(sim.time * 6 + a.bodyR) * 1.3;
      a.view.children[0].position.y = bob; // 阴影+主体 Graphics 整体轻微起伏
      a.label.c.position.set(a.x, a.y - a.bodyR - 18 + bob * 0.4);
      if (a.warn) {
        const d = dist(sim.truck.x, sim.truck.y, a.x, a.y);
        a.warn.position.set(a.x, a.y - a.bodyR - 54);
        a.warn.visible = d < a.behaviorR + 30;
        const sc = 1 + 0.12 * Math.sin(sim.time * 7);
        a.warn.scale.set(sc);
      }
    }
  }

  /* ---------------- 避让规划（几何航点） ---------------- */
  function buildPlan(a, goal, keepEpisode) {
    const T = sim.truck;
    // 路线主方向：自动播放沿 +x；手动拖动时取车头->目标方向
    let dx, dy;
    if (!ctrl.dragging && sim.mission.phase === 'run') { dx = 1; dy = 0; }
    else {
      dx = goal.x - T.x; dy = goal.y - T.y;
      const d = Math.hypot(dx, dy);
      if (d < 0.25) { dx = Math.cos(T.heading); dy = Math.sin(T.heading); } // 目标与车重合时沿车头方向
      else { dx /= d; dy /= d; }
    }
    const px = -dy, py = dx;                 // 法向（dir=(1,0) 时为屏幕下方）
    const off = a.bodyR + TRUCK.hw + PLAN_MARGIN;
    const danger = a.bodyR + TRUCK.hl;

    const candidates = [-1, 1].map((s) => {
      const lanePerp = s * off;              // 绕行车道相对主路线的法向偏移
      const laneY = a.y + py * lanePerp;
      const laneX = a.x + px * lanePerp;
      // A：车头前方 ~95u 的变道完成点（全偏移），保证在车前方而非身后
      const A = { x: T.x + dx * 95 + px * lanePerp, y: T.y + dy * 95 + py * lanePerp };
      // B：越过障碍危险区后的并行点
      const B = { x: a.x + dx * (danger + 34) + px * lanePerp, y: a.y + dy * (danger + 34) + py * lanePerp };
      // C：回到主路线（水平路线时回到通道中心线标高）
      const C = {
        x: a.x + dx * (danger + 118),
        y: Math.abs(dx) > 0.9 ? ROUTE_Y : a.y + dy * (danger + 118)
      };
      // 所有航点钳制在车辆可行带 / 场地内
      [A, B, C].forEach((q) => {
        q.y = clamp(q.y, BAND_MIN_Y, BAND_MAX_Y);
        q.x = clamp(q.x, COR.x0 + 10, COR.x1 - 20);
      });
      const pts = [A, B, C];
      let feasible = laneY >= BAND_MIN_Y && laneY <= BAND_MAX_Y && laneX > COR.x0 + 30 && laneX < COR.x1 - 30;
      // 沿 T→A→B→C 折线采样，检查是否越出可行带、是否侵入其它动物圆 + 车体保守包络
      if (feasible) {
        const path = [T, A, B, C];
        for (let seg = 0; seg < path.length - 1 && feasible; seg++) {
          for (let k = 0; k <= 8; k++) {
            const qx = lerp(path[seg].x, path[seg + 1].x, k / 8);
            const qy = lerp(path[seg].y, path[seg + 1].y, k / 8);
            if (qy < BAND_MIN_Y - 1 || qy > BAND_MAX_Y + 1) { feasible = false; break; }
            for (const o of sim.animals) {
              if (o.id === a.id) continue;
              if (dist(qx, qy, o.x, o.y) < o.bodyR + TRUCK.hl + 8) { feasible = false; break; }
            }
          }
        }
      }
      // 评分：离可行带边界/其它障碍越远越好；同分优先北侧（画面上方）
      let score = Math.min(Math.abs(laneY - BAND_MIN_Y), Math.abs(laneY - BAND_MAX_Y));
      for (const o of sim.animals) { if (o.id !== a.id) score -= Math.max(0, 140 - dist(a.x, a.y, o.x, o.y)) * 0.15; }
      if (s === -1) score += 2;
      return { s, pts, feasible, score };
    });
    candidates.sort((c1, c2) => c2.score - c1.score);
    const chosen = candidates.find((c) => c.feasible);
    if (!chosen) {
      if (sim.time > sim.planFailUntil) {
        sim.planFailUntil = sim.time + 2;
        log('「' + a.name + '」挡住通道且两侧空间不足，车辆停车等待', 'warn');
      }
      return false;
    }
    const ep = keepEpisode && sim.plan ? sim.plan.ep : { odo0: sim.odo, s0: T.x - START.x, t0: sim.time };
    sim.plan = {
      animalId: a.id, ox: a.x, oy: a.y, side: chosen.s, dirX: dx,
      pts: chosen.pts, idx: 0, ep
    };
    log('接近「' + a.name + '」行为半径，减速并向' + (chosen.s < 0 ? '北（画面上方）' : '南（画面下方）') + '侧绕行', 'detour');
    return true;
  }

  function finishPlan() {
    const p = sim.plan;
    if (!p) return;
    const ep = p.ep;
    const actual = sim.odo - ep.odo0;                 // 避让段真实行驶里程（积分）
    const base = (sim.truck.x - START.x) - ep.s0;     // 同区间基准路线投影长度
    const extra = Math.max(0, actual - base);
    sim.detourExtra += extra;
    const a = animalById(p.animalId);
    if (a) a.cooldownUntil = sim.time + 12;           // 本遭遇结束后冷却，防止重复规划折返
    log('绕行完成并回到路线：避让段实际 ' + (actual * SCALE_M).toFixed(1) + ' m，基准直线 ' + (base * SCALE_M).toFixed(1) +
      ' m，附加路径 +' + (extra * SCALE_M).toFixed(1) + ' m', 'arrive');
    sim.plan = null;
  }

  function updatePlanner(goal) {
    const T = sim.truck;
    if (sim.plan) {
      // 一次遭遇使用固定航点走完：途中不按动物微移重建（实时净距保护 + 碰撞分离兜底），
      // 避免中途改道/侧别翻转把车拉回障碍方向。
      const p = sim.plan;
      const wp = p.pts[p.idx];
      if (!wp) { finishPlan(); return; }
      const dWp = dist(T.x, T.y, wp.x, wp.y);
      const passedX = Math.abs(p.dirX) > 0.9 && T.x - wp.x > 22;  // 已越过航点纵向位置
      if (dWp < WP_ACCEPT || passedX) {
        p.idx++;
        if (p.idx >= p.pts.length) finishPlan();
      }
      return;
    }
    // 扫描威胁：实时矩形-圆净距 + 位于车头前方 + 不在避让冷却期
    let threat = null, bestGap = Infinity;
    const hx = Math.cos(T.heading), hy = Math.sin(T.heading);
    for (const a of sim.animals) {
      if (sim.time < (a.cooldownUntil || 0)) continue;
      const info = rectCircleInfo(T.x, T.y, T.heading, TRUCK.hl, TRUCK.hw, a.x, a.y, a.bodyR);
      const ahead = (a.x - T.x) * hx + (a.y - T.y) * hy > -24;
      const near = dist(T.x, T.y, a.x, a.y) < 330;
      if (ahead && near && info.gap < a.bodyR + PLAN_CUSHION && info.gap < bestGap) {
        bestGap = info.gap; threat = a;
      }
    }
    if (threat) buildPlan(threat, goal, false);
  }

  /* ---------------- 车辆步进（速度/转向/积分/碰撞响应） ---------------- */
  function nearestAnimalInfo() {
    const T = sim.truck;
    let best = null;
    for (const a of sim.animals) {
      const info = rectCircleInfo(T.x, T.y, T.heading, TRUCK.hl, TRUCK.hw, a.x, a.y, a.bodyR);
      if (!best || info.gap < best.info.gap) best = { a, info };
    }
    return best;
  }

  function arriveAt(p) {
    sim.mission.phase = 'dwell';
    sim.mission.dwell = DWELL_T;
    const rec = { n: p.n, name: p.name, t: sim.time, legM: (sim.odo - sim.mission.legOdo0) * SCALE_M, totalM: sim.odo * SCALE_M };
    sim.mission.arrivals.push(rec);
    sim.mission.legOdo0 = sim.odo;
    spawnFeed(p);
    log('到达 ' + p.n + ' 号点位「' + p.name + '」（T+' + fmtTime(sim.time) + '，本段里程 ' + rec.legM.toFixed(1) + ' m），开始投喂', 'arrive');
    paintStation(p.n - 1, 'done');
    updateHUD();
  }

  function spawnFeed(p) {
    for (let i = 0; i < 18; i++) {
      sim.particles.push({
        x: p.x + rr(-12, 12), y: p.y + rr(-8, 8),
        vx: rr(-34, 34), vy: rr(-78, -22), life: rr(0.7, 1.5), max: 1.5, r: rr(2.4, 5),
        c: rand() < 0.5 ? 0xe9c46a : 0xc9a227
      });
    }
    sim.pulses.push({ x: p.x, y: p.y, t: 0, dur: 1.15, color: 0x3ddc97 });
  }

  function stepTruck(dt) {
    const T = sim.truck;
    const M = sim.mission;

    // 投喂停留
    if (M.phase === 'dwell') {
      M.dwell -= dt;
      T.speed = approach(T.speed, 0, BRAKE * dt);
      T.x += Math.cos(T.heading) * T.speed * dt;
      T.y += Math.sin(T.heading) * T.speed * dt;
      sim.odo += T.speed * dt;
      if (M.dwell <= 0) {
        M.next++;
        if (M.next >= POINTS.length) {
          M.phase = 'done';
          ctrl.autoplay = false;
          log('全部 5 个投喂点已按顺序完成，演示结束。可点「重置演示」或「重新演示」再看一次', 'arrive');
        } else {
          M.phase = 'run';
          paintStation(M.next, 'active');
          log('投喂完成，驶向下一点位：' + POINTS[M.next].name, 'info');
        }
        updateHUD();
      }
      syncTruckView();
      return;
    }

    // 目标选择：手动拖动优先；否则自动路线
    let goal = null;
    if (ctrl.dragging) goal = { x: ctrl.dragX, y: ctrl.dragY };
    else if (ctrl.autoplay && M.phase === 'run') goal = POINTS[M.next];

    if (!goal) {
      T.speed = approach(T.speed, 0, BRAKE * dt);
      integrateTruck(dt);
      syncTruckView();
      return;
    }

    updatePlanner(goal);
    const wp = sim.plan ? sim.plan.pts[sim.plan.idx] : null;
    const target = wp || goal;

    // 转向（带角速度限制）+ 避让法向偏置
    let desired = Math.atan2(target.y - T.y, target.x - T.x);
    const near0 = nearestAnimalInfo();
    if (near0 && near0.info.gap < 28 && near0.info.gap > -6) {
      const esc = Math.atan2(-near0.info.ny, -near0.info.nx); // 远离动物的方向
      const w = (1 - clamp(near0.info.gap / 28, 0, 1)) * 0.85;
      const vx = Math.cos(desired) + Math.cos(esc) * w;
      const vy = Math.sin(desired) + Math.sin(esc) * w;
      desired = Math.atan2(vy, vx);
    }
    const err = angleDiff(desired, T.heading);
    T.heading += clamp(err, -TURN_RATE * dt, TURN_RATE * dt);

    // 目标速度：巡航 → 弯道折减 → 到点减速 → 行为半径减速 → 碰撞净距保护
    let vt = CRUISE;
    vt *= clamp(1 - Math.abs(err) / 1.25, 0.28, 1);
    const dGoal = dist(T.x, T.y, goal.x, goal.y);
    if (!ctrl.dragging) vt = Math.min(vt, Math.max(0, (dGoal - 10) * 1.25));
    else vt = Math.min(vt, Math.max(0, (dist(T.x, T.y, ctrl.dragX, ctrl.dragY) - 8) * 1.6));

    for (const a of sim.animals) {
      const dc = dist(T.x, T.y, a.x, a.y);
      if (dc < a.behaviorR + 20) {
        const t = clamp((dc - a.bodyR) / (a.behaviorR - a.bodyR), 0, 1);
        const cap = dc < a.behaviorR ? 7 + 11 * t : CRUISE * 0.82;
        vt = Math.min(vt, cap);
        if (dc < a.behaviorR && !a.zoneLogged) {
          a.zoneLogged = true;
          log('进入「' + a.name + '」行为半径（中心距 ' + (dc * SCALE_M).toFixed(1) + ' m / 半径 ' + (a.behaviorR * SCALE_M).toFixed(0) + ' m），减速', 'slow');
        }
      } else if (a.zoneLogged) {
        a.zoneLogged = false;
      }
    }

    const near = nearestAnimalInfo();
    lastGapInfo = near;
    if (near) {
      if (near.info.gap < sim.minGapEver) sim.minGapEver = near.info.gap;
      if (near.info.gap < 48) {
        vt = Math.min(vt, Math.max(0, (near.info.gap - 5) * 1.6));
        if (near.info.gap < 6) vt = 0;
      }
    }

    T.speed = approach(T.speed, vt, vt > T.speed ? ACCEL * dt : BRAKE * dt);
    if (vt === 0 && T.speed < 0.05) T.speed = 0;
    integrateTruck(dt);

    // 通道边界硬约束（安全兜底）
    T.y = clamp(T.y, BAND_MIN_Y, BAND_MAX_Y);
    T.x = clamp(T.x, COR.x0 + 10, COR.x1 - 20);

    // 实时碰撞判定（车体矩形轮廓 × 动物半径圆）+ 迭代穿透分离（规划裕度足够时不应触发）
    let realContact = false;
    for (let iter = 0; iter < 3; iter++) {
      let penetrated = false;
      for (const a of sim.animals) {
        const info = rectCircleInfo(T.x, T.y, T.heading, TRUCK.hl, TRUCK.hw, a.x, a.y, a.bodyR);
        if (info.gap < 0) {
          penetrated = true;
          if (info.gap < -0.5) realContact = true;   // 大于 5cm 的穿透才算真实接触事件
          const push = -info.gap + 1.2;              // 分离后保留 1.2u 余量
          T.x += -info.nx * push;                    // 沿矩形->圆法线的反方向把车体推出
          T.y += -info.ny * push;
        }
      }
      if (!penetrated) break;
    }
    if (realContact) {
      T.speed = 0;
      sim.collisions++;
      if (sim.time - sim.lastCollisionLog > 1.6) {
        sim.lastCollisionLog = sim.time;
        log('车体矩形轮廓与动物碰撞圆发生接触，已紧急停车并沿法线分离（累计 ' + sim.collisions + ' 次）', 'warn');
      }
    }
    // 分离后重新钳制在通道可行带内
    T.y = clamp(T.y, BAND_MIN_Y, BAND_MAX_Y);
    T.x = clamp(T.x, COR.x0 + 10, COR.x1 - 20);

    // 轨迹采样
    const lastP = sim.trail[sim.trail.length - 1];
    if (!lastP || dist(lastP.x, lastP.y, T.x, T.y) > 3.2) {
      sim.trail.push({ x: T.x, y: T.y });
      if (sim.trail.length > 2200) sim.trail.shift();
    }

    // 到点顺序判定（只认下一个点位）
    if (M.phase === 'run' && M.next < POINTS.length) {
      const p = POINTS[M.next];
      if (dist(T.x, T.y, p.x, p.y) < ARRIVE_R) arriveAt(p);
    }
    syncTruckView();
  }

  function integrateTruck(dt) {
    const T = sim.truck;
    T.x += Math.cos(T.heading) * T.speed * dt;
    T.y += Math.sin(T.heading) * T.speed * dt;
    sim.odo += T.speed * dt;
  }

  function syncTruckView() {
    const T = sim.truck;
    truckParts.view.position.set(T.x, T.y);
    truckParts.view.rotation = T.heading;
    truckParts.dbg.visible = viewOpts.showDebug;
    truckParts.tag.c.position.set(T.x, T.y - 42);
    // 警示灯：低速或接近动物时闪烁
    const near = lastGapInfo;
    const alarming = (near && near.info.gap < 40) || T.speed < 6;
    const pulse = alarming ? 0.55 + 0.45 * Math.sin(sim.time * 10) : 0.35;
    truckParts.beacon.alpha = pulse;
  }

  function updateFx(dt) {
    for (const p of sim.particles) {
      p.life -= dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += 170 * dt;
    }
    sim.particles = sim.particles.filter((p) => p.life > 0);
    for (const p of sim.pulses) p.t += dt;
    sim.pulses = sim.pulses.filter((p) => p.t < p.dur);
  }

  /* ---------------- 动态渲染 ---------------- */
  function renderDynamic() {
    const T = sim.truck;

    // 实际轨迹
    gTrail.clear();
    if (viewOpts.showTrail && sim.trail.length > 1) {
      const pts = sim.trail;
      gTrail.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) gTrail.lineTo(pts[i].x, pts[i].y);
      gTrail.stroke({ width: 9, color: 0xff6b35, alpha: 0.22, cap: 'round', join: 'round' });
      gTrail.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) gTrail.lineTo(pts[i].x, pts[i].y);
      gTrail.stroke({ width: 4.5, color: 0xff7a1a, alpha: 0.95, cap: 'round', join: 'round' });
    }

    // 规划绕行航点
    gPlan.clear();
    if (sim.plan) {
      const pts = [sim.truck].concat(sim.plan.pts.slice(sim.plan.idx));
      for (let i = 0; i < pts.length - 1; i++) dashedLine(gPlan, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, 12, 9, 3, 0x2ec4b6, 0.95);
      sim.plan.pts.forEach((wp, i) => {
        gPlan.circle(wp.x, wp.y, i === sim.plan.idx ? 7 : 5).fill({ color: 0x2ec4b6, alpha: i >= sim.plan.idx ? 1 : 0.35 });
      });
    }

    // 行为半径虚线圆（随动物当前位置）
    gRadius.clear();
    for (const a of sim.animals) {
      const dTruck = dist(T.x, T.y, a.x, a.y);
      const hot = dTruck < a.behaviorR + 20;
      dashedCircle(gRadius, a.x, a.y, a.behaviorR, 15, 12, a.blocker ? 3.2 : 2,
        a.blocker ? 0xe07a5f : 0xe0a45f, hot ? 0.95 : (a.blocker ? 0.8 : 0.45));
      if (hot && a.blocker) gRadius.circle(a.x, a.y, a.behaviorR).stroke({ width: 1.5, color: 0xff5a5f, alpha: 0.35 });
    }

    // 实时测距线（矩形最近点 ↔ 动物圆）
    gGap.clear();
    if (viewOpts.showDebug) {
      const near = nearestAnimalInfo();
      lastGapInfo = near;
      if (near) {
        if (near.info.gap < sim.minGapEver) sim.minGapEver = near.info.gap; // 帧末（已分离）净距
        if (near.info.gap < 90) {
          const info = near.info;
          const col = info.gap < 0 ? 0xff3b30 : info.gap < 16 ? 0xff8c42 : info.gap < 40 ? 0xffd166 : 0x2ec4b6;
          dashedSeg(gGap, info.qx, info.qy, near.a.x, near.a.y, 2, col, 0.95);
          gGap.circle(info.qx, info.qy, 3.5).fill({ color: col });
          gGap.circle(near.a.x, near.a.y, near.a.bodyR).stroke({ width: 1.5, color: col, alpha: 0.9 });
        }
      }
    }

    // 特效：投喂粒子 / 脉冲环 / 当前点位呼吸环
    gFx.clear();
    for (const p of sim.particles) {
      gFx.circle(p.x, p.y, p.r).fill({ color: p.c, alpha: clamp(p.life / p.max, 0, 1) });
    }
    for (const p of sim.pulses) {
      const k = p.t / p.dur;
      gFx.circle(p.x, p.y, 18 + k * 78).stroke({ width: 3, color: p.color, alpha: 1 - k });
    }
    if (sim.mission.phase !== 'done' && sim.mission.next < POINTS.length) {
      const p = POINTS[sim.mission.next];
      const k = (sim.time * 0.9) % 1;
      gFx.circle(p.x, p.y, 22 + k * 22).stroke({ width: 2.5, color: 0xff9f1c, alpha: (1 - k) * 0.7 });
    }

    // 车辆视图同步（暂停时也要保证位置/可见性正确）
    syncTruckView();
  }

  /* ---------------- HUD ---------------- */
  function updateHUD() {
    const T = sim.truck;
    const kmh = T.speed * SCALE_M * 3.6;
    el.speedVal.textContent = kmh.toFixed(1);
    el.speedBar.style.width = clamp(kmh / 20 * 100, 0, 100) + '%';

    const near = lastGapInfo || nearestAnimalInfo();
    if (near) {
      const m = near.info.gap * SCALE_M;
      el.gapVal.textContent = (m >= 0 ? m.toFixed(2) : '−' + Math.abs(m).toFixed(2));
      el.gapVal.className = m < 0 ? 'bad' : m < 0.5 ? 'bad' : m < 2 ? 'warn' : 'good';
      el.gapSub.textContent = '最近目标：' + near.a.name.replace(/（.*?）/g, '') +
        ' · 本轮最小净距 ' + (sim.minGapEver === Infinity ? '—' : (sim.minGapEver * SCALE_M).toFixed(2) + ' m');
    } else {
      el.gapVal.textContent = '—';
      el.gapVal.className = '';
    }

    el.pointVal.textContent = sim.mission.arrivals.length + ' / ' + POINTS.length;
    let targetName;
    if (sim.mission.phase === 'done') targetName = '全部点位已完成';
    else if (sim.mission.phase === 'dwell') targetName = POINTS[sim.mission.next].name + '（投喂中）';
    else targetName = POINTS[sim.mission.next].name;
    el.targetSub.textContent = '目标：' + targetName;
    el.clockVal.textContent = 'T+' + fmtTime(sim.time);
    el.odoVal.textContent = (sim.odo * SCALE_M).toFixed(1);
    el.extraVal.textContent = '+' + (sim.detourExtra * SCALE_M).toFixed(1);

    POINTS.forEach((p, i) => {
      const li = document.getElementById('rp-' + i);
      const rec = sim.mission.arrivals.find((r) => r.n === p.n);
      li.classList.toggle('done', !!rec);
      li.classList.toggle('active', !rec && sim.mission.next === i && sim.mission.phase !== 'done');
      const small = li.querySelector('.rt');
      const meta = li.querySelector('.rt-meta');
      if (rec) { small.textContent = '已到达 · T+' + fmtTime(rec.t); meta.textContent = rec.legM.toFixed(1) + ' m'; }
      else if (sim.mission.next === i) { small.textContent = sim.mission.phase === 'dwell' ? '投喂中…' : '前往中…'; meta.textContent = ''; }
      else { small.textContent = '待到达'; meta.textContent = ''; }
    });
    updateStatusPill();
  }

  /* ---------------- 主循环 ---------------- */
  let hudAcc = 0;
  function frame(dtMs) {
    const dt = Math.min(dtMs / 1000, 0.05);
    updateCam(dt);
    const simOn = ctrl.autoplay || ctrl.dragging;
    if (simOn) {
      // 固定 60Hz 子步长：倍速播放或低帧率（无头软件渲染）下，积分与矩形-圆判定依然稳定
      let rem = dt * sim.timeScale;
      sim.time += rem;
      const SUB = 1 / 60;
      let guard = 0;
      while (rem > 1e-6 && guard < 16) {
        const h = Math.min(rem, SUB);
        stepAnimals(h);
        stepTruck(h);
        updateFx(h);
        rem -= h;
        guard++;
      }
    }
    renderDynamic();
    hudAcc += dt;
    if (hudAcc >= 0.1) { hudAcc = 0; updateHUD(); }
  }

  /* ---------------- 测试/调试钩子 ---------------- */
  function snapshot() {
    const T = sim.truck;
    return {
      ready: true,
      time: sim.time, speed: T.speed, kmh: T.speed * SCALE_M * 3.6,
      x: T.x, y: T.y, heading: T.heading,
      minGap: lastGapInfo ? lastGapInfo.info.gap : null,
      minGapEver: sim.minGapEver === Infinity ? null : sim.minGapEver,
      nearest: lastGapInfo ? lastGapInfo.a.id : null,
      reached: sim.mission.arrivals.length,
      arrivals: sim.mission.arrivals.map((a) => ({ n: a.n, t: a.t, legM: a.legM })),
      extraM: sim.detourExtra * SCALE_M,
      collisions: sim.collisions,
      planActive: !!sim.plan, planSide: sim.plan ? sim.plan.side : null,
      phase: sim.mission.phase, autoplay: ctrl.autoplay, dragging: ctrl.dragging,
      camScale: viewport ? viewport.scale.x : null,
      logs: sim.logs.slice(-12)
    };
  }
  function truckClient() {
    const r = app.canvas.getBoundingClientRect();
    const p = viewport.toScreen(sim.truck.x, sim.truck.y);
    return { x: r.left + p.x, y: r.top + p.y };
  }

  boot().catch((err) => {
    console.error('[demo] boot failed', err);
    fatalEl.style.display = 'grid';
    fatalEl.textContent = '演示初始化失败：' + (err && err.message ? err.message : err);
  });
})();
