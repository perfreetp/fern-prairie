<template>
  <div class="sh-remote-host">
    <component :is="asyncComp" :remote="remote" />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, h } from 'vue'
import { loadRemoteComponent, loadedRemotes } from '../remote-runtime.js'

const props = defineProps({ remote: { type: String, required: true } })

function LoadingBox() {
  return h('div', { class: 'sh-remote-loading' }, [
    h('div', { class: 'sh-spinner' }),
    h('p', null, `正在按需加载子系统：${props.remote} …`),
    h('small', null, '首次进入会拉取该子系统的 manifest / remoteEntry，之后走缓存'),
  ])
}

function ErrorBox({ retry }) {
  return h('div', { class: 'sh-remote-error' }, [
    h('p', null, '⚠️ 子系统加载失败（远程服务可能未启动）'),
    h('button', { class: 'sh-btn sh-btn--primary', onClick: retry }, '重新加载'),
  ])
}

const asyncComp = computed(() =>
  defineAsyncComponent({
    loader: async () => {
      const mod = await loadRemoteComponent(props.remote)
      // 标记给首页探针（loadedRemotes 是模块级 Set，由加载器维护）
      loadedRemotes.add(props.remote)
      return mod.default
    },
    loadingComponent: LoadingBox,
    errorComponent: ErrorBox,
    delay: 0,
    timeout: 30000,
  }),
)
</script>

<style scoped>
.sh-remote-host {
  min-height: 60vh;
}
.sh-remote-loading,
.sh-remote-error {
  margin: 40px auto;
  max-width: 520px;
  text-align: center;
  padding: 48px 24px;
  background: var(--sh-panel);
  border: 1px dashed var(--sh-border);
  border-radius: var(--sh-radius);
  color: var(--sh-text-dim);
}
.sh-remote-loading p {
  color: var(--sh-text);
  margin: 14px 0 6px;
}
.sh-spinner {
  width: 34px;
  height: 34px;
  margin: 0 auto;
  border: 3px solid var(--sh-border);
  border-top-color: var(--sh-primary);
  border-radius: 50%;
  animation: sh-rot 0.9s linear infinite;
}
@keyframes sh-rot {
  to {
    transform: rotate(360deg);
  }
}
</style>
