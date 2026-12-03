import type { StudioParams } from '../core/types';

/**
 * <coil-overlap> 相邻两圈叠合量 2D 预览(SVG)。
 * 两个圆代表相邻两圈花边的横截面,间距 = 圈间距,直径 = 2×条带半径,
 * 叠多少 / 留多大缝一眼可见。
 */
export class CoilOverlap extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { display: block; }
        .cap { font-size: 12.5px; color: #6b5448; margin-bottom: 4px; }
        svg { width: 100%; height: 120px; background: #fffaf4; border-radius: 8px; border: 1px solid #e7d8c8; }
        .hint { font-size: 10.5px; color: #8a7467; margin-top: 2px; }
      </style>
      <div class="cap">圈间叠合(横截面示意)</div>
      <svg viewBox="0 0 200 90" role="img" aria-label="圈间距与叠合"></svg>
      <div class="hint"></div>
    `;
  }

  render(p: StudioParams): void {
    const r = p.borderRadius;
    const overlap = 2 * r - p.coilSpacing; // >0 叠合,<0 留缝
    const svg = this.shadowRoot!.querySelector('svg')!;

    // 几何示意:画布上把两圆按真实 spacing/直径比例画出(缩放适配视图)
    const scale = 78 / Math.max(2 * r, p.coilSpacing + 2 * r);
    const rPx = r * scale;
    const gapPx = p.coilSpacing * scale;
    const c1x = 100 - gapPx / 2;
    const c2x = 100 + gapPx / 2;
    const cy = 45;

    svg.innerHTML = `
      <line x1="${c1x - rPx}" y1="${cy + rPx + 6}" x2="${c1x + rPx}" y2="${cy + rPx + 6}"
            stroke="#b05a73" stroke-width="1.2"/>
      <circle cx="${c1x}" cy="${cy}" r="${rPx}" fill="rgba(217,122,150,.30)" stroke="#b05a73" stroke-width="1.4"/>
      <circle cx="${c2x}" cy="${cy}" r="${rPx}" fill="rgba(120,90,160,.25)" stroke="#6f5aa0" stroke-width="1.4"/>
      <line x1="${c1x}" y1="${cy - rPx - 8}" x2="${c2x}" y2="${cy - rPx - 8}"
            stroke="#7a6a5c" stroke-width="1" stroke-dasharray="3 2"/>
      <text x="100" y="${cy - rPx - 12}" text-anchor="middle" font-size="9" fill="#7a6a5c">
        圈间距 ${p.coilSpacing.toFixed(1)}
      </text>
    `;

    const hint = this.shadowRoot!.querySelector<HTMLElement>('.hint')!;
    if (overlap > 0.05) {
      hint.textContent = `叠合 ${overlap.toFixed(1)} mm(两圈互相挤压)`;
      hint.style.color = '#b05a73';
    } else if (overlap < -0.05) {
      hint.textContent = `留缝 ${Math.abs(overlap).toFixed(1)} mm(两圈不接触)`;
      hint.style.color = '#a06a2c';
    } else {
      hint.textContent = '恰好相切';
      hint.style.color = '#3f7a4d';
    }
  }
}

customElements.define('coil-overlap', CoilOverlap);
