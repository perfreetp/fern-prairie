<template>
  <div class="page month-page">
    <div class="page-head">
      <div>
        <h1 class="page-title">
          <span class="title-mark">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 9h18M8 2v4M16 2v4M8 14h3v3H8z" /></svg>
          </span>
          月历总览 · 实例按月展开
        </h1>
        <p class="page-desc">
          重复规则已由服务端按月展开为全部实例；日期按当前查看时区（{{ cal.viewTz }}）归列，切换时区后同一场活动会重算到正确的日期与时刻。点击场次查看名单。
        </p>
      </div>
      <div class="month-nav">
        <button class="btn btn-icon" @click="shiftMonth(-1)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6" /></svg></button>
        <button class="btn" @click="goThisMonth">本月</button>
        <button class="btn btn-icon" @click="shiftMonth(1)"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6" /></svg></button>
        <strong class="month-label">{{ cursorYear }} 年 {{ cursorMonth + 1 }} 月</strong>
      </div>
    </div>

    <div class="month-card card" :class="{ loading: cal.loadingRange }">
      <div class="weekday-heads">
        <div v-for="w in WEEKDAY_NAMES.slice(1)" :key="w" class="w-head" :class="{ weekend: w === '周六' || w === '周日' }">{{ w }}</div>
      </div>
      <div class="month-grid">
        <div
          v-for="cell in cells"
          :key="cell.key"
          class="m-cell"
          :class="{ out: !cell.inMonth, today: cell.key === todayKey }"
          @click="openWeekOf(cell.key)"
        >
          <div class="m-date">
            <span class="m-d-num">{{ cell.day }}</span>
            <span v-if="cell.key === todayKey" class="m-today">今天</span>
            <span class="m-count">{{ instancesByDay(cell.key).length || '' }}</span>
          </div>
          <div class="m-chips" @click.stop>
            <button
              v-for="ins in instancesByDay(cell.key).slice(0, 3)"
              :key="ins.id"
              class="m-chip"
              :class="{ conflict: cal.conflictMap.has(ins.id), cancelled: ins.status === 'cancelled' }"
              :style="{ '--chip': ins.color }"
              :title="`${ins.title} ${fmtEpochHM(ins.startEpoch, cal.viewTz)}`"
              @click="ui.openDetail(ins.id)"
            >
              <span class="chip-time mono">{{ fmtEpochHM(ins.startEpoch, cal.viewTz) }}</span>
              <span class="chip-name">{{ ins.title }}</span>
            </button>
            <button v-if="instancesByDay(cell.key).length > 3" class="m-more" @click="openWeekOf(cell.key)">
              还有 {{ instancesByDay(cell.key).length - 3 }} 场 · 去周历
            </button>
          </div>
        </div>
      </div>
    </div>

    <div class="month-foot muted small">
      <span>共 {{ cal.instances.length }} 场实例（含已取消 {{ cancelledCount }} 场）</span>
      <span>· 红色描边表示同资源重叠冲突</span>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useCalendarStore } from '../stores/calendar.js'
import { useUiStore } from '../stores/ui.js'
import {
  WEEKDAY_NAMES,
  todayKeyInTz,
  mondayOfKey,
  addDaysKey,
  parseDateKey,
  dateKey,
  zonedParts,
  fmtEpochHM
} from '../../shared/schedule-core.js'

const cal = useCalendarStore()
const ui = useUiStore()
const router = useRouter()

const nowParts = zonedParts(Date.now(), cal.viewTz)
const cursorYear = ref(nowParts.year)
const cursorMonth = ref(nowParts.month - 1) // 0-based

const todayKey = computed(() => todayKeyInTz(cal.viewTz))

const monthStartKey = computed(() => dateKey(cursorYear.value, cursorMonth.value + 1, 1))
const monthEndKey = computed(() => {
  const next = new Date(Date.UTC(cursorYear.value, cursorMonth.value + 1, 0))
  return dateKey(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate())
})

const cells = computed(() => {
  const gridStart = mondayOfKey(monthStartKey.value)
  const arr = []
  for (let i = 0; i < 42; i++) {
    const key = addDaysKey(gridStart, i)
    const p = parseDateKey(key)
    arr.push({ key, day: p.d, inMonth: p.m === cursorMonth.value + 1 })
  }
  return arr
})

