/**
 * 排期核心纯逻辑（前后端共享，无任何运行时依赖）
 *
 * 时间约定：
 *  - 数据库与接口传输一律使用 UTC ISO 字符串 / epoch 毫秒；
 *  - 重复规则用「规则时区 rule_tz 下的墙钟时间」描述（如每周三/六 20:00，Asia/Shanghai）；
 *  - 周历网格按「查看时区 viewTz 的墙钟坐标」布局，DST 切换也不会让日期漂移；
 *  - 所有冲突判定都在绝对时间（epoch）上进行，与时区显示无关。
 */

export const WEEKDAY_NAMES = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']
export const WEEKDAY_SHORT = ['', '一', '二', '三', '四', '五', '六', '日']

export const TZ_PRESETS = [
  { id: 'Asia/Shanghai', label: '北京 / 上海' },
  { id: 'Asia/Hong_Kong', label: '香港' },
  { id: 'Asia/Singapore', label: '新加坡' },
  { id: 'Asia/Tokyo', label: '东京' },
  { id: 'Asia/Seoul', label: '首尔' },
  { id: 'Europe/London', label: '伦敦' },
  { id: 'Europe/Berlin', label: '柏林 / 巴黎' },
  { id: 'America/New_York', label: '纽约' },
  { id: 'America/Chicago', label: '芝加哥' },
  { id: 'America/Los_Angeles', label: '洛杉矶' },
  { id: 'UTC', label: 'UTC' }
]

export const DEFAULT_TZ = 'Asia/Shanghai'
export const SNAP_MIN = 15 // 拖拽吸附粒度（分钟）

/* ---------------- 时区墙钟换算（基于 Intl，带 DST 修正） ---------------- */

const dtfCache = new Map()
function zonedFormatter(tz) {
  let f = dtfCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short'
    })
    dtfCache.set(tz, f)
  }
  return f
}

const WD_ABBR = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }

/** 取某一绝对时刻在指定时区下的墙钟分量（weekday: 1=周一 … 7=周日） */
export function zonedParts(epochMs, tz) {
  const parts = zonedFormatter(tz).formatToParts(new Date(epochMs))
  const val = (type) => parts.find((p) => p.type === type)?.value
  let hour = Number(val('hour'))
  if (hour === 24) hour = 0 // 个别 ICU 版本在午夜返回 24
  return {
    year: Number(val('year')),
    month: Number(val('month')),
    day: Number(val('day')),
    hour,
    minute: Number(val('minute')),
    second: Number(val('second') || 0),
    weekday: WD_ABBR[val('weekday')] || 1
  }
}

/** 某时刻在 tz 下相对 UTC 的偏移分钟数 */
export function tzOffsetMinutes(epochMs, tz) {
  const p = zonedParts(epochMs, tz)
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return Math.round((wallAsUtc - epochMs) / 60000)
}

/** 把某时区下的墙钟日期时间还原为 epoch 毫秒（两次迭代收敛，兼容 DST） */
export function wallToEpoch(y, m, d, hh, mm, tz) {
  const naive = Date.UTC(y, m - 1, d, hh || 0, mm || 0, 0)
  let epoch = naive - tzOffsetMinutes(naive, tz) * 60000
  const off2 = tzOffsetMinutes(epoch, tz)
  epoch = naive - off2 * 60000
  return epoch
}

/* ---------------- 日期 key（YYYY-MM-DD，纯日历运算，与时区无关） ---------------- */

export function pad2(n) {
  return String(n).padStart(2, '0')
}

export function dateKey(y, m, d) {
  return `${y}-${pad2(m)}-${pad2(d)}`
}

export function parseDateKey(key) {
  const [y, m, d] = String(key).split('-').map(Number)
  return { y, m, d }
}

