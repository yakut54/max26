import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";

// The panel is shown in the browser top layer, above every card. Browsers without the Popover API
// get the same panel positioned absolutely inside the control.
export const layered =
  typeof HTMLElement !== "undefined" &&
  typeof HTMLElement.prototype.showPopover === "function";

// Anchors a panel to its trigger while "open": places it below or above the trigger, keeps it attached
// on scroll and resize, and reports a light dismiss (a click outside or Escape) through onDismiss.
export function useAnchoredPopover(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
  owner: RefObject<HTMLElement | null>,
  onDismiss: () => void,
  matchTriggerWidth = true,
  preferSide = false,
) {
  const dismiss = useRef(onDismiss);
  useLayoutEffect(() => {
    dismiss.current = onDismiss;
  });
  // The trigger click that follows an already handled action must not toggle the panel again.
  const swallow = useRef(false);

  useLayoutEffect(() => {
    const popup = panel.current,
      element = anchor.current;
    if (!layered || !popup || !element) return;
    if (!open) {
      if (popup.matches(":popover-open")) popup.hidePopover();
      return;
    }
    const place = () => {
      const rect = element.getBoundingClientRect();
      const below = innerHeight - rect.bottom - 16,
        above = rect.top - 16;
      // The panel keeps its own width while it fits the viewport. Otherwise it moves left
      // instead of shrinking.
      popup.style.maxWidth = "none";
      const width = Math.min(popup.offsetWidth, innerWidth - 16);
      popup.style.minWidth = matchTriggerWidth ? rect.width + "px" : "0";
      popup.style.maxWidth = width + "px";
      const roomRight=innerWidth-rect.right-16;
      const roomLeft=rect.left-16;
      if(preferSide && (roomRight>=width || roomLeft>=width)){
        const right=roomRight>=width;
        popup.style.left=(right?rect.right+8:rect.left-width-8)+"px";
        popup.style.right="auto";
        popup.style.bottom="auto";
        popup.style.maxHeight=Math.min(480,innerHeight-16)+"px";
        const height=popup.offsetHeight;
        popup.style.top=Math.max(8,Math.min(rect.top,innerHeight-height-8))+"px";
        popup.style.transformOrigin=right?"left top":"right top";
        return;
      }
      popup.style.left = Math.max(8, Math.min(rect.left, innerWidth - width - 8)) + "px";
      popup.style.right = "auto";
      // Open upwards when the panel does not fit below the control and there is more room above.
      const upwards = (preferSide || popup.scrollHeight > below) && above > below;
      popup.style.top = upwards ? "auto" : rect.bottom + 6 + "px";
      popup.style.bottom = upwards ? innerHeight - rect.top + 6 + "px" : "auto";
      const available=upwards?above:below;
      popup.style.maxHeight = (preferSide?Math.min(480,available):Math.max(140,available)) + "px";
      if(preferSide) popup.style.transformOrigin=upwards?"bottom center":"top center";
    };
    if (!popup.matches(":popover-open")) popup.showPopover();
    place();
    const observer=preferSide?new ResizeObserver(place):undefined;
    observer?.observe(popup);
    addEventListener("resize", place);
    addEventListener("scroll", place, true);
    return () => {
      observer?.disconnect();
      removeEventListener("resize", place);
      removeEventListener("scroll", place, true);
    };
  }, [open, matchTriggerWidth, preferSide]);

  useEffect(() => {
    const popup = panel.current;
    if (!layered || !popup) return;
    // Clicking outside or pressing Escape closes the browser popover; mirror that in the component state.
    const sync = () => {
      if (!popup.matches(":popover-open")) dismiss.current();
    };
    popup.addEventListener("toggle", sync);
    return () => popup.removeEventListener("toggle", sync);
  }, []);

  useEffect(() => {
    if (!open || layered) return;
    const outside = (event: PointerEvent) => {
      if (!owner.current?.contains(event.target as Node)) dismiss.current();
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  return {
    // Trigger pointerdown. A click on the trigger of an open panel dismisses it first.
    onTriggerPointerDown: () => {
      swallow.current = layered && !!panel.current?.matches(":popover-open");
    },
    // Call before a keyboard action that opens or closes the panel: the browser then fires a click too.
    expectClick: () => {
      swallow.current = true;
    },
    // First line of the trigger onClick. True when that click was already handled.
    takeExpectedClick: () => {
      const value = swallow.current;
      swallow.current = false;
      return value;
    },
  };
}