function dayKeyOf(ins) {
  const p = zonedParts(ins.startEpoch, cal.viewTz)
  return dateKey(p.year, p.month, p.day)
}
function instancesByDay(key) {
  return cal.instances.filter((i) => dayKeyOf(i) === key)
}
const cancelledCount = computed(() => cal.instances.filter((i) => i.status === 'cancelled').length)

async function loadMonth() {
  await cal.loadRange(monthStartKey.value, monthEndKey.value, cal.viewTz)
}
function shiftMonth(delta) {
  let m = cursorMonth.value + delta
  let y = cursorYear.value
  if (m < 0) { m = 11; y -= 1 }
  if (m > 11) { m = 0; y += 1 }
  cursorMonth.value = m
  cursorYear.value = y
  loadMonth()
}
function goThisMonth() {
  const p = zonedParts(Date.now(), cal.viewTz)
  cursorYear.value = p.year
  cursorMonth.value = p.month - 1
  loadMonth()
}
function openWeekOf(key) {
  router.push({ path: '/calendar', query: { week: mondayOfKey(key) } })
}

watch(() => cal.viewTz, loadMonth)
onMounted(async () => {
  await cal.bootstrap()
  await loadMonth()
})
</script>

<style scoped>
.month-nav { display: flex; align-items: center; gap: 6px; }
.month-label { font-size: 17px; margin-left: 8px; min-width: 132px; }

.month-card { padding: 10px; position: relative; transition: opacity 0.2s; }
.month-card.loading { opacity: 0.55; pointer-events: none; }
.weekday-heads { display: grid; grid-template-columns: repeat(7, 1fr); margin-bottom: 6px; }
.w-head {
  text-align: center; font-size: 12px; font-weight: 800; color: var(--muted);
  padding: 8px 0;
}
.w-head.weekend { color: var(--gold); }
.month-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; }
.m-cell {
  min-height: 118px;
  border: 1px solid var(--border-soft);
  border-radius: 10px;
  padding: 7px 8px;
  background: rgba(255, 255, 255, 0.02);
  display: flex; flex-direction: column; gap: 5px;
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
  min-width: 0;
}
.m-cell:hover { border-color: #3a4a78; background: rgba(255, 255, 255, 0.04); }
.m-cell.out { opacity: 0.42; }
.m-cell.today { border-color: rgba(245, 181, 68, 0.6); background: rgba(245, 181, 68, 0.06); }
.m-date { display: flex; align-items: center; gap: 6px; }
.m-d-num { font-size: 13px; font-weight: 800; color: var(--fg); font-variant-numeric: tabular-nums; }
.m-cell.today .m-d-num { color: var(--gold); }
.m-today { font-size: 10px; font-weight: 800; background: var(--gold); color: #241a05; border-radius: 4px; padding: 0 5px; }
.m-count { margin-left: auto; font-size: 10.5px; color: var(--muted-2); font-weight: 700; }
.m-chips { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.m-chip {
  display: flex; align-items: center; gap: 5px;
  width: 100%;
  border: none;
  border-left: 3px solid var(--chip);
  background: color-mix(in srgb, var(--chip) 16%, rgba(12, 19, 38, 0.9));
  color: var(--fg);
  border-radius: 5px;
  padding: 3px 6px;
  font-size: 11px;
  cursor: pointer;
  text-align: left;
  min-width: 0;
}
.m-chip:hover { filter: brightness(1.25); }
.chip-time { color: rgba(232, 238, 252, 0.75); font-weight: 700; flex: none; font-size: 10.5px; }
.chip-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
.m-chip.conflict { outline: 1.5px solid #ef4444; background: rgba(220, 38, 38, 0.22); }
.m-chip.cancelled { opacity: 0.5; text-decoration: line-through; }
.m-more {
  border: none; background: transparent; color: var(--sky);
  font-size: 11px; font-weight: 700; cursor: pointer; padding: 2px 4px; text-align: left;
}
.month-foot { display: flex; gap: 18px; margin-top: 12px; flex-wrap: wrap; }

@media (max-width: 1100px) {
  .m-cell { min-height: 96px; }
  .chip-name { display: none; }
}
@media (max-width: 720px) {
  .month-grid { gap: 3px; }
  .m-cell { padding: 4px; min-height: 70px; }
  .m-chip .chip-time { font-size: 9px; }
  .m-today { display: none; }
}
</style>
