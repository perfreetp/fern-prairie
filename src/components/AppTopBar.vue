<template>
  <header class="topbar">
    <div class="topbar-inner">
      <router-link to="/calendar" class="brand">
        <span class="brand-mark" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
            <path d="M12 2l2.4 4.9 5.4.8-3.9 3.8.9 5.4-4.8-2.5-4.8 2.5.9-5.4L4.2 7.7l5.4-.8L12 2z" fill="url(#g1)" />
            <defs><linearGradient id="g1" x1="0" y1="0" x2="24" y2="24">
              <stop stop-color="#ffd071" /><stop offset="1" stop-color="#d98a1f" />
            </linearGradient></defs>
          </svg>
        </span>
        <span class="brand-text">
          <strong>星穹公会</strong>
          <em>团本场地排期台</em>
        </span>
      </router-link>

      <nav class="nav">
        <router-link v-for="n in navs" :key="n.to" :to="n.to" class="nav-link" active-class="active">
          <span class="nav-ico" v-html="n.icon"></span>
          <span>{{ n.label }}</span>
          <span v-if="n.to === '/calendar' && cal.conflictCount > 0" class="nav-badge">{{ cal.conflictCount }}</span>
        </router-link>
      </nav>

      <div class="top-actions">
        <div class="sync-status" :title="cal.lastSyncAt ? `最近同步 ${cal.lastSyncAt.toLocaleTimeString('zh-CN')}` : '等待连接'">
          <span class="dot" :class="online ? 'dot-ok' : 'dot-bad'"></span>
          <span class="sync-txt">{{ online ? 'SQLite 已连接' : '接口未连接' }}</span>
        </div>

        <label class="tz-box" title="切换查看时区：同一场活动的起止时间会按新时区重算，日期列随之正确归位">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
          </svg>
          <select v-model="cal.viewTz" class="tz-select" aria-label="查看时区">
            <option v-for="t in TZ_PRESETS" :key="t.id" :value="t.id">
              {{ t.label }} · {{ offsetLabel(t.id) }}
            </option>
          </select>
        </label>

        <label class="role-box" :title="`当前身份：${auth.currentUser?.title || ''}（可在顶部切换体验三种角色）`">
          <span class="role-avatar" :style="{ background: auth.currentUser?.color || '#64748b' }">
            {{ auth.currentUser?.name?.slice(0, 1) || '?' }}
          </span>
          <span class="role-meta">
            <select :value="auth.currentUserId" class="role-select" aria-label="切换演示身份" @change="onSwitch">
              <option v-for="u in auth.users" :key="u.id" :value="u.id">
                {{ u.name }} · {{ roleLabel(u.role) }}
              </option>
            </select>
          </span>
        </label>
      </div>
    </div>
  </header>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useCalendarStore } from '../stores/calendar.js'
import { useAuthStore } from '../stores/auth.js'
import { TZ_PRESETS, fmtOffsetLabel } from '../../shared/schedule-core.js'

const cal = useCalendarStore()
const auth = useAuthStore()
const online = ref(true)
const nowTick = ref(Date.now())
let timer = null
onMounted(() => {
  timer = setInterval(() => { nowTick.value = Date.now() }, 30000)
})
onBeforeUnmount(() => clearInterval(timer))

function offsetLabel(tz) {
  return fmtOffsetLabel(tz, nowTick.value)
}
function roleLabel(r) {
  return { leader: '团长', booster: '带练员', admin: '管理员' }[r] || r
}
function onSwitch(e) {
  auth.switchUser(e.target.value)
}

const ICONS = {
  calendar: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/></svg>',
  month: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4M8 14h3v3H8z"/></svg>',
  series: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h16M4 12h16M4 18h10"/><circle cx="19" cy="18" r="2.5"/></svg>',
  admin: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4z"/><path d="M9 12l2 2 4-4"/></svg>'
}
const navs = [
  { to: '/calendar', label: '周历排期', icon: ICONS.calendar },
  { to: '/month', label: '月历总览', icon: ICONS.month },
  { to: '/activities', label: '活动系列', icon: ICONS.series },
  { to: '/admin', label: '管理员台', icon: ICONS.admin }
]
</script>

