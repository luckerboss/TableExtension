import { useRef, useState, type FormEvent } from "react";
import { Select } from "radix-ui";
import {
  Check,
  ChevronDown,
  Folder as FolderIcon,
  Link2,
  Trash2,
} from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import {
  siteAddress,
  type Board,
  type Tile,
  type Size,
  type Theme,
  type Folder,
} from "../data";

type Choice = readonly [string, string];
export const themes: readonly (readonly [Theme, string])[] = [
  ["dusk", "Сумерки"],
  ["tide", "Прилив"],
  ["ember", "Янтарь"],
];
function ChoiceField({
  id,
  label,
  value,
  onChange,
  options,
  destination = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: readonly Choice[];
  destination?: boolean;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <Select.Root value={value} onValueChange={onChange}>
        <Select.Trigger id={id} data-slot="select-trigger">
          <Select.Value />
          <Select.Icon asChild>
            <ChevronDown />
          </Select.Icon>
        </Select.Trigger>
        <Select.Portal>
          <Select.Content
            data-slot="select-content"
            data-destination={destination ? "" : undefined}
            position="popper"
            sideOffset={4}
          >
            <Select.Viewport>
              {options.map(([key, name]) => (
                <Select.Item data-slot="select-item" key={key} value={key}>
                  <Select.ItemIndicator data-slot="select-item-indicator">
                    <Check />
                  </Select.ItemIndicator>
                  <Select.ItemText>{name}</Select.ItemText>
                </Select.Item>
              ))}
            </Select.Viewport>
          </Select.Content>
        </Select.Portal>
      </Select.Root>
    </div>
  );
}
function destinations(folders: Folder[]): Choice[] {
  return [
    ["home", "Быстрые ссылки"],
    ...folders.map((f): Choice => [f.id, f.name]),
  ];
}
function Actions({ close, text }: { close: () => void; text: string }) {
  return (
    <div className="modal-actions">
      <Button
        type="button"
        variant="outline"
        className="secondary"
        onClick={close}
      >
        Отмена
      </Button>
      <Button type="submit" className="primary">
        <span className="action-label" key={text}>
          {text}
        </span>
      </Button>
    </div>
  );
}
export function AddForm({
  folders,
  parent,
  save,
  close,
}: {
  folders: Folder[];
  parent?: string;
  save: (item: Tile, parent?: string) => void;
  close: () => void;
}) {
  const [link, setLink] = useState(true),
    [name, setName] = useState(""),
    [url, setUrl] = useState(""),
    [location, setLocation] = useState(parent || "home"),
    [error, setError] = useState("");
  function submit(evt: FormEvent) {
    evt.preventDefault();
    if (!name.trim()) return;
    const id = crypto.randomUUID();
    if (!link) {
      save({ id, name: name.trim(), children: [] });
      return;
    }
    const address = siteAddress(url);
    if (!address) {
      setError("Введите адрес сайта, например example.com.");
      return;
    }
    save(
      { id, name: name.trim(), url: address },
      location === "home" ? undefined : location,
    );
  }
  return (
    <form className="modal-form" onSubmit={submit}>
      <div className="modes" role="group" aria-label="Тип элемента">
        <button type="button" aria-pressed={link} onClick={() => setLink(true)}>
          <Link2 /> Ссылка
        </button>
        <button
          type="button"
          aria-pressed={!link}
          onClick={() => {
            setLink(false);
            setError("");
          }}
        >
          <FolderIcon /> Папка
        </button>
      </div>
      <div className="field">
        <label htmlFor="entry-name">Название</label>
        <Input
          id="entry-name"
          required
          maxLength={80}
          value={name}
          placeholder={link ? "Например, Figma" : "Например, Проекты"}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="link-fields" data-visible={link} inert={!link}>
        <div className="link-fields-inner">
          <div className="field">
            <label htmlFor="entry-url">Адрес сайта</label>
            <Input
              id="entry-url"
              required={link}
              inputMode="url"
              placeholder="https://example.com"
              value={url}
              aria-invalid={!!error}
              aria-describedby={error ? "url-error" : undefined}
              onChange={(e) => {
                setUrl(e.target.value);
                setError("");
              }}
            />
            {error && (
              <span role="alert" className="field-error" id="url-error">
                {error}
              </span>
            )}
          </div>
          <ChoiceField
            id="entry-folder"
            label="Куда добавить"
            options={destinations(folders)}
            destination
            value={location}
            onChange={setLocation}
          />
        </div>
      </div>
      <Actions
        close={close}
        text={link ? "Добавить ссылку" : "Создать папку"}
      />
    </form>
  );
}
export type Appearance = Pick<Board, "theme" | "size" | "showSearch">;
export function SettingsForm({
  board,
  apply,
  close,
}: {
  board: Board;
  apply: (settings: Appearance) => void;
  close: () => void;
}) {
  const [size, setSize] = useState(board.size),
    [theme, setTheme] = useState(board.theme),
    [showSearch, setShowSearch] = useState(board.showSearch !== false);
  return (
    <form
      className="modal-form"
      onSubmit={(e) => {
        e.preventDefault();
        apply({ theme, size, showSearch });
      }}
    >
      <ChoiceField
        id="density"
        label="Размер карточек"
        value={size}
        onChange={(v) => setSize(v as Size)}
        options={[
          ["small", "Компактные"],
          ["medium", "Обычные"],
          ["large", "Большие"],
        ]}
      />
      <fieldset className="field">
        <legend>Фон табло</legend>
        <div className="wallpaper-picker">
          {themes.map(([key, name]) => (
            <button
              type="button"
              key={key}
              aria-pressed={theme === key}
              onClick={() => setTheme(key)}
            >
              <span
                className="swatch"
                style={{ backgroundImage: "url(./" + key + ".webp)" }}
              >
                {key === theme && <Check />}
              </span>
              {name}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="search-visibility">
        <input
          type="checkbox"
          checked={showSearch}
          onChange={(e) => setShowSearch(e.target.checked)}
        />
        Показывать строку поиска на табло
      </label>
      <Actions close={close} text="Применить" />
    </form>
  );
}
export function MoveForm({
  tile,
  parent,
  folders,
  move,
  remove,
  close,
}: {
  tile: Tile;
  parent?: string;
  folders: Folder[];
  move: (parent?: string) => void;
  remove: () => void;
  close: () => void;
}) {
  const [where, setWhere] = useState(parent || "home"),
    [confirm, setConfirm] = useState(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const link = "url" in tile;
  const changed = link && where !== (parent || "home");
  return (
    <form
      className="modal-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!confirm) {
          if (changed) move(where === "home" ? undefined : where);
          else close();
        }
      }}
    >
      {link && (
        <ChoiceField
          id="move-to"
          label="Переместить в"
          destination
          value={where}
          onChange={setWhere}
          options={destinations(folders)}
        />
      )}
      <div className="modal-actions move-actions">
        <Button
          ref={deleteButton}
          variant="outline"
          className="secondary delete-action"
          type="button"
          aria-expanded={confirm}
          aria-controls="delete-confirmation"
          onClick={() => setConfirm(true)}
        >
          <Trash2 />
          Удалить
        </Button>
        <Button className="primary" type="submit" disabled={confirm}>
          {changed ? "Переместить" : "Готово"}
        </Button>
      </div>
      {confirm && (
        <div
          id="delete-confirmation"
          className="delete-confirmation"
          role="group"
          aria-labelledby="delete-question"
        >
          <p id="delete-question">
            {link
              ? "Удалить ссылку с табло?"
              : "Удалить папку? Ссылки из неё останутся в быстром доступе."}
          </p>
          <div className="modal-actions">
            <Button
              autoFocus
              className="secondary"
              type="button"
              variant="outline"
              onClick={() => {
                setConfirm(false);
                deleteButton.current?.focus();
              }}
            >
              Отмена
            </Button>
            <Button
              className="primary"
              variant="destructive"
              type="button"
              onClick={remove}
            >
              {link ? "Удалить ссылку" : "Удалить папку"}
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}
