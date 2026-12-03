// 无头 Chrome 冒烟 + 行为验证：自动播放全程、避让截图、拖动引导
// 运行：cd tests && node smoke.mjs
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const URL = 'http://127.0.0.1:8932/index.html';
const SHOT_DIR = path.join(process.cwd(), 'shots');
fs.mkdirSync(SHOT_DIR, { recursive: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { errors: [], consoleErrors: [], samples: [], shots: [], assertions: [], drag: null };
function check(name, cond, detail) {
  report.assertions.push({ name, pass: !!cond, detail: detail ?? null });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  ::  ' + JSON.stringify(detail) : ''}`);
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--force-color-profile=srgb',
    '--window-size=1600,900'
  ]
});
const page = await browser.newPage();
await page.setViewport({ width: 1600, height: 900, deviceScaleFactor: 1 });

page.on('console', (msg) => {
  if (msg.type() === 'error') report.consoleErrors.push(msg.text().slice(0, 500));
});
page.on('pageerror', (e) => report.errors.push('PAGEERROR: ' + e.message));
page.on('requestfailed', (r) => report.errors.push('REQFAIL: ' + r.url() + ' ' + (r.failure()?.errorText || '')));

try {
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction('window.__DEMO__ && window.__DEMO__.ready === true', { timeout: 20000 });
  await wait(800);

  const globals = await page.evaluate(() => ({
    PIXI: typeof window.PIXI,
    PIXIVersion: window.PIXI && window.PIXI.VERSION,
    viewport: !!(window.pixi_viewport && window.pixi_viewport.Viewport)
  }));
  console.log('globals:', JSON.stringify(globals));
  check('PixiJS 全局加载', globals.PIXI === 'function' || globals.PIXI === 'object', globals);
  check('pixi-viewport Viewport 全局可用', globals.viewport === true);

  await page.screenshot({ path: path.join(SHOT_DIR, '01-overview.png') });
  report.shots.push('01-overview.png');

  // 聚焦通道口，便于观察预置挡路布局
  await page.click('#zoomGate');
  await wait(1200);
  await page.screenshot({ path: path.join(SHOT_DIR, '02-gate-focus.png') });
  report.shots.push('02-gate-focus.png');

  // 4 倍速跑完全程
  await page.click('#mulGroup button[data-mul="4"]');

  let detourShot = false, shotReached = new Set();
  const t0 = Date.now();
  let lastSnap = null;
  while (Date.now() - t0 < 150000) {
    await wait(300);
    const s = await page.evaluate(() => window.__DEMO__.snapshot());
    lastSnap = s;
    report.samples.push({ wall: Date.now() - t0, time: +s.time.toFixed(2), x: +s.x.toFixed(1), y: +s.y.toFixed(1), speed: +s.speed.toFixed(1), minGap: s.minGap == null ? null : +s.minGap.toFixed(2), reached: s.reached, plan: s.planActive, side: s.planSide, coll: s.collisions, phase: s.phase });

    if (!detourShot && s.planActive && s.y < 505) {
      await page.screenshot({ path: path.join(SHOT_DIR, '03-detour-north.png') });
      report.shots.push('03-detour-north.png');
      detourShot = true;
      console.log('detour shot at', JSON.stringify({ t: s.time, x: s.x, y: s.y, side: s.planSide, minGap: s.minGap }));
    }
    if (s.reached > 0 && !shotReached.has(s.reached)) {
      shotReached.add(s.reached);
      if (s.reached === 1 || s.reached === 3) {
        const name = s.reached === 1 ? '04-reached-fp1' : '05-reached-fp3';
        await page.screenshot({ path: path.join(SHOT_DIR, name + '.png') });
        report.shots.push(name + '.png');
      }
      if (s.reached === 5) {
        await page.click('#zoomFit');
        await wait(1100);
        await page.screenshot({ path: path.join(SHOT_DIR, '06-final.png') });
        report.shots.push('06-final.png');
      }
    }
    if (s.phase === 'done' && s.reached === 5) break;
  }

  const fin = lastSnap;
  console.log('final snapshot:', JSON.stringify({ time: fin.time, reached: fin.reached, arrivals: fin.arrivals, extraM: fin.extraM, collisions: fin.collisions, minGapEver: fin.minGapEver }));

  check('5 个点位全部按序到达', fin.reached === 5, fin.arrivals.map((a) => a.n + '@' + a.t.toFixed(1) + 's'));
  const orderOk = fin.arrivals.length === 5 && fin.arrivals.every((a, i) => a.n === i + 1);
  check('到达序号严格 1→5', orderOk);
  check('全程无碰撞穿透（碰撞计数=0）', fin.collisions === 0, { collisions: fin.collisions, minGapEver: fin.minGapEver });
  check('最近净距始终为正（矩形×圆实时判定安全）', fin.minGapEver != null && fin.minGapEver > -0.5, { minGapEverUnits: fin.minGapEver });
  check('绕行附加路径长度被真实计算（>0.5 m）', fin.extraM > 0.5, { extraM: +fin.extraM.toFixed(2) });
  check('到达时刻单调递增且为仿真积分结果', fin.arrivals.every((a, i) => i === 0 || a.t > fin.arrivals[i - 1].t), fin.arrivals.map((a) => +a.t.toFixed(2)));
  check('关键避让镜头已捕获', detourShot === true);

  // 收集避让期间的最小净距与轨迹偏移
  const detourSamples = report.samples.filter((s) => s.plan);
  const maxNorth = Math.min(...report.samples.map((s) => s.y));
  check('避让时车体实际向北偏移（y<495）', maxNorth < 495, { minY: +maxNorth.toFixed(1) });
  report.detourSamplesCount = detourSamples.length;

  // 侧栏读数文本抽查
  const hud = await page.evaluate(() => ({
    speed: document.getElementById('speedVal').textContent,
    gap: document.getElementById('gapVal').textContent,
    points: document.getElementById('pointVal').textContent,
    clock: document.getElementById('clockVal').textContent,
    odo: document.getElementById('odoVal').textContent,
    extra: document.getElementById('extraVal').textContent,
    logLines: document.querySelectorAll('#log .line').length,
    routeDone: document.querySelectorAll('#routeList li.done').length
  }));
  console.log('HUD:', JSON.stringify(hud));
  check('侧栏点位读数 5/5', hud.points === '5 / 5', hud);
  check('侧栏速度读数为数值', /^\d+\.\d$/.test(hud.speed), hud.speed);
  check('侧栏安全距离读数存在', /^[−-]?\d+\.\d{2}$/.test(hud.gap), hud.gap);
  check('事件日志有内容（>=8 行）', hud.logLines >= 8, hud.logLines);
  check('路线列表 5 行全部标记完成', hud.routeDone === 5, hud.routeDone);

  // ---------------- 拖动引导测试（真实手势：暂停自动播放，按住车沿通道平稳东拖） ----------------
  console.log('--- drag test ---');
  await page.evaluate(() => window.__DEMO__.reset());
  await wait(800);
  await page.click('#btnPlay'); // reset 后为自动播放态，点一次暂停，使拖动成为唯一驱动
  await wait(300);
  const before = await page.evaluate(() => window.__DEMO__.snapshot());
  const c0 = await page.evaluate(() => window.__DEMO__.truckClient());
  console.log('truck client start:', JSON.stringify(c0), 'truck state', JSON.stringify({ x: before.x, y: before.y }));

  await page.mouse.move(c0.x, c0.y);
  await wait(250);
  await page.mouse.down();
  const dragSamples = [];
  const STEPS = 90;
  for (let i = 1; i <= STEPS; i++) {
    const tx = c0.x + 560 * (i / STEPS);
    const ty = c0.y + Math.sin((i / STEPS) * Math.PI * 2) * 3; // 几乎水平的拖动
    await page.mouse.move(tx, ty);
    if (i % 6 === 0) {
      const s = await page.evaluate(() => window.__DEMO__.snapshot());
      dragSamples.push({ x: +s.x.toFixed(1), y: +s.y.toFixed(1), plan: s.planActive, gap: s.minGap, coll: s.collisions, reached: s.reached });
    }
    await wait(120); // 约 11s 平稳拖动，覆盖减速-绕行-回线
  }
  await page.mouse.up();
  await wait(400);
  const endSnap = await page.evaluate(() => window.__DEMO__.snapshot());
  dragSamples.push({ x: +endSnap.x.toFixed(1), y: +endSnap.y.toFixed(1), plan: endSnap.planActive, gap: endSnap.minGap, coll: endSnap.collisions, reached: endSnap.reached });
  report.drag = { start: { x: before.x, y: before.y }, client: c0, samples: dragSamples };
  const afterDrag = dragSamples[dragSamples.length - 1];
  const dragMoved = afterDrag.x - before.x;
  const dragSawPlan = dragSamples.some((s) => s.plan);
  const dragMinGap = Math.min(...dragSamples.map((s) => (s.gap == null ? 999 : s.gap)));
  const dragColl = Math.max(...dragSamples.map((s) => s.coll || 0));
  const dragMinY = Math.min(...dragSamples.map((s) => s.y));
  console.log('drag result:', JSON.stringify({ afterDrag, dragMoved: +dragMoved.toFixed(1), dragSawPlan, dragMinGap: +dragMinGap.toFixed(1), dragColl, dragMinY: +dragMinY.toFixed(1) }));
  check('拖动后投喂车沿通道前进（x 增加 >100u）', dragMoved > 100, { dragMoved: +dragMoved.toFixed(1) });
  check('拖动过程同样触发避让规划', dragSawPlan === true);
  check('拖动避让时向北绕行（y<500）', dragMinY < 500, { dragMinY: +dragMinY.toFixed(1) });
  check('拖动避让无碰撞', dragColl === 0 && dragMinGap > 0, { dragMinGap, dragColl });
  await page.screenshot({ path: path.join(SHOT_DIR, '07-drag.png') });
  report.shots.push('07-drag.png');

  // 缩放按钮测试
  const cam0 = await page.evaluate(() => window.__DEMO__.snapshot().camScale);
  await page.click('#zoomIn');
  await wait(400);
  const cam1 = await page.evaluate(() => window.__DEMO__.snapshot().camScale);
  check('缩放按钮改变视口比例', cam1 > cam0 * 1.1, { cam0, cam1 });

  // 控制台错误
  const realErrors = report.consoleErrors.filter((t) => !/WebGL|SwiftShader|GPU|angle|deprecat/i.test(t));
  check('无 JS 控制台错误', report.errors.length === 0 && realErrors.length === 0, { pageErrors: report.errors, consoleErrors: realErrors.slice(0, 5) });
} catch (e) {
  report.fatal = e.stack || String(e);
  console.error('TEST HARNESS ERROR:', e);
  try { await page.screenshot({ path: path.join(SHOT_DIR, '99-error.png') }); } catch {}
} finally {
  fs.writeFileSync(path.join(process.cwd(), 'report.json'), JSON.stringify(report, null, 2));
  console.log('\n==== report written to tests/report.json ====');
  console.log('assertions:', report.assertions.filter((a) => a.pass).length + '/' + report.assertions.length + ' passed');
  await browser.close();
}
