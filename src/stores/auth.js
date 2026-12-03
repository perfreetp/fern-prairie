import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

const STORAGE_KEY = 'raid.currentUser'

/** 当前演示身份：团长 / 带练员 / 管理员（顶部切换，用于体验三种角色权限） */
export const useAuthStore = defineStore('auth', () => {
  const users = ref([])
  const currentUserId = ref(localStorage.getItem(STORAGE_KEY) || 'u-leader-1')

  const currentUser = computed(
    () => users.value.find((u) => u.id === currentUserId.value) || null
  )
  const role = computed(() => currentUser.value?.role || 'leader')
  /** 可排期 / 改规则 / 处理报名：团长与管理员 */
  const canSchedule = computed(() => role.value === 'leader' || role.value === 'admin')
  const isAdmin = computed(() => role.value === 'admin')

  function setUsers(list) {
    users.value = list
    if (!users.value.some((u) => u.id === currentUserId.value)) {
      currentUserId.value = list.find((u) => u.role === 'leader')?.id || list[0]?.id || ''
    }
  }
  function switchUser(id) {
    currentUserId.value = id
    localStorage.setItem(STORAGE_KEY, id)
  }

  return { users, currentUserId, currentUser, role, canSchedule, isAdmin, setUsers, switchUser }
})
