import { initial, type Board } from "./model";
import {
  isChromeExtension,
  readExtensionValue,
  writeExtensionValue,
  listenForExtensionValue,
} from "../platform/chrome";

const key = "tablo.board.v1";
export async function loadBoard(): Promise<Board> {
  const stored = isChromeExtension
    ? await readExtensionValue(key)
    : JSON.parse(localStorage.getItem(key) || "null");
  // Accept the legacy Board unchanged, including empty arrays and brand fields.
  return stored &&
    typeof stored === "object" &&
    "tiles" in stored &&
    Array.isArray(stored.tiles)
    ? (stored as Board)
    : initial;
}
async function saveBoard(board: Board) {
  if (isChromeExtension) await writeExtensionValue(key, board);
  else localStorage.setItem(key, JSON.stringify(board));
}

export function listenForBoardChanges(refresh: () => void) {
  if (isChromeExtension) return listenForExtensionValue(key, refresh);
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

