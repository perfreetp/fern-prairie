/**
 * 模拟接口服务：Express + node:sqlite，监听 5005。
 *
 * 特殊行为（配合前端演示要求）：
 *  - GET /api/leaderboard 第 5 页（page=5）故意延迟 2500ms
 *  - GET /api/sim/flaky 前两次返回 503，第三次成功 —— 演示自动重试
 *  - GET /api/sim/slow 固定 10s 不返回 —— 演示 8s 超时 + 重试 + 失败提示
 *  - POST 带 Idempotency-Key：同 key 重复请求直接返回首次结果，只产生一条记录
 *  - PATCH /api/activities/:id 乐观锁 version 冲突返回 409 + 服务端版本
 */
import express from 'express'
import cors from 'cors'
import { db, migrate } from './db.js'

migrate()

const app = express()
app.use(cors())
app.use(express.json())

const PAGE_SIZE = 8
const flakyHits = new Map()

const ok = (res, data) => res.json(data)
const fail = (res, status, error, extra = {}) => res.status(status).json({ error, ...extra })

/* ---------------- 鉴权（演示用，任意已登记用户都可换 token） ---------------- */

app.post('/api/auth/login', (req, res) => {
  const { userId } = req.body || {}
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(userId) || 0)
  if (!user) return fail(res, 401, '用户不存在')
  const guild = db.prepare('SELECT * FROM guilds WHERE id = ?').get(user.guild_id)
  ok(res, {
    token: `demo-token-${user.id}-${Date.now()}`,
    user: { ...user, guild },
  })
})

app.get('/api/me', (req, res) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '')
  const m = token.match(/^demo-token-(\d+)-/)
  if (!m) return fail(res, 401, '未登录')
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(m[1]))
  if (!user) return fail(res, 401, '用户不存在')
  const guild = db.prepare('SELECT * FROM guilds WHERE id = ?').get(user.guild_id)
  ok(res, { ...user, guild })
})

app.get('/api/meta', (_req, res) => {
  ok(res, {
    seasons: db.prepare('SELECT * FROM seasons ORDER BY active DESC, id DESC').all(),
    guilds: db.prepare('SELECT * FROM guilds ORDER BY id').all(),
    users: db.prepare('SELECT id,name,avatar,role,guild_id FROM users ORDER BY id').all(),
  })
})

/* ---------------- 赛季战榜：游标分页 + 第 5 页故意延迟 ---------------- */

app.get('/api/leaderboard', async (req, res) => {
  const seasonId = String(req.query.seasonId || 'S12')
  const sortBy = req.query.sortBy === 'weekly' ? 'weekly_delta' : 'total_points'
  const page = Math.max(1, Number(req.query.page) || 1)

  if (page === 5) {
    // 题目要求：拉到第 5 页时接口故意延迟（前端骨架屏兜底，不能白屏）
    await new Promise((r) => setTimeout(r, 2500))
  }

  const total = db
    .prepare('SELECT COUNT(*) c FROM leaderboard_entries WHERE season_id = ?')
    .get(seasonId).c

  const rows = db
    .prepare(
      `SELECT le.*, g.name AS guild_name, g.badge AS guild_badge, g.level AS guild_level
       FROM leaderboard_entries le
       JOIN guilds g ON g.id = le.guild_id
       WHERE le.season_id = ?
       ORDER BY le.${sortBy} DESC, le.id ASC
       LIMIT ? OFFSET ?`,
    )
    .all(seasonId, PAGE_SIZE, (page - 1) * PAGE_SIZE)

  ok(res, {
    seasonId,
    sortBy,
    page,
    pageSize: PAGE_SIZE,
    total,
    totalPages: Math.ceil(total / PAGE_SIZE),
    // 游标：用下一页页码编码，前端拿着游标继续翻
    nextCursor: page * PAGE_SIZE < total ? Buffer.from(String(page + 1)).toString('base64url') : null,
    items: rows,
    delayed: page === 5,
  })
})

/* ---------------- 组队大厅 ---------------- */

/** 幂等中间件：同 Idempotency-Key 的写请求只执行一次 */
function idempotent(handler) {
  return (req, res, next) => {
    const key = req.headers['idempotency-key']
    if (!key) return handler(req, res, next)
    const existed = db.prepare('SELECT * FROM idempotency_records WHERE idempotency_key = ?').get(key)
    if (existed) {
      res.setHeader('Idempotent-Replay', 'true')
      return res.json(JSON.parse(existed.response_json))
    }
    const originalJson = res.json.bind(res)
    res.json = (body) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        db.prepare(
          'INSERT OR IGNORE INTO idempotency_records (idempotency_key,response_json,created_at) VALUES (?,?,?)',
        ).run(key, JSON.stringify(body), new Date().toISOString())
      }
      return originalJson(body)
    }
    handler(req, res, next)
  }
}

app.get('/api/team-posts', (req, res) => {
  const seasonId = String(req.query.seasonId || 'S12')
  const posts = db
    .prepare(
      `SELECT p.*, u.name AS author_name, u.avatar AS author_avatar,
              (SELECT COUNT(*) FROM team_applications a WHERE a.post_id = p.id AND a.status='pending') AS pending_count
       FROM team_posts p
       JOIN users u ON u.id = p.author_id
       WHERE p.season_id = ?
       ORDER BY p.id DESC`,
    )
    .all(seasonId)
  ok(res, { seasonId, items: posts })
})

