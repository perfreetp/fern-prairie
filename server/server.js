/**
 * 本地模拟接口服务（零依赖 Node HTTP + node:sqlite）
 *  - /api/*   排期台全部数据接口，落 SQLite（server/data/raid.db）
 *  - 其他路径 托管 ../dist 前端构建产物（生产单端口运行）
 * 启动：node server/server.js   （默认 127.0.0.1:8787）
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { db, resetDemoData, GUILD_TZ } from './db.js'
import {
  expandSeries,
  buildOverlapConflicts,
  findAvailabilityViolations,
  wallToEpoch,
  zonedParts,
  dateKey,
  addDaysKey,
  todayKeyInTz,
  mondayOfKey,
  uid,
  describeWindows
} from '../shared/schedule-core.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DIST_DIR = path.join(__dirname, '..', 'dist')
const PORT = Number(process.env.PORT || 8791)
const HOST = '127.0.0.1'

/* ------------------------------- 工具 ------------------------------- */

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  })
  res.end(body)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', (c) => {
      raw += c
      if (raw.length > 2_000_000) {
        reject(new Error('请求体过大'))
        req.destroy()
      }
    })
    req.on('end', () => {
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch (e) {
        reject(new Error('JSON 解析失败'))
      }
    })
    req.on('error', reject)
  })
}

function nowIso() {
  return new Date().toISOString()
}

function audit(actor, action, detail) {
  db.prepare(`INSERT INTO audit_log (id, at, actor, action, detail) VALUES (?,?,?,?,?)`)
    .run(uid('log'), nowIso(), actor || 'unknown', action, detail || null)
}

/* ------------------------------- 实例装配 ------------------------------- */

function getUsersMap() {
  const m = new Map()
  for (const u of db.prepare('SELECT * FROM users').all()) m.set(u.id, u)
  return m
}
function getResourcesMap() {
  const m = new Map()
  for (const r of db.prepare('SELECT * FROM resources').all()) m.set(r.id, r)
  return m
}
function getAvailabilityMap() {
  const m = new Map()
  for (const w of db.prepare('SELECT * FROM availability').all()) {
    if (!m.has(w.booster_user_id)) m.set(w.booster_user_id, [])
    m.get(w.booster_user_id).push(w)
  }
  return m
}
function getSignupMap() {
  const m = new Map()
  for (const s of db.prepare('SELECT * FROM signups ORDER BY created_at ASC').all()) {
    const k = `${s.event_id}:${s.instance_key}`
    if (!m.has(k)) m.set(k, [])
    m.get(k).push(s)
  }
  return m
}
function getOverrideMap() {
  const m = new Map()
  for (const o of db.prepare('SELECT * FROM instance_overrides').all()) {
    m.set(`${o.event_id}:${o.instance_key}`, o)
  }
  return m
}

/**
 * 展开 [fromKey,toKey]（查看时区 viewTz 的日期 key，含两端）内的全部实例。
 * 重复规则按各自 rule_tz 展开，再用查看时区的范围 epoch 过滤，跨时区正确。
 */
