<template>
  <div v-if="ui.formOpen" class="modal-mask" @click.self="close">
    <div class="modal modal-lg" role="dialog" aria-modal="true">
      <div class="modal-head">
        <div>
          <h2 class="modal-title">{{ isEdit ? '编辑活动系列规则' : '排期新活动' }}</h2>
          <div class="modal-sub">
            {{ isEdit ? '修改规则会按新规则重新展开所有实例；单场取消/改期记录按日期保留' : '时段来自日历拖拽，可在下方调整；重复规则会按月展开全部实例' }}
          </div>
        </div>
        <button class="modal-close" @click="close">×</button>
      </div>

      <div class="modal-body">
        <!-- 冲突/时段警告 -->
        <div v-if="!isEdit && form.conflictCount > 0" class="banner banner-red">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2L12 3z"/><path d="M12 10v4M12 17.5v.5"/></svg>
          拖放位置存在 {{ form.conflictCount }} 处同资源重叠。保存后该活动与冲突活动都会标红，并在周历冲突面板中互相列出。
        </div>
        <div v-if="!isEdit && form.availabilityWarn > 0" class="banner banner-amber">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
          所选时间超出目标带练员的可用时段，保存后管理员台的冲突复审会列出这条需要调整的活动。
        </div>

        <div class="form-grid">
          <div class="field span-2">
            <label>活动标题 *</label>
            <input v-model="form.title" data-testid="event-title" class="input" maxlength="40" placeholder="例如：翡翠梦境 · 周三周六团" />
          </div>

          <div class="field span-2">
            <label>副本 / 备注</label>
            <textarea v-model="form.description" class="textarea" maxlength="200" placeholder="副本名称、着装要求、集合地点等"></textarea>
          </div>

          <div class="field">
            <label>占用资源 *（拖拽时所在行）</label>
            <select v-model="form.resourceId" data-testid="event-resource" class="select">
              <optgroup v-for="g in resourceGroups" :key="g.type" :label="g.label">
                <option v-for="r in g.items" :key="r.id" :value="r.id">{{ r.name }}</option>
              </optgroup>
            </select>
          </div>

          <div class="field">
            <label>负责人（团长）*</label>
            <select v-model="form.ownerId" class="select">
              <option v-for="u in leaders" :key="u.id" :value="u.id">{{ u.name }} · {{ u.title }}</option>
            </select>
          </div>

          <div class="field">
            <label>参与人数上限</label>
            <input v-model.number="form.capacity" type="number" class="input" min="1" max="200" />
          </div>

          <div class="field">
            <label>活动标识色</label>
            <div class="color-swatches">
              <button
                v-for="c in COLORS"
                :key="c"
                type="button"
                class="swatch"
                :class="{ active: form.color === c }"
                :style="{ background: c }"
                @click="form.color = c"
              ></button>
            </div>
          </div>

          <!-- 重复规则 -->
          <div class="field span-2 rule-box">
            <label>重复规则</label>
            <div class="repeat-seg">
              <button type="button" :class="{ active: form.repeatMode === 'none' }" @click="setRepeat('none')">不重复（单场）</button>
              <button type="button" :class="{ active: form.repeatMode === 'weekly' }" @click="setRepeat('weekly')">每周</button>
              <button type="button" :class="{ active: form.repeatMode === 'biweekly' }" @click="setRepeat('biweekly')">隔周</button>
            </div>

            <div v-if="form.repeatMode !== 'none'" class="weekday-row">
              <span class="wd-label">每周日（可多选，如每周三 + 周六）：</span>
              <div class="weekday-chips">
                <button
                  v-for="wd in WEEKDAYS"
                  :key="wd"
                  type="button"
                  class="wd-chip"
                  :class="{ active: form.weekdays.includes(wd) }"
                  @click="toggleWeekday(wd)"
                >{{ WEEKDAY_SHORT[wd] }}</button>
              </div>
            </div>

            <div class="time-row">
              <div class="field time-field">
                <label>开始时间（规则时区墙钟）</label>
                <input v-model="startTime" type="time" class="input" step="900" />
              </div>
              <div class="field time-field">
                <label>结束时间</label>
                <input v-model="endTime" type="time" class="input" step="900" />
              </div>
              <div class="field tz-field">
                <label>规则时区</label>
                <select v-model="form.ruleTz" class="select">
                  <option v-for="t in TZ_PRESETS" :key="t.id" :value="t.id">{{ t.label }}</option>
                </select>
              </div>
            </div>

            <div v-if="form.repeatMode !== 'none'" class="end-row">
              <span class="wd-label">结束条件：</span>
              <label class="end-opt"><input type="radio" value="weeks" v-model="form.endType" /> 持续
                <input v-model.number="form.endValueWeeks" type="number" class="input mini-num" min="1" max="52" :disabled="form.endType !== 'weeks'" /> 周
              </label>
              <label class="end-opt"><input type="radio" value="until" v-model="form.endType" /> 至
                <input v-model="form.endValueUntil" type="date" class="input mini-date" :disabled="form.endType !== 'until'" />
              </label>
              <label class="end-opt"><input type="radio" value="count" v-model="form.endType" /> 共
                <input v-model.number="form.endValueCount" type="number" class="input mini-num" min="1" max="200" :disabled="form.endType !== 'count'" /> 场
              </label>
            </div>
            <div class="rule-preview">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 8v4l3 2"/></svg>
              {{ rulePreview }}
            </div>
          </div>
        </div>
      </div>

      <div class="modal-foot">
        <button class="btn" @click="close">取消</button>
        <button class="btn btn-primary" data-testid="event-submit" :disabled="saving" @click="submit">
          {{ saving ? '保存中…' : isEdit ? '保存规则' : '确认排期' }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue'
import { useCalendarStore } from '../stores/calendar.js'
import { useAuthStore } from '../stores/auth.js'
import { useUiStore } from '../stores/ui.js'
import { useToastStore } from '../stores/toast.js'
import { TZ_PRESETS, WEEKDAY_SHORT, WEEKDAY_NAMES, describeRule, pad2 } from '../../shared/schedule-core.js'

const cal = useCalendarStore()
const auth = useAuthStore()
const ui = useUiStore()
const toast = useToastStore()

const COLORS = ['#f5b544', '#38bdf8', '#a78bfa', '#34d399', '#fb7185', '#f97316', '#22d3ee', '#facc15']
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 7]

