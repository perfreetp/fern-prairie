import { createEffect } from "solid-js";

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (v: number) => void;
}

/** 带实时数值显示的滑杆；onChange 在本地与引擎间同步 */
export function Slider(props: SliderProps) {
  let ref: HTMLInputElement | undefined;
  createEffect(() => {
    if (ref) ref.value = String(props.value);
  });
  return (
    <div class="row">
      <label>{props.label}</label>
      <input
        ref={ref}
        type="range"
        min={props.min}
        max={props.max}
        step={props.step ?? 0.01}
        value={props.value}
        onInput={(e) => props.onChange(parseFloat(e.currentTarget.value))}
      />
      <span class="val">
        {props.value.toFixed(props.step && props.step >= 1 ? 0 : 2)}
        {props.unit ?? ""}
      </span>
    </div>
  );
}
