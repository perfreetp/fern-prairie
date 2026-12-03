/**
 * SQLite 数据层 + 演示种子数据
 * 使用 Node 内置 node:sqlite（无需原生编译）。
 * 数据库文件：server/data/raid.db（首次启动自动创建并播种）。
 */
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  todayKeyInTz,
  mondayOfKey,
  addDaysKey,
  uid
} from '../shared/schedule-core.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
export const DATA_DIR = path.join(__dirname, 'data')
export const DB_PATH = path.join(DATA_DIR, 'raid.db')
export const GUILD_TZ = 'Asia/Shanghai'

fs.mkdirSync(DATA_DIR, { recursive: true })

export const db = new DatabaseSync(DB_PATH)
db.exec('PRAGMA journal_mode = WAL;')
db.exec('PRAGMA foreign_keys = ON;')

/* ------------------------------- 表结构 ------------------------------- */

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('leader','booster','admin')),
  title TEXT,
  color TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS resources (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('room','voice','booster')),
  name TEXT NOT NULL,
  ref_user_id TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS availability (
  id TEXT PRIMARY KEY,
  booster_user_id TEXT NOT NULL,
  weekday INTEGER NOT NULL CHECK(weekday BETWEEN 1 AND 7),
  start_min INTEGER NOT NULL,
  end_min INTEGER NOT NULL,
  UNIQUE(booster_user_id, weekday, start_min, end_min)
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  resource_id TEXT NOT NULL REFERENCES resources(id),
  owner_id TEXT NOT NULL REFERENCES users(id),
  capacity INTEGER NOT NULL DEFAULT 20,
  color TEXT,
  rule_tz TEXT NOT NULL DEFAULT 'Asia/Shanghai',
  weekdays TEXT NOT NULL,
  start_min INTEGER NOT NULL,
  duration_min INTEGER NOT NULL,
  interval_weeks INTEGER NOT NULL DEFAULT 1,
  first_date TEXT NOT NULL,
  end_type TEXT NOT NULL DEFAULT 'weeks',
  end_value TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS instance_overrides (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  instance_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('cancel','reschedule')),
  new_start_utc TEXT,
  new_end_utc TEXT,
  new_resource_id TEXT,
  note TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(event_id, instance_key)
);