const saving = ref(false)
const startTime = ref('20:00')
const endTime = ref('22:30')

const form = reactive({
  title: '',
  description: '',
  resourceId: '',
  ownerId: '',
  capacity: 20,
  color: COLORS[0],
  ruleTz: 'Asia/Shanghai',
  weekdays: [3, 6],
  repeatMode: 'weekly',
  endType: 'weeks',
  endValueWeeks: 4,
  endValueUntil: '',
  endValueCount: 8,
  firstDate: null,
  conflictCount: 0,
  availabilityWarn: 0
})

const isEdit = computed(() => !!ui.editingEventId)
const leaders = computed(() => cal.users.filter((u) => u.role === 'leader'))
const resourceGroups = computed(() => {
  const order = [
    { type: 'room', label: '训练室' },
    { type: 'voice', label: '语音频道' },
    { type: 'booster', label: '带练员' }
  ]
  return order.map((g) => ({ ...g, items: cal.resources.filter((r) => r.type === g.type) }))
})

function hmToMin(hm) {
  const [h, m] = hm.split(':').map(Number)
  return h * 60 + m
}

const durationMin = computed(() => {
  let s = hmToMin(startTime.value)
  let e = hmToMin(endTime.value)
  if (e <= s) e += 24 * 60 // 跨午夜
  return e - s
})

const endValue = computed(() => {
  if (form.endType === 'weeks') return String(form.endValueWeeks || 1)
  if (form.endType === 'until') return form.endValueUntil
  return String(form.endValueCount || 1)
})

const rulePreview = computed(() => {
  const fake = {
    weekdays: form.weekdays,
    start_min: hmToMin(startTime.value),
    duration_min: durationMin.value,
    interval_weeks: form.repeatMode === 'biweekly' ? 2 : 1,
    end_type: form.repeatMode === 'none' ? 'count' : form.endType,
    end_value: form.repeatMode === 'none' ? '1' : endValue.value,
    rule_tz: form.ruleTz
  }
  return describeRule(fake)
})

