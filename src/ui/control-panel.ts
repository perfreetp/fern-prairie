import { FROSTING_COLORS, PIPING_TIPS, getTip } from '../core/catalog';
import { borderPitch } from '../core/border';
import type { StudioParams } from '../core/types';
import type { StudioStore } from '../state/store';
import type { UiSlider } from './ui-slider';
import type { SwatchRow } from './swatch-row';
import type { SectionProfile } from './section-profile';
import type { CoilOverlap } from './coil-overlap';

interface SliderCfg {
  key: keyof StudioParams;
  label: string;
  min: number;
  max: number;
  step: number;
  unit?: string;
  decimals?: number;
}

const BORDER_SLIDERS: SliderCfg[] = [
  { key: 'rotationSpeed', label: '旋转速度(转/圈路径)', min: 1, max: 12, step: 0.1, decimals: 1 },
  { key: 'innerRadius', label: '螺旋起始半径', min: 30, max: 98, step: 0.5, unit: ' mm' },
  { key: 'outerRadius', label: '螺旋终止半径', min: 76, max: 100, step: 0.5, unit: ' mm' },
  { key: 'coilSpacing', label: '圈间距', min: 3, max: 24, step: 0.5, unit: ' mm' },
  { key: 'toothDepth', label: '齿深(截面振幅)', min: 0.2, max: 4, step: 0.1, unit: ' mm' },
  { key: 'borderRadius', label: '花边条带半径', min: 2, max: 10, step: 0.1, unit: ' mm' },
];

const DRIZZLE_SLIDERS: SliderCfg[] = [
  { key: 'drizzleInnerRadius', label: '淋面起始半径', min: 2, max: 40, step: 0.5, unit: ' mm' },
  { key: 'drizzleOuterRadius', label: '淋面终止半径', min: 20, max: 92, step: 0.5, unit: ' mm' },
  { key: 'drizzleCoilSpacing', label: '淋面圈间距', min: 3, max: 20, step: 0.5, unit: ' mm' },
  { key: 'drizzleRadiusInner', label: '中心端粗细半径', min: 0.5, max: 8, step: 0.1, unit: ' mm' },
  { key: 'drizzleRadiusOuter', label: '外端粗细半径', min: 0.5, max: 10, step: 0.1, unit: ' mm' },
];

/**
 * <control-panel> 全部参数控件的宿主,双向绑定 StudioStore。
 * 程序化核心参数(旋转速度→齿距、齿深→截面)的回显在这里实时给出。
 */
