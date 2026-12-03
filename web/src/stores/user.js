import { defineStore } from 'pinia';

const LS_KEY = 'campfit.user';

function readPersisted() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; }
}

/** 模拟登录身份：搭配师 / 店长 */
export const useUserStore = defineStore('user', {
  state: () => {
    const p = readPersisted();
    return {
      role: p.role || 'stylist',          // stylist | manager
      name: p.name || '林小满',
    };
  },
  getters: {
    isManager: s => s.role === 'manager',
  },
  actions: {
    setRole(role) {
      this.role = role;
      this.name = role === 'manager' ? '周砚' : '林小满';
      localStorage.setItem(LS_KEY, JSON.stringify({ role: this.role, name: this.name }));
    },
  },
});
