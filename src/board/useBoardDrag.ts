import { useEffect, useRef, useState, type HTMLAttributes } from "react";
import type { Board, Tile } from "./model";
import { calculateDropIntent, rectAtPointer, type DragItem, type DropIntent, type Point, type Rect } from "./dropIntent";

type Gesture = { source: DragItem; size: Pick<Rect, "width" | "height">; grab: Point; grid: HTMLElement };
type Grab = { id: string; x: number; y: number; rect: DOMRect };
export type TileDragHandlers = Pick<HTMLAttributes<HTMLElement>, "onPointerDownCapture" | "onDragStart" | "onDragEnd">;

export function useBoardDrag(board: Board, activeParent: string | undefined | null, commit: (intent: DropIntent) => void) {
  const latest = useRef({ board, activeParent, commit });
  latest.current = { board, activeParent, commit };
  const gesture = useRef<Gesture | undefined>(undefined);
  const hoverIntent = useRef<DropIntent | undefined>(undefined);
  const grab = useRef<Grab | undefined>(undefined);
  const [intent, setIntent] = useState<DropIntent | undefined>();
  const [draggingId, setDraggingId] = useState<string>();
  const clear = () => {
    gesture.current = undefined;
    grab.current = undefined;
    hoverIntent.current = undefined;
    setIntent(undefined);
    setDraggingId(undefined);
  };

  function atPointer(pointer: Point): DropIntent | undefined {
    const current = gesture.current;
    if (!current || !current.grid.isConnected || latest.current.activeParent !== current.source.parent) return;
    const tiles = current.source.parent === undefined ? latest.current.board.tiles :
      latest.current.board.tiles.find((tile) => tile.id === current.source.parent && "children" in tile);
    const list = Array.isArray(tiles) ? tiles : tiles && "children" in tiles ? tiles.children : [];
    // Read DOM rectangles in Board order, never from the element under the pointer.
    const elements = new Map(Array.from(current.grid.children)
      .filter((element): element is HTMLElement => element instanceof HTMLElement && !!element.dataset.tileId)
      .map((element) => [element.dataset.tileId!, element]));
    const candidates = list.flatMap((tile) => {
      const element = elements.get(tile.id);
      return element ? [{ id: tile.id, kind: "url" in tile ? "site" as const : "folder" as const,
        parent: current.source.parent, rect: element.getBoundingClientRect() }] : [];
    });
    return calculateDropIntent(current.source, rectAtPointer(current.size, current.grab, pointer), candidates);
  }

  useEffect(() => {
    const over = (event: DragEvent) => {
      if (!gesture.current) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      const next = atPointer({ x: event.clientX, y: event.clientY });
      hoverIntent.current = next;
      setIntent(next);
    };
    const drop = (event: DragEvent) => {
      if (!gesture.current) return;
      event.preventDefault();
      // A drop uses fresh coordinates and rectangles, not the last hover result.
      const next = atPointer({ x: event.clientX, y: event.clientY });
      const shown = hoverIntent.current;
      clear();
      // A disappeared/moved target must not silently redirect the drop to its neighbour.
      if (next && shown && next.target.id === shown.target.id && next.action === shown.action)
        latest.current.commit(next);
    };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") clear(); };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget && (event.clientX <= 0 || event.clientY <= 0 || event.clientX >= innerWidth || event.clientY >= innerHeight)) {
        hoverIntent.current = undefined;
        setIntent(undefined);
      }
    };
    document.addEventListener("dragover", over);
    document.addEventListener("drop", drop);
    document.addEventListener("dragend", clear);
    document.addEventListener("dragleave", leave);
    document.addEventListener("keydown", escape);
    window.addEventListener("blur", clear);
    return () => {
      document.removeEventListener("dragover", over);
      document.removeEventListener("drop", drop);
      document.removeEventListener("dragend", clear);
      document.removeEventListener("dragleave", leave);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("blur", clear);
    };
  }, []);
  useEffect(() => { clear(); }, [activeParent]);

  function handlers(tile: Tile, parent?: string): TileDragHandlers {
    return {
      onPointerDownCapture: (event) => {
        if (event.button !== 0 || (event.target as HTMLElement).closest("[data-edit-id]")) return;
        grab.current = { id: tile.id, x: event.clientX, y: event.clientY, rect: event.currentTarget.getBoundingClientRect() };
      },
      onDragStart: (event) => {
        if (latest.current.activeParent !== parent || (event.target as HTMLElement).closest("[data-edit-id]")) {
          event.preventDefault();
          return;
        }
        const grid = event.currentTarget.closest<HTMLElement>("[data-board-grid]");
        if (!grid) { event.preventDefault(); return; }
        // Read the exact fractional border box, without hover/active scale or its transition.
        const element = event.currentTarget;
        const oldTransform = element.style.transform, oldTransition = element.style.transition;
        element.style.transition = "none";
        element.style.transform = "none";
        const rect = element.getBoundingClientRect();
        element.style.transform = oldTransform;
        element.style.transition = oldTransition;
        const size = { width: rect.width, height: rect.height };
        const pressed = grab.current?.id === tile.id ? grab.current : undefined;
        const offset = pressed ? {
          x: (pressed.x - pressed.rect.left) * size.width / pressed.rect.width,
          y: (pressed.y - pressed.rect.top) * size.height / pressed.rect.height,
        } : { x: (event.clientX - rect.left) * size.width / rect.width,
          y: (event.clientY - rect.top) * size.height / rect.height };
        gesture.current = { source: { id: tile.id, parent, kind: "url" in tile ? "site" : "folder" },
          size, grab: offset, grid };
        setDraggingId(tile.id);
        setIntent(undefined);
        event.dataTransfer.setData("text/plain", tile.id);
        event.dataTransfer.effectAllowed = "move";
      },
      onDragEnd: clear,
    };
  }
  return { intent, draggingId, handlers };
}
