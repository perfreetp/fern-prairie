/**
 * 一键并行启动：SQLite 模拟接口服务(8787) + Vite 开发服务器(5173)
 * 用法：npm run serve:all
 */
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const node = process.execPath
const children = []
let shutting = false

function run(label, args) {
  const p = spawn(node, args, { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] })
  p.on('exit', (code) => {
    console.log(`[dev-all] ${label} 退出（code=${code}）`)
    shutdown(code || 0)
  })
  children.push(p)
}

function shutdown(code) {
  if (shutting) return
  shutting = true
  for (const c of children) {
    try {
      c.kill()
    } catch {
      /* ignore */
    }
  }
  process.exit(code)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))

console.log('[dev-all] 启动 API 服务 http://127.0.0.1:8791 与 Vite http://127.0.0.1:5173')
run('api', [path.join(root, 'server', 'server.js')])
run('vite', [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js')])
