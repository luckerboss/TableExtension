import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowUpRight,
  Folder as FolderIcon,
  GripVertical,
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
import { SiteIcon } from "./components/SiteIcon";
import { Input } from "./components/ui/input";
import { AddForm, MoveForm, SettingsForm } from "./components/BoardForms";
import {
  changeBoard,
  deleteTile,
  extension,
  findTile,
  initial,
  listenForBoardChanges,
  loadBoard,
  relocate,
  siteAddress,
  type Board,
  type Folder,
  type Site,
  type Tile,
} from "./data";
const marks = import.meta.glob<string>("./brands/*.svg", {
  eager: true,
  import: "default",
  query: "?inline",
});
const colors: Record<string, string> = {
  vk: "#0077ff",
  youtube: "#ff002b",
  telegram: "#229ed9",
  gmail: "#dc4238",
  googledrive: "#189c52",
  claude: "#ca7857",
  spotify: "#16af55",
  kinopoisk: "#f36716",
  maildotru: "#076fff",
  react: "#0083ab",
  miro: "#d3a90c",
  linear: "#6466de",
  figma: "#bd52b8",
};
function Mark({ item }: { item: Site }) {
  const brand = item.brand;
  if (!brand || brand === "ozon")
    return <SiteIcon key={item.url} address={item.url} />;
  const text = brand === "hh" ? "hh" : brand === "doka" ? "Д" : null;
  return (
    <span
      className={"mark " + (brand || "")}
      aria-hidden="true"
      style={{ color: colors[brand || ""] || "#242427" }}
    >
      {brand === "avito" ? (
        <span className="dots">
          <i />
          <i />
          <i />
          <i />
        </span>
      ) : text ? (
        <strong>{text}</strong>
      ) : (
        <i
          className="glyph"
          style={{
            maskImage: 'url("' + marks["./brands/" + brand + ".svg"] + '")',
          }}
        />
      )}
    </span>
  );
}
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="clockface">
      <time>
        {now.toLocaleTimeString("ru-RU", {
          hour: "2-digit",
          minute: "2-digit",
        })}
      </time>
      <span>
        {now.toLocaleDateString("ru-RU", {
          weekday: "long",
          day: "numeric",
          month: "long",
        })}
      </span>
    </div>
  );
}
type Panel =
  | { type: "settings" }
  | { type: "add"; parent?: string }
  | { type: "folder"; id: string }
  | { type: "move"; item: Tile; parent?: string };
