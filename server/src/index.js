import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, planWithItems, computeTotals, saveVersion, recordEvent, snapshotPlan } from './db.js';
import { seed } from './seed.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4180);
const HOST = process.env.HOST || '127.0.0.1';
const app = express();
app.use(cors());
app.use(express.json());

seed();

const CATEGORIES = ['tent', 'sleeping_bag', 'tarp', 'stove'];
const asyncWrap = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ---------- 运维 / 演示辅助 ---------- */

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'campfit-api', time: new Date().toISOString() });
});

// 重置为初始演示数据（验证脚本 / 演示用）：清空业务表后重新种子
app.post('/api/reset-demo', (_req, res) => {
  db.exec(`
    DELETE FROM plan_events;
    DELETE FROM plan_versions;
    DELETE FROM plan_items;
    DELETE FROM plans;
    DELETE FROM equipment;
    DELETE FROM sqlite_sequence;
  `);
  seed();
  res.json({ ok: true, reset: true });
});

/* ---------- 装备库 ---------- */

// GET /api/equipment?category=tent&q=云&withOccupancy=1
app.get('/api/equipment', (req, res) => {
  const { category, q } = req.query;
  let sql = 'SELECT * FROM equipment WHERE 1=1';
  const args = [];
  if (category && CATEGORIES.includes(category)) { sql += ' AND category = ?'; args.push(category); }
  if (q) { sql += ' AND (name LIKE ? OR sku LIKE ? OR brand LIKE ?)'; args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  sql += ' ORDER BY category, id';
  const rows = db.prepare(sql).all(...args);

  // 占用：被“待审核 / 已通过”单引用的装备
  const occ = db.prepare(`
    SELECT pi.equipment_id, p.id AS plan_id, p.code, p.title, p.status, p.stylist, pi.qty
    FROM plan_items pi JOIN plans p ON p.id = pi.plan_id
    WHERE p.status IN ('pending','approved')`).all();
  const occMap = {};
  for (const o of occ) (occMap[o.equipment_id] ||= []).push(o);

  res.json(rows.map(r => ({ ...r, occupied_by: occMap[r.id] || [] })));
});

/* ---------- 搭配单 ---------- */

// GET /api/plans?status=pending
app.get('/api/plans', (req, res) => {
  const { status } = req.query;
  let sql = 'SELECT * FROM plans';
  const args = [];
  if (status) { sql += ' WHERE status = ?'; args.push(status); }
  sql += ' ORDER BY updated_at DESC, id DESC';
  const plans = db.prepare(sql).all(...args);
  res.json(plans.map(p => ({ ...p, ...computeTotals(p.id), item_count: db.prepare('SELECT COUNT(*) c FROM plan_items WHERE plan_id=?').get(p.id).c })));
});

// POST /api/plans  { title, stylist, capacity, season_level, weight_limit_g, budget_limit_cents }
app.post('/api/plans', (req, res) => {
  const b = req.body || {};
  if (!b.title || !b.stylist) return res.status(400).json({ error: 'title 与 stylist 必填' });
  const code = 'PL-2026-' + String(Date.now() % 1000000).padStart(6, '0');
  const info = db.prepare(`INSERT INTO plans (code, title, stylist, capacity, season_level, weight_limit_g, budget_limit_cents)
    VALUES (?,?,?,?,?,?,?)`)
    .run(code, b.title, b.stylist, b.capacity ?? 2, b.season_level ?? 3,
         b.weight_limit_g ?? 20000, b.budget_limit_cents ?? 600000);
  const id = Number(info.lastInsertRowid);
  saveVersion(id, b.stylist, '创建');
  recordEvent(id, 1, 'create', b.stylist, '创建搭配单');
  res.status(201).json(planWithItems(id));
});

// GET /api/plans/:id
app.get('/api/plans/:id', (req, res) => {
  const p = planWithItems(Number(req.params.id));
  if (!p) return res.status(404).json({ error: '搭配单不存在' });
  res.json(p);
});

// PUT /api/plans/:id  —— 更新元信息 + 整单明细（草稿/退回态可编辑）
// body: { title?, capacity?, season_level?, weight_limit_g?, budget_limit_cents?, actor,
//         items: [{equipment_id, qty, note}] }
app.put('/api/plans/:id', (req, res) => {
  const id = Number(req.params.id);
  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(id);
  if (!plan) return res.status(404).json({ error: '搭配单不存在' });
  if (!['draft', 'returned'].includes(plan.status)) {
    return res.status(409).json({ error: `当前状态(${plan.status})不可编辑` });
  }
  const b = req.body || {};
  const actor = b.actor || plan.stylist;

  db.exec('BEGIN');
  try {
    db.prepare(`UPDATE plans SET title=?, capacity=?, season_level=?, weight_limit_g=?,
                budget_limit_cents=?, updated_at=datetime('now','localtime') WHERE id=?`)
      .run(b.title ?? plan.title, b.capacity ?? plan.capacity, b.season_level ?? plan.season_level,
           b.weight_limit_g ?? plan.weight_limit_g, b.budget_limit_cents ?? plan.budget_limit_cents, id);

    if (Array.isArray(b.items)) {
      // 改版重提：清掉旧明细（含退回标记），按新明细重建
      db.prepare('DELETE FROM plan_items WHERE plan_id = ?').run(id);
      const ins = db.prepare('INSERT INTO plan_items (plan_id, equipment_id, qty, note) VALUES (?,?,?,?)');
      for (const it of b.items) {
        if (!it.equipment_id || !(it.qty > 0)) continue;
        ins.run(id, it.equipment_id, it.qty, it.note || '');
      }
      // 编辑后若处于退回态，回到草稿态待重新提交
      if (plan.status === 'returned') {
        db.prepare(`UPDATE plans SET status='draft', updated_at=datetime('now','localtime') WHERE id=?`).run(id);
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  recordEvent(id, plan.version, 'update', actor, '编辑搭配单');
  res.json(planWithItems(id));
});

// POST /api/plans/:id/submit  { actor }
app.post('/api/plans/:id/submit', (req, res) => {
  const id = Number(req.params.id);
  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(id);
  if (!plan) return res.status(404).json({ error: '搭配单不存在' });
  if (!['draft', 'returned'].includes(plan.status)) {
    return res.status(409).json({ error: `当前状态(${plan.status})不可提交` });
  }
  const cnt = db.prepare('SELECT COUNT(*) c FROM plan_items WHERE plan_id=?').get(id).c;
  if (cnt === 0) return res.status(400).json({ error: '空搭配单不能提交' });

  const actor = (req.body || {}).actor || plan.stylist;
  // 曾经提交/退回过的单再次提交 → 版本号 +1
  const submittedBefore = db.prepare(
    `SELECT COUNT(*) c FROM plan_events WHERE plan_id=? AND action IN ('submit','resubmit')`).get(id).c > 0;
  const isResubmit = submittedBefore;
  const newVersion = isResubmit ? plan.version + 1 : plan.version;
  db.prepare(`UPDATE plans SET status='pending', version=?, updated_at=datetime('now','localtime') WHERE id=?`)
    .run(newVersion, id);
  saveVersion(id, actor, isResubmit ? '改版重提' : '提交审核');
  recordEvent(id, newVersion, isResubmit ? 'resubmit' : 'submit', actor, isResubmit ? `改版重提 → v${newVersion}` : '提交审核');
  res.json(planWithItems(id));
});

// POST /api/plans/:id/approve  { actor }
app.post('/api/plans/:id/approve', (req, res) => {
  const id = Number(req.params.id);
  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(id);
  if (!plan) return res.status(404).json({ error: '搭配单不存在' });
  if (plan.status !== 'pending') return res.status(409).json({ error: '仅待审核单可通过' });
  const actor = (req.body || {}).actor || '店长';
  db.prepare(`UPDATE plans SET status='approved', updated_at=datetime('now','localtime') WHERE id=?`).run(id);
  db.prepare(`UPDATE plan_items SET item_status='ok', return_reason='' WHERE plan_id=?`).run(id);
  saveVersion(id, actor, '整单通过');
  recordEvent(id, plan.version, 'approve', actor, '整单通过');
  res.json(planWithItems(id));
});

// POST /api/plans/:id/return  { actor, items: [{item_id|equipment_id, reason}], reason? }
// items 为空 → 整单退回（需 reason）
app.post('/api/plans/:id/return', (req, res) => {
  const id = Number(req.params.id);
  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(id);
  if (!plan) return res.status(404).json({ error: '搭配单不存在' });
  if (plan.status !== 'pending') return res.status(409).json({ error: '仅待审核单可退回' });

  const b = req.body || {};
  const actor = b.actor || '店长';
  const items = Array.isArray(b.items) ? b.items : [];
  db.exec('BEGIN');
  try {
    if (items.length === 0) {
      if (!b.reason) { db.exec('ROLLBACK'); return res.status(400).json({ error: '整单退回需填写原因' }); }
      db.prepare(`UPDATE plan_items SET item_status='returned', return_reason=? WHERE plan_id=?`)
        .run(b.reason, id);
    } else {
      const mark = db.prepare(`UPDATE plan_items SET item_status='returned', return_reason=?
                               WHERE plan_id=? AND (id=? OR equipment_id=?)`);
      const keep = db.prepare(`UPDATE plan_items SET item_status='ok', return_reason='' WHERE plan_id=?`);
      keep.run(id);
      for (const it of items) {
        const key = it.item_id ?? it.equipment_id;
        if (!it.reason) { db.exec('ROLLBACK'); return res.status(400).json({ error: '每个退回项都需填写原因' }); }
        mark.run(it.reason, id, key, key);
      }
    }
    db.prepare(`UPDATE plans SET status='returned', updated_at=datetime('now','localtime') WHERE id=?`).run(id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }

  const detail = items.length === 0 ? `整单退回：${b.reason}` : `逐项退回 ${items.length} 件`;
  saveVersion(id, actor, detail);
  recordEvent(id, plan.version, 'return', actor, detail);
  res.json(planWithItems(id));
});

/* ---------- 版本 / 快照 / 时间线 ---------- */

// GET /api/plans/:id/versions
app.get('/api/plans/:id/versions', (req, res) => {
  const id = Number(req.params.id);
  const rows = db.prepare(`SELECT id, version, changed_by, change_note, created_at
                           FROM plan_versions WHERE plan_id=? ORDER BY version DESC`).all(id);
  res.json(rows);
});

// GET /api/plans/:id/versions/:v  → 快照（含与上一版 diff）
app.get('/api/plans/:id/versions/:v', (req, res) => {
  const id = Number(req.params.id);
  const v = Number(req.params.v);
  const row = db.prepare('SELECT * FROM plan_versions WHERE plan_id=? AND version=?').get(id, v);
  if (!row) return res.status(404).json({ error: '版本不存在' });
  const snap = JSON.parse(row.snapshot);
  const prevRow = db.prepare('SELECT snapshot FROM plan_versions WHERE plan_id=? AND version<? ORDER BY version DESC LIMIT 1').get(id, v);
  const prev = prevRow ? JSON.parse(prevRow.snapshot) : null;

  // diff：added / removed / qty_changed
  let diff = null;
  if (prev) {
    const curMap = new Map(snap.items.map(i => [i.equipment_id, i]));
    const prevMap = new Map(prev.items.map(i => [i.equipment_id, i]));
    const added = [], removed = [], qty_changed = [];
    for (const [eid, cur] of curMap) {
      if (!prevMap.has(eid)) added.push(cur);
      else if (prevMap.get(eid).qty !== cur.qty) qty_changed.push({ ...cur, prev_qty: prevMap.get(eid).qty });
    }
    for (const [eid, old] of prevMap) if (!curMap.has(eid)) removed.push(old);
    diff = { added, removed, qty_changed, prev_meta: prev.meta, prev_version: v - 1 };
  }
  res.json({ ...row, snapshot: snap, prev, diff });
});

// GET /api/plans/:id/events
app.get('/api/plans/:id/events', (req, res) => {
  const rows = db.prepare('SELECT * FROM plan_events WHERE plan_id=? ORDER BY id DESC').all(Number(req.params.id));
  res.json(rows);
});

/* ---------- 未知 /api 路由 ---------- */
app.use('/api', (req, res) => {
  res.status(404).json({ error: `接口不存在: ${req.method} ${req.path}` });
});

/* ---------- 生产态：同源托管 web/dist（构建后 npm start 单端口即可访问） ---------- */
const distDir = path.resolve(__dirname, '..', '..', 'web', 'dist');
if (fs.existsSync(path.join(distDir, 'index.html'))) {
  app.use(express.static(distDir));
  // SPA history 路由回退（非 /api 的 GET 一律返回 index.html）
  app.get(/^\/(?!api\/).*/, (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
  console.log(`📦 已托管前端构建产物: ${distDir}`);
} else {
  console.log('ℹ️ 未发现 web/dist，仅提供 API；开发态请运行 npm run web（Vite 4181）');
}

/* ---------- 错误处理 ---------- */
app.use((err, req, res, _next) => {
  console.error(err);
  res.status(500).json({ error: err.message || '服务器内部错误' });
});

app.listen(PORT, HOST, () => {
  console.log(`⛺ CampFit 模拟接口服务已启动: http://${HOST}:${PORT}`);
});