export class ControlPanel extends HTMLElement {
  private store!: StudioStore;
  private sliders = new Map<keyof StudioParams, UiSlider>();
  private tipSelect!: HTMLSelectElement;
  private teethReadout!: HTMLSpanElement;
  private pitchReadout!: HTMLSpanElement;
  private seamToggle!: HTMLInputElement;
  private drizzleToggle!: HTMLInputElement;
  private sectionPreview!: SectionProfile;
  private coilPreview!: CoilOverlap;
  private borderSwatches!: SwatchRow;
  private drizzleSwatches!: SwatchRow;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { display: block; }
        section { margin-bottom: 18px; }
        h3 {
          font-size: 12px; letter-spacing: .12em; color: #b05a73;
          margin: 0 0 8px; text-transform: uppercase;
          border-bottom: 1px solid #ecdccb; padding-bottom: 5px;
        }
        select {
          width: 100%; padding: 7px 9px; border-radius: 8px;
          border: 1px solid #d9c3b0; background: #fffaf4; color: #5a463a;
          font-size: 12.5px; cursor: pointer;
        }
        .teeth { font-size: 11.5px; color: #8a7467; margin: 6px 0 10px; }
        .teeth b { color: #b05a73; }
        .stats {
          background: #fff3e8; border: 1px solid #ecdccb; border-radius: 8px;
          padding: 8px 10px; font-size: 11.5px; color: #6b5448; line-height: 1.7;
          margin: 8px 0 4px;
        }
        .stats b { color: #b05a73; font-variant-numeric: tabular-nums; }
        .check { display: flex; align-items: center; gap: 7px; font-size: 12.5px; color: #6b5448; margin: 8px 0; cursor: pointer; }
        .check input { accent-color: #d97a96; width: 15px; height: 15px; cursor: pointer; }
      </style>

      <section>
        <h3>① 裱花嘴(店里样册)</h3>
        <select class="tip-select"></select>
        <div class="teeth">带出参数:齿数 <b class="teeth-n"></b> · 默认齿深 <b class="depth-n"></b> mm · 出料口 <b class="rad-n"></b> mm</div>
        <section-profile></section-profile>
      </section>

      <section>
        <h3>② 花边螺旋与齿距</h3>
        <div class="border-sliders"></div>
        <div class="stats pitch"></div>
        <label class="check"><input type="checkbox" class="seam" /> 接缝自动错开半个齿距</label>
        <coil-overlap></coil-overlap>
      </section>

      <section>
        <h3>③ 螺旋淋面</h3>
        <label class="check"><input type="checkbox" class="drizzle-vis" /> 显示淋面</label>
        <div class="drizzle-sliders"></div>
      </section>

      <section>
        <h3>④ 糖霜色卡(分开上色)</h3>
        <swatch-row class="border-color"></swatch-row>
        <div style="height:10px"></div>
        <swatch-row class="drizzle-color"></swatch-row>
      </section>
    `;
  }

  bind(store: StudioStore): void {
    this.store = store;
    const root = this.shadowRoot!;

    // —— 花嘴下拉 ——
    this.tipSelect = root.querySelector('.tip-select')!;
    this.tipSelect.innerHTML = PIPING_TIPS.map(
      (t) => `<option value="${t.id}">${t.name}</option>`,
    ).join('');
    this.tipSelect.addEventListener('change', () => store.selectTip(this.tipSelect.value));
    this.teethReadout = root.querySelector('.teeth-n')!;

    // —— 滑块组 ——
    this.buildSliders('.border-sliders', BORDER_SLIDERS);
    this.buildSliders('.drizzle-sliders', DRIZZLE_SLIDERS);

    // —— 勾选项 ——
    this.seamToggle = root.querySelector('.seam')!;
    this.seamToggle.addEventListener('change', () =>
      store.update({ seamHalfOffset: this.seamToggle.checked }),
    );
    this.drizzleToggle = root.querySelector('.drizzle-vis')!;
    this.drizzleToggle.addEventListener('change', () =>
      store.update({ drizzleVisible: this.drizzleToggle.checked }),
    );

    // —— 预览与色卡 ——
    this.sectionPreview = root.querySelector('section-profile')!;
    this.coilPreview = root.querySelector('coil-overlap')!;
    this.pitchReadout = root.querySelector('.pitch')!;
    this.borderSwatches = root.querySelector('.border-color')!;
    this.drizzleSwatches = root.querySelector('.drizzle-color')!;
    this.borderSwatches.addEventListener('pick', (e) =>
      store.update({ borderColor: (e as CustomEvent<string>).detail }),
    );
    this.drizzleSwatches.addEventListener('pick', (e) =>
      store.update({ drizzleColor: (e as CustomEvent<string>).detail }),
    );

    this.sync(store.value);
    store.subscribe((p) => this.sync(p));
  }

  private buildSliders(selector: string, cfgList: SliderCfg[]): void {
    const host = this.shadowRoot!.querySelector(selector)!;
    for (const cfg of cfgList) {
      const el = document.createElement('ui-slider') as UiSlider;
      host.appendChild(el);
      el.configure({
        label: cfg.label,
        min: cfg.min,
        max: cfg.max,
        step: cfg.step,
        value: this.store.value[cfg.key] as number,
        unit: cfg.unit ?? '',
        decimals: cfg.decimals ?? 1,
      });
      el.addEventListener('input', () => this.onSlider(cfg, el.value));
      this.sliders.set(cfg.key, el);
    }
  }

  private onSlider(cfg: SliderCfg, raw: number): void {
    const p = this.store.value;
    const patch: Partial<StudioParams> = { [cfg.key]: raw };
    // 几何不变量:内圈始终小于外圈,留 4mm 余量
    if (cfg.key === 'innerRadius') patch.outerRadius = Math.max(p.outerRadius, raw + 4);
    if (cfg.key === 'outerRadius') patch.innerRadius = Math.min(p.innerRadius, raw - 4);
    if (cfg.key === 'drizzleInnerRadius')
      patch.drizzleOuterRadius = Math.max(p.drizzleOuterRadius, raw + 4);
    if (cfg.key === 'drizzleOuterRadius')
      patch.drizzleInnerRadius = Math.min(p.drizzleInnerRadius, raw - 4);
    this.store.update(patch);
  }

  private sync(p: StudioParams): void {
    this.tipSelect.value = p.tipId;
    const tip = getTip(p.tipId);
    this.teethReadout.textContent = String(tip.teeth);
    this.shadowRoot!.querySelector('.depth-n')!.textContent = tip.depth.toFixed(1);
    this.shadowRoot!.querySelector('.rad-n')!.textContent = tip.baseRadius.toFixed(1);

    for (const [key, el] of this.sliders) el.value = p[key] as number;
    this.seamToggle.checked = p.seamHalfOffset;
    this.drizzleToggle.checked = p.drizzleVisible;

    // 程序化核心回显:齿距随旋转速度/半径重算
    const pIn = borderPitch(p.innerRadius, p);
    const pOut = borderPitch(p.outerRadius, p);
    const turns = (p.outerRadius - p.innerRadius) / p.coilSpacing;
    this.pitchReadout.innerHTML =
      `旋转速度 <b>${p.rotationSpeed.toFixed(1)}</b> 转/圈 → 齿距 ` +
      `内圈 <b>${pIn.toFixed(2)}</b> mm → 外圈 <b>${pOut.toFixed(2)}</b> mm/齿` +
      `(速度越大齿越密)<br>路径共 <b>${turns.toFixed(1)}</b> 圈,` +
      `接缝错位 <b>${p.seamHalfOffset ? '开' : '关'}</b>`;

    this.sectionPreview.render(p);
    this.coilPreview.render(p);
    this.borderSwatches.render({
      title: '花边糖霜',
      colors: FROSTING_COLORS,
      selectedHex: p.borderColor,
    });
    this.drizzleSwatches.render({
      title: '淋面糖霜',
      colors: FROSTING_COLORS,
      selectedHex: p.drizzleColor,
    });
  }
}

customElements.define('control-panel', ControlPanel);
