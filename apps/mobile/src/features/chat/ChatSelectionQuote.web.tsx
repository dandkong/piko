import { useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from "react";
import { createPortal } from "react-dom";
import { Text, View } from "react-native";
import { Reply } from "lucide-react-native";
import { TactilePressable } from "../../components/TactilePressable";
import { useTranslation } from "../../i18n";
import { radii, useTheme } from "../../theme";
import type { ChatSelectionQuoteProps } from "./ChatSelectionQuote";

const messageBody = "[data-quote-selectable]";
const edge = 8;
const gap = 8;

type PickedText = { text: string; range: Range; rect: DOMRect };

function contentOf(node: Node | null) {
  return (node instanceof Element ? node : node?.parentElement)?.closest(messageBody);
}

function pickText(scope: HTMLElement, origin: Element): PickedText | null {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return null;
  const range = selection.getRangeAt(0);
  if (!scope.contains(origin) || contentOf(range.startContainer) !== origin || contentOf(range.endContainer) !== origin) return null;
  const text = selection.toString().trim();
  if (!text) return null;

  // The first rendered fragment stays the same even when selecting backwards.
  const rect = Array.from(range.getClientRects()).find(rect => rect.width > 0 && rect.height > 0);
  return rect ? { text, range: range.cloneRange(), rect } : null;
}

export function ChatSelectionQuote({ enabled, onQuote, children, ...viewProps }: ChatSelectionQuoteProps) {
  const scope = useRef<ComponentRef<typeof View>>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<PickedText | null>(null);
  const { colors } = useTheme();
  const { t } = useTranslation();

  useEffect(() => {
    const root = scope.current as unknown as HTMLElement | null;
    if (!enabled || !root) {
      setPicked(null);
      return;
    }
    let origin: Element | null = null;
    let frame = 0;
    const dismiss = () => {
      cancelAnimationFrame(frame);
      setPicked(null);
    };
    const pointerDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (event.target instanceof Node && toolbar.current?.contains(event.target)) return;
      dismiss();
      const body = event.target instanceof Node ? contentOf(event.target) : null;
      origin = event.pointerType === "mouse" && body && root.contains(body) ? body : null;
    };
    const pointerUp = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || event.button !== 0 || !origin) return;
      const start = origin;
      origin = null;
      // Let the browser finish updating the selection without intercepting selection or links.
      frame = requestAnimationFrame(() => setPicked(pickText(root, start)));
    };
    const cancel = () => { origin = null; dismiss(); };
    const selectionChange = () => {
      const selection = window.getSelection();
      const range = selection && !selection.isCollapsed && selection.rangeCount === 1 ? selection.getRangeAt(0) : null;
      setPicked(current => current && range
        && range.startContainer === current.range.startContainer && range.startOffset === current.range.startOffset
        && range.endContainer === current.range.endContainer && range.endOffset === current.range.endOffset ? current : null);
    };
    const keyDown = (event: KeyboardEvent) => { if (event.key === "Escape") cancel(); };
    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("pointerup", pointerUp, true);
    document.addEventListener("pointercancel", cancel, true);
    document.addEventListener("selectionchange", selectionChange);
    document.addEventListener("keydown", keyDown);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", cancel);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("pointerup", pointerUp, true);
      document.removeEventListener("pointercancel", cancel, true);
      document.removeEventListener("selectionchange", selectionChange);
      document.removeEventListener("keydown", keyDown);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", cancel);
    };
  }, [enabled]);

  useLayoutEffect(() => {
    if (!picked || !toolbar.current) return;
    const element = toolbar.current;
    const { offsetWidth: width, offsetHeight: height } = element;
    const above = picked.rect.top - gap - height;
    const below = picked.rect.bottom + gap;
    const left = Math.max(edge, Math.min(picked.rect.left, window.innerWidth - width - edge));
    const top = Math.max(edge, Math.min(above >= edge ? above : below, window.innerHeight - height - edge));
    Object.assign(element.style, { left: `${left}px`, top: `${top}px`, visibility: "visible" });
  }, [picked, t]);

  return <View ref={scope} {...viewProps}>
    {children}
    {/* The shell is transformed on Web; portal so viewport coordinates stay viewport-relative. */}
    {enabled && picked && createPortal(<div ref={toolbar} data-testid="chat-selection-quote"
      onMouseDown={event => { if (event.button === 0) event.preventDefault(); }}
      style={{ position: "fixed", visibility: "hidden", zIndex: 10, borderRadius: radii.control, border: `1px solid ${colors.lineStrong}`, backgroundColor: colors.panel, boxShadow: "0 4px 16px rgba(0,0,0,0.2)" }}>
      <TactilePressable accessibilityRole="button" accessibilityLabel={t("chat.quoteSelection")} variant="plain"
        faceStyle={{ minHeight: 34, borderRadius: radii.control, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 6 }}
        onPress={() => {
          window.getSelection()?.removeAllRanges();
          setPicked(null);
          onQuote(picked.text);
        }}>
        <Reply size={15} color={colors.text} />
        <Text style={{ fontSize: 13, color: colors.text }}>{t("chat.quoteSelection")}</Text>
      </TactilePressable>
    </div>, document.body)}
  </View>;
}
