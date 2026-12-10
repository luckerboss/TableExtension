export const FOLDER_CREATION_THRESHOLD = 0.75;
const ACTION_THRESHOLD = 0.5;

export type Rect = { left: number; top: number; width: number; height: number };
export type Point = { x: number; y: number };
export type DragItem = { id: string; parent?: string; kind: "site" | "folder" };
export type DropAction = "swap" | "group" | "intoFolder";
export type DropIntent = {
  action: DropAction;
  source: DragItem;
  target: DragItem;
};
export type DropCandidate = DragItem & { rect: Rect };

// Pointer and rectangles are all in viewport/client coordinates.
export function rectAtPointer(size: Pick<Rect, "width" | "height">, grab: Point, pointer: Point): Rect {
  return { left: pointer.x - grab.x, top: pointer.y - grab.y, ...size };
}

export function overlapRatio(dragged: Rect, target: Rect): number {
  if (target.width <= 0 || target.height <= 0 || dragged.width <= 0 || dragged.height <= 0) return 0;
  const width = Math.max(0, Math.min(dragged.left + dragged.width, target.left + target.width) - Math.max(dragged.left, target.left));
  const height = Math.max(0, Math.min(dragged.top + dragged.height, target.top + target.height) - Math.max(dragged.top, target.top));
  return width * height / (target.width * target.height);
}

export function actionForOverlap(source: DragItem, target: DragItem, ratio: number): DropAction | undefined {
  if (source.id === target.id || source.parent !== target.parent || !(ratio >= ACTION_THRESHOLD)) return;
  if (source.parent !== undefined) {
    if (source.kind === "site" && target.kind === "site") return "swap";
    return;
  }
  if (source.kind === "folder") return "swap";
  if (target.kind === "folder") return "intoFolder";
  return ratio > FOLDER_CREATION_THRESHOLD ? "group" : "swap";
}

// Candidates are supplied in list order. Strictly greater preserves the first tie.
export function calculateDropIntent(source: DragItem, dragged: Rect, candidates: readonly DropCandidate[]): DropIntent | undefined {
  let best: DropIntent | undefined;
  let greatest = 0;
  for (const candidate of candidates) {
    const ratio = overlapRatio(dragged, candidate.rect);
    const action = actionForOverlap(source, candidate, ratio);
    if (action && ratio > greatest) {
      greatest = ratio;
      const { rect: _rect, ...target } = candidate;
      best = { action, source, target };
    }
  }
  return best;
}
