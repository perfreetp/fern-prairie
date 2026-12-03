<template>
  <div class="page calendar-page">
    <div class="page-head">
      <div>
        <h1 class="page-title">
          <span class="title-mark">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f5b544" stroke-width="2" stroke-linecap="round"><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M3 9h18M8 2v4M16 2v4" /></svg>
          </span>
          团本场地周历
        </h1>
        <p class="page-desc">
          一行一种资源（训练室 / 语音频道 / 带练员），横轴为整周时间。拖出时段即排期，重叠即时标红并列出冲突活动与负责人；所有改动经模拟接口写入 SQLite。
        </p>
      </div>
    </div>
    <WeekCalendar />
  </div>
</template>

<script setup>
import WeekCalendar from '../components/WeekCalendar.vue'
</script>

<style scoped>
.calendar-page { padding-bottom: 46px; }
.title-mark { display: inline-grid; place-items: center; }
</style>
