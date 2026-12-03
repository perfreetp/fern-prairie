import { onCleanup, onMount, createEffect, createSignal, Show } from "solid-js";
import { Studio } from "../babylon/studio";
import { state, TOOL_LABELS } from "./store";
import { StudioContext } from "./studioContext";
import { Toolbar } from "./components/Toolbar";
import { ControlPanel } from "./components/ControlPanel";
import { StatusBar } from "./components/StatusBar";

export default function App() {
  let canvasRef: HTMLCanvasElement | undefined;
  const [studio, setStudio] = createSignal<Studio | null>(null);

  onMount(() => {
    if (canvasRef) {
      const s = new Studio(canvasRef);
      canvasRef.addEventListener("contextmenu", (e) => e.preventDefault());
      setStudio(s);
    }
  });

  // 工具切换时刷新手柄显隐（store → engine 的单向同步）
  createEffect(() => {
    void state.tool;
    studio()?.refreshHandles();
  });

  onCleanup(() => studio()?.dispose());

  return (
    <div class="app">
      {/* canvas 常驻，保证 onMount 时可取得 */}
      <div class="viewport">
        <canvas ref={canvasRef} />
        <div class="view-badge">
          当前工具：<b>{TOOL_LABELS[state.tool]}</b>
        </div>
        <Show when={state.busy}>
          <div class="loading-mask">正在加载模型…</div>
        </Show>
      </div>

      <Show when={studio()} keyed>
        {(s) => (
          <StudioContext.Provider value={s}>
            <Toolbar />
            <ControlPanel />
            <StatusBar />
          </StudioContext.Provider>
        )}
      </Show>
    </div>
  );
}
