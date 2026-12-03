import { sampleSection } from '../core/section';
import { getTip } from '../core/catalog';
import type { StudioParams } from '../core/types';

/**
 * <section-profile> 花嘴齿形截面 2D 预览(SVG)。
 * 齿深 toothDepth 变化直接反映在轮廓起伏上 —— 与 3D 扫掠共用 section.ts。
 */
export class SectionProfile extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { display: block; }
        .cap { font-size: 12.5px; color: #6b5448; margin-bottom: 4px; }
        svg { width: 100%; height: 150px; background: #fffaf4; border-radius: 8px; border: 1px solid #e7d8c8; }
        .hint { font-size: 10.5px; color: #8a7467; margin-top: 2px; }
      </style>
      <div class="cap">齿形截面轮廓(当前花嘴)</div>
      <svg viewBox="-12 -12 24 24" role="img" aria-label="齿形截面"></svg>
      <div class="hint"></div>
    `;
  }

  render(p: StudioParams): void {
    const tip = getTip(p.tipId);
    const pts = sampleSection(tip.style, p.borderRadius, p.toothDepth, tip.teeth);
    const svg = this.shadowRoot!.querySelector('svg')!;
    // 以最大半径归一化到 ±10 视图
    const maxR = Math.max(...pts.map((q) => q.r));
    const d = pts
      .map((q, i) => `${i === 0 ? 'M' : 'L'}${((q.x / maxR) * 10).toFixed(2)},${(
        (-q.y / maxR) *
        10
      ).toFixed(2)}`)
      .join(' ');

    svg.innerHTML = `
      <circle cx="0" cy="0" r="${(p.borderRadius / maxR) * 10}" fill="none"
              stroke="#d9c3b0" stroke-width="0.25" stroke-dasharray="0.5 0.5"/>
      <path d="${d} Z" fill="rgba(217,122,150,.25)" stroke="#b05a73" stroke-width="0.35"
            stroke-linejoin="round"/>
    `;
    this.shadowRoot!.querySelector('.hint')!.textContent =
      `${tip.id} · ${tip.teeth} 齿 · 齿深 ${p.toothDepth.toFixed(1)} mm · 条带半径 ${p.borderRadius.toFixed(1)} mm`;
  }
}

customElements.define('section-profile', SectionProfile);
