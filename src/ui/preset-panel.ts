import { presetStore } from '../state/storage';
import type { Preset, StudioParams } from '../core/types';
import type { StudioStore } from '../state/store';

/**
 * <preset-panel> 季节新品样张:存当前参数 / 一键调出 / 删除。
 * 样张存 localStorage,刷新与下次打开都在。
 */
export class PresetPanel extends HTMLElement {
  private store!: StudioStore;
  private listEl!: HTMLDivElement;
  private nameInput!: HTMLInputElement;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { display: block; }
        h3 {
          font-size: 12px; letter-spacing: .12em; color: #b05a73;
          margin: 0 0 8px; text-transform: uppercase;
          border-bottom: 1px solid #ecdccb; padding-bottom: 5px;
        }
        .save-row { display: flex; gap: 6px; margin-bottom: 10px; }
        input {
          flex: 1; min-width: 0; padding: 7px 9px; border-radius: 8px;
          border: 1px solid #d9c3b0; background: #fffaf4; font-size: 12.5px;
        }
        button {
          border: none; border-radius: 8px; cursor: pointer; font-size: 12.5px;
        }
        .save { background: #d97a96; color: #fff; padding: 7px 14px; }
        .save:hover { background: #c56581; }
        .preset {
          display: flex; align-items: center; gap: 8px;
          background: #fffaf4; border: 1px solid #e7d8c8; border-radius: 8px;
          padding: 7px 9px; margin-bottom: 6px;
        }
        .meta { flex: 1; min-width: 0; }
        .pname { font-size: 12.5px; color: #5a463a; font-weight: 600; }
        .pdetail { font-size: 10.5px; color: #8a7467; margin-top: 2px; }
        .load { background: #9cb86b; color: #fff; padding: 5px 10px; }
        .del { background: #e3d6c4; color: #7a6a5c; padding: 5px 9px; }
        .empty { font-size: 11.5px; color: #a08f7d; padding: 6px 2px; }
      </style>
      <h3>⑤ 季节新品样张</h3>
      <div class="save-row">
        <input type="text" placeholder="样张名称,如:春日樱花款" maxlength="20" />
        <button class="save">存为样张</button>
      </div>
      <div class="list"></div>
    `;
  }

  bind(store: StudioStore): void {
    this.store = store;
    this.listEl = this.shadowRoot!.querySelector('.list')!;
    this.nameInput = this.shadowRoot!.querySelector('input')!;
    this.shadowRoot!.querySelector('.save')!.addEventListener('click', () => {
      presetStore.save(this.nameInput.value, store.value);
      this.nameInput.value = '';
      this.renderList();
    });
    this.renderList();
  }

  private detail(p: StudioParams): string {
    return `${p.tipId} 花嘴 · 速度 ${p.rotationSpeed.toFixed(1)} · 圈距 ${p.coilSpacing.toFixed(1)} mm · 齿深 ${p.toothDepth.toFixed(1)} mm`;
  }

  private renderList(): void {
    const presets = presetStore.list();
    this.listEl.innerHTML = '';
    if (!presets.length) {
      this.listEl.innerHTML = '<div class="empty">还没有样张,调好参数后点「存为样张」。</div>';
      return;
    }
    for (const preset of presets) {
      const row = document.createElement('div');
      row.className = 'preset';
      row.innerHTML = `
        <div class="meta">
          <div class="pname"></div>
          <div class="pdetail"></div>
        </div>
        <button class="load">调出</button>
        <button class="del">删</button>
      `;
      row.querySelector('.pname')!.textContent = preset.name;
      row.querySelector('.pdetail')!.textContent = this.detail(preset.params);
      row.querySelector<HTMLButtonElement>('.load')!.addEventListener('click', () =>
        this.loadPreset(preset),
      );
      row.querySelector<HTMLButtonElement>('.del')!.addEventListener('click', () => {
        presetStore.remove(preset.id);
        this.renderList();
      });
      this.listEl.appendChild(row);
    }
  }

  private loadPreset(preset: Preset): void {
    this.store.replace(structuredClone(preset.params));
    this.dispatchEvent(
      new CustomEvent('preset-loaded', { detail: preset, bubbles: true, composed: true }),
    );
  }
}

customElements.define('preset-panel', PresetPanel);