function setRepeat(mode) {
  form.repeatMode = mode
  if (mode === 'weekly' && form.weekdays.length === 0) form.weekdays = [3]
}
function toggleWeekday(wd) {
  const i = form.weekdays.indexOf(wd)
  if (i >= 0) {
    if (form.weekdays.length === 1) {
      toast.warn('至少保留一个重复星期')
      return
    }
    form.weekdays.splice(i, 1)
  } else {
    form.weekdays.push(wd)
    form.weekdays.sort((a, b) => a - b)
  }
}

function resetFromDraft(d) {
  form.title = ''
  form.description = ''
  form.resourceId = d.resourceId || cal.resources[0]?.id || ''
  form.ownerId = d.ownerId || auth.currentUser?.id || 'u-leader-1'
  form.capacity = d.capacity || 20
  form.color = d.color || COLORS[0]
  form.ruleTz = d.ruleTz || cal.viewTz
  form.weekdays = [...(d.weekdays || [3])].sort((a, b) => a - b)
  form.repeatMode = d.repeatMode || 'weekly'
  form.endType = d.endType || 'weeks'
  form.endValueWeeks = Number(d.endValue) || 4
  form.endValueUntil = ''
  form.endValueCount = 8
  form.firstDate = d.firstDate || null
  form.conflictCount = d.conflictCount || 0
  form.availabilityWarn = d.availabilityWarn || 0
  const sm = d.startMin ?? 20 * 60
  const dm = d.durationMin ?? 150
  startTime.value = `${pad2(Math.floor(sm / 60))}:${pad2(sm % 60)}`
  const em = sm + dm
  endTime.value = `${pad2(Math.floor((em % 1440) / 60))}:${pad2(em % 60)}`
}

function resetFromEvent(ev) {
  form.title = ev.title
  form.description = ev.description || ''
  form.resourceId = ev.resource_id
  form.ownerId = ev.owner_id
  form.capacity = ev.capacity
  form.color = ev.color || COLORS[0]
  form.ruleTz = ev.rule_tz
  form.weekdays = JSON.parse(ev.weekdays)
  form.repeatMode = ev.end_type === 'count' && ev.end_value === '1'
    ? 'none'
    : Number(ev.interval_weeks) === 2 ? 'biweekly' : 'weekly'
  form.endType = ev.end_type === 'count' && ev.end_value === '1' ? 'weeks' : ev.end_type
  form.endValueWeeks = ev.end_type === 'weeks' ? Number(ev.end_value) : 4
  form.endValueUntil = ev.end_type === 'until' ? ev.end_value : ''
  form.endValueCount = ev.end_type === 'count' ? Number(ev.end_value) : 8
  form.firstDate = ev.first_date
  form.conflictCount = 0
  form.availabilityWarn = 0
  startTime.value = `${pad2(Math.floor(ev.start_min / 60))}:${pad2(ev.start_min % 60)}`
  const em = ev.start_min + ev.duration_min
  endTime.value = `${pad2(Math.floor((em % 1440) / 60))}:${pad2(em % 60)}`
}

watch(
  () => ui.formOpen,
  (open) => {
    if (!open) return
    if (ui.editingEventId) {
      const ev = cal.events.find((e) => e.id === ui.editingEventId)
      if (ev) resetFromEvent(ev)
      else toast.error('未找到要编辑的活动')
    } else if (ui.formDraft) {
      resetFromDraft(ui.formDraft)
    }
  }
)

function close() {
  ui.closeForm()
}

async function submit() {
  if (!form.title.trim()) {
    toast.warn('请填写活动标题')
    return
  }
  if (!form.resourceId) {
    toast.warn('请选择资源')
    return
  }
  if (form.repeatMode !== 'none' && form.weekdays.length === 0) {
    toast.warn('请至少选择一个重复星期')
    return
  }
  if (form.endType === 'until' && !form.endValueUntil) {
    toast.warn('请选择截止日期')
    return
  }
  const payload = {
    title: form.title.trim(),
    description: form.description.trim(),
    resourceId: form.resourceId,
    ownerId: form.ownerId,
    capacity: Number(form.capacity) || 20,
    color: form.color,
    ruleTz: form.ruleTz,
    weekdays: form.weekdays,
    startMin: hmToMin(startTime.value),
    durationMin: durationMin.value,
    repeatMode: form.repeatMode,
    intervalWeeks: form.repeatMode === 'biweekly' ? 2 : 1,
    endType: form.repeatMode === 'none' ? 'count' : form.endType,
    endValue: form.repeatMode === 'none' ? '1' : endValue.value,
    firstDate: form.firstDate || undefined,
    actor: auth.currentUser?.id
  }
  saving.value = true
  try {
    if (isEdit.value) {
      await cal.updateEvent(ui.editingEventId, payload)
    } else {
      await cal.createEvent(payload)
    }
    ui.closeForm()
  } catch (e) {
    toast.error(e.message || '保存失败')
  } finally {
    saving.value = false
  }
}

