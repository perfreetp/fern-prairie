<template>
  <div
    class="event-block"
    :class="{
      'is-conflict': conflict,
      'is-cancelled': ins.status === 'cancelled',
      'is-rescheduled': ins.status === 'rescheduled',
      'is-full': isFull,
      compact: stackCount > 1
    }"
    :style="blockStyle"
    :data-instance-id="ins.id"
    @pointerdown="onPointerDown"
    @pointerenter="hover = true"
    @pointerleave="hover = false"
  >
    <span class="eb-accent" :style="{ background: ins.color }"></span>
    <div class="eb-body">
      <div class="eb-title-row">
        <span class="eb-title">{{ ins.title }}</span>
        <span v-if="conflict" class="eb-flag conflict-flag" title="与同一资源上的其他活动时间重叠">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 3l10 18H2L12 3z"/><path d="M12 10v4M12 17.5v.5"/></svg>
        </span>
        <span v-else-if="ins.status === 'cancelled'" class="eb-flag cancel-flag">取消</span>
        <span v-else-if="ins.status === 'rescheduled'" class="eb-flag move-flag">改期</span>
      </div>
      <div class="eb-time mono">{{ timeText }}</div>
      <div class="eb-foot">
        <span class="eb-cap" :class="{ full: isFull }">
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 20c0-3 2.5-4.8 5.5-4.8s5.5 1.8 5.5 4.8"/><path d="M16 5.2a3.2 3.2 0 0 1 0 5.6M18 15.6c1.8.7 3 2.2 3 4.4"/></svg>
          {{ ins.signupCount }}/{{ ins.capacity }}
          <em v-if="isFull">满</em>
        </span>
        <span v-if="ins.waitlistCount > 0" class="eb-wl">候补{{ ins.waitlistCount }}</span>
      </div>
    </div>

    <!-- 悬停冲突小卡：旁边直接列出冲突活动与负责人 -->
    <div v-if="hover && conflict && conflictOthers.length" class="eb-conflict-pop" @pointerdown.stop>
      <div class="ecp-title">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fca5a5" stroke-width="2.4" stroke-linecap="round"><path d="M12 3l10 18H2L12 3z"/><path d="M12 10v4M12 17.5v.5"/></svg>
        资源重叠 · {{ conflictOthers.length }} 场
      </div>
      <div v-for="o in conflictOthers" :key="o.id" class="ecp-item">
        <span class="ecp-dot" :style="{ background: o.color }"></span>
        <div class="ecp-main">
          <div class="ecp-name">{{ o.title }}</div>
          <div class="ecp-meta">{{ o.ownerName }} · {{ rangeText(o) }}</div>
        </div>
      </div>
      <div class="ecp-hint">点击色块查看详情与处理</div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { epochToCoord, fmtEpochHM, fmtRangeCN } from '../../shared/schedule-core.js'

const props = defineProps({
  ins: { type: Object, required: true },
  weekStart: { type: String, required: true },
  tz: { type: String, required: true },
  pxPerMin: { type: Number, default: 0.5 },
  conflict: { type: Boolean, default: false },
  conflictOthers: { type: Array, default: () => [] },
  /** 同一资源上重叠分槽：当前块在第几槽 / 共几槽（时间左右位置保持精确，仅纵向分层） */
  stackIndex: { type: Number, default: 0 },
  stackCount: { type: Number, default: 1 }
})
const emit = defineEmits(['pointerdown'])
const hover = ref(false)

const startCoord = computed(() => epochToCoord(props.ins.startEpoch, props.weekStart, props.tz))
const endCoord = computed(() => epochToCoord(props.ins.endEpoch, props.weekStart, props.tz))

const blockStyle = computed(() => {
  const left = startCoord.value * props.pxPerMin
  const width = Math.max(34, (endCoord.value - startCoord.value) * props.pxPerMin - 3)
  const style = {
    left: `${left}px`,
    width: `${width}px`,
    '--ev-color': props.ins.color
  }
  // 重叠分槽：纵向切分泳道高度，左右起止仍严格按时间比例
  if (props.stackCount > 1) {
    const laneH = 80
    const slotH = (laneH - 12) / props.stackCount
    style.top = `${6 + props.stackIndex * slotH}px`
    style.height = `${Math.max(17, slotH - 3)}px`
  }
  return style
})

const timeText = computed(() => `${fmtEpochHM(props.ins.startEpoch, props.tz)} – ${fmtEpochHM(props.ins.endEpoch, props.tz)}`)
const isFull = computed(() => props.ins.signupCount >= props.ins.capacity)
function rangeText(o) {
  return fmtRangeCN(o.startEpoch, o.endEpoch, props.tz)
}

function onPointerDown(e) {
  // 阻止冒泡到泳道（否则会同时触发“空白新建”拖拽）
  e.stopPropagation()
  emit('pointerdown', e, props.ins)
}
</script>

