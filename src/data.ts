export type Site = { id: string; name: string; url: string; brand?: string };
export type Folder = { id: string; name: string; children: Site[] };
export type Tile = Site | Folder;
export type Theme = "dusk" | "tide" | "ember";
export type Size = "small" | "medium" | "large";
export type Board = {
  tiles: Tile[];
  theme: Theme;
  size: Size;
  showSearch?: boolean;
};

const site = (brand: string, name: string, address: string): Site => ({
  id: brand,
  brand,
  name,
  url: "https://" + address,
});
const folder = (id: string, name: string, children: Site[]): Folder => ({
  id,
  name,
  children,
});

export const initial: Board = {
  theme: "dusk",
  size: "medium",
  tiles: [
    site("vk", "ВКонтакте", "vk.com"),
    site("youtube", "YouTube", "youtube.com"),
    folder("work", "Работа", [
      site("figma", "Figma", "figma.com"),
      site("notion", "Notion", "notion.so"),
      site("miro", "Miro", "miro.com"),
      site("linear", "Linear", "linear.app"),
    ]),
    site("telegram", "Telegram", "web.telegram.org"),
    site("github", "GitHub", "github.com"),
    site("openai", "ChatGPT", "chatgpt.com"),
    site("googledrive", "Google Диск", "drive.google.com"),
    site("gmail", "Gmail", "mail.google.com"),
    site("ozon", "Ozon", "ozon.ru"),
    site("avito", "Авито", "avito.ru"),
    folder("study", "Обучение", [
      site("doka", "Дока", "doka.guide"),
      site("mdnwebdocs", "MDN Web Docs", "developer.mozilla.org"),
      site("react", "React", "react.dev"),
      site("codewars", "Codewars", "codewars.com"),
    ]),
    site("claude", "Claude", "claude.ai"),
    site("kinopoisk", "Кинопоиск", "kinopoisk.ru"),
    site("spotify", "Spotify", "open.spotify.com"),
    site("wikipedia", "Википедия", "ru.wikipedia.org"),
    site("hh", "hh.ru", "hh.ru"),
    site("steam", "Steam", "store.steampowered.com"),
    site("maildotru", "Почта Mail", "mail.ru"),
  ],
};

type StorageListener = (changes: Record<string, unknown>, area: string) => void;
type ChromeApi = {
  runtime?: { id?: string; getURL: (path: string) => string };
  storage: {
    onChanged: {
      addListener: (listener: StorageListener) => void;
      removeListener: (listener: StorageListener) => void;
    };
    local: {
      get: (key: string) => Promise<Record<string, Board>>;
      set: (values: Record<string, Board>) => Promise<void>;
    };
  };
  search: { query: (options: { text: string }) => Promise<void> };
};
declare global {
  interface Window {
    chrome?: ChromeApi;
  }
}
export const extension = window.chrome?.runtime?.id ? window.chrome : undefined;
const key = "tablo.board.v1";
export async function loadBoard(): Promise<Board> {
  const stored = extension
    ? (await extension.storage.local.get(key))[key]
    : JSON.parse(localStorage.getItem(key) || "null");
  return stored && Array.isArray(stored.tiles) ? stored : initial;
}
async function saveBoard(board: Board) {
  if (extension) await extension.storage.local.set({ [key]: board });
  else localStorage.setItem(key, JSON.stringify(board));
}

export function siteAddress(raw: string): string | undefined {
  const input = raw.trim();
  if (!input || /\s/.test(input)) return;
  const explicit = /^https?:\/\//i.test(input);
  if (
    !explicit &&
    (!input.split(/[/?#]/, 1)[0].includes(".") || input.includes("://"))
  )
    return;
  try {
    const url = new URL(explicit ? input : "https://" + input);
    if (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {
    return;
  }
}

export function listenForBoardChanges(refresh: () => void) {
  if (extension) {
    const listener: StorageListener = (changes, area) => {
      if (area === "local" && key in changes) refresh();
    };
    extension.storage.onChanged.addListener(listener);
    return () => extension.storage.onChanged.removeListener(listener);
  }
  const listener = (event: StorageEvent) => {
    if (event.storageArea === localStorage && (!event.key || event.key === key))
      refresh();
  };
  window.addEventListener("storage", listener);
  return () => window.removeEventListener("storage", listener);
}

export async function changeBoard(
  mutate: (current: Board) => Board,
): Promise<Board> {
  // Tabs share this lock so each change starts from the latest saved board.
  return await navigator.locks.request(key, async () => {
    const current = await loadBoard();
    const next = mutate(current);
    if (current !== next) await saveBoard(next);
    return next;
  });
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
