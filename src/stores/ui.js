import { defineStore } from 'pinia'
import { ref } from 'vue'

/** 跨页面共用的弹窗 / 确认框状态 */
export const useUiStore = defineStore('ui', () => {
  /** 活动详情弹窗当前实例 id（calendar store.instances 中的复合 id） */
  const detailId = ref(null)
  /** 活动表单弹窗 */
  const formOpen = ref(false)
  const formDraft = ref(null) // 新建时的预填时段
  const editingEventId = ref(null) // 非空 => 编辑系列

  /** 通用确认框 */
  const confirmState = ref(null)

  function openDetail(id) {
    detailId.value = id
  }
  function closeDetail() {
    detailId.value = null
  }
  function openCreate(draft) {
    editingEventId.value = null
    formDraft.value = draft
    formOpen.value = true
  }
  function openEdit(eventId) {
    editingEventId.value = eventId
    formDraft.value = null
    formOpen.value = true
  }
  function closeForm() {
    formOpen.value = false
    formDraft.value = null
    editingEventId.value = null
  }

  /** 返回 Promise<boolean> */
  function askConfirm({ title, message, confirmText = '确认', cancelText = '取消', danger = false }) {
    return new Promise((resolve) => {
      confirmState.value = { title, message, confirmText, cancelText, danger, resolve }
    })
  }
  function answerConfirm(ok) {
    confirmState.value?.resolve?.(ok)
    confirmState.value = null
  }

  return {
    detailId, formOpen, formDraft, editingEventId, confirmState,
    openDetail, closeDetail, openCreate, openEdit, closeForm,
    askConfirm, answerConfirm
  }
})
