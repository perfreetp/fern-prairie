import { defineStore } from 'pinia';

const LS_KEY = 'campfit.theme';

function readPersisted() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; }
}

export const useThemeStore = defineStore('theme', {
  state: () => {
    const p = readPersisted();
    return {
      mode: p.mode || (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'),
      brand: p.brand || 'ridge', // ridge=山脊绿 / ember=岩橙
    };
  },
  actions: {
    apply() {
      const root = document.documentElement;
      root.setAttribute('data-mode', this.mode);
      root.setAttribute('data-brand', this.brand);
      root.classList.toggle('dark', this.mode === 'dark');
      localStorage.setItem(LS_KEY, JSON.stringify({ mode: this.mode, brand: this.brand }));
    },
    setMode(mode) { this.mode = mode; this.apply(); },
    setBrand(brand) { this.brand = brand; this.apply(); },
  },
});