export function buildInstances(fromKey, toKey, viewTz = GUILD_TZ) {
  const users = getUsersMap()
  const resources = getResourcesMap()
  const avail = getAvailabilityMap()
  const signups = getSignupMap()
  const overrides = getOverrideMap()
  const events = db.prepare('SELECT * FROM events ORDER BY created_at ASC').all()

  const [fy, fm, fd] = fromKey.split('-').map(Number)
  const [ty, tm, td] = toKey.split('-').map(Number)
  const rangeStart = wallToEpoch(fy, fm, fd, 0, 0, viewTz)
  const rangeEnd = wallToEpoch(ty, tm, td, 23, 59, viewTz)

  const instances = []
  for (const ev of events) {
    // 把查看范围换算成规则时区的日期窗（两侧各垫 2 天，防跨时区/跨周边界遗漏）
    const rs = zonedParts(rangeStart, ev.rule_tz)
    const re = zonedParts(rangeEnd, ev.rule_tz)
    const ruleFrom = addDaysKey(dateKey(rs.year, rs.month, rs.day), -2)
    const ruleTo = addDaysKey(dateKey(re.year, re.month, re.day), 2)

    const occs = expandSeries(ev, { fromKey: ruleFrom, toKey: ruleTo })
    for (const occ of occs) {
      const override = overrides.get(`${ev.id}:${occ.key}`)
      let startEpoch = occ.startEpoch
      let endEpoch = occ.endEpoch
      let resourceId = ev.resource_id
      let status = 'normal'
      let note = null

      if (override) {
        if (override.kind === 'cancel') {
          status = 'cancelled'
          note = override.note
        } else if (override.kind === 'reschedule' && override.new_start_utc) {
          startEpoch = Date.parse(override.new_start_utc)
          endEpoch = Date.parse(override.new_end_utc)
          resourceId = override.new_resource_id || ev.resource_id
          status = 'rescheduled'
          note = override.note
        }
      }
      if (endEpoch <= rangeStart || startEpoch > rangeEnd) continue

      const res = resources.get(resourceId)
      const owner = users.get(ev.owner_id)
      const list = signups.get(`${ev.id}:${occ.key}`) || []
      const signed = list.filter((s) => s.status === 'signed')
      const waitlist = list.filter((s) => s.status === 'waitlist')

      instances.push({
        id: `${ev.id}:${occ.key}`,
        eventId: ev.id,
        instanceKey: occ.key,
        title: ev.title,
        description: ev.description,
        color: ev.color,
        resourceId,
        resourceName: res?.name || '未知资源',
        resourceType: res?.type || 'room',
        resourceRefUserId: res?.ref_user_id || null,
        ownerId: ev.owner_id,
        ownerName: owner?.name || '未知',
        ownerColor: owner?.color || '#94a3b8',
        capacity: ev.capacity,
        ruleTz: ev.rule_tz,
        rule: {
          weekdays: JSON.parse(ev.weekdays),
          startMin: ev.start_min,
          durationMin: ev.duration_min,
          intervalWeeks: ev.interval_weeks,
          firstDate: ev.first_date,
          endType: ev.end_type,
          endValue: ev.end_value
        },
        startUtc: new Date(startEpoch).toISOString(),
        endUtc: new Date(endEpoch).toISOString(),
        startEpoch,
        endEpoch,
        status,
        note,
        signupCount: signed.length,
        waitlistCount: waitlist.length,
        signups: list.map((s) => ({
          id: s.id,
          memberName: s.member_name,
          memberRole: s.member_role,
          status: s.status,
          createdAt: s.created_at
        })),
        availabilityWindows:
          res?.type === 'booster' && res.ref_user_id ? avail.get(res.ref_user_id) || [] : []
      })
    }
  }
  instances.sort((a, b) => a.startEpoch - b.startEpoch)
  return instances
}

/** 冲突复审：资源重叠 + 带练员可用时段违规（未来若干周） */
function buildAudit(weeks = 8) {
  const today = todayKeyInTz(GUILD_TZ)
  const from = addDaysKey(today, -3)
  const to = addDaysKey(today, 7 * weeks)
  const instances = buildInstances(from, to, GUILD_TZ)
  const active = instances.filter((i) => i.status !== 'cancelled')

  const conflictMap = buildOverlapConflicts(active)
  const overlapPairs = []
  const seenPair = new Set()
  for (const [id, others] of conflictMap) {
    for (const o of others) {
      const key = [id, o.id].sort().join('|')
      if (seenPair.has(key)) continue
      seenPair.add(key)
      const a = active.find((x) => x.id === id)
      overlapPairs.push({ a: publicInstance(a), b: publicInstance(o) })
    }
  }

  const availabilityIssues = []
  for (const ins of active) {
    if (ins.resourceType !== 'booster') continue
    const windows = ins.availabilityWindows
    const violations = findAvailabilityViolations(ins, windows, GUILD_TZ)
    if (violations.length > 0) {
      const booster = db.prepare('SELECT name FROM users WHERE id=?').get(ins.resourceRefUserId)
      availabilityIssues.push({
        instance: publicInstance(ins),
        boosterName: booster?.name || ins.resourceName,
        windowsText: describeWindows(windows),
        violations
      })
    }
  }
  return { generatedAt: nowIso(), range: { from, to }, overlapPairs, availabilityIssues }
}