export function addDaysKey(key, n) {
  const { y, m, d } = parseDateKey(key)
  const dt = new Date(Date.UTC(y, m - 1, d + n))
  return dateKey(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
}

/** 任意日期 key 所在周的周一 key（周一为一周起点） */
export function mondayOfKey(key) {
  const { y, m, d } = parseDateKey(key)
  const jsDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay() // 0=周日
  const isoWeekday = jsDay === 0 ? 7 : jsDay
  return addDaysKey(key, -(isoWeekday - 1))
}

/** 今天（指定时区）的日期 key */
export function todayKeyInTz(tz, nowMs = Date.now()) {
  const p = zonedParts(nowMs, tz)
  return dateKey(p.year, p.month, p.day)
}

/* ---------------- 周历网格坐标（墙钟分钟，周一 00:00 = 0） ---------------- */

/**
 * 周网格：返回周一 key 与 7 天的边界信息。
 * 坐标一律是「查看时区的墙钟分钟」，因此跨时区/DST 时列对齐仍然正确。
 */
export function buildWeekGrid(weekMondayKey, tz) {
  const days = []
  for (let i = 0; i < 7; i++) {
    const key = addDaysKey(weekMondayKey, i)
    const { y, m, d } = parseDateKey(key)
    days.push({
      key,
      index: i,
      weekday: i + 1,
      y,
      m,
      d,
      epochStart: wallToEpoch(y, m, d, 0, 0, tz)
    })
  }
  const { y, m, d } = parseDateKey(weekMondayKey)
  return { weekMondayKey, tz, startEpoch: wallToEpoch(y, m, d, 0, 0, tz), days }
}

/** 网格墙钟坐标（分钟）→ 绝对 epoch */
export function coordToEpoch(weekMondayKey, coordMin, tz) {
  const dayOffset = Math.floor(coordMin / 1440)
  const within = ((coordMin % 1440) + 1440) % 1440
  const key = addDaysKey(weekMondayKey, dayOffset)
  const { y, m, d } = parseDateKey(key)
  return wallToEpoch(y, m, d, Math.floor(within / 60), within % 60, tz)
}

/** 绝对 epoch → 网格墙钟坐标（分钟，可能超出 0..10080 表示跨周） */
export function epochToCoord(epochMs, weekMondayKey, tz) {
  const p = zonedParts(epochMs, tz)
  const dayKey = dateKey(p.year, p.month, p.day)
  const mondayTs = Date.parse(`${weekMondayKey}T00:00:00Z`)
  const dayTs = Date.parse(`${dayKey}T00:00:00Z`)
  const dayIndex = Math.round((dayTs - mondayTs) / 86400000)
  return dayIndex * 1440 + p.hour * 60 + p.minute + p.second / 60
}

/** 吸附到 SNAP_MIN 的倍数 */
export function snapCoord(coordMin, step = SNAP_MIN) {
  return Math.round(coordMin / step) * step
}

/* ---------------- 格式化 ---------------- */

export function fmtHM(minuteOfDay) {
  return `${pad2(Math.floor(minuteOfDay / 60))}:${pad2(minuteOfDay % 60)}`
}

export function fmtEpochHM(epochMs, tz) {
  const p = zonedParts(epochMs, tz)
  return `${pad2(p.hour)}:${pad2(p.minute)}`
}

export function fmtEpochDateCN(epochMs, tz) {
  const p = zonedParts(epochMs, tz)
  return `${p.month}月${p.day}日`
}

export function fmtEpochWeekdayCN(epochMs, tz) {
  return WEEKDAY_NAMES[zonedParts(epochMs, tz).weekday]
}

/** 完整区间文案：12月5日 周六 20:00 – 22:30 */
export function fmtRangeCN(startEpoch, endEpoch, tz, { withYear = false } = {}) {
  const s = zonedParts(startEpoch, tz)
  const e = zonedParts(endEpoch, tz)
  const yearPrefix = withYear ? `${s.year}年` : ''
  const sameDay = s.year === e.year && s.month === e.month && s.day === e.day
  const startTxt = `${yearPrefix}${s.month}月${s.day}日 ${WEEKDAY_NAMES[s.weekday]} ${pad2(s.hour)}:${pad2(s.minute)}`
  const endTxt = sameDay
    ? `${pad2(e.hour)}:${pad2(e.minute)}`
    : `${e.month}月${e.day}日 ${WEEKDAY_NAMES[e.weekday]} ${pad2(e.hour)}:${pad2(e.minute)}`
  return `${startTxt} – ${endTxt}`
}

export function fmtOffsetLabel(tz, epochMs = Date.now()) {
  const off = tzOffsetMinutes(epochMs, tz)
  const sign = off >= 0 ? '+' : '-'
  const abs = Math.abs(off)
  return `UTC${sign}${Math.floor(abs / 60)}:${pad2(abs % 60)}`
}

/* ---------------- 重复规则按月/范围展开 ---------------- */

/**
 * 展开一个重复系列为具体实例（绝对时间）。
 * series 字段：
 *   id, rule_tz, weekdays(number[] 1..7), start_min(墙钟分钟), duration_min,
 *   interval_weeks(1=每周, 2=隔周), first_date(YYYY-MM-DD, 规则时区),
 *   end_type: 'never' | 'weeks' | 'until' | 'count', end_value
 * opts: { fromKey, toKey } 规则时区日期窗（可选，用于过滤）；
 *       horizonKey 对 never 系列设定展开上界（默认取 toKey）；maxIter。
 * 返回 [{ seriesId, key(=规则时区日期), date, weekday, startEpoch, endEpoch }]
 */
export function expandSeries(series, opts = {}) {
  const tz = series.rule_tz || DEFAULT_TZ
  const weekdays = Array.isArray(series.weekdays)
    ? series.weekdays
    : JSON.parse(series.weekdays || '[]')
  const interval = Math.max(1, Number(series.interval_weeks) || 1)
  const first = series.first_date
  const anchorMonday = mondayOfKey(first)
  const startMin = Number(series.start_min) || 0
  const duration = Number(series.duration_min) || 60
  const endType = series.end_type || 'never'
  const endValue = series.end_value == null ? null : String(series.end_value)
  const horizonKey = opts.horizonKey || opts.toKey || null

  const [sh, sm] = [Math.floor(startMin / 60), startMin % 60]
  const generated = []
  let count = 0
  let k = 0
  const maxWeeks = opts.maxWeeks || 800

  while (k < maxWeeks) {
    const weekMonday = addDaysKey(anchorMonday, 7 * k)

    if (endType === 'weeks' && k >= Number(endValue || 1)) break
    if (endType === 'until' && weekMonday > endValue) break
    if (endType === 'never' && horizonKey && weekMonday > addDaysKey(horizonKey, 7)) break

    for (const wd of weekdays) {
      const date = addDaysKey(weekMonday, wd - 1)
      if (date < first) continue
      if (endType === 'until' && date > endValue) continue
      if (k % interval !== 0) continue

      const { y, m, d } = parseDateKey(date)
      const startEpoch = wallToEpoch(y, m, d, sh, sm, tz)
      const endEpoch = startEpoch + duration * 60000
      const occ = { seriesId: series.id, key: date, date, weekday: wd, startEpoch, endEpoch }
      generated.push(occ)
      count += 1
      if (endType === 'count' && count >= Number(endValue || 1)) {
        return filterRange(generated, opts)
      }
    }
    k += 1
  }
  return filterRange(generated, opts)
}

function filterRange(list, opts) {
  return list.filter((o) => {
    if (opts.fromKey && o.date < opts.fromKey) return false
    if (opts.toKey && o.date > opts.toKey) return false
    return true
  })
}

/** 生成规则的中文描述 */
export function describeRule(series) {
  const weekdays = Array.isArray(series.weekdays)
    ? series.weekdays
    : JSON.parse(series.weekdays || '[]')
  const tz = series.rule_tz || DEFAULT_TZ
  const daysTxt = [...weekdays].sort((a, b) => a - b).map((w) => WEEKDAY_NAMES[w]).join('、')
  const startTxt = fmtHM(Number(series.start_min) || 0)
  const endTxt = fmtHM((Number(series.start_min) || 0) + (Number(series.duration_min) || 0))
  let txt = ''
  if (!series.interval_weeks || Number(series.interval_weeks) === 1) {
    txt = `每周 ${daysTxt} ${startTxt}–${endTxt}`
  } else {
    txt = `隔周 ${daysTxt} ${startTxt}–${endTxt}`
  }
  if (series.end_type === 'weeks') txt += ` · 持续 ${series.end_value} 周`
  else if (series.end_type === 'until') txt += ` · 至 ${series.end_value}`
  else if (series.end_type === 'count') txt += ` · 共 ${series.end_value} 场`
  if (tz !== DEFAULT_TZ) txt += `（规则时区 ${tz}）`
  return txt
}

/* ---------------- 重叠 / 冲突判定（绝对时间） ---------------- */

export function intervalsOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd
}

