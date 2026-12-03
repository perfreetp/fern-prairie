/**
 * 极简 CDP 诊断客户端(Node 26 自带 WebSocket/fetch,无需 puppeteer)。
 * 连接已启动的 headless 浏览器,打开应用页,采集控制台与异常,
 * 再评估 canvas / WebGL / 自定义元素的运行时状态。
 */
const base = process.env.CDP_URL ?? 'http://127.0.0.1:9222';

async function getTarget() {
  for (let i = 0; i < 30; i++) {
    try {
      const list = await (await fetch(`${base}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page;
    } catch {
      /* 浏览器还没起好 */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('找不到 CDP page target');
}

const target = await getTarget();
const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
const logs = [];

ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  }
  if (msg.method === 'Runtime.consoleAPICalled') {
    const a = msg.params.args.map((x) => x.value ?? x.description).join(' ');
    logs.push(`[console.${msg.params.type}] ${a}`);
  }
  if (msg.method === 'Runtime.exceptionThrown') {
    const d = msg.params.exceptionDetails;
    logs.push(
      `[exception] ${d.exception?.description ?? d.text}\n` +
        (d.stackTrace?.callFrames ?? [])
          .slice(0, 6)
          .map((f) => `    at ${f.functionName || '(anon)'} (${f.url}:${f.lineNumber + 1}:${f.columnNumber + 1})`)
          .join('\n'),
    );
  }
  if (msg.method === 'Log.entryAdded') {
    logs.push(`[browser-log] ${msg.params.entry.level} ${msg.params.entry.text}`);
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
await send('Log.enable');
await send('Page.enable');
await send('Network.enable');
const failed404 = [];
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.method === 'Network.responseReceived' && m.params.response.status >= 400) {
    failed404.push(`${m.params.response.status} ${m.params.response.url}`);
  }
});
await send('Page.navigate', { url: 'http://localhost:5181/' });
await new Promise((r) => setTimeout(r, 9000));

const evalJs = async (expression) => {
  const res = await send('Runtime.evaluate', { expression, returnByValue: true });
  return res.result?.result?.value;
};

const state = await evalJs(`(() => {
  const app = document.querySelector('studio-app');
  const sr = app?.shadowRoot;
  const host = sr?.querySelector('studio-viewport');
  const canvas = host?.shadowRoot?.querySelector('canvas');
  const panel = sr?.querySelector('control-panel');
  return {
    hostSize: host ? [host.clientWidth, host.clientHeight] : null,
    canvasCss: canvas ? [canvas.clientWidth, canvas.clientHeight] : null,
    drawingBuffer: canvas ? [canvas.width, canvas.height] : null,
    sliders: panel?.shadowRoot?.querySelectorAll('ui-slider').length ?? null,
    meshes: (() => {
      try {
        const sc = host.scene;
        return sc ? sc.engine?.scenes?.[0]?.meshes?.map((m) => m.name) : 'no-scene-accessor';
      } catch (e) { return String(e); }
    })(),
  };
})()`);

console.log('运行时状态:', JSON.stringify(state, null, 2));
console.log('\n404/失败请求:');
console.log(failed404.length ? failed404.join('\n') : '(无)');
console.log('\n控制台/异常输出:');
console.log(logs.length ? logs.join('\n') : '(无)');
ws.close();
process.exit(0);
