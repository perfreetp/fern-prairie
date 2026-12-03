import { defineStore } from 'pinia';

const LS_KEY = 'campfit.ui';

function readPersisted() {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; }
}

/**
 * 界面状态持久化：
 * - 搭配区（装备库）勾选的装备、分类筛选
 * - 对比表的缩放级别、勾选
 * 刷新 / 切换主题后均不丢失。
 */
export const useUiStore = defineStore('ui', {
  state: () => {
    const p = readPersisted();
    return {
      // 装备库勾选（equipment_id 数组）与筛选
      equipChecked: Array.isArray(p.equipChecked) ? p.equipChecked : [],
      equipCategory: p.equipCategory || '',
      equipKeyword: p.equipKeyword || '',
      // 对比快照表
      compareZoom: typeof p.compareZoom === 'number' ? p.compareZoom : 1,
      compareChecked: Array.isArray(p.compareChecked) ? p.compareChecked : [],
      compareVersion: p.compareVersion ?? null,
      // 搭配单编辑页表格缩放
      planTableZoom: typeof p.planTableZoom === 'number' ? p.planTableZoom : 1,
    };
  },
  actions: {
    persist() {
      localStorage.setItem(LS_KEY, JSON.stringify({
        equipChecked: this.equipChecked,
        equipCategory: this.equipCategory,
        equipKeyword: this.equipKeyword,
        compareZoom: this.compareZoom,
        compareChecked: this.compareChecked,
        compareVersion: this.compareVersion,
        planTableZoom: this.planTableZoom,
      }));
    },
    setEquipChecked(ids) { this.equipChecked = ids; this.persist(); },
    setEquipFilter(category, keyword) {
      this.equipCategory = category;
      this.equipKeyword = keyword;
      this.persist();
    },
    setCompareZoom(z) { this.compareZoom = Math.min(1.5, Math.max(0.7, z)); this.persist(); },
    setCompareChecked(rows) { this.compareChecked = rows; this.persist(); },
    setCompareVersion(v) { this.compareVersion = v; this.persist(); },
    setPlanTableZoom(z) { this.planTableZoom = Math.min(1.5, Math.max(0.7, z)); this.persist(); },
  },
});