<style scoped>
.topbar {
  position: sticky;
  top: 0;
  z-index: 50;
  background: rgba(10, 14, 26, 0.88);
  backdrop-filter: blur(14px);
  border-bottom: 1px solid var(--border-soft);
}
.topbar-inner {
  height: var(--topbar-h);
  max-width: 1760px;
  margin: 0 auto;
  padding: 0 20px;
  display: flex;
  align-items: center;
  gap: 22px;
}
.brand { display: flex; align-items: center; gap: 10px; flex: none; color: var(--fg); }
.brand-mark {
  width: 38px; height: 38px;
  display: grid; place-items: center;
  border-radius: 11px;
  background: linear-gradient(160deg, rgba(245,181,68,0.22), rgba(217,138,31,0.08));
  border: 1px solid rgba(245, 181, 68, 0.4);
  box-shadow: 0 4px 14px rgba(217, 138, 31, 0.25);
}
.brand-text { display: flex; flex-direction: column; line-height: 1.15; }
.brand-text strong { font-size: 16px; letter-spacing: 0.04em; }
.brand-text em { font-style: normal; font-size: 11px; color: var(--gold); letter-spacing: 0.18em; }

.nav { display: flex; gap: 4px; margin-left: 8px; }
.nav-link {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 9px 13px;
  border-radius: 9px;
  color: var(--muted);
  font-size: 13.5px;
  font-weight: 600;
  transition: color 0.15s, background 0.15s;
}
.nav-link:hover { color: var(--fg); background: rgba(255,255,255,0.05); }
.nav-link.active { color: var(--gold); background: rgba(245, 181, 68, 0.1); }
.nav-link.active::after {
  content: '';
  position: absolute;
  left: 14px; right: 14px; bottom: -15px;
  height: 2px;
  background: linear-gradient(90deg, transparent, var(--gold), transparent);
}
.nav-ico { display: inline-flex; }
.nav-badge {
  min-width: 18px; height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--red-deep);
  color: #fff;
  font-size: 11px;
  font-weight: 800;
  display: inline-grid;
  place-items: center;
}

.top-actions { margin-left: auto; display: flex; align-items: center; gap: 12px; }
.sync-status { display: flex; align-items: center; gap: 7px; color: var(--muted); font-size: 12px; }
.dot-ok { background: var(--emerald); box-shadow: 0 0 8px var(--emerald); }
.dot-bad { background: var(--red); box-shadow: 0 0 8px var(--red); }
.tz-box {
  display: flex; align-items: center; gap: 6px;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: 9px;
  background: var(--panel);
  color: var(--muted);
}
.tz-select {
  background: transparent; border: none; outline: none;
  color: var(--fg); font-size: 12.5px; font-weight: 600;
  max-width: 232px; cursor: pointer;
}
.tz-select option { background: #131a2e; }
.role-box { display: flex; align-items: center; gap: 9px; padding: 4px 10px 4px 5px; border: 1px solid var(--border); border-radius: 999px; background: var(--panel); cursor: pointer; }
.role-avatar {
  width: 30px; height: 30px; border-radius: 50%;
  display: grid; place-items: center;
  color: #0b0f1a; font-weight: 800; font-size: 14px;
  flex: none;
}
.role-meta { display: flex; align-items: center; }
.role-select {
  background: transparent; border: none; outline: none;
  color: var(--fg); font-size: 12.5px; font-weight: 700;
  max-width: 168px; cursor: pointer;
}
.role-select option { background: #131a2e; }

@media (max-width: 1100px) {
  .sync-txt { display: none; }
  .brand-text em { display: none; }
  .nav-link span:not(.nav-ico):not(.nav-badge) { display: none; }
  .nav-link { padding: 9px 11px; }
  .tz-select { max-width: 130px; }
}
@media (max-width: 760px) {
  .topbar-inner { gap: 10px; padding: 0 12px; }
  .tz-box svg, .role-box .role-meta { display: none; }
  .role-box { padding: 4px; }
}
</style>
