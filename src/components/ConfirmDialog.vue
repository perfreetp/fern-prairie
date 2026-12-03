<template>
  <div v-if="ui.confirmState" class="modal-mask" @click.self="cancel">
    <div class="modal" style="width: min(460px, 100%)" role="dialog" aria-modal="true">
      <div class="modal-body" style="padding: 22px 22px 8px">
        <div class="confirm-head">
          <span class="confirm-icon" :class="ui.confirmState.danger ? 'danger' : 'warn'">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 3l10 18H2L12 3z" />
              <path d="M12 10v4M12 17.5v.5" />
            </svg>
          </span>
          <h3 class="modal-title">{{ ui.confirmState.title }}</h3>
        </div>
        <div class="confirm-msg">{{ ui.confirmState.message }}</div>
      </div>
      <div class="modal-foot">
        <button class="btn" @click="cancel">{{ ui.confirmState.cancelText }}</button>
        <button class="btn" :class="ui.confirmState.danger ? 'btn-danger' : 'btn-primary'" @click="ok">
          {{ ui.confirmState.confirmText }}
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { useUiStore } from '../stores/ui.js'
const ui = useUiStore()
function ok() { ui.answerConfirm(true) }
function cancel() { ui.answerConfirm(false) }
</script>

<style scoped>
.confirm-head { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.confirm-icon {
  width: 42px; height: 42px; border-radius: 12px;
  display: grid; place-items: center; flex: none;
}
.confirm-icon.danger { background: rgba(248,113,113,0.15); color: #fca5a5; border: 1px solid rgba(248,113,113,0.4); }
.confirm-icon.warn { background: rgba(251,191,36,0.14); color: #fcd34d; border: 1px solid rgba(251,191,36,0.38); }
.confirm-msg { color: var(--muted); font-size: 13.5px; white-space: pre-line; line-height: 1.7; }
</style>
