import { createApp } from 'vue'
import TeamApp from './TeamApp.vue'
import { store } from '@portal/shared'

if (!store.state.user) {
  store.setSession(
    { id: 1, name: '林晚舟', avatar: '🧙', role: '会长', guild_id: 1, guild: { id: 1, name: '苍穹之翼' } },
    'standalone-token',
  )
  store.selectSeason('S12')
  store.selectGuild(1)
}
createApp(TeamApp).mount('#app')
