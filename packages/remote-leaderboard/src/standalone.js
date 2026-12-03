// 独立运行入口（脱离门户壳单独开发/调试该远程时使用）
import { createApp } from 'vue'
import LeaderboardApp from './LeaderboardApp.vue'
import { store } from '@portal/shared'

// standalone 模式补一个演示会话，保证接口鉴权头可用
if (!store.state.user) {
  store.setSession(
    { id: 1, name: '林晚舟', avatar: '🧙', role: '会长', guild_id: 1, guild: { id: 1, name: '苍穹之翼' } },
    'standalone-token',
  )
  store.selectSeason('S12')
  store.selectGuild(1)
}
createApp(LeaderboardApp).mount('#app')