CREATE TABLE IF NOT EXISTS signups (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL,
  instance_key TEXT NOT NULL,
  member_name TEXT NOT NULL,
  member_role TEXT,
  status TEXT NOT NULL DEFAULT 'signed',
  created_at TEXT NOT NULL,
  UNIQUE(event_id, instance_key, member_name)
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  at TEXT NOT NULL,
  actor TEXT,
  action TEXT NOT NULL,
  detail TEXT
);
`)

/* ------------------------------- 种子数据 ------------------------------- */

const MEMBER_POOL = [
  '奶茶三分糖', '暗影舞步', '铁锅炖自己', '月见草', '北风行', '糖炒栗子',
  '黑曜', '喵喵剑', '边境牧羊犬', '夏洛克', '五花肉', '青柠味汽水',
  '孤狼', '数据流', '奶量惊人', '闪电泡芙', '夜航船', '山风',
  '橘子海', '质子', '云端漫步者', '咸鱼翻身', '萤火虫', '铁板鱿鱼'
]
const ROLE_POOL = ['tank', 'healer', 'dps', 'dps', 'dps', 'healer', 'dps', 'tank']

function nowIso() {
  return new Date().toISOString()
}

function seedSignups(eventId, key, count, { waitlist = 0, offset = 0 } = {}) {
  const ins = db.prepare(
    `INSERT OR IGNORE INTO signups (id, event_id, instance_key, member_name, member_role, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'signed', ?)`
  )
  for (let i = 0; i < count; i++) {
    const name = MEMBER_POOL[(offset + i) % MEMBER_POOL.length]
    ins.run(uid('su'), eventId, key, name, ROLE_POOL[(offset + i) % ROLE_POOL.length], nowIso())
  }
  const wl = db.prepare(
    `INSERT OR IGNORE INTO signups (id, event_id, instance_key, member_name, member_role, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'waitlist', ?)`
  )
  for (let i = 0; i < waitlist; i++) {
    const name = MEMBER_POOL[(offset + count + i) % MEMBER_POOL.length]
    wl.run(uid('su'), eventId, key, name, 'dps', nowIso())
  }
}

export function resetDemoData() {
  db.exec('DELETE FROM signups; DELETE FROM instance_overrides; DELETE FROM events; DELETE FROM availability; DELETE FROM resources; DELETE FROM users; DELETE FROM audit_log;')

  const today = todayKeyInTz(GUILD_TZ)
  const mon = mondayOfKey(today)
  const d = (i) => addDaysKey(mon, i) // 本周一 + i 天

  const insertUser = db.prepare(
    `INSERT INTO users (id, name, role, title, color, created_at) VALUES (?,?,?,?,?,?)`
  )
  const users = [
    ['u-admin', '苏管事', 'admin', '公会管理员', '#94a3b8'],
    ['u-leader-1', '林远征', 'leader', '一团团长', '#f59e0b'],
    ['u-leader-2', '顾长歌', 'leader', '二团团长', '#38bdf8'],
    ['u-booster-1', '夜小猫', 'booster', '带练员 · 主力', '#34d399'],
    ['u-booster-2', '铁壁阿盾', 'booster', '带练员 · T 位', '#a78bfa'],
    ['u-booster-3', '风语者', 'booster', '带练员 · 输出', '#f472b6']
  ]
  for (const [id, name, role, title, color] of users) {
    insertUser.run(id, name, role, title, color, nowIso())
  }

  const insertRes = db.prepare(
    `INSERT INTO resources (id, type, name, ref_user_id, sort_order, created_at) VALUES (?,?,?,?,?,?)`
  )
  const resources = [
    ['r-room-1', 'room', '训练室 · 甲', null, 1],
    ['r-room-2', 'room', '训练室 · 乙', null, 2],
    ['r-voice-1', 'voice', '语音频道 · 一团', null, 3],
    ['r-voice-2', 'voice', '语音频道 · 二团', null, 4],
    ['r-booster-1', 'booster', '带练员 · 夜小猫', 'u-booster-1', 5],
    ['r-booster-2', 'booster', '带练员 · 铁壁阿盾', 'u-booster-2', 6],
    ['r-booster-3', 'booster', '带练员 · 风语者', 'u-booster-3', 7]
  ]
  for (const [id, type, name, ref, sort] of resources) {
    insertRes.run(id, type, name, ref, sort, nowIso())
  }

  // 带练员周可用时段（按公会时区 Asia/Shanghai 的墙钟）
  const insertAvail = db.prepare(
    `INSERT INTO availability (id, booster_user_id, weekday, start_min, end_min) VALUES (?,?,?,?,?)`
  )
  const avail = {
    'u-booster-1': [
      [1, 19 * 60, 23 * 60], [2, 19 * 60, 23 * 60], [3, 19 * 60, 23 * 60],
      [4, 19 * 60, 23 * 60], [5, 19 * 60, 23 * 60],
      [6, 14 * 60, 24 * 60], [7, 14 * 60, 22 * 60]
    ],
    'u-booster-2': [
      [2, 20 * 60, 23 * 60 + 30], [4, 20 * 60, 23 * 60 + 30],
      [6, 10 * 60, 18 * 60], [7, 10 * 60, 16 * 60]
    ],
    'u-booster-3': [
      [1, 18 * 60, 22 * 60], [3, 18 * 60, 22 * 60], [5, 18 * 60, 22 * 60],
      [7, 10 * 60, 16 * 60]
    ]
  }
  for (const [boosterId, windows] of Object.entries(avail)) {
    for (const [weekday, startMin, endMin] of windows) {
      insertAvail.run(uid('av'), boosterId, weekday, startMin, endMin)
    }
  }

  const insertEvent = db.prepare(
    `INSERT INTO events (id, title, description, resource_id, owner_id, capacity, color,
       rule_tz, weekdays, start_min, duration_min, interval_weeks, first_date,
       end_type, end_value, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
  )
  const events = [
    {
      id: 'e-emerald', title: '翡翠梦境 · 首通团', color: '#f59e0b',
      desc: '每周三、周六晚开荒翡翠梦境，目标四周内首通。要求自带合剂与附魔。',
      resource: 'r-voice-1', owner: 'u-leader-1', capacity: 20,
      tz: GUILD_TZ, weekdays: [3, 6], start: 20 * 60, dur: 150, interval: 1,
      first: d(2), endType: 'weeks', endValue: '4'
    },
    {
      id: 'e-cdclear', title: '宝库清CD · 固定团', color: '#38bdf8',
      desc: '周五晚清宝库 CD，固定班底，进度稳定。',
      resource: 'r-room-1', owner: 'u-leader-2', capacity: 16,
      tz: GUILD_TZ, weekdays: [5], start: 20 * 60 + 30, dur: 150, interval: 1,
      first: d(4), endType: 'weeks', endValue: '6'
    },
    {
      id: 'e-mplus', title: '大秘境冲层车队', color: '#fb7185',
      desc: '周五晚大秘境冲层，与清CD 时段相邻，注意训练室冲突。',
      resource: 'r-room-1', owner: 'u-leader-1', capacity: 8,
      tz: GUILD_TZ, weekdays: [5], start: 21 * 60, dur: 90, interval: 1,
      first: d(4), endType: 'weeks', endValue: '4'
    },
    {
      id: 'e-coach-mon', title: '新手教学 · 夜小猫专场', color: '#34d399',
      desc: '周一晚新手带练，小班教学，名额有限。',
      resource: 'r-booster-1', owner: 'u-leader-2', capacity: 6,
      tz: GUILD_TZ, weekdays: [1], start: 19 * 60 + 30, dur: 120, interval: 1,
      first: d(0), endType: 'weeks', endValue: '8'
    },
    {
      id: 'e-tank', title: 'T 位特训 · 阿盾', color: '#a78bfa',
      desc: '周六晚 T 位拉怪路线特训。注意：阿盾周六白天才有空，晚上时段需要管理员调整。',
      resource: 'r-booster-2', owner: 'u-leader-2', capacity: 4,
      tz: GUILD_TZ, weekdays: [6], start: 20 * 60, dur: 120, interval: 1,
      first: d(5), endType: 'weeks', endValue: '6'
    },
    {
      id: 'e-sun速通', title: '周日晨练 · 副本速通', color: '#22d3ee',
      desc: '周日上午速通日常本，适合周末早起的成员。',
      resource: 'r-booster-2', owner: 'u-leader-1', capacity: 8,
      tz: GUILD_TZ, weekdays: [7], start: 10 * 60 + 30, dur: 120, interval: 1,
      first: d(6), endType: 'weeks', endValue: '4'
    },
    {
      id: 'e-dps', title: 'DPS 提升课 · 风语者', color: '#f472b6',
      desc: '周三晚输出循环与装备搭配教学。',
      resource: 'r-booster-3', owner: 'u-leader-1', capacity: 5,
      tz: GUILD_TZ, weekdays: [3], start: 19 * 60, dur: 120, interval: 1,
      first: d(2), endType: 'weeks', endValue: '4'
    },
    {
      id: 'e-uslink', title: '美服联动团 · 跨时区场', color: '#818cf8',
      desc: '与美服公会联动，按纽约当地时间周六晚八点开局。切换查看时区可验证时间重算。',
      resource: 'r-voice-2', owner: 'u-leader-1', capacity: 25,
      tz: 'America/New_York', weekdays: [6], start: 20 * 60, dur: 150, interval: 1,
      first: d(5), endType: 'weeks', endValue: '3'
    },
    {
      id: 'e-hardcore-bi', title: '隔周硬核 · 地狱难度', color: '#f97316',
      desc: '隔周周四晚硬核难度，共四场，节奏紧凑。',
      resource: 'r-room-2', owner: 'u-leader-2', capacity: 20,
      tz: GUILD_TZ, weekdays: [4], start: 21 * 60, dur: 150, interval: 2,
      first: d(3), endType: 'count', endValue: '4'
    },
    {
      id: 'e-satwild', title: '周六晚 · 野队综合团', color: '#facc15',
      desc: '周六晚灵活野队，与首通团共用一团语音频道，需错开或协调。',
      resource: 'r-voice-1', owner: 'u-leader-2', capacity: 30,
      tz: GUILD_TZ, weekdays: [6], start: 21 * 60 + 30, dur: 120, interval: 1,
      first: d(5), endType: 'weeks', endValue: '3'
    }
  ]
  for (const e of events) {
    insertEvent.run(
      e.id, e.title, e.desc, e.resource, e.owner, e.capacity, e.color,
      e.tz, JSON.stringify(e.weekdays), e.start, e.dur, e.interval,
      e.first, e.endType, e.endValue, nowIso(), nowIso()
    )
  }

  // 单实例取消：翡翠梦境第 3 个周三（规则本身保留）
  const cancelKey = addDaysKey(d(2), 14) // 首周三 +2 周
  db.prepare(
    `INSERT INTO instance_overrides (id, event_id, instance_key, kind, note, updated_at)
     VALUES (?, 'e-emerald', ?, 'cancel', '团长临时有事，本场取消，系列规则不变', ?)`
  ).run(uid('ov'), cancelKey, nowIso())

  // 报名名单（挂在具体实例上）
  seedSignups('e-emerald', d(5), 20, { waitlist: 1 })          // 本周六首通团：满员 + 1 候补
  seedSignups('e-emerald', d(2), 15)                          // 本周三已过场
  seedSignups('e-cdclear', d(4), 12)                          // 今晚清CD
  seedSignups('e-mplus', d(4), 5)                             // 今晚冲层
  seedSignups('e-coach-mon', addDaysKey(d(0), 7), 6)          // 下周一教学：满员
  seedSignups('e-tank', d(5), 3)
  seedSignups('e-sun速通', d(6), 4)
  seedSignups('e-dps', d(2), 2)
  seedSignups('e-uslink', d(5), 8)
  seedSignups('e-hardcore-bi', d(3), 10)
  seedSignups('e-satwild', d(5), 7)

  db.prepare(`INSERT INTO audit_log (id, at, actor, action, detail) VALUES (?,?,?,?,?)`)
    .run(uid('log'), nowIso(), 'system', 'seed', `演示数据已播种，基准周周一=${mon}`)

  return { today, monday: mon, cancelKey }
}

// 首次启动：空库则播种
const userCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n
if (userCount === 0) {
  resetDemoData()
  console.log('[db] 首次启动，已写入演示数据 ->', DB_PATH)
}