// 供模板使用
void WEEKDAY_NAMES
</script>

<style scoped>
.form-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px 16px;
}
.span-2 { grid-column: 1 / -1; }
.banner {
  display: flex; gap: 9px; align-items: flex-start;
  padding: 10px 13px; border-radius: 9px;
  font-size: 12.5px; line-height: 1.6; margin-bottom: 14px;
}
.banner svg { flex: none; margin-top: 2px; }
.banner-red { background: rgba(220, 38, 38, 0.1); border: 1px solid rgba(239, 68, 68, 0.4); color: #fca5a5; }
.banner-amber { background: rgba(251, 191, 36, 0.08); border: 1px solid rgba(251, 191, 36, 0.35); color: #fde68a; }

.color-swatches { display: flex; gap: 8px; flex-wrap: wrap; padding-top: 4px; }
.swatch {
  width: 26px; height: 26px; border-radius: 8px; border: 2px solid transparent;
  cursor: pointer; transition: transform 0.12s, border-color 0.12s;
}
.swatch:hover { transform: scale(1.12); }
.swatch.active { border-color: #fff; box-shadow: 0 0 0 2px var(--bg), 0 0 10px rgba(255,255,255,0.3); }

.rule-box {
  background: rgba(255, 255, 255, 0.025);
  border: 1px solid var(--border-soft);
  border-radius: 10px;
  padding: 14px;
  gap: 12px;
}
.repeat-seg { display: inline-flex; padding: 3px; background: #0c1326; border: 1px solid var(--border); border-radius: 9px; width: fit-content; }
.repeat-seg button {
  border: none; background: transparent; color: var(--muted);
  padding: 7px 18px; border-radius: 7px; font-size: 13px; font-weight: 700; cursor: pointer;
  transition: all 0.15s;
}
.repeat-seg button.active { background: linear-gradient(180deg, #ffc85a, var(--gold-deep)); color: #241a05; box-shadow: 0 3px 10px rgba(217,138,31,0.35); }

.weekday-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.wd-label { font-size: 12.5px; color: var(--muted); font-weight: 600; }
.weekday-chips { display: flex; gap: 6px; flex-wrap: wrap; }
.wd-chip {
  width: 38px; height: 32px; border-radius: 8px;
  border: 1px solid var(--border); background: #0c1326; color: var(--muted);
  font-size: 13px; font-weight: 700; cursor: pointer; transition: all 0.13s;
}
.wd-chip:hover { border-color: var(--gold); color: var(--fg); }
.wd-chip.active { background: rgba(245, 181, 68, 0.18); border-color: var(--gold); color: var(--gold); }

.time-row { display: grid; grid-template-columns: 1fr 1fr 1.4fr; gap: 12px; }
.time-field { min-width: 0; }
.tz-field { min-width: 0; }

.end-row { display: flex; align-items: center; gap: 16px; flex-wrap: wrap; }
.end-opt { display: inline-flex; align-items: center; gap: 7px; font-size: 13px; color: var(--fg); cursor: pointer; white-space: nowrap; }
.end-opt input[type="radio"] { accent-color: var(--gold); width: 15px; height: 15px; }
.mini-num { width: 64px; padding: 6px 8px; }
.mini-date { width: 150px; padding: 6px 8px; }
.end-opt input:disabled { opacity: 0.4; }

.rule-preview {
  display: flex; align-items: center; gap: 7px;
  font-size: 12.5px; color: #bae6fd;
  background: rgba(56, 189, 248, 0.08);
  border: 1px solid rgba(56, 189, 248, 0.22);
  border-radius: 8px; padding: 8px 12px;
}

@media (max-width: 720px) {
  .form-grid { grid-template-columns: 1fr; }
  .time-row { grid-template-columns: 1fr 1fr; }
  .tz-field { grid-column: 1 / -1; }
}
</style>
