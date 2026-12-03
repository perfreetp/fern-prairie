import { state } from "../store";
import { useStudio } from "../studioContext";
import type { ToolMode } from "../store";

const TOOLS: { id: ToolMode; icon: string; label: string }[] = [
  { id: "select", icon: "👁", label: "浏览" },
  { id: "place", icon: "🧭", label: "铺设" },
  { id: "bend", icon: "㉀", label: "弯折" },
  { id: "brush", icon: "〰", label: "褶皱" },
  { id: "boundary", icon: "▱", label: "边界" },
  { id: "inspect", icon: "🔍", label: "质检" }
];

export function Toolbar() {
  const studio = useStudio();
  return (
    <div class="toolbar">
      {TOOLS.map((t) => (
        <button
          classList={{ "tool-btn": true, active: state.tool === t.id }}
          title={t.label}
          onClick={() => studio.setTool(t.id)}
        >
          <span class="ico">{t.icon}</span>
          <span>{t.label}</span>
        </button>
      ))}
    </div>
  );
}
