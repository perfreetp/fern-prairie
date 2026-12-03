import type { Preset, StudioParams } from '../core/types';
import { defaultParams } from '../core/defaults';

const STORAGE_KEY = 'frosting-studio:presets:v1';
const PARAMS_KEY = 'frosting-studio:last-params:v1';

/** 季节新品样张 —— localStorage 持久化,下次直接调出 */
export const presetStore = {
  list(): Preset[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as Preset[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  save(name: string, params: StudioParams): Preset {
    const presets = this.list();
    const preset: Preset = {
      id: `ps_${Date.now().toString(36)}_${presets.length}`,
      name: name.trim() || `季节新品 ${presets.length + 1}`,
      createdAt: Date.now(),
      params: structuredClone(params),
    };
    presets.unshift(preset);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(presets.slice(0, 24)));
    return preset;
  },

  remove(id: string): void {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(this.list().filter((p) => p.id !== id)),
    );
  },
};

/** 记住上次工作参数,刷新后自动恢复 */
export const sessionStore = {
  load(): StudioParams {
    try {
      const raw = localStorage.getItem(PARAMS_KEY);
      if (!raw) return defaultParams();
      return { ...defaultParams(), ...(JSON.parse(raw) as Partial<StudioParams>) };
    } catch {
      return defaultParams();
    }
  },
  save(params: StudioParams): void {
    try {
      localStorage.setItem(PARAMS_KEY, JSON.stringify(params));
    } catch {
      /* 隐私模式等场景静默降级 */
    }
  },
};
