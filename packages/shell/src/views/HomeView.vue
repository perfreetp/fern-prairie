<template>
  <div class="sh-home">
    <section class="sh-card sh-home__hero">
      <h1>欢迎回来，{{ store.state.user?.name }} {{ store.state.user?.avatar }}</h1>
      <p>
        当前身份：<b>{{ store.state.user?.role }}</b> ·
        所属公会：<b>{{ store.state.user?.guild?.name }}</b> ·
        共享赛季：<b>{{ store.state.currentSeasonId }}</b>
      </p>
      <p class="sh-home__hint">
        三个子系统由 Module Federation 独立构建、独立部署，门户壳按需加载；
        登录态、当前赛季与公会通过单例共享包 <code>@portal/shared</code> 实时同步。
      </p>
    </section>

    <section class="sh-home__grid">
      <router-link
        v-for="card in cards"
        :key="card.to"
        :to="card.to"
        class="sh-card sh-home__card"
      >
        <span class="sh-home__icon">{{ card.icon }}</span>
        <h2>{{ card.title }}</h2>
        <p>{{ card.desc }}</p>
        <span :class="['sh-badge', loadedSet.has(card.key) ? 'sh-badge--on' : '']">
          {{ loadedSet.has(card.key) ? '✓ 已加载（实例已缓存）' : '未加载（点击后才拉取 remoteEntry）' }}
        </span>
        <ul class="sh-home__features">
          <li v-for="f in card.features" :key="f">{{ f }}</li>
        </ul>
      </router-link>
    </section>

    <section class="sh-card sh-home__probe">
      <h2>样式隔离探针（实时读取各根节点的计算样式）</h2>
      <p>
        各子系统的 CSS 变量使用独立命名空间（<code>--rlb-*</code> / <code>--rtm-*</code> /
        <code>--rac-*</code>），且只声明在自己的根类上；壳层为 <code>--sh-*</code>。
        进入子系统后回到这里，可验证每个变量只在自己的命名空间有值，不会串到别处：
      </p>
      <div class="sh-home__probe-row" v-for="row in probeRows" :key="row.varName">
        <code>{{ row.varName }}</code>
        <span class="sh-home__probe-cells">
          <template v-for="cell in row.cells" :key="cell.scope">
            <span :class="['sh-badge', cell.value ? 'sh-badge--on' : '']">
              {{ cell.scope }}：{{ cell.value || '未定义' }}
            </span>
          </template>
        </span>
      </div>
      <p class="sh-home__hint">
        预期：<code>--rlb-primary</code> 只在 .rlb-root 上有值，在另外两个远程根与 :root 上均“未定义”，以此类推。
      </p>
    </section>
  </div>
</template>

<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { store } from '@portal/shared'
import { loadedRemotes } from '../router.js'

const cards = [
  {
    key: 'leaderboard',
    to: '/leaderboard',
    icon: '🏆',
    title: '赛季战榜',
    desc: '按公会总积分 / 本周增量排名，游标分页无限滚动，第 5 页接口延迟时展示骨架屏。',
    features: ['骨架屏不白屏', '第 5 页 2.5s 延迟', '切换赛季同步全局'],
  },
  {
    key: 'team',
    to: '/team',
    title: '组队大厅',
    icon: '⚔️',
    desc: '自动带出战榜中选中的赛季；组队申请幂等，重复点击只产生一条；超时自动重试。',
    features: ['赛季自动带出', '幂等申请', '重试与失败提示'],
  },
  {
    key: 'activities',
    to: '/activities',
    icon: '📒',
    title: '活动台账',
    desc: '版本号乐观锁，离线编辑排队补发，冲突时以服务端版本为准并高亮标出。',
    features: ['乐观锁冲突', '离线排队补发', '服务端版本高亮'],
  },
]

const loadedSet = ref(new Set(loadedRemotes))
const probeRows = ref([])
let timer = null
onMounted(() => {
  // 定时刷新探针与加载状态（远程加载是异步发生的）
  const refresh = () => {
    loadedSet.value = new Set(loadedRemotes)
    const scopes = [
      { scope: ':root', el: document.documentElement },
      { scope: '.rlb-root', el: document.querySelector('.rlb-root') },
      { scope: '.rtm-root', el: document.querySelector('.rtm-root') },
      { scope: '.rac-root', el: document.querySelector('.rac-root') },
    ]
    const varNames = ['--sh-primary', '--rlb-primary', '--rtm-primary', '--rac-primary']
    probeRows.value = varNames.map((varName) => ({
      varName,
      cells: scopes.map(({ scope, el }) => ({
        scope,
        value: el ? getComputedStyle(el).getPropertyValue(varName).trim() : '',
      })),
    }))
  }
  refresh()
  timer = setInterval(refresh, 800)
})
onUnmounted(() => clearInterval(timer))
</script>

<style scoped>
.sh-home {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.sh-home__hero {
  padding: 28px;
}
.sh-home__hero h1 {
  margin: 0 0 10px;
}
.sh-home__hero p {
  margin: 6px 0;
  color: var(--sh-text-dim);
}
.sh-home__hint {
  font-size: 13px;
  line-height: 1.7;
}
.sh-home__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 18px;
}
.sh-home__card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 22px;
  text-decoration: none;
  color: var(--sh-text);
  transition: transform 0.15s ease, border-color 0.15s ease;
}
.sh-home__card:hover {
  transform: translateY(-4px);
  border-color: var(--sh-primary);
}
.sh-home__icon {
  font-size: 36px;
}
.sh-home__card h2 {
  margin: 0;
  font-size: 19px;
}
.sh-home__card p {
  margin: 0;
  font-size: 13px;
  color: var(--sh-text-dim);
  line-height: 1.6;
}
.sh-home__features {
  margin: 6px 0 0;
  padding-left: 18px;
  font-size: 12px;
  color: var(--sh-text-dim);
  line-height: 1.8;
}
.sh-home__probe {
  padding: 22px;
}
.sh-home__probe h2 {
  margin: 0 0 8px;
  font-size: 16px;
}
.sh-home__probe-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 8px 4px;
  border-bottom: 1px dashed var(--sh-border);
  font-size: 13px;
}
.sh-home__probe-cells {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
</style>
