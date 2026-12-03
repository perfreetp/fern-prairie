import { state } from "../store";

export function StatusBar() {
  const issues = state.report
    ? state.report.colliderHits + state.report.boundaryHits + state.report.floorHits
    : null;
  return (
    <div class="statusbar">
      <span class="chip">FPS {state.fps}</span>
      <span class="chip">碰撞体 {state.colliderCount}</span>
      {issues !== null && (
        <span classList={{ chip: true, bad: issues > 0, good: issues === 0 }}>
          {issues === 0 ? "✓ 质检通过" : `⚠ 质检问题 ${issues}`}
        </span>
      )}
      <span class="hint">{state.hint}</span>
      <span class="chip">Babylon.js + SolidJS</span>
    </div>
  );
}
