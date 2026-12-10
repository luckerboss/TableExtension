import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowUpRight,
  LayoutGrid,
  Plus,
  Search,
  Settings,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "./components/ui/dialog";
import { I18nProvider, getI18n, type TranslationKey } from "./i18n";
import { Clock } from "./components/Clock";
import { TileCard } from "./components/TileCard";
import { Input } from "./components/ui/input";
import { AddForm, EditForm, SettingsForm } from "./components/BoardForms";
import { initial, type Board, type Folder, type Tile } from "./board/model";
import { addTile, deleteTile, findTile, applyDropIntent, editTile, BoardEditError, type TileDraft } from "./board/operations";
import { changeBoard, listenForBoardChanges, loadBoard } from "./board/storage";
import { useBoardDrag } from "./board/useBoardDrag";
import { searchOrNavigate } from "./platform/navigation";
import { resolveSiteIcon } from "./siteIcons/resolve";
import { hasAllSiteIconAccess } from "./platform/chrome";

type Panel =
  | { type: "settings" }
  | { type: "add"; parent?: string }
  | { type: "folder"; id: string }
  | { type: "edit"; item: Tile; parent?: string };
export default function App() {
  const [board, setBoard] = useState(initial),
    [ready, setReady] = useState(false),
    [error, setError] = useState<TranslationKey | "">("");
  const { t, language } = getI18n(board.language);
  const [panel, setPanel] = useState<Panel>({ type: "settings" }),
    [open, setOpen] = useState(false),
    [query, setQuery] = useState("");
  const opener = useRef<HTMLElement | null>(null),
    input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    void hasAllSiteIconAccess().then((allowed) => {
      if (active && !allowed) setError((current) => current || "iconAccessUnavailable");
    });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true,
      revision = 0;
    const refresh = async () => {
      const seq = ++revision;
      try {
        const next = await loadBoard();
        if (active && seq === revision) {
          setBoard(next);
          setReady(true);
        }
      } catch {
        if (active) setError("loadError");
      }
    };
    const unsubscribe = listenForBoardChanges(refresh);
    void refresh();
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        e.key === "/" &&
        !open &&
        !e.isComposing &&
        !e.ctrlKey &&
        !e.metaKey &&
        input.current &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        input.current.focus();
      }
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [open]);
  async function update(mutate: (b: Board) => Board) {
    try {
      await changeBoard(mutate);
      setBoard(await loadBoard());
      return true;
    } catch {
      setError("saveError");
      return false;
    }
  }
  function show(next: Panel) {
    if (!open) opener.current = document.activeElement as HTMLElement;
    setPanel(next);
    setOpen(true);
  }
  const close = () => setOpen(false);
  async function commit(mutate: (b: Board) => Board) {
    if (await update(mutate)) close();
  }
  const folders = board.tiles.filter((t): t is Folder => "children" in t);
  const folder =
    panel.type === "folder"
      ? folders.find((f) => f.id === panel.id)
      : undefined;
  function finishEditor(current = board) {
    if (panel.type === "edit" && panel.parent && current.tiles.some((tile) =>
      tile.id === panel.parent && "children" in tile)) {
      const id = panel.item.id;
      setPanel({ type: "folder", id: panel.parent });
      requestAnimationFrame(() => {
        const target = document.querySelector<HTMLElement>(
          '.folder-tiles [data-edit-id="' + CSS.escape(id) + '"]') ||
          document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
        target?.focus();
      });
    } else close();
  }
  async function saveEditor(mutate: (current: Board) => Board): Promise<TranslationKey | undefined> {
    try {
      const latest = await changeBoard(mutate);
      setBoard(latest);
      finishEditor(latest);
    } catch (error) {
      return error instanceof BoardEditError ? error.reason : "saveError";
    }
  }
  async function search(e: FormEvent) {
    e.preventDefault();
    const text = query.trim();
    if (!text) return;
    try {
      await searchOrNavigate(text);
    } catch {
      setError("searchError");
    }
  }

  function add(item: Tile, parent?: string) {
    void update((b) => addTile(b, item, parent)).then((ok) => {
      if (!ok) return;
      // Also resolve links hidden beyond the first four folder thumbnails.
      if ("url" in item) void resolveSiteIcon(item.url);
      if (panel.type === "add" && parent && parent === panel.parent)
        show({ type: "folder", id: parent });
      else close();
    });
  }
  const drag = useBoardDrag(board, open ? (panel.type === "folder" ? panel.id : null) : undefined,
    (intent) => void update((current) => applyDropIntent(current, intent, () => ({
      id: crypto.randomUUID(), name: getI18n(current.language).t.newFolderName,
    }))));
  function tileCard(tile: Tile, parent?: string) {
    return <TileCard key={tile.id} tile={tile}
      dropAction={drag.intent?.target.id === tile.id ? drag.intent.action : undefined}
      dragging={drag.draggingId === tile.id}
      onOpenFolder={(id) => show({ type: "folder", id })}
      onEdit={(item) => show({ type: "edit", item, parent })}
      dragHandlers={drag.handlers(tile, parent)} />;
  }
  const title =
    panel.type === "settings"
      ? t.settingsTitle
      : panel.type === "add"
        ? t.addTitle
        : panel.type === "edit"
          ? ("url" in panel.item ? t.editTabTitle : t.editFolderTitle)
          : folder?.name || t.folder;
  const description =
    panel.type === "settings"
      ? t.settingsDescription
      : panel.type === "add"
        ? t.addDescription
        : panel.type === "edit"
          ? t.editDescription
          : t.folderDescription;
  return (
    <I18nProvider language={language}>
    <div className="scene" data-drag-active={!!drag.draggingId || undefined}>
      {ready && (
        <img
          className="wallpaper"
          draggable={false}
          alt=""
          sizes="(min-aspect-ratio: 25/16) 100vw, 156.25vh"
          srcSet={`./${board.theme}.webp 1500w, ./wallpapers/${board.theme}-3440.webp 3440w`}
          src={`./${board.theme}.webp`}
        />
      )}
      <header className="mast">
        <div className="identity">
          <span className="emblem" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
          </span>
          {t.appName}
        </div>
        <button
          type="button"
          className="settings-btn"
          disabled={!ready}
          onClick={() => show({ type: "settings" })}
        >
          <Settings />
          {t.settings}
        </button>
      </header>
      <main className="desk">
        <Clock city={ready ? board.weatherCity || "Москва" : undefined} />
        {board.showSearch !== false && (
          <form role="search" className="omni" onSubmit={search}>
            <Search />
            <Input
              ref={input}
              aria-label={t.searchLabel}
              placeholder={t.searchPlaceholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  (e.nativeEvent.isComposing || e.keyCode === 229)
                )
                  e.preventDefault();
              }}
            />
            {query ? (
              <button aria-label={t.go}>
                <ArrowUpRight />
              </button>
            ) : (
              <kbd>/</kbd>
            )}
          </form>
        )}
        <div className="shelf">
          <h1>
            <LayoutGrid />
            {t.quickAccess}
          </h1>
          <button
            type="button"
            disabled={!ready}
            onClick={() => show({ type: "add" })}
          >
            <Plus />
            {t.add}
          </button>
        </div>
        <div className="tiles" data-board-grid="home" data-density={board.size}>
          {ready && board.tiles.map((t) => tileCard(t))}
        </div>
      </main>
      <Dialog open={open} onOpenChange={(value) => {
        if (!value && panel.type === "edit") finishEditor();
        else setOpen(value);
      }}>
        <DialogContent
          onOpenAutoFocus={(e) => {
            if (folder) {
              e.preventDefault();
              (e.target as HTMLElement).focus();
            }
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (opener.current?.isConnected) opener.current.focus();
            else input.current?.focus();
          }}
        >
          <div className="modal-head">
            <span className="modal-icon">
              <Settings />
            </span>
            <div>
              <DialogTitle>{title}</DialogTitle>
              <DialogDescription>{description}</DialogDescription>
            </div>
          </div>
          {panel.type === "settings" && (
            <SettingsForm
              board={board}
              close={close}
              apply={(v) => void commit((b) => ({ ...b, ...v }))}
            />
          )}
          {panel.type === "add" && (
            <AddForm
              folders={folders}
              parent={panel.parent}
              close={close}
              save={add}
            />
          )}
          {panel.type === "edit" && (
            <EditForm key={panel.item.id} tile={panel.item} parent={panel.parent}
              folders={folders} close={() => finishEditor()}
              save={(draft: TileDraft) => saveEditor((current) => editTile(current, panel.item.id, draft))}
              remove={() => saveEditor((current) => {
                if (!findTile(current.tiles, panel.item.id)) throw new BoardEditError("itemMissing");
                return deleteTile(current, panel.item.id);
              })} />
          )}
          {panel.type === "folder" && folder && (
            <>
              <div className="folder-tiles" data-board-grid={folder.id} data-density={board.size}>
                {folder.children.map((t) => tileCard(t, folder.id))}
              </div>
              {!folder.children.length && <p>{t.emptyFolder}</p>}
              <button
                type="button"
                className="folder-add"
                onClick={() => show({ type: "add", parent: folder.id })}
              >
                <Plus />
                {t.addLink}
              </button>
            </>
          )}
        </DialogContent>
      </Dialog>
      {error && (
        <button
          type="button"
          role="alert"
          className="board-error"
          onClick={() => setError("")}
        >
          {error && t[error]}
        </button>
      )}
    </div>
    </I18nProvider>
  );
}
