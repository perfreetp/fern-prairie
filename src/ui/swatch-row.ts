import type { FrostingColor } from '../core/types';

/**
 * <swatch-row> 糖霜色卡:一行色块,点击派发 CustomEvent('pick', {detail: hex})。
 * 花边与淋面各放一行,实现分开上色。
 */
export class SwatchRow extends HTMLElement {
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { display: block; }
        .title { font-size: 12.5px; color: #6b5448; margin-bottom: 5px; }
        .row { display: flex; flex-wrap: wrap; gap: 6px; }
        button {
          width: 26px; height: 26px; border-radius: 50%;
          border: 2px solid rgba(0,0,0,.12); cursor: pointer;
          padding: 0; transition: transform .12s, box-shadow .12s;
        }
        button:hover { transform: scale(1.12); }
        button[selected] {
          box-shadow: 0 0 0 2px #fff, 0 0 0 4px #b05a73;
          transform: scale(1.08);
        }
        .name { font-size: 10.5px; color: #8a7467; margin-top: 4px; }
      </style>
      <div class="title"></div>
      <div class="row"></div>
      <div class="name"></div>
    `;
  }

  render(cfg: { title: string; colors: readonly FrostingColor[]; selectedHex: string }): void {
    const root = this.shadowRoot!;
    root.querySelector('.title')!.textContent = cfg.title;
    const row = root.querySelector('.row')!;
    row.innerHTML = '';
    let selectedName = '';
    for (const c of cfg.colors) {
      const btn = document.createElement('button');
      btn.style.background = c.hex;
      btn.title = c.name;
      if (c.hex.toLowerCase() === cfg.selectedHex.toLowerCase()) {
        btn.setAttribute('selected', '');
        selectedName = c.name;
      }
      btn.addEventListener('click', () => {
        this.dispatchEvent(
          new CustomEvent('pick', { detail: c.hex, bubbles: true, composed: true }),
        );
      });
      row.appendChild(btn);
    }
    root.querySelector('.name')!.textContent = `当前:${selectedName}`;
  }
}

customElements.define('swatch-row', SwatchRow);