/** 去掉不可序列化/冗余字段的实例副本（保留前端需要的全部） */
function publicInstance(i) {
  return {
    id: i.id, eventId: i.eventId, instanceKey: i.instanceKey,
    title: i.title, color: i.color, description: i.description,
    resourceId: i.resourceId, resourceName: i.resourceName, resourceType: i.resourceType,
    resourceRefUserId: i.resourceRefUserId,
    ownerId: i.ownerId, ownerName: i.ownerName, ownerColor: i.ownerColor,
    capacity: i.capacity, ruleTz: i.ruleTz, rule: i.rule,
    startUtc: i.startUtc, endUtc: i.endUtc, startEpoch: i.startEpoch, endEpoch: i.endEpoch,
    status: i.status, note: i.note,
    signupCount: i.signupCount, waitlistCount: i.waitlistCount
  }
}

/* ------------------------------- API 路由 ------------------------------- */

async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean) // ['api', ...]
  const method = req.method

  // GET /api/health
  if (method === 'GET' && url.pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, service: 'raid-planner-api', time: nowIso(), db: 'sqlite' })
  }

  // GET /api/state —— 首屏一次性拉取基础数据
  if (method === 'GET' && url.pathname === '/api/state') {
    return sendJson(res, 200, {
      users: db.prepare(`SELECT * FROM users ORDER BY CASE role WHEN 'admin' THEN 0 ELSE 1 END, created_at`).all(),
      resources: db.prepare('SELECT * FROM resources ORDER BY sort_order').all(),
      availability: db.prepare('SELECT * FROM availability ORDER BY booster_user_id, weekday, start_min').all(),
      events: db.prepare('SELECT * FROM events ORDER BY created_at').all(),
      guildTz: GUILD_TZ
    })
  }

  // GET /api/instances?from=&to=&tz=
  if (method === 'GET' && url.pathname === '/api/instances') {
    const tz = url.searchParams.get('tz') || GUILD_TZ
    const thisMonday = mondayOfKey(todayKeyInTz(tz))
    const from = url.searchParams.get('from') || thisMonday
    const to = url.searchParams.get('to') || addDaysKey(thisMonday, 6)
    try {
      return sendJson(res, 200, { from, to, tz, instances: buildInstances(from, to, tz) })
    } catch (e) {
      return sendJson(res, 400, { error: `展开实例失败：${e.message}` })
    }
  }

  // GET /api/audit?weeks=8
  if (method === 'GET' && url.pathname === '/api/audit') {
    const weeks = Math.min(26, Math.max(1, Number(url.searchParams.get('weeks')) || 8))
    return sendJson(res, 200, buildAudit(weeks))
  }

  // POST /api/seed/reset —— 重置演示数据
  if (method === 'POST' && url.pathname === '/api/seed/reset') {
    const info = resetDemoData()
    audit('admin', 'reset-demo', `重置演示数据，基准周周一=${info.monday}`)
    return sendJson(res, 200, { ok: true, ...info })
  }

  // PUT /api/availability/:boosterId —— 管理员调整带练员可用时段（整组替换）
  const availMatch = url.pathname.match(/^\/api\/availability\/([^/]+)$/)
  if (method === 'PUT' && availMatch) {
    const boosterId = decodeURIComponent(availMatch[1])
    const booster = db.prepare(`SELECT * FROM users WHERE id=? AND role='booster'`).get(boosterId)
    if (!booster) return sendJson(res, 404, { error: '带练员不存在' })
    const body = await readBody(req)
    const windows = Array.isArray(body.windows) ? body.windows : []
    const clean = []
    for (const w of windows) {
      const weekday = Number(w.weekday)
      const startMin = Number(w.startMin)
      const endMin = Number(w.endMin)
      if (!(weekday >= 1 && weekday <= 7)) return sendJson(res, 400, { error: '星期取值非法' })
      if (!Number.isFinite(startMin) || !Number.isFinite(endMin) || startMin < 0 || endMin > 1440 || endMin <= startMin) {
        return sendJson(res, 400, { error: '时段起止非法（需 0–1440 分钟且结束晚于开始）' })
      }
      clean.push({ weekday, startMin, endMin })
    }
    const tx = db.prepare('DELETE FROM availability WHERE booster_user_id=?')
    const ins = db.prepare('INSERT INTO availability (id, booster_user_id, weekday, start_min, end_min) VALUES (?,?,?,?,?)')
    db.exec('BEGIN')
    try {
      tx.run(boosterId)
      for (const w of clean) ins.run(uid('av'), boosterId, w.weekday, w.startMin, w.endMin)
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      return sendJson(res, 500, { error: e.message })
    }
    audit(body.actor || 'admin', 'update-availability', `${booster.name} 的可用时段更新为 ${clean.length} 段`)
    const auditResult = buildAudit(8)
    return sendJson(res, 200, {
      ok: true,
      availability: db.prepare('SELECT * FROM availability WHERE booster_user_id=? ORDER BY weekday, start_min').all(boosterId),
      audit: auditResult
    })
  }

  // POST /api/events —— 新建活动系列（团长拖出时间段后提交）
  if (method === 'POST' && url.pathname === '/api/events') {
    const b = await readBody(req)
    const title = String(b.title || '').trim()
    if (!title) return sendJson(res, 400, { error: '请填写活动标题' })
    if (!b.resourceId || !db.prepare('SELECT id FROM resources WHERE id=?').get(b.resourceId)) {
      return sendJson(res, 400, { error: '请选择有效资源' })
    }
    const ownerId = b.ownerId || 'u-leader-1'
    if (!db.prepare('SELECT id FROM users WHERE id=?').get(ownerId)) return sendJson(res, 400, { error: '负责人不存在' })
    const weekdays = Array.isArray(b.weekdays) && b.weekdays.length ? b.weekdays.map(Number) : [3]
    const payload = normalizeRule(b, weekdays)
    const id = b.id || uid('e')
    db.prepare(
      `INSERT INTO events (id, title, description, resource_id, owner_id, capacity, color,
        rule_tz, weekdays, start_min, duration_min, interval_weeks, first_date, end_type, end_value,
        created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
    ).run(
      id, title, String(b.description || ''), b.resourceId, ownerId,
      Math.max(1, Number(b.capacity) || 20), b.color || '#f59e0b',
      payload.ruleTz, JSON.stringify(weekdays), payload.startMin, payload.durationMin,
      payload.intervalWeeks, payload.firstDate, payload.endType, payload.endValue,
      nowIso(), nowIso()
    )
    audit(b.actor || ownerId, 'create-event', `创建活动「${title}」资源=${b.resourceId} 规则=${JSON.stringify(payload)}`)
    return sendJson(res, 201, { ok: true, id })
  }

  // PUT /api/events/:id —— 编辑系列规则
  const eventMatch = url.pathname.match(/^\/api\/events\/([^/]+)$/)
  if (method === 'PUT' && eventMatch) {
    const id = decodeURIComponent(eventMatch[1])
    const existing = db.prepare('SELECT * FROM events WHERE id=?').get(id)
    if (!existing) return sendJson(res, 404, { error: '活动不存在' })
    const b = await readBody(req)
    const title = String(b.title ?? existing.title).trim()
    const weekdays = Array.isArray(b.weekdays) && b.weekdays.length ? b.weekdays.map(Number) : JSON.parse(existing.weekdays)
    const merged = {
      ...existing,
      ...b,
      startMin: b.startMin ?? existing.start_min,
      durationMin: b.durationMin ?? existing.duration_min,
      intervalWeeks: b.intervalWeeks ?? existing.interval_weeks,
      firstDate: b.firstDate ?? existing.first_date,
      endType: b.endType ?? existing.end_type,
      endValue: b.endValue ?? existing.end_value,
      ruleTz: b.ruleTz ?? existing.rule_tz
    }
    const payload = normalizeRule(merged, weekdays)
    db.prepare(
      `UPDATE events SET title=?, description=?, resource_id=?, owner_id=?, capacity=?, color=?,
        rule_tz=?, weekdays=?, start_min=?, duration_min=?, interval_weeks=?, first_date=?,
        end_type=?, end_value=?, updated_at=? WHERE id=?`
    ).run(
      title, String(b.description ?? existing.description ?? ''),
      b.resourceId ?? existing.resource_id, b.ownerId ?? existing.owner_id,
      Math.max(1, Number(b.capacity ?? existing.capacity) || 20),
      b.color ?? existing.color,
      payload.ruleTz, JSON.stringify(weekdays), payload.startMin, payload.durationMin,
      payload.intervalWeeks, payload.firstDate, payload.endType, payload.endValue, nowIso(), id
    )
    audit(b.actor || existing.owner_id, 'update-event', `编辑活动「${title}」`)
    return sendJson(res, 200, { ok: true, id })
  }

  // DELETE /api/events/:id —— 删除整个系列
  if (method === 'DELETE' && eventMatch) {
    const id = decodeURIComponent(eventMatch[1])
    const ev = db.prepare('SELECT * FROM events WHERE id=?').get(id)
    if (!ev) return sendJson(res, 404, { error: '活动不存在' })
    db.prepare('DELETE FROM signups WHERE event_id=?').run(id)
    db.prepare('DELETE FROM instance_overrides WHERE event_id=?').run(id)
    db.prepare('DELETE FROM events WHERE id=?').run(id)
    audit('leader', 'delete-event', `删除活动系列「${ev.title}」`)
    return sendJson(res, 200, { ok: true })
  }

  // POST /api/instances/:eventId/:key/cancel —— 单实例取消/恢复（不影响规则）
  const cancelMatch = url.pathname.match(/^\/api\/instances\/([^/]+)\/([^/]+)\/cancel$/)
  if (method === 'POST' && cancelMatch) {
    const [, rawEventId, rawKey] = cancelMatch
    const eventId = decodeURIComponent(rawEventId)
    const key = decodeURIComponent(rawKey)
    const b = await readBody(req)
    const ev = db.prepare('SELECT * FROM events WHERE id=?').get(eventId)
    if (!ev) return sendJson(res, 404, { error: '活动不存在' })
    const cancelled = b.cancelled !== false
    const existing = db.prepare('SELECT * FROM instance_overrides WHERE event_id=? AND instance_key=?').get(eventId, key)
    if (cancelled) {
      if (existing) {
        db.prepare(`UPDATE instance_overrides SET kind='cancel', note=?, updated_at=? WHERE id=?`)
          .run(b.note || '该场次单独取消', nowIso(), existing.id)
      } else {
        db.prepare(`INSERT INTO instance_overrides (id, event_id, instance_key, kind, note, updated_at) VALUES (?,?,?,?,?,?)`)
          .run(uid('ov'), eventId, key, 'cancel', b.note || '该场次单独取消', nowIso())
      }
      audit(b.actor || 'leader', 'cancel-instance', `取消「${ev.title}」实例 ${key}`)
    } else if (existing) {
      db.prepare('DELETE FROM instance_overrides WHERE id=?').run(existing.id)
      audit(b.actor || 'leader', 'restore-instance', `恢复「${ev.title}」实例 ${key}`)
    }
    return sendJson(res, 200, { ok: true, cancelled })
  }

  // PUT /api/instances/:eventId/:key —— 拖动单个实例改期/换资源（生成 override）
  const moveMatch = url.pathname.match(/^\/api\/instances\/([^/]+)\/([^/]+)$/)
  if (method === 'PUT' && moveMatch) {
    const [, rawEventId, rawKey] = moveMatch
    const eventId = decodeURIComponent(rawEventId)
    const key = decodeURIComponent(rawKey)
    const b = await readBody(req)
    const ev = db.prepare('SELECT * FROM events WHERE id=?').get(eventId)
    if (!ev) return sendJson(res, 404, { error: '活动不存在' })
    if (!b.startUtc || !b.endUtc || Number.isNaN(Date.parse(b.startUtc))) {
      return sendJson(res, 400, { error: '缺少有效的起止时间' })
    }
    const resourceId = b.resourceId || ev.resource_id
    if (!db.prepare('SELECT id FROM resources WHERE id=?').get(resourceId)) {
      return sendJson(res, 400, { error: '资源不存在' })
    }
    const existing = db.prepare('SELECT * FROM instance_overrides WHERE event_id=? AND instance_key=?').get(eventId, key)
    if (existing) {
      db.prepare(
        `UPDATE instance_overrides SET kind='reschedule', new_start_utc=?, new_end_utc=?, new_resource_id=?, note=?, updated_at=? WHERE id=?`
      ).run(b.startUtc, b.endUtc, resourceId, b.note || '拖动调整单场', nowIso(), existing.id)
    } else {
      db.prepare(
        `INSERT INTO instance_overrides (id, event_id, instance_key, kind, new_start_utc, new_end_utc, new_resource_id, note, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?)`
      ).run(uid('ov'), eventId, key, 'reschedule', b.startUtc, b.endUtc, resourceId, b.note || '拖动调整单场', nowIso())
    }
    audit(b.actor || 'leader', 'move-instance', `移动「${ev.title}」实例 ${key} -> ${b.startUtc} resource=${resourceId}`)
    return sendJson(res, 200, { ok: true })
  }

  // POST /api/signups —— 报名（满员可候补）
  if (method === 'POST' && url.pathname === '/api/signups') {
    const b = await readBody(req)
    const name = String(b.memberName || '').trim()
    if (!name) return sendJson(res, 400, { error: '请填写报名成员名称' })
    const ev = db.prepare('SELECT * FROM events WHERE id=?').get(b.eventId)
    if (!ev) return sendJson(res, 404, { error: '活动不存在' })
    const key = b.instanceKey
    const signedCount = db.prepare(
      `SELECT COUNT(*) AS n FROM signups WHERE event_id=? AND instance_key=? AND status='signed'`
    ).get(ev.id, key).n
    const wantWaitlist = b.status === 'waitlist' || signedCount >= ev.capacity
    if (signedCount >= ev.capacity && !wantWaitlist) {
      return sendJson(res, 409, { error: 'full', full: true, capacity: ev.capacity, signedCount })
    }
    try {
      db.prepare(
        `INSERT INTO signups (id, event_id, instance_key, member_name, member_role, status, created_at)
         VALUES (?,?,?,?,?,?,?)`
      ).run(uid('su'), ev.id, key, name, b.memberRole || 'dps', wantWaitlist ? 'waitlist' : 'signed', nowIso())
    } catch (e) {
      return sendJson(res, 409, { error: 'duplicate', message: '该成员已在名单中' })
    }
    audit(b.actor || 'member', 'signup', `${name} 报名「${ev.title}」${key}（${wantWaitlist ? '候补' : '正式'}）`)
    return sendJson(res, 201, { ok: true, status: wantWaitlist ? 'waitlist' : 'signed', signedCount })
  }

  // DELETE /api/signups/:id
  const signupMatch = url.pathname.match(/^\/api\/signups\/([^/]+)$/)
  if (method === 'DELETE' && signupMatch) {
    const id = decodeURIComponent(signupMatch[1])
    db.prepare('DELETE FROM signups WHERE id=?').run(id)
    return sendJson(res, 200, { ok: true })
  }

  // GET /api/audit-log
  if (method === 'GET' && url.pathname === '/api/audit-log') {
    return sendJson(res, 200, { logs: db.prepare('SELECT * FROM audit_log ORDER BY at DESC LIMIT 50').all() })
  }

  return sendJson(res, 404, { error: '接口不存在', path: url.pathname })
}

/** 规范化表单里的重复规则字段 */
function normalizeRule(b, weekdays) {
  const ruleTz = b.ruleTz || GUILD_TZ
  let startMin = Number(b.startMin)
  let durationMin = Number(b.durationMin)
  if (!Number.isFinite(startMin) || startMin < 0 || startMin > 1439) startMin = 20 * 60
  if (!Number.isFinite(durationMin) || durationMin < 15) durationMin = 120
  let intervalWeeks = Number(b.intervalWeeks) || 1
  if (intervalWeeks < 1) intervalWeeks = 1
  let firstDate = b.firstDate || todayKeyInTz(ruleTz)
  let endType = b.endType || 'weeks'
  let endValue = b.endValue || '4'
  const repeatMode = b.repeatMode // 'none' | 'weekly' | 'biweekly'
  if (repeatMode === 'none') {
    endType = 'count'
    endValue = '1'
    intervalWeeks = 1
  } else if (repeatMode === 'weekly') {
    intervalWeeks = 1
    if (endType === 'count' && !b.endValue) endValue = '4'
  } else if (repeatMode === 'biweekly') {
    intervalWeeks = 2
  }
  if (endType === 'weeks') endValue = String(Math.max(1, Number(endValue) || 4))
  if (endType === 'count') endValue = String(Math.max(1, Number(endValue) || 1))
  if (endType === 'until' && !/^\d{4}-\d{2}-\d{2}$/.test(String(endValue))) {
    endType = 'weeks'
    endValue = '4'
  }
  return { ruleTz, startMin, durationMin, intervalWeeks, firstDate, endType, endValue, weekdays }
}

/* ------------------------------- 静态资源 ------------------------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
}

function serveStatic(req, res, url) {
  if (!fs.existsSync(DIST_DIR)) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
    return res.end('前端尚未构建：请先运行 npm run build，或使用 npm run dev 启动 Vite 开发服务器（/api 已代理到本服务）。')
  }
  let rel = decodeURIComponent(url.pathname)
  if (rel === '/') rel = '/index.html'
  let filePath = path.join(DIST_DIR, rel)
  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403); return res.end('Forbidden')
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA 回退
    filePath = path.join(DIST_DIR, 'index.html')
  }
  const ext = path.extname(filePath).toLowerCase()
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' })
  fs.createReadStream(filePath).pipe(res)
}

/* ------------------------------- 启动 ------------------------------- */

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`)
  // 基础 CORS（开发期 Vite 代理同源，这里留作直连便利）
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') {
    res.writeHead(204); return res.end()
  }
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url)
    } else {
      serveStatic(req, res, url)
    }
  } catch (e) {
    console.error('[server] 处理请求出错:', e)
    if (!res.headersSent) sendJson(res, 500, { error: e.message || '服务器内部错误' })
  }
})

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`[raid-api] 端口 ${PORT} 已被占用。可设置环境变量 PORT=其他端口 后重试，例如：$env:PORT=8800; node server/server.js`)
  } else {
    console.error('[raid-api] 服务启动失败:', e)
  }
  process.exit(1)
})

server.listen(PORT, HOST, () => {
  console.log(`[raid-api] 模拟接口服务已启动: http://${HOST}:${PORT}`)
  console.log(`[raid-api] SQLite: ${path.join(__dirname, 'data', 'raid.db')}`)
  console.log(`[raid-api] 前端产物: ${DIST_DIR} ${fs.existsSync(DIST_DIR) ? '(已构建)' : '(未构建，开发请用 npm run dev)'}`)
})
