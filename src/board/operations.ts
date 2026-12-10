import type { Board, Tile, Site } from "./model";
import { siteAddress } from "../lib/siteAddress";
import { actionForOverlap, type DropIntent, type DragItem } from "./dropIntent";

function location(board: Board, id: string) {
  for (const tile of board.tiles) {
    if (tile.id === id) return { tile, parent: undefined as string | undefined };
    if ("children" in tile) {
      const child = tile.children.find((entry) => entry.id === id);
      if (child) return { tile: child as Tile, parent: tile.id };
    }
  }
}

export function swapTiles(board: Board, sourceId: string, targetId: string, parent?: string): Board {
  const source = location(board, sourceId), target = location(board, targetId);
  if (!source || !target || sourceId === targetId || source.parent !== parent || target.parent !== parent) return board;
  if (parent && (!("url" in source.tile) || !("url" in target.tile))) return board;
  const swap = <T extends Tile>(tiles: T[]) => tiles.map((tile) =>
    tile.id === sourceId ? target.tile as T : tile.id === targetId ? source.tile as T : tile);
  return { ...board, tiles: parent ? board.tiles.map((tile) =>
    tile.id === parent && "children" in tile ? { ...tile, children: swap(tile.children) } : tile) : swap(board.tiles) };
}

export function addToFolder(board: Board, sourceId: string, folderId: string): Board {
  const source = board.tiles.find((tile) => tile.id === sourceId);
  const folder = board.tiles.find((tile) => tile.id === folderId);
  if (!source || !("url" in source) || !folder || !("children" in folder)) return board;
  return { ...board, tiles: board.tiles.filter((tile) => tile.id !== sourceId).map((tile) =>
    tile.id === folderId && "children" in tile ? { ...tile, children: [...tile.children, source] } : tile) };
}

export function groupSites(board: Board, sourceId: string, targetId: string, folder: { id: string; name: string }): Board {
  const source = board.tiles.find((tile) => tile.id === sourceId);
  const target = board.tiles.find((tile) => tile.id === targetId);
  if (!source || !target || sourceId === targetId || !("url" in source) || !("url" in target) || findTile(board.tiles, folder.id)) return board;
  return { ...board, tiles: board.tiles.flatMap((tile): Tile[] =>
    tile.id === sourceId ? [] : tile.id === targetId ? [{ ...folder, children: [target, source] }] : [tile]) };
}

// Hover snapshots are untrusted at save time: validate IDs, types and levels again.
export function applyDropIntent(board: Board, intent: DropIntent, createFolder: () => { id: string; name: string }): Board {
  const matches = (item: DragItem) => {
    const current = location(board, item.id);
    return current && current.parent === item.parent && ("url" in current.tile ? "site" : "folder") === item.kind;
  };
  const { source, target, action } = intent;
  if (source.id === target.id || source.parent !== target.parent || !matches(source) || !matches(target)) return board;
  if (actionForOverlap(source, target, action === "group" ? 1 : 0.5) !== action) return board;
  if (action === "swap") return swapTiles(board, source.id, target.id, source.parent);
  if (source.parent !== undefined || source.kind !== "site") return board;
  if (action === "intoFolder" && target.kind === "folder") return addToFolder(board, source.id, target.id);
  if (action === "group" && target.kind === "site") return groupSites(board, source.id, target.id, createFolder());
  return board;
}

export type TileDraft =
  | { type: "site"; name: string; url: string; parent?: string }
  | { type: "folder"; name: string };

export class BoardEditError extends Error {
  constructor(public readonly reason: "itemMissing" | "destinationMissing" | "invalidAddress" | "requiredField") {
    super(reason);
  }
}

