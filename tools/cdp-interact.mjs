/**
 * 浏览器端交互链路测试:模拟真实用户操作,验证
 * 滑块 → Store → 程序化几何 → Babylon 网格上传、色卡、样张存储、刷新恢复整条链路。
 * 前置:Edge 以 --remote-debugging-port=9222 启动,Vite 在 5181。
 */
const base = 'http://127.0.0.1:9222';

const list = await (await fetch(`${base}/json/list`)).json();
const target = list.find((t) => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const failures = [];

ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    failures.push(`未捕获异常: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
  }
});
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
const send = (method, params) =>
  new Promise((resolve) => {
    const mid = ++id;
    pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
await send('Runtime.enable');
await send('Page.enable');

const evalJs = async (expression) => {
  const res = await send('Runtime.evaluate', {
    expression: `(async () => { ${expression} })()`,
    awaitPromise: true,
    returnByValue: true,
  });
  if (res.result?.exceptionDetails) {
    failures.push(`evaluate 异常: ${res.result.exceptionDetails.text}`);
    return undefined;
  }
  return res.result?.result?.value;
};
const waitFrames = (n = 2) =>
  evalJs(`await new Promise(r => { let k=${n}; const tick=()=>--k<=0?r():requestAnimationFrame(tick); requestAnimationFrame(tick); });`);
const check = (name, cond, detail = '') => {
  console.log(`${cond ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures.push(name);
};

await send('Page.navigate', { url: 'http://localhost:5181/' });
await new Promise((r) => setTimeout(r, 6000));

const probes = `
  const app = document.querySelector('studio-app');
  const panel = app.shadowRoot.querySelector('control-panel');
  const ps = app.shadowRoot.querySelector('preset-panel');
  const viewport = app.shadowRoot.querySelector('studio-viewport');
  const findSlider = (kw) => [...panel.shadowRoot.querySelectorAll('ui-slider')]
    .find(s => s.shadowRoot.querySelector('.label').textContent.includes(kw));
  const setSlider = (kw, v) => {
    const s = findSlider(kw); const input = s.shadowRoot.querySelector('input');
    input.value = String(v); input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const pitchText = () => panel.shadowRoot.querySelector('.pitch').textContent;
  const sectionHint = () => panel.shadowRoot.querySelector('section-profile').shadowRoot.querySelector('.hint').textContent;
  const firstBorderVertex = () => {
    const m = viewport.scene.engine.scenes[0].getMeshByName('frosting-border');
    // 取第 40 站(非首环):首环 θ=0 自转角恒为 0,不随转速变化,中段才体现自旋
    return Array.from(m.getVerticesData('position')).slice(40 * 96 * 3, 40 * 96 * 3 + 3);
  };
`;

/* 1. 初始态 */
const init = await evalJs(`${probes} return { pitch: pitchText(), v0: firstBorderVertex() };`);
check('初始齿距回显含内外圈数值', /齿距/.test(init.pitch) && /14\.14/.test(init.pitch), init.pitch.replace(/\s+/g, ' '));

/* 2. 旋转速度 → 齿距重算 + 网格真实重建 */
await evalJs(`${probes} setSlider('旋转速度', 10);`);
await waitFrames();
await new Promise((r) => setTimeout(r, 300));
const afterSpeed = await evalJs(`${probes} return { pitch: pitchText(), v1: firstBorderVertex() };`);
check('旋转速度拉到 10 后齿距变小(花边变密)', /5\.65/.test(afterSpeed.pitch), afterSpeed.pitch.replace(/\s+/g, ' '));
const moved = afterSpeed.v1.some((x, i) => Math.abs(x - init.v0[i]) > 1e-6);
check('速度变化驱动 Babylon 花边网格顶点重建', moved);

/* 3. 齿深 → 截面轮廓文字与几何 */
await evalJs(`${probes} setSlider('齿深', 3.5);`);
await waitFrames();
const hint = await evalJs(`${probes} return sectionHint();`);
check('齿深变化反映到截面轮廓提示', /齿深 3\.5 mm/.test(hint), hint);

/* 4. 圈间距钳制:起始半径逼近终止半径时自动留 4mm 余量 */
await evalJs(`${probes} setSlider('螺旋起始半径', 95);`);
await waitFrames();
const radii = await evalJs(
  `${probes} const s1=findSlider('螺旋起始半径'), s2=findSlider('螺旋终止半径');
   return [Number(s1.shadowRoot.querySelector('input').value), Number(s2.shadowRoot.querySelector('input').value)];`,
);
check('内外半径联动钳制(差 ≥ 4mm)', radii[1] - radii[0] >= 4, JSON.stringify(radii));

/* 5. 色卡:花边换色 */
const colorResult = await evalJs(`
  const panel = document.querySelector('studio-app').shadowRoot.querySelector('control-panel');
  const row = panel.shadowRoot.querySelector('swatch-row.border-color');
  const buttons = row.shadowRoot.querySelectorAll('button');
  buttons[4].click();
  await new Promise(r => setTimeout(r, 200));
  const mat = document.querySelector('studio-app').shadowRoot.querySelector('studio-viewport')
    .scene.engine.scenes[0].getMeshByName('frosting-border').material;
  return { name: row.shadowRoot.querySelector('.name').textContent, hex: mat.diffuseColor.toHexString() };
`);
check('花边色卡换色并传到 Babylon 材质', colorResult.hex.toLowerCase().includes('#8a74b8'), JSON.stringify(colorResult));

/* 6. 接缝错位开关 */
await evalJs(`
  const panel = document.querySelector('studio-app').shadowRoot.querySelector('control-panel');
  const cb = panel.shadowRoot.querySelector('.seam'); cb.checked = false;
  cb.dispatchEvent(new Event('change', { bubbles: true }));
`);
await waitFrames();
const seamText = await evalJs(`
  const panel = document.querySelector('studio-app').shadowRoot.querySelector('control-panel');
  return panel.shadowRoot.querySelector('.pitch').textContent;
`);
check('接缝错位开关联动状态文案', /接缝错位 关/.test(seamText));

/* 7. 存样张 + 刷新恢复 */
await evalJs(`
  const ps = document.querySelector('studio-app').shadowRoot.querySelector('preset-panel');
  ps.shadowRoot.querySelector('input').value = '测试-冬日蓝莓款';
  ps.shadowRoot.querySelector('.save').click();
`);
await new Promise((r) => setTimeout(r, 200));
const presetCount = await evalJs(`
  const ps = document.querySelector('studio-app').shadowRoot.querySelector('preset-panel');
  return ps.shadowRoot.querySelectorAll('.preset').length;
`);
check('样张存入列表', presetCount >= 1, `列表数 ${presetCount}`);
const stored = await evalJs(`return JSON.parse(localStorage.getItem('frosting-studio:presets:v1')).length;`);
check('样张持久化到 localStorage', stored >= 1);

/* 8. 刷新后会话参数恢复(速度 10、齿深 3.5 应还在) */
await send('Page.navigate', { url: 'http://localhost:5181/' });
await new Promise((r) => setTimeout(r, 6000));
const restored = await evalJs(`
  const panel = document.querySelector('studio-app').shadowRoot.querySelector('control-panel');
  const findSlider = (kw) => [...panel.shadowRoot.querySelectorAll('ui-slider')]
    .find(s => s.shadowRoot.querySelector('.label').textContent.includes(kw));
  return {
    speed: Number(findSlider('旋转速度').shadowRoot.querySelector('input').value),
    depth: Number(findSlider('齿深').shadowRoot.querySelector('input').value),
    presetRows: document.querySelector('studio-app').shadowRoot.querySelector('preset-panel')
      .shadowRoot.querySelectorAll('.preset').length,
  };
`);
check('刷新后会话参数恢复(速度/齿深)', restored.speed === 10 && restored.depth === 3.5, JSON.stringify(restored));
check('刷新后样张仍在', restored.presetRows >= 1);

console.log(failures.length ? `\n${failures.length} 项失败:${failures.join(' | ')}` : '\n交互链路测试全部通过 ✅');
ws.close();
process.exit(failures.length ? 1 : 0);
