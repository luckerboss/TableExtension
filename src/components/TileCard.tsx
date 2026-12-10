import { useEffect, useState } from "react";
import { Folder as FolderIcon } from "lucide-react";
import editIcon from "../icons/edit.svg?inline";
import type { Site, Tile } from "../board/model";
import { useI18n } from "../i18n";
import { SiteIcon } from "./SiteIcon";
import type { DropAction } from "../board/dropIntent";
import type { TileDragHandlers } from "../board/useBoardDrag";

const marks = import.meta.glob<string>("../brands/*.svg", {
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
  if (!brand || brand === "ozon" ||
    (!["hh", "doka", "avito"].includes(brand) && !marks["../brands/" + brand + ".svg"]))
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
            maskImage: 'url("' + marks["../brands/" + brand + ".svg"] + '")',
          }}
        />
      )}
    </span>
  );
}
type Props = {
  tile: Tile;
  dropAction?: DropAction;
  dragging: boolean;
  onOpenFolder: (id: string) => void;
  onEdit: (tile: Tile) => void;
  dragHandlers: TileDragHandlers;
};
export function TileCard({ tile, dropAction, dragging, onOpenFolder, onEdit, dragHandlers }: Props) {
  const { t } = useI18n();
  const [editPressed, setEditPressed] = useState(false);
  useEffect(() => {
    if (!editPressed) return;
    const release = () => setEditPressed(false);
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, [editPressed]);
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
      className="tilebox"
      data-tile-id={tile.id}
      data-group={isFolder || undefined}
      data-drop-action={dropAction}
      data-dragging={dragging || undefined}
      draggable={!editPressed}
      {...dragHandlers}
    >
      {dropAction && <span className="drop-hint" role="status">
        {dropAction === "swap" ? t.dropSwap : dropAction === "group" ? t.dropGroup : t.dropIntoFolder}
      </span>}
      {isFolder ? (
        <button
          type="button"
          className="tileface"
          aria-label={tile.name || t.untitledFolder}
          onClick={() => onOpenFolder(tile.id)}
        >
          {content}
        </button>
      ) : (
        <a
          draggable={false}
          className="tileface"
          href={tile.url}
        >
          {content}
        </a>
      )}
      <button
        type="button"
        className="grip"
        data-edit-id={tile.id}
        draggable={false}
        aria-label={(isFolder ? t.editFolderLabel : t.editTabLabel) + " " + tile.name}
        title={isFolder ? t.editFolderTitle : t.editTabTitle}
        onPointerDown={(event) => { event.stopPropagation(); setEditPressed(true); }}
        onPointerUp={() => setEditPressed(false)}
        onPointerCancel={() => setEditPressed(false)}
        onMouseDown={(event) => event.stopPropagation()}
        onDragStart={(event) => { event.preventDefault(); event.stopPropagation(); }}
        onClick={(event) => { event.stopPropagation(); onEdit(tile); }}
      >
        <img src={editIcon} alt="" draggable={false} aria-hidden="true" />
      </button>
    </article>
  );
}