// Called inside changeBoard: validate against the latest state before changing anything.
export function editTile(board: Board, id: string, draft: TileDraft): Board {
  const current = findTile(board.tiles, id);
  if (!current || ("url" in current) !== (draft.type === "site"))
    throw new BoardEditError("itemMissing");
  const name = draft.name.trim();
  if (!name) throw new BoardEditError("requiredField");
  if (draft.type === "folder") {
    return { ...board, tiles: board.tiles.map((tile) =>
      tile.id === id ? { ...tile, name } : tile) };
  }
  const url = siteAddress(draft.url);
  if (!url) throw new BoardEditError("invalidAddress");
  if (draft.parent && !board.tiles.some((tile) =>
    tile.id === draft.parent && "children" in tile))
    throw new BoardEditError("destinationMissing");
  const sourceParent = board.tiles.find((tile) =>
    "children" in tile && tile.children.some((child) => child.id === id))?.id;
  const updated: Site = { ...(current as Site), name, url };
  if (url !== siteAddress((current as Site).url)) delete updated.brand;
  if (sourceParent === draft.parent) {
    // Replace in place: renaming never reorders a root tile or a folder child.
    return { ...board, tiles: board.tiles.map((tile) => {
      if (tile.id === id) return updated;
      return "children" in tile ? { ...tile, children: tile.children.map((child) =>
        child.id === id ? updated : child) } : tile;
    }) };
  }
  const tiles = board.tiles.filter((tile) => tile.id !== id).map((tile) =>
    "children" in tile ? { ...tile, children: tile.children.filter((child) => child.id !== id) } : tile);
  if (draft.parent) {
    return { ...board, tiles: tiles.map((tile) =>
      tile.id === draft.parent && "children" in tile
        ? { ...tile, children: [...tile.children, updated] } : tile) };
  }
  return { ...board, tiles: [...tiles, updated] };
}

export function findTile(tiles: Tile[], id: string): Tile | undefined {
  for (const tile of tiles) {
    if (tile.id === id) return tile;
    if ("children" in tile) {
      const child = tile.children.find((site) => site.id === id);
      if (child) return child;
    }
  }
}

// For links, a folder drop appends inside the folder. A sibling drop changes order.
export function relocate(
  board: Board,
  id: string,
  folderId?: string,
  siblingId?: string,
): Board {
  const item = findTile(board.tiles, id);
  if (!item || id === siblingId || folderId === id) return board;
  const folder = folderId
    ? board.tiles.find((tile) => tile.id === folderId)
    : undefined;
  if (folderId && (!folder || !("children" in folder) || !("url" in item)))
    return board;
  const list = folder && "children" in folder ? folder.children : board.tiles;
  if (siblingId && !list.some((tile) => tile.id === siblingId)) return board;
  const sourcePosition = list.findIndex((tile) => tile.id === id);
  const target = siblingId
    ? list.findIndex((tile) => tile.id === siblingId)
    : list.length;
  if (!siblingId && sourcePosition !== -1) return board;
  const remove = (tiles: Tile[]) =>
    tiles
      .filter((tile) => tile.id !== id)
      .map((tile) => {
        if (
          "children" in tile &&
          tile.children.some((child) => child.id === id)
        )
          return {
            ...tile,
            children: tile.children.filter((child) => child.id !== id),
          };
        return tile;
      });
  const root = remove(board.tiles);
  if (folderId && "url" in item) {
    return {
      ...board,
      tiles: root.map((tile) => {
        if (tile.id !== folderId || !("children" in tile)) return tile;
        const children = tile.children.slice();
        children.splice(target, 0, item);
        return { ...tile, children };
      }),
    };
  }
  root.splice(target, 0, item);
  return { ...board, tiles: root };
}
export function deleteTile(board: Board, id: string): Board {
  const item = findTile(board.tiles, id);
  if (!item) return board;
  const next = board.tiles
    .filter((tile) => tile.id !== id)
    .map((tile) =>
      "children" in tile
        ? { ...tile, children: tile.children.filter((link) => link.id !== id) }
        : tile,
    );
  if ("children" in item) next.push(...item.children);
  return { ...board, tiles: next };
}

export function addTile(board: Board, item: Tile, parent?: string): Board {
  if (
    parent &&
    "url" in item &&
    board.tiles.some((t) => t.id === parent && "children" in t)
  ) {
    return {
      ...board,
      tiles: board.tiles.map((t) =>
        t.id === parent && "children" in t
          ? { ...t, children: [...t.children, item] }
          : t,
      ),
    };
  }
  return { ...board, tiles: [...board.tiles, item] };
}

export function renameFolder(board: Board, id: string, name: string): Board {
  return {
    ...board,
    tiles: board.tiles.map((t) =>
      t.id === id && "children" in t ? { ...t, name } : t,
    ),
  };
}
