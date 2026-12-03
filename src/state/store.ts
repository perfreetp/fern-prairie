import { getTip } from '../core/catalog';
import type { StudioParams } from '../core/types';

type Listener = (params: StudioParams) => void;

/**
 * 微型响应式 Store:一份不可变参数 + 订阅通知。
 * update 做浅合并并返回新对象,UI 与 3D 场景各自订阅、按需重建。
 */
export class StudioStore {
  private params: StudioParams;
  private listeners = new Set<Listener>();

  constructor(initial: StudioParams) {
    this.params = initial;
  }

  get value(): StudioParams {
    return this.params;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  update(patch: Partial<StudioParams>): void {
    this.params = { ...this.params, ...patch };
    this.listeners.forEach((fn) => fn(this.params));
  }

  /** 选裱花嘴:从样册带出齿数、齿深与基准条带半径 */
  selectTip(tipId: string): void {
    const tip = getTip(tipId);
    this.update({
      tipId: tip.id,
      teeth: tip.teeth,
      toothDepth: tip.depth,
      borderRadius: tip.baseRadius,
    });
  }

  replace(next: StudioParams): void {
    this.params = { ...next };
    this.listeners.forEach((fn) => fn(this.params));
  }
}