<style scoped>
.event-block {
  position: absolute;
  top: 7px;
  height: calc(100% - 14px);
  min-height: 52px;
  border-radius: 9px;
  padding: 6px 8px 6px 10px;
  cursor: grab;
  user-select: none;
  touch-action: none;
  overflow: visible;
  background:
    linear-gradient(180deg, color-mix(in srgb, var(--ev-color) 26%, #141c33), color-mix(in srgb, var(--ev-color) 13%, #10182c));
  border: 1px solid color-mix(in srgb, var(--ev-color) 55%, transparent);
  border-left: 3px solid var(--ev-color);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.35);
  transition: box-shadow 0.15s, filter 0.15s;
  z-index: 5;
}
.event-block:hover { z-index: 12; box-shadow: 0 8px 22px rgba(0,0,0,0.5); filter: brightness(1.12); }
.event-block:active { cursor: grabbing; }

/* 重叠分槽的紧凑块：只保留标题与冲突标记，时间/人数交给悬停卡与详情 */
.event-block.compact { padding: 3px 8px; min-height: 0; }
.event-block.compact .eb-time,
.event-block.compact .eb-foot,
.event-block.compact .eb-flag { display: none; }
.event-block.compact .eb-title { font-size: 11.5px; }
.event-block.compact .eb-body { justify-content: center; }

.eb-accent { display: none; }
.eb-body { height: 100%; display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.eb-title-row { display: flex; align-items: center; gap: 5px; min-width: 0; }
.eb-title {
  font-size: 12.5px; font-weight: 700; color: #f4f7ff;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  text-shadow: 0 1px 2px rgba(0,0,0,0.6);
}
.eb-time { font-size: 11px; color: rgba(232, 238, 252, 0.82); white-space: nowrap; }
.eb-foot { display: flex; align-items: center; gap: 8px; margin-top: auto; }
.eb-cap {
  display: inline-flex; align-items: center; gap: 3px;
  font-size: 10.5px; font-weight: 700; color: rgba(232, 238, 252, 0.78);
}
.eb-cap.full { color: #fca5a5; }
.eb-cap em { font-style: normal; background: var(--red-deep); color: #fff; border-radius: 4px; padding: 0 4px; font-size: 10px; }
.eb-wl { font-size: 10px; color: #fcd34d; font-weight: 700; }

.eb-flag { display: inline-grid; place-items: center; flex: none; }
.conflict-flag { color: #fecaca; animation: warn-pulse 1.2s ease-in-out infinite; }
.cancel-flag, .move-flag {
  font-size: 9.5px; font-weight: 800; padding: 0 5px; border-radius: 4px; line-height: 1.5;
}
.cancel-flag { background: rgba(148,163,184,0.3); color: #e2e8f0; }
.move-flag { background: rgba(56,189,248,0.25); color: #bae6fd; }

.is-conflict {
  border-color: #ef4444;
  border-left-color: #ef4444;
  background: linear-gradient(180deg, rgba(220, 38, 38, 0.42), rgba(127, 29, 29, 0.32));
  box-shadow: 0 0 0 1.5px rgba(239, 68, 68, 0.75), 0 0 18px rgba(239, 68, 68, 0.35);
  animation: conflict-pulse 1.6s ease-in-out infinite;
}
.is-cancelled {
  filter: grayscale(0.85);
  opacity: 0.55;
  background: rgba(100, 116, 139, 0.16);
  border-color: rgba(148, 163, 184, 0.4);
  border-left-color: #64748b;
}
.is-cancelled .eb-title { text-decoration: line-through; color: #cbd5e1; }
.is-rescheduled { border-style: dashed; }
.is-full:not(.is-conflict) { box-shadow: 0 0 0 1px rgba(245, 158, 11, 0.55), 0 4px 12px rgba(0,0,0,0.35); }

@keyframes conflict-pulse {
  0%, 100% { box-shadow: 0 0 0 1.5px rgba(239,68,68,0.75), 0 0 12px rgba(239,68,68,0.3); }
  50% { box-shadow: 0 0 0 2px rgba(248,113,113,0.95), 0 0 26px rgba(239,68,68,0.6); }
}
@keyframes warn-pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.45; } }

/* 悬停冲突小卡 */
.eb-conflict-pop {
  position: absolute;
  top: calc(100% + 8px);
  left: 0;
  z-index: 60;
  width: 268px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #1c1420;
  border: 1px solid rgba(239, 68, 68, 0.55);
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
  cursor: default;
  animation: pop-in 0.14s ease;
}
.event-block:hover .eb-conflict-pop { display: block; }
.ecp-title { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 800; color: #fca5a5; margin-bottom: 8px; }
.ecp-item { display: flex; gap: 8px; padding: 6px 0; border-top: 1px solid rgba(255,255,255,0.07); }
.ecp-dot { width: 8px; height: 8px; border-radius: 50%; margin-top: 5px; flex: none; }
.ecp-main { min-width: 0; }
.ecp-name { font-size: 12.5px; font-weight: 700; color: #f1f5f9; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ecp-meta { font-size: 11px; color: #c3a7b0; margin-top: 1px; }
.ecp-hint { font-size: 10.5px; color: #8b7a86; margin-top: 6px; }
</style>