app.post(
  '/api/team-posts/:id/apply',
  idempotent((req, res) => {
    const postId = Number(req.params.id)
    const post = db.prepare('SELECT * FROM team_posts WHERE id = ?').get(postId)
    if (!post) return fail(res, 404, '组队帖不存在')

    const userId = Number(req.body?.userId)
    const message = String(req.body?.message || '求组，稳定在线！')
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
    if (!user) return fail(res, 400, '用户不存在')

    // UNIQUE(post_id,user_id) 兜底：重复点击 / 离线补发都只会有一条申请
    try {
      const info = db
        .prepare(
          `INSERT INTO team_applications (post_id,user_id,message,status,created_at)
           VALUES (?,?,?,'pending',?)`,
        )
        .run(postId, userId, message, new Date().toISOString())
      const application = db.prepare('SELECT * FROM team_applications WHERE id = ?').get(info.lastInsertRowid)
      return ok(res, { application, duplicated: false })
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        const application = db
          .prepare('SELECT * FROM team_applications WHERE post_id = ? AND user_id = ?')
          .get(postId, userId)
        // 业务上仍是“成功”，只是返回已有那条 —— 重复提交不产生新数据
        return ok(res, { application, duplicated: true })
      }
      throw err
    }
  }),
)

app.get('/api/team-posts/:id/applications', (req, res) => {
  const postId = Number(req.params.id)
  const rows = db
    .prepare(
      `SELECT a.*, u.name AS user_name, u.avatar AS user_avatar, u.role AS user_role
       FROM team_applications a JOIN users u ON u.id = a.user_id
       WHERE a.post_id = ? ORDER BY a.id DESC`,
    )
    .all(postId)
  ok(res, { items: rows })
})

app.post('/api/applications/:id/review', (req, res) => {
  const id = Number(req.params.id)
  const decision = req.body?.decision === 'approved' ? 'approved' : 'rejected'
  const app = db.prepare('SELECT * FROM team_applications WHERE id = ?').get(id)
  if (!app) return fail(res, 404, '申请不存在')
  db.prepare("UPDATE team_applications SET status=?, reviewed_at=? WHERE id=?").run(
    decision,
    new Date().toISOString(),
    id,
  )
  if (decision === 'approved') {
    db.prepare(
      "UPDATE team_posts SET members_now = MIN(members_max, members_now + 1), status = CASE WHEN members_now + 1 >= members_max THEN 'full' ELSE 'open' END WHERE id = ?",
    ).run(app.post_id)
  }
  ok(res, { application: db.prepare('SELECT * FROM team_applications WHERE id = ?').get(id) })
})

/* ---------------- 活动台账：乐观锁版本冲突 ---------------- */

app.get('/api/activities', (req, res) => {
  const guildId = Number(req.query.guildId || 1)
  const items = db
    .prepare('SELECT * FROM activities WHERE guild_id = ? ORDER BY id DESC')
    .all(guildId)
  ok(res, { items })
})

app.patch('/api/activities/:id', (req, res) => {
  const id = Number(req.params.id)
  const row = db.prepare('SELECT * FROM activities WHERE id = ?').get(id)
  if (!row) return fail(res, 404, '活动不存在')

  const expectedVersion = Number(req.body?.version)
  if (!Number.isInteger(expectedVersion)) {
    return fail(res, 400, '缺少 version 字段')
  }
  if (expectedVersion !== row.version) {
    // 冲突：服务端版本为权威版本，前端必须以它为准并标出冲突
    return fail(res, 409, '版本冲突：该活动已被其他人修改', {
      code: 'VERSION_CONFLICT',
      serverVersion: row,
    })
  }

  const fields = ['title', 'status', 'owner', 'progress', 'note', 'kind']
  const sets = []
  const vals = []
  for (const f of fields) {
    if (req.body[f] !== undefined) {
      sets.push(`${f} = ?`)
      vals.push(req.body[f])
    }
  }
  sets.push('version = version + 1', 'updated_at = ?')
  vals.push(new Date().toISOString(), id)
  db.prepare(`UPDATE activities SET ${sets.join(', ')} WHERE id = ?`).run(...vals)
  ok(res, { item: db.prepare('SELECT * FROM activities WHERE id = ?').get(id) })
})

/* ---------------- 重试 / 超时演示接口 ---------------- */

app.get('/api/sim/flaky', (req, res) => {
  const key = req.query.key || 'default'
  const n = (flakyHits.get(key) || 0) + 1
  flakyHits.set(key, n)
  if (n <= 2) {
    return fail(res, 503, `模拟的临时故障（第 ${n} 次请求），请重试`, { code: 'SIM_FLAKY', attempt: n })
  }
  ok(res, { message: '第 3 次请求成功 —— 自动重试生效', attempt: n })
})

app.get('/api/sim/slow', (_req, res) => {
  // 10 秒不响应；客户端 8 秒超时，重试两次后给出失败提示
  setTimeout(() => ok(res, { message: '不应在 8s 超时内到达' }), 10000)
})

app.use((err, _req, res, _next) => {
  console.error('[server error]', err)
  fail(res, 500, err.message || '服务器内部错误')
})

app.listen(5005, () => {
  console.log('🗄️  portal api server: http://localhost:5005  (sqlite: packages/server/data/portal.db)')
})
