import { state, setState, BRUSH_LABELS, type BrushMode } from "../store";
import { useStudio } from "../studioContext";
import { Slider } from "./Slider";

const BRUSHES: BrushMode[] = ["raise", "lower", "ridge", "smooth", "erase"];

export function ControlPanel() {
  const studio = useStudio();
  const c = () => state.cloth;

  const patchCloth = (patch: Partial<typeof state.cloth>) => studio.patchCloth(patch);

  const onFile = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (file) studio.importModel(file);
    input.value = "";
  };

  return (
    <div class="panel">
      {/* —— 模型与房间（需求 1） —— */}
      <h2>① 房间与家具</h2>
      <div class="row">
        <label title={state.modelName}>当前模型</label>
        <span class="val" style={{ "max-width": "150px", overflow: "hidden", "text-overflow": "ellipsis" }}>
          {state.modelName}
        </span>
      </div>
      <div class="btn-stack">
        <label class="action" style={{ "text-align": "center", display: "block" }}>
          导入 GLB / GLTF 模型
          <input class="hidden-file" type="file" accept=".glb,.gltf" onChange={onFile} />
        </label>
        <button class="action" onClick={() => studio.loadDemoRoom()}>
          恢复内置示例房间
        </button>
      </div>
      <div class="report">
        <div class="rrow">
          <span>自动识别碰撞体（家具腿/柜体）</span>
          <span class="num-ok">{state.colliderCount} 个</span>
        </div>
        <div class="rrow">
          <span>铺装边界点 / 闭合状态</span>
          <span>{state.boundaryPointCount} 点 · {state.boundaryClosed ? "已闭合" : "未闭合"}</span>
        </div>
      </div>
      <div class="btn-stack">
        <div class="btn-row">
          <button class="action" onClick={() => studio.addBoundaryPoint()}>
            + 边界点
          </button>
          <button class="action" onClick={() => studio.closeBoundary()} disabled={state.boundaryClosed}>
            闭合边界
          </button>
        </div>
        <button class="action" onClick={() => studio.resetBoundary()}>
          重置为房间净空
        </button>
      </div>

      {/* —— 铺设（需求 2/7） —— */}
      <h2>② 铺设位置与角度</h2>
      <Slider label="位置 X" value={c().posX} min={-2.8} max={2.8} step={0.01} unit="m" onChange={(v) => patchCloth({ posX: v })} />
      <Slider label="位置 Z" value={c().posZ} min={-2.3} max={2.3} step={0.01} unit="m" onChange={(v) => patchCloth({ posZ: v })} />
      <Slider
        label="铺设角度"
        value={c().rotationY}
        min={-180}
        max={180}
        step={0.5}
        unit="°"
        onChange={(v) => patchCloth({ rotationY: v })}
      />
      <div class="row">
        <label>挂毯宽 × 长</label>
        <span>
          <input
            type="number"
            value={c().width}
            step={0.1}
            min={0.5}
            max={5.5}
            onInput={(e) => patchCloth({ width: parseFloat(e.currentTarget.value) || 1 })}
          />
          {" × "}
          <input
            type="number"
            value={c().length}
            step={0.1}
            min={0.5}
            max={5.5}
            onInput={(e) => patchCloth({ length: parseFloat(e.currentTarget.value) || 1 })}
          />
        </span>
      </div>
      <div class="row">
        <label>网格精度 X × Z</label>
        <span>
          <input
            type="number"
            value={c().resX}
            step={2}
            min={8}
            max={96}
            onInput={(e) => patchCloth({ resX: parseInt(e.currentTarget.value) || 20 })}
          />
          {" × "}
          <input
            type="number"
            value={c().resZ}
            step={2}
            min={8}
            max={128}
            onInput={(e) => patchCloth({ resZ: parseInt(e.currentTarget.value) || 20 })}
          />
        </span>
      </div>
      <div class="row">
        <label>图案对位框（随角度旋转）</label>
        <input
          type="checkbox"
          checked={c().showPatternFrame}
          onChange={(e) => {
            setState("cloth", "showPatternFrame", e.currentTarget.checked);
            studio.queueRebuild();
          }}
        />
      </div>

      {/* —— 弯折（需求 3） —— */}
      <h2>③ 边缘弯折控制点</h2>
      <p style={{ margin: "4px 0", color: "var(--text-dim)", "line-height": 1.5 }}>
        切到「弯折」工具后点击挂毯边缘加点，拖点绕过家具腿/墙角；<b style={{ color: "var(--accent-warm)" }}>右键点删除</b>。
      </p>
      <div class="btn-stack">
        <button class="action" onClick={() => studio.clearAnchors()}>
          清空全部弯折点
        </button>
      </div>

      {/* —— 褶皱画笔（需求 4） —— */}
      <h2>④ 褶皱起伏画笔</h2>
      <div class="seg">
        {BRUSHES.map((b) => (
          <button classList={{ active: state.brush.mode === b }} onClick={() => setState("brush", "mode", b)}>
            {BRUSH_LABELS[b]}
          </button>
        ))}
      </div>
      <Slider
        label="笔刷半径"
        value={state.brush.radius}
        min={0.05}
        max={0.6}
        step={0.01}
        unit="m"
        onChange={(v) => setState("brush", "radius", v)}
      />
      <Slider
        label="强度"
        value={state.brush.strength}
        min={0.05}
        max={1}
        onChange={(v) => setState("brush", "strength", v)}
      />
      <Slider
        label="脊线走向"
        value={state.brush.ridgeAngle}
        min={-90}
        max={90}
        step={1}
        unit="°"
        onChange={(v) => setState("brush", "ridgeAngle", v)}
      />
      <button class="action" style={{ width: "100%" }} onClick={() => studio.resetWrinkles()}>
        擦平整块挂毯
      </button>

      {/* —— 采光（需求 5） —— */}
      <h2>⑤ 现场采光方向</h2>
      <Slider
        label="光源方位角"
        value={state.light.azimuth}
        min={0}
        max={360}
        step={1}
        unit="°"
        onChange={(v) => {
          setState("light", "azimuth", v);
          studio.applyLighting();
        }}
      />
      <Slider
        label="光源仰角"
        value={state.light.elevation}
        min={5}
        max={85}
        step={1}
        unit="°"
        onChange={(v) => {
          setState("light", "elevation", v);
          studio.applyLighting();
        }}
      />
      <Slider
        label="照度"
        value={state.light.intensity}
        min={0.2}
        max={3}
        onChange={(v) => {
          setState("light", "intensity", v);
          studio.applyLighting();
        }}
      />
      <Slider
        label="阴影柔度"
        value={state.light.softness}
        min={0}
        max={1}
        onChange={(v) => {
          setState("light", "softness", v);
          studio.applyLighting();
        }}
      />

      {/* —— 绒面（需求 6） —— */}
      <h2>⑥ 绒高与绒面走向</h2>
      <Slider
        label="绒高"
        value={c().pileHeight}
        min={0}
        max={1}
        onChange={(v) => patchCloth({ pileHeight: v })}
      />
      <Slider
        label="绒面走向"
        value={c().pileDirection}
        min={0}
        max={360}
        step={1}
        unit="°"
        onChange={(v) => patchCloth({ pileDirection: v })}
      />
      <Slider
        label="阴影柔度"
        value={c().shadowSoftness}
        min={0}
        max={1}
        onChange={(v) => patchCloth({ shadowSoftness: v })}
      />
      <div class="row">
        <label>柔度随绒高联动</label>
        <input
          type="checkbox"
          checked={c().shadowFollowPile}
          onChange={(e) => patchCloth({ shadowFollowPile: e.currentTarget.checked })}
        />
      </div>

      {/* —— 质检（需求 8） —— */}
      <h2>⑧ 穿模质检 / 局部放大</h2>
      <div class="btn-stack">
        <div class="btn-row">
          <button class="action" onClick={() => studio.frameCameraTo("overview")}>
            全景
          </button>
          <button class="action" onClick={() => studio.frameCameraTo("cloth")}>
            挂毯全貌
          </button>
          <button class="action" onClick={() => studio.frameCameraTo("corner")}>
            墙角收边
          </button>
        </div>
        <button class="action" onClick={() => studio.runQualityCheck()}>
          运行穿模检测
        </button>
      </div>
      {state.report && (
        <div class="report">
          <div class="rrow">
            <span>家具穿插顶点</span>
            <span class={state.report.colliderHits ? "num-bad" : "num-ok"}>{state.report.colliderHits}</span>
          </div>
          <div class="rrow">
            <span>越出铺装边界</span>
            <span class={state.report.boundaryHits ? "num-bad" : "num-ok"}>{state.report.boundaryHits}</span>
          </div>
          <div class="rrow">
            <span>陷入地面</span>
            <span class={state.report.floorHits ? "num-bad" : "num-ok"}>{state.report.floorHits}</span>
          </div>
          {state.report.worstPoint && (
            <div class="rrow">
              <span>最高点坐标</span>
              <span>
                {state.report.worstPoint.map((n) => n.toFixed(2)).join(", ")}
              </span>
            </div>
          )}
          <div style={{ margin: "6px 0 0", color: "var(--text-dim)" }}>
            {state.report.colliderHits + state.report.boundaryHits + state.report.floorHits === 0
              ? "✓ 未发现穿模，可导出效果图"
              : "红球为问题位置；用弯折/画笔工具修整后复检"}
          </div>
        </div>
      )}

      {/* —— 导出（需求 9） —— */}
      <h2>⑨ 甲方确认效果图</h2>
      <div class="btn-stack">
        <button class="action primary" onClick={() => studio.exportImage()}>
          导出透视光影效果图 (PNG)
        </button>
      </div>
    </div>
  );
}
