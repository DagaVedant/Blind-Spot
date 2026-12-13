// Drag-to-draw gesture: pointerup, pointercancel and touchend all finish a drag the same way.
export const END_EVENTS = ["pointerup", "pointercancel", "touchend", "touchcancel"] as const;

export function dragGesture<P>(finish: (last: P) => void) {
  let last: P | null = null;
  return {
    get active() {
      return last !== null;
    },
    start(p: P) {
      last = p;
    },
    move(p: P) {
      if (last !== null) last = p;
    },
    end() {
      if (last === null) return;
      const p = last;
      last = null;
      finish(p);
    },
  };
}
