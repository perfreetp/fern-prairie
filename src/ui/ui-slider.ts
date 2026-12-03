/**
 * <ui-slider> 带数值回显的范围滑块(Shadow DOM 封装)。
 * 通过 configure() 配置,用户拖动时派发 CustomEvent('input', {detail: value})。
 */
export class UiSlider extends HTMLElement {
  private input!: HTMLInputElement;
  private valueLabel!: HTMLSpanElement;
  private labelEl!: HTMLSpanElement;
  private unit = '';
  private decimals = 1;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { display: block; margin-bottom: 12px; }
        .row { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 3px; }
        .label { font-size: 12.5px; color: #6b5448; }
        .value { font-size: 12.5px; font-variant-numeric: tabular-nums; color: #b05a73; font-weight: 600; }
        input[type=range] { width: 100%; accent-color: #d97a96; cursor: pointer; margin: 0; }
      </style>
      <div class="row"><span class="label"></span><span class="value"></span></div>
      <input type="range" />
    `;
    this.labelEl = root.querySelector('.label')!;
    this.valueLabel = root.querySelector('.value')!;
    this.input = root.querySelector('input')!;
    this.input.addEventListener('input', () => {
      this.syncLabel();
      this.dispatchEvent(
        new CustomEvent('input', { detail: this.numericValue, bubbles: true, composed: true }),
      );
    });
  }

  private get numericValue(): number {
    return Number(this.input.value);
  }

  private syncLabel(): void {
    this.valueLabel.textContent = `${this.numericValue.toFixed(this.decimals)}${this.unit}`;
  }

  get value(): number {
    return this.numericValue;
  }

  set value(v: number) {
    this.input.value = String(v);
    this.syncLabel();
  }

  configure(cfg: {
    label: string;
    min: number;
    max: number;
    step: number;
    value: number;
    unit?: string;
    decimals?: number;
  }): void {
    this.labelEl.textContent = cfg.label;
    this.input.min = String(cfg.min);
    this.input.max = String(cfg.max);
    this.input.step = String(cfg.step);
    this.input.value = String(cfg.value);
    this.unit = cfg.unit ?? '';
    this.decimals = cfg.decimals ?? 1;
    this.syncLabel();
  }
}

customElements.define('ui-slider', UiSlider);