/**
 * 对一组有效实例（含 resourceId/startEpoch/endEpoch/cancelled）计算同资源重叠。
 * 返回 Map<instanceId, Array<otherInstance>>。
 */
export function buildOverlapConflicts(instances) {
  const byResource = new Map()
  for (const ins of instances) {
    if (ins.cancelled) continue
    if (!byResource.has(ins.resourceId)) byResource.set(ins.resourceId, [])
    byResource.get(ins.resourceId).push(ins)
  }
  const conflictMap = new Map()
  const addPair = (a, b) => {
    if (!conflictMap.has(a.id)) conflictMap.set(a.id, [])
    if (!conflictMap.has(b.id)) conflictMap.set(b.id, [])
    conflictMap.get(a.id).push(b)
    conflictMap.get(b.id).push(a)
  }
  for (const list of byResource.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]
        const b = list[j]
        if (intervalsOverlap(a.startEpoch, a.endEpoch, b.startEpoch, b.endEpoch)) {
          addPair(a, b)
        }
      }
    }
  }
  return conflictMap
}

/** 拖拽候选时段与已有实例的冲突（排除自身） */
export function findCandidateConflicts(candidate, instances, excludeId = null) {
  return instances.filter(
    (ins) =>
      !ins.cancelled &&
      ins.id !== excludeId &&
      ins.resourceId === candidate.resourceId &&
      intervalsOverlap(candidate.startEpoch, candidate.endEpoch, ins.startEpoch, ins.endEpoch)
  )
}