export default function App() {
  const [board, setBoard] = useState(initial),
    [ready, setReady] = useState(false),
    [error, setError] = useState("");
  const [panel, setPanel] = useState<Panel>({ type: "settings" }),
    [open, setOpen] = useState(false),
    [query, setQuery] = useState(""),
    [over, setOver] = useState("");
  const opener = useRef<HTMLElement | null>(null),
    input = useRef<HTMLInputElement>(null),
    dragged = useRef<string | null>(null);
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
        if (active) setError("Не удалось загрузить настройки табло.");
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
      setError("Не удалось сохранить изменения.");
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
  const moving =
    panel.type === "move"
      ? findTile(board.tiles, panel.item.id) || panel.item
      : undefined;
  async function search(e: FormEvent) {
    e.preventDefault();
    const text = query.trim();
    if (!text) return;
    const address = siteAddress(text);
    if (!address && extension) {
      try {
        await extension.search.query({ text });
      } catch {
        setError("Не удалось выполнить поиск.");
      }
      return;
    }
    window.open(
      address || "https://www.google.com/search?q=" + encodeURIComponent(text),
      "_blank",
      "noopener,noreferrer",
    );
  }
  function add(item: Tile, parent?: string) {
    void update((b) => {
      if (
        parent &&
        "url" in item &&
        b.tiles.some((t) => t.id === parent && "children" in t)
      )
        return {
          ...b,
          tiles: b.tiles.map((t) =>
            t.id === parent && "children" in t
              ? { ...t, children: [...t.children, item] }
              : t,
          ),
        };
      return { ...b, tiles: [...b.tiles, item] };
    }).then((ok) => {
      if (!ok) return;
      if (panel.type === "add" && parent && parent === panel.parent)
        show({ type: "folder", id: parent });
      else close();
    });
  }
  function tileCard(tile: Tile, parent?: string) {
    const isFolder = "children" in tile;
    const content = (
      <>
        {isFolder ? (
          <span className="mosaic">
            {tile.children.length ? (
              tile.children
                .slice(0, 4)
                .map((child) => <Mark key={child.id} item={child} />)
            ) : (
              <FolderIcon />
            )}
          </span>
        ) : (
          <Mark item={tile} />
        )}
        <span className="caption">{tile.name}</span>
      </>
    );
    return (
      <article
        key={tile.id}
        className="tilebox"
        data-group={isFolder || undefined}
        data-over={over === tile.id || undefined}
        draggable
        onDragStart={(e) => {
          dragged.current = tile.id;
          e.dataTransfer.setData("text/plain", tile.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        onDragEnd={() => {
          dragged.current = null;
          setOver("");
        }}
        onDragOver={(e) => {
          if (dragged.current && dragged.current !== tile.id) {
            e.preventDefault();
            setOver(tile.id);
          }
        }}
        onDragLeave={() => setOver("")}
        onDrop={(e) => {
          e.preventDefault();
          const source = dragged.current;
          dragged.current = null;
          setOver("");
          if (!source || source === tile.id) return;
          void update((b) => {
            const from = findTile(b.tiles, source);
            if (isFolder && from && "url" in from)
              return relocate(b, source, tile.id);
            return relocate(b, source, parent, tile.id);
          });
        }}
      >
        {isFolder ? (
          <button
            type="button"
            className="tileface"
            onClick={() => show({ type: "folder", id: tile.id })}
          >
            {content}
          </button>
        ) : (
          <a
            draggable={false}
            className="tileface"
            href={tile.url}
            target="_blank"
            rel="noopener noreferrer"
          >
            {content}
          </a>
        )}
        <button
          type="button"
          className="grip"
          aria-label={"Переместить: " + tile.name}
          onClick={() => show({ type: "move", item: tile, parent })}
        >
          <GripVertical />
        </button>
      </article>
    );
  }
  const title =
    panel.type === "settings"
      ? "Настройки табло"
      : panel.type === "add"
        ? "Добавить на табло"
        : panel.type === "move"
          ? "Переместить карточку"
          : folder?.name || "Папка";
  const description =
    panel.type === "settings"
      ? "Настройте отображение быстрых ссылок."
      : panel.type === "add"
        ? "Сохраните ссылку или создайте новую папку."
        : panel.type === "move"
          ? moving?.name
          : "Сайты в папке";
  return (
    <div className="scene">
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
          Табло
        </div>
        <button
          type="button"
          className="settings-btn"
          disabled={!ready}
          onClick={() => show({ type: "settings" })}
        >
          <Settings />
          Настройки
        </button>
      </header>
      <main className="desk">
        <Clock />
        {board.showSearch !== false && (
          <form role="search" className="omni" onSubmit={search}>
            <Search />
            <Input
              ref={input}
              aria-label="Поиск в интернете или адрес сайта"
              placeholder="Введите запрос или адрес сайта"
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
              <button aria-label="Перейти">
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
            Быстрый доступ
          </h1>
          <button
            type="button"
            disabled={!ready}
            onClick={() => show({ type: "add" })}
          >
            <Plus />
            Добавить
          </button>
        </div>
        <div className="tiles" data-density={board.size}>
          {ready && board.tiles.map((t) => tileCard(t))}
        </div>
      </main>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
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
          {panel.type === "move" && moving && (
            <MoveForm
              key={moving.id}
              tile={moving}
              parent={panel.parent}
              folders={folders}
              close={close}
              move={(p) => void commit((b) => relocate(b, moving.id, p))}
              remove={() => void commit((b) => deleteTile(b, moving.id))}
            />
          )}
          {panel.type === "folder" && folder && (
            <>
              <div className="folder-tiles" data-density={board.size}>
                {folder.children.map((t) => tileCard(t, folder.id))}
              </div>
              {!folder.children.length && <p>В этой папке пока нет ссылок.</p>}
              <button
                type="button"
                className="folder-add"
                onClick={() => show({ type: "add", parent: folder.id })}
              >
                <Plus />
                Добавить ссылку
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
          {error}
        </button>
      )}
    </div>
  );
}
