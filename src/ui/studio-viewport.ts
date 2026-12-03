import { StudioScene } from '../babylon/studio-scene';

/**
 * <studio-viewport> 3D 视口宿主:自建 Canvas 与 Babylon 引擎,
 * 暴露场景实例给应用层做几何/颜色更新。视口角标标注侧面 / 俯视。
 */
export class StudioViewport extends HTMLElement {
  private sceneInstance: StudioScene | null = null;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { display: block; position: relative; width: 100%; height: 100%; }
        canvas { width: 100%; height: 100%; display: block; outline: none; touch-action: none; }
        .tag {
          position: absolute; top: 10px; padding: 3px 10px;
          background: rgba(90,70,58,.72); color: #fff8f0;
          font-size: 11.5px; border-radius: 999px; pointer-events: none;
          letter-spacing: .08em;
        }
        .tag.side { left: 12px; }
        .tag.top { right: 12px; }
        .divider {
          position: absolute; left: 50%; top: 0; bottom: 0; width: 2px;
          background: rgba(120,100,84,.35); pointer-events: none;
        }
      </style>
      <canvas></canvas>
      <div class="divider"></div>
      <div class="tag side">侧面视角 · 判断侧向遮挡</div>
      <div class="tag top">俯视视角 · 判断圈间遮挡</div>
    `;
  }

  get scene(): StudioScene {
    if (!this.sceneInstance) {
      const canvas = this.shadowRoot!.querySelector('canvas')!;
      this.sceneInstance = new StudioScene(canvas);
    }
    return this.sceneInstance;
  }

  dispose(): void {
    this.sceneInstance?.dispose();
    this.sceneInstance = null;
  }
}

customElements.define('studio-viewport', StudioViewport);
