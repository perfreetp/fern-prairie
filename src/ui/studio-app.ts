import { buildBorderMesh } from '../core/border';
import { buildDrizzleMesh } from '../core/drizzle';
import { getTip } from '../core/catalog';
import { BORDER_Y, DRIZZLE_Y } from '../babylon/studio-scene';
import { StudioStore } from '../state/store';
import { sessionStore } from '../state/storage';
import type { StudioParams } from '../core/types';
import type { StudioViewport } from './studio-viewport';
import type { ControlPanel } from './control-panel';
import type { PresetPanel } from './preset-panel';

const BORDER_GEOMETRY_KEYS: Array<keyof StudioParams> = [
  'tipId',
  'toothDepth',
  'teeth',
  'borderRadius',
  'innerRadius',
  'outerRadius',
  'coilSpacing',
  'rotationSpeed',
  'seamHalfOffset',
];

const DRIZZLE_GEOMETRY_KEYS: Array<keyof StudioParams> = [
  'drizzleInnerRadius',
  'drizzleOuterRadius',
  'drizzleCoilSpacing',
  'drizzleRadiusInner',
  'drizzleRadiusOuter',
];

/**
 * <studio-app> 应用根组件:组合控制区、样张区与 3D 视口,
 * 负责把 Store 的参数变化翻译成场景重建(rAF 合并,拖动滑块每帧最多重建一次)。
 */
export class StudioApp extends HTMLElement {
  private store!: StudioStore;
  private viewport!: StudioViewport;
  private rafHandle = 0;
  private prev!: StudioParams;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host {
          --cream: #fffaf4;
          --ink: #5a463a;
          --accent: #b05a73;
          --line: #ecdccb;
          display: flex; flex-direction: column; height: 100vh;
          background: #f3ebe0; color: var(--ink);
          font-family: "PingFang SC", "Microsoft YaHei", "Segoe UI", sans-serif;
        }
        header {
          display: flex; align-items: baseline; gap: 14px;
          padding: 10px 18px; background: #fff; border-bottom: 1px solid var(--line);
        }
        header h1 { font-size: 17px; margin: 0; color: var(--accent); letter-spacing: .04em; }
        header .sub { font-size: 11.5px; color: #9a8878; }
        main { flex: 1; display: flex; min-height: 0; }
        aside {
          width: 340px; flex: none; overflow-y: auto;
          background: var(--cream); border-right: 1px solid var(--line);
          padding: 16px 16px 28px;
        }
        .stage { flex: 1; min-width: 0; position: relative; }
      </style>
      <header>
        <h1>裱花工作室</h1>
        <span class="sub">花边扫掠 × 螺旋淋面 · 程序化纹理生成(TypeScript + Web Components + Babylon.js)</span>
      </header>
      <main>
        <aside>
          <control-panel></control-panel>
          <preset-panel></preset-panel>
        </aside>
        <div class="stage">
          <studio-viewport></studio-viewport>
        </div>
      </main>
    `;
  }

  connectedCallback(): void {
    this.store = new StudioStore(sessionStore.load());
    this.prev = this.store.value;

    const panel = this.shadowRoot!.querySelector<ControlPanel>('control-panel')!;
    const presets = this.shadowRoot!.querySelector<PresetPanel>('preset-panel')!;
    this.viewport = this.shadowRoot!.querySelector<StudioViewport>('studio-viewport')!;
    panel.bind(this.store);
    presets.bind(this.store);

    // 首帧全量构建
    this.rebuildAll(this.store.value);
    this.store.subscribe(() => this.schedule());
  }

  disconnectedCallback(): void {
    cancelAnimationFrame(this.rafHandle);
    this.viewport?.dispose();
  }

  private schedule(): void {
    if (this.rafHandle) return;
    this.rafHandle = requestAnimationFrame(() => {
      this.rafHandle = 0;
      this.flush();
    });
  }

  private changed(keys: Array<keyof StudioParams>, next: StudioParams): boolean {
    return keys.some((k) => this.prev[k] !== next[k]);
  }

  private flush(): void {
    const next = this.store.value;
    const scene = this.viewport.scene;

    if (this.changed(BORDER_GEOMETRY_KEYS, next)) {
      const border = buildBorderMesh(next, getTip(next.tipId), BORDER_Y);
      scene.setBorderGeometry(border.mesh);
    }
    if (this.changed(DRIZZLE_GEOMETRY_KEYS, next) || next.drizzleVisible !== this.prev.drizzleVisible) {
      if (next.drizzleVisible) {
        scene.setDrizzleGeometry(buildDrizzleMesh(next, DRIZZLE_Y).mesh);
      } else {
        scene.setDrizzleGeometry(null);
      }
    }

    if (next.borderColor !== this.prev.borderColor) scene.setBorderColor(next.borderColor);
    if (next.drizzleColor !== this.prev.drizzleColor) scene.setDrizzleColor(next.drizzleColor);
    scene.setDrizzleVisible(next.drizzleVisible);

    this.prev = next;
    sessionStore.save(next);
  }

  private rebuildAll(p: StudioParams): void {
    const scene = this.viewport.scene;
    scene.setBorderGeometry(buildBorderMesh(p, getTip(p.tipId), BORDER_Y).mesh);
    scene.setDrizzleGeometry(p.drizzleVisible ? buildDrizzleMesh(p, DRIZZLE_Y).mesh : null);
    scene.setBorderColor(p.borderColor);
    scene.setDrizzleColor(p.drizzleColor);
    scene.setDrizzleVisible(p.drizzleVisible);
    this.prev = { ...p };
  }
}

customElements.define('studio-app', StudioApp);
