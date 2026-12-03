import { createContext, useContext } from "solid-js";
import type { Studio } from "../babylon/studio";

export const StudioContext = createContext<Studio | null>(null);

export function useStudio(): Studio {
  const s = useContext(StudioContext);
  if (!s) throw new Error("Studio 尚未初始化");
  return s;
}
