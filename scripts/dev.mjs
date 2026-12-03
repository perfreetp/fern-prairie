/**
 * 本地一键开发：同时启动 Node API（server/src/index.js）与 Vite（web/）。
 * 无需 concurrently 依赖，跨平台（Windows / macOS / Linux），直接用 node 拉起，
 * 避免 Windows 下 spawn npm.cmd 的 shell 问题。
 *
 * 端口可用环境变量覆盖（遵循本机多任务并行约定，避开 3001/5173）：
 *   PORT=4180      API 端口（Vite 代理目标）
 *   WEB_PORT=4181  前端 Vite 端口
 * 例：PORT=47893 WEB_PORT=47894 node scripts/dev.mjs
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const webDir = join(root, 'web');
const isWin = process.platform === 'win32';
const nodeBin = process.execPath;

const apiPort = process.env.PORT || '4180';
const webPort = process.env.WEB_PORT || '4181';

const children = [];

function start(name, args, cwd, color) {
  const child = spawn(nodeBin, args, {
    cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
    env: { ...process.env, PORT: apiPort, WEB_PORT: webPort },
  });
  const prefix = (buf) =>
    buf.toString().split(/\r?\n/).filter(Boolean).forEach((line) => {
      console.log(`${color}[${name}]\x1b[0m ${line}`);
    });
  child.stdout.on('data', prefix);
  child.stderr.on('data', prefix);
  child.on('exit', (code) => {
    console.log(`[dev] ${name} 退出（code=${code}），关闭全部进程`);
    shutdown(code || 0);
  });
  children.push(child);
}

function shutdown(code = 0) {
  for (const c of children) {
    if (c.killed || c.pid == null) continue;
    if (isWin) {
      spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      c.kill('SIGTERM');
    }
  }
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log(`[dev] 工作目录 ${root}`);
console.log(`[dev] API  http://127.0.0.1:${apiPort}`);
console.log(`[dev] Web  http://127.0.0.1:${webPort}（/api 代理到 API）`);

start('api', [join(root, 'server', 'src', 'index.js')], root, '\x1b[36m');
start('web', [join(webDir, 'node_modules', 'vite', 'bin', 'vite.js')], webDir, '\x1b[35m');