/* ---------------- 带练员可用时段判定（周循环墙钟窗口） ---------------- */

/**
 * 检查一场实例是否落在某带练员的周可用窗口内。
 * windows: [{ weekday:1..7, start_min, end_min }]（可用时段所在时区 = tz）
 * 返回违规的墙钟片段数组；空数组表示全部覆盖。
 */
export function findAvailabilityViolations(instance, windows, tz) {
  if (!windows || windows.length === 0) return []
  const s = zonedParts(instance.startEpoch, tz)
  const e = zonedParts(instance.endEpoch, tz)
  let cursor = wallToEpoch(s.year, s.month, s.day, s.hour, s.minute, tz)
  const endWall = wallToEpoch(e.year, e.month, e.day, e.hour, e.minute, tz)
  const violations = []
  let guard = 0
  while (cursor < endWall && guard < 12) {
    guard += 1
    const p = zonedParts(cursor, tz)
    const nextDay = addDaysKey(dateKey(p.year, p.month, p.day), 1)
    const [ny, nm, nd] = [Number(nextDay.slice(0, 4)), Number(nextDay.slice(5, 7)), Number(nextDay.slice(8, 10))]
    const nextDayStart = wallToEpoch(ny, nm, nd, 0, 0, tz)
    const segEnd = Math.min(endWall, nextDayStart)
    const segStartMin = p.hour * 60 + p.minute
    const segEndParts = zonedParts(segEnd, tz)
    let segEndMin = segEndParts.hour * 60 + segEndParts.minute
    if (segEnd === nextDayStart) segEndMin = 1440
    const seg = { weekday: p.weekday, startMin: segStartMin, endMin: segEndMin }
    const covered = windows
      .filter((w) => Number(w.weekday) === seg.weekday)
      .some((w) => Number(w.start_min) <= seg.startMin && Number(w.end_min) >= seg.endMin)
    if (!covered) violations.push(seg)
    cursor = segEnd
  }
  return violations
}

/** 把窗口列表压缩成人类可读的周描述，如「周一至周五 19:00–24:00；周六 14:00–24:00」 */
export function describeWindows(windows) {
  if (!windows || windows.length === 0) return '未设置可用时段'
  const byDay = new Map()
  for (const w of windows) {
    if (!byDay.has(w.weekday)) byDay.set(w.weekday, [])
    byDay.get(w.weekday).push(w)
  }
  const parts = []
  for (let wd = 1; wd <= 7; wd++) {
    const list = byDay.get(wd)
    if (!list) continue
    const ranges = list
      .slice()
      .sort((a, b) => a.start_min - b.start_min)
      .map((w) => `${fmtHM(w.start_min)}–${fmtHM(w.end_min)}`)
      .join('、')
    parts.push(`${WEEKDAY_NAMES[wd]} ${ranges}`)
  }
  return parts.join('；')
}

/* ---------------- 杂项 ---------------- */

export function uid(prefix = 'id') {
  const rnd =
    (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14))
  return `${prefix}-${rnd}`
}

/** 把 epoch 格式化为 input[type=datetime-local] 需要的本地（指定时区）值 */
export function epochToDateTimeLocal(epochMs, tz) {
  const p = zonedParts(epochMs, tz)
  return `${dateKey(p.year, p.month, p.day)}T${pad2(p.hour)}:${pad2(p.minute)}`
}
