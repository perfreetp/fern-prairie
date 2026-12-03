import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data.sqlite');

export const db = new DatabaseSync(DB_PATH);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS equipment (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  sku           TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  category      TEXT NOT NULL CHECK (category IN ('tent','sleeping_bag','tarp','stove')),
  brand         TEXT NOT NULL DEFAULT '',
  weight_g      INTEGER NOT NULL,
  price_cents   INTEGER NOT NULL,
  capacity      INTEGER NOT NULL DEFAULT 1,      -- 适用人数
  season_level  INTEGER NOT NULL DEFAULT 3,      -- 季节档位 1~4 (1=夏季 4=四季/严冬)
  stock         INTEGER NOT NULL DEFAULT 0,
  color         TEXT NOT NULL DEFAULT '#5b8c5a'
);

CREATE TABLE IF NOT EXISTS plans (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  code               TEXT NOT NULL UNIQUE,
  title              TEXT NOT NULL,
  stylist            TEXT NOT NULL,              -- 搭配师
  status             TEXT NOT NULL DEFAULT 'draft'
                     CHECK (status IN ('draft','pending','approved','returned')),
  capacity           INTEGER NOT NULL DEFAULT 2, -- 适用人数
  season_level       INTEGER NOT NULL DEFAULT 3, -- 季节档位
  weight_limit_g     INTEGER NOT NULL DEFAULT 20000,
  budget_limit_cents INTEGER NOT NULL DEFAULT 600000,
  version            INTEGER NOT NULL DEFAULT 1,
  created_at         TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS plan_items (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id       INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  equipment_id  INTEGER NOT NULL REFERENCES equipment(id),
  qty           INTEGER NOT NULL DEFAULT 1 CHECK (qty > 0),
  note          TEXT NOT NULL DEFAULT '',
  item_status   TEXT NOT NULL DEFAULT 'ok' CHECK (item_status IN ('ok','returned')),
  return_reason TEXT NOT NULL DEFAULT '',
  UNIQUE (plan_id, equipment_id)
);

CREATE TABLE IF NOT EXISTS plan_versions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id     INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  version     INTEGER NOT NULL,
  snapshot    TEXT NOT NULL,                     -- JSON: {meta, items[]}
  changed_by  TEXT NOT NULL,
  change_note TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  UNIQUE (plan_id, version)
);

CREATE TABLE IF NOT EXISTS plan_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  plan_id    INTEGER NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  version    INTEGER NOT NULL,
  action     TEXT NOT NULL,                      -- create/update/submit/approve/return/resubmit
  actor      TEXT NOT NULL,
  detail     TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_plan_items_plan ON plan_items(plan_id);
CREATE INDEX IF NOT EXISTS idx_plan_items_equip ON plan_items(equipment_id);
CREATE INDEX IF NOT EXISTS idx_plans_status ON plans(status);
`);

export function computeTotals(planId) {
  const rows = db.prepare(`
    SELECT pi.id AS item_id, pi.qty, e.weight_g, e.price_cents
    FROM plan_items pi JOIN equipment e ON e.id = pi.equipment_id
    WHERE pi.plan_id = ?`).all(planId);
  let weight = 0, price = 0;
  for (const r of rows) {
    weight += r.weight_g * r.qty;
    price += r.price_cents * r.qty;
  }
  return { total_weight_g: weight, total_price_cents: price };
}

export function planWithItems(planId) {
  const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(planId);
  if (!plan) return null;
  const items = db.prepare(`
    SELECT pi.id, pi.equipment_id, pi.qty, pi.note, pi.item_status, pi.return_reason,
           e.sku, e.name, e.category, e.brand, e.weight_g, e.price_cents,
           e.capacity, e.season_level, e.stock, e.color
    FROM plan_items pi JOIN equipment e ON e.id = pi.equipment_id
    WHERE pi.plan_id = ? ORDER BY pi.id`).all(planId);
  const totals = computeTotals(planId);
  return { ...plan, items, ...totals };
}

export function snapshotPlan(planId) {
  const p = planWithItems(planId);
  return {
    meta: {
      title: p.title, stylist: p.stylist, capacity: p.capacity,
      season_level: p.season_level, weight_limit_g: p.weight_limit_g,
      budget_limit_cents: p.budget_limit_cents,
      total_weight_g: p.total_weight_g, total_price_cents: p.total_price_cents,
    },
    items: p.items.map(i => ({
      equipment_id: i.equipment_id, sku: i.sku, name: i.name, category: i.category,
      qty: i.qty, weight_g: i.weight_g, price_cents: i.price_cents,
      note: i.note, item_status: i.item_status, return_reason: i.return_reason,
    })),
  };
}

export function recordEvent(planId, version, action, actor, detail = '') {
  db.prepare('INSERT INTO plan_events (plan_id, version, action, actor, detail) VALUES (?,?,?,?,?)')
    .run(planId, version, action, actor, detail);
}

export function saveVersion(planId, actor, note = '') {
  const plan = db.prepare('SELECT version FROM plans WHERE id = ?').get(planId);
  const snap = JSON.stringify(snapshotPlan(planId));
  db.prepare(`INSERT INTO plan_versions (plan_id, version, snapshot, changed_by, change_note)
              VALUES (?,?,?,?,?)
              ON CONFLICT(plan_id, version) DO UPDATE SET
                snapshot = excluded.snapshot,
                changed_by = excluded.changed_by,
                change_note = excluded.change_note,
                created_at = datetime('now','localtime')`)
    .run(planId, plan.version, snap, actor, note);
  return plan.version;
}
