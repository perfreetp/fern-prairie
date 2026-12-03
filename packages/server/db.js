/**
 * SQLite 数据访问层。
 * 使用 Node 26 内置 node:sqlite（DatabaseSync），数据持久化到本地文件，
 * 无需原生模块编译；WAL 模式保证读写并发不锁库。
 */
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
mkdirSync(join(__dirname, 'data'), { recursive: true })

export const db = new DatabaseSync(join(__dirname, 'data', 'portal.db'))
db.exec('PRAGMA journal_mode = WAL')
db.exec('PRAGMA foreign_keys = ON')

export function migrate() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      avatar TEXT NOT NULL,
      role TEXT NOT NULL,
      guild_id INTEGER
    );

    CREATE TABLE IF NOT EXISTS guilds (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      badge TEXT NOT NULL,
      level INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS seasons (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      started_on TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS leaderboard_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      season_id TEXT NOT NULL,
      guild_id INTEGER NOT NULL,
      total_points INTEGER NOT NULL,
      weekly_delta INTEGER NOT NULL,
      wins INTEGER NOT NULL,
      battles INTEGER NOT NULL,
      UNIQUE(season_id, guild_id)
    );

    CREATE TABLE IF NOT EXISTS team_posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      season_id TEXT NOT NULL,
      guild_id INTEGER NOT NULL,
      author_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      dungeon TEXT NOT NULL,
      required_power INTEGER NOT NULL,
      members_now INTEGER NOT NULL,
      members_max INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'open'
    );

    CREATE TABLE IF NOT EXISTS team_applications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      message TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      reviewed_at TEXT,
      idempotency_key TEXT,
      UNIQUE(post_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id INTEGER NOT NULL,
      season_id TEXT NOT NULL,
      title TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      owner TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL
    );

    -- 幂等键去重表：同一 key 的 POST 只落一次
    CREATE TABLE IF NOT EXISTS idempotency_records (
      idempotency_key TEXT PRIMARY KEY,
      response_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `)
}
