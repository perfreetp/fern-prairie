/**
 * 造数脚本：用户 / 公会 / 赛季 / 战榜（每赛季 36 条，足够 5 页游标分页）/
 * 组队帖 / 活动台账。重复执行会重建数据。
 */
import { db, migrate } from './db.js'

migrate()

db.exec(`
  DELETE FROM idempotency_records;
  DELETE FROM team_applications;
  DELETE FROM team_posts;
  DELETE FROM leaderboard_entries;
  DELETE FROM activities;
  DELETE FROM users;
  DELETE FROM guilds;
  DELETE FROM seasons;
  DELETE FROM sqlite_sequence;
`)

const mainGuilds = [
  { id: 1, name: '苍穹之翼', badge: '🦅', level: 18 },
  { id: 2, name: '赤焰军团', badge: '🔥', level: 16 },
  { id: 3, name: '星海守望', badge: '🌊', level: 15 },
  { id: 4, name: '永夜神殿', badge: '🌙', level: 14 },
  { id: 5, name: '机械之心', badge: '⚙️', level: 13 },
  { id: 6, name: '风语者', badge: '🌪️', level: 12 },
]
const extraNames = [
  '雷霆裁决', '白银之手', '暮色回廊', '龙息酒馆', '霜月骑士团', '黑石商会',
  '幽蓝海域', '碎星营地', '红莲教团', '苍狼部族', '星辉学院', '黯影集市',
  '北境号角', '琉璃天阙', '沉沙驿站', '野火盟约', '青竹小筑', '虚数方舟',
  '鎏金王庭', '雾港灯塔', '赤松盟', '白夜观测站', '珊瑚王座', '铁棘要塞',
  '云栖谷', '漩涡酒馆', '琥珀工坊', '苍穹斥候', '暮潮码头', '星铁矿脉',
]
const badges = ['🐉', '🐺', '🦊', '🐻', '🦂', '🐋', '🦖', '🦚', '🦢', '🦩']
// 36 个公会：保证每个赛季的 36 条战榜记录满足 (season_id, guild_id) 唯一约束
const guilds = [
  ...mainGuilds,
  ...extraNames.map((name, i) => ({
    id: 7 + i,
    name,
    badge: badges[i % badges.length],
    level: Math.max(3, 12 - (i % 9)),
  })),
]
db.prepare('INSERT INTO guilds (id,name,badge,level) VALUES (?,?,?,?)')
for (const g of guilds) db.prepare('INSERT INTO guilds (id,name,badge,level) VALUES (?,?,?,?)').run(g.id, g.name, g.badge, g.level)

const users = [
  { id: 1, name: '林晚舟', avatar: '🧙', role: '会长', guild_id: 1 },
  { id: 2, name: '苏破晓', avatar: '🛡️', role: '副会长', guild_id: 2 },
  { id: 3, name: '陆听澜', avatar: '🏹', role: '成员', guild_id: 3 },
]
for (const u of users)
  db.prepare('INSERT INTO users (id,name,avatar,role,guild_id) VALUES (?,?,?,?,?)').run(
    u.id, u.name, u.avatar, u.role, u.guild_id,
  )

const seasons = [
  { id: 'S12', name: 'S12·凛冬破晓', started_on: '2026-11-10', active: 1 },
  { id: 'S11', name: 'S11·深秋远征', started_on: '2026-09-01', active: 0 },
  { id: 'S10', name: 'S10·夏末潮汐', started_on: '2026-07-01', active: 0 },
]
for (const s of seasons)
  db.prepare('INSERT INTO seasons (id,name,started_on,active) VALUES (?,?,?,?)').run(
    s.id, s.name, s.started_on, s.active,
  )

// 每个赛季 36 个公会战榜条目（含真实公会 + 虚拟公会），按总积分/周增量可排序
const insLB = db.prepare(
  'INSERT INTO leaderboard_entries (season_id,guild_id,total_points,weekly_delta,wins,battles) VALUES (?,?,?,?,?,?)',
)
for (const season of seasons) {
  for (let i = 1; i <= 36; i++) {
    const guildId = ((i - 1) % guilds.length) + 1
    const seedBase = season.id === 'S12' ? 0 : season.id === 'S11' ? 400 : 800
    const total = 12800 - i * 217 + seedBase - (i % 5) * 13
    const weekly = 980 - i * 19 + (i % 7) * 11
    insLB.run(
      season.id,
      guildId,
      total,
      weekly,
      Math.max(2, 30 - Math.floor(i / 3)),
      42,
    )
  }
}

const insPost = db.prepare(
  `INSERT INTO team_posts (season_id,guild_id,author_id,title,dungeon,required_power,members_now,members_max,status)
   VALUES (?,?,?,?,?,?,?,?,?)`,
)
const posts = [
  ['S12', 1, 1, '不灭要塞 H 速推来奶来T', '不灭要塞', 18500, 3, 5],
  ['S12', 2, 2, '赤焰开荒团 缺远程输出', '熔火之心', 21000, 4, 6],
  ['S12', 3, 3, '星海日常三连带新', '深渊回廊', 15000, 2, 4],
  ['S12', 4, 1, '永夜神殿冲榜固定队', '永夜圣殿', 23000, 5, 5],
  ['S12', 5, 2, '机械困难 来会机制的', '齿轮工厂', 19800, 1, 5],
  ['S12', 6, 3, '风语摸鱼队 不限装等', '风蚀高地', 12000, 2, 6],
  ['S11', 1, 1, '上赛季遗留成就队', '远古废墟', 16000, 3, 5],
  ['S11', 2, 2, 'S11 收官之战', '冰封王座', 20000, 4, 6],
  ['S10', 3, 3, '怀旧潮汐本补人', '潮汐王座', 14000, 2, 4],
]
for (const p of posts) insPost.run(...p, 'open')

const insAct = db.prepare(
  `INSERT INTO activities (guild_id,season_id,title,kind,status,owner,progress,note,version,updated_at)
   VALUES (?,?,?,?,?,?,?,?,?,?)`,
)
const now = new Date().toISOString()
const activities = [
  [1, 'S12', '周末公会战总动员', '公会战', '进行中', '林晚舟', 62, '已分组，周六 20:00 集合', 1],
  [1, 'S12', '不灭要塞竞速挑战', '副本', '筹备中', '林晚舟', 15, '还差一名治疗', 1],
  [2, 'S12', '熔火之心开荒', '副本', '进行中', '苏破晓', 40, '老三机制练习中', 1],
  [2, 'S12', '季度积分冲刺', '运营', '进行中', '苏破晓', 75, '本周目标进入前三', 1],
  [3, 'S12', '新人带练周', '福利', '未开始', '陆听澜', 0, '准备发放新手补给包', 1],
  [3, 'S11', '深秋篝火晚会', '活动', '已完成', '陆听澜', 100, '参与人数 128，存档留念', 1],
  [4, 'S12', '永夜竞速榜冲击', '公会战', '进行中', '林晚舟', 55, '固定队每晚训练', 1],
  [5, 'S12', '机械工坊教学车', '教学', '筹备中', '苏破晓', 20, '讲义编写中', 1],
]
for (const a of activities) insAct.run(...a, now)

console.log('seed done:', {
  users: users.length,
  guilds: guilds.length,
  seasons: seasons.length,
  leaderboard: db.prepare('SELECT COUNT(*) c FROM leaderboard_entries').get().c,
  posts: db.prepare('SELECT COUNT(*) c FROM team_posts').get().c,
  activities: db.prepare('SELECT COUNT(*) c FROM activities').get().c,
})
