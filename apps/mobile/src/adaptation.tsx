import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import { Platform, useWindowDimensions, type GestureResponderEvent } from "react-native";
import { webLayout } from "./theme";

const isWeb = Platform.OS === "web";
const nativeWideBreakpoint = 900;
const hoverQuery = "(hover: hover) and (pointer: fine)";

export function useWindowAdaptation() {
  const { width, height } = useWindowDimensions();
  const wideWeb = isWeb && width >= webLayout.wideBreakpoint;
  return {
    width,
    height,
    navigationMode: wideWeb ? "sidebar" : "drawer",
    wideShell: isWeb ? wideWeb : width >= nativeWideBreakpoint,
    floatingPanelMode: wideWeb ? "centered" : "sheet",
  } as const;
}

const hoverMedia = () => isWeb && typeof window !== "undefined" ? window.matchMedia(hoverQuery) : undefined;
const supportsPrimaryHover = () => hoverMedia()?.matches ?? false;
function subscribeHover(notify: () => void) {
  const media = hoverMedia();
  media?.addEventListener("change", notify);
  return () => media?.removeEventListener("change", notify);
}

const RowMenuMode = createContext<"always" | "on-interaction">("always");
export const useRowMenuMode = () => useContext(RowMenuMode);
export function AdaptationProvider({ children }: { children: ReactNode }) {
  const hover = useSyncExternalStore(subscribeHover, supportsPrimaryHover, () => false);
  return <RowMenuMode.Provider value={hover ? "on-interaction" : "always"}>{children}</RowMenuMode.Provider>;
}

/** Use the gesture that actually selected the conversation, not the window or device class. */
export function shouldFocusComposerAfterSwitch(event?: GestureResponderEvent) {
  if (!isWeb || !event) return false;
  // React Native Web delivers the browser's click or keyboard event to Pressable.
  const input = event.nativeEvent as unknown as Partial<PointerEvent>;
  if (input.pointerType) return input.pointerType === "mouse";
  // Older browsers can deliver a plain MouseEvent. Don't mistake a synthetic touch click for a mouse.
  return input.type === "click" && (input.detail ?? 0) > 0 && navigator.maxTouchPoints === 0 && supportsPrimaryHover();
}
