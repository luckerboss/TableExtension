import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Check,
  Folder as FolderIcon,
  Link2,
  Trash2,
} from "lucide-react";
import { useI18n, type TranslationKey } from "../i18n";
import { ChoiceField, type Choice } from "./ui/choice-field";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import type {
  Board,
  Tile,
  Size,
  Language,
  Folder,
} from "../board/model";
import type { TileDraft } from "../board/operations";
import { siteAddress } from "../lib/siteAddress";

function destinations(folders: Folder[], homeLabel: string): Choice[] {
  return [
    ["home", homeLabel],
    ...folders.map((f): Choice => [f.id, f.name]),
  ];
}
function Actions({ close, text }: { close: () => void; text: string }) {
  const { t } = useI18n();
  return (
    <div className="modal-actions">
      <Button
        type="button"
        variant="outline"
        className="secondary"
        onClick={close}
      >
        {t.cancel}
      </Button>
      <Button type="submit" className="primary">
        <span className="action-label" key={text}>
          {text}
        </span>
      </Button>
    </div>
  );
}
function NameField({ name, setName, link }: { name: string; setName: (name: string) => void; link: boolean }) {
  const { t } = useI18n();
  return (
      <div className="field">
        <label htmlFor="entry-name">{t.name}</label>
        <Input
          id="entry-name"
          required
          maxLength={80}
          value={name}
          placeholder={link ? t.linkExample : t.folderExample}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
  );
}
function AddressField({ url, setUrl, error, clearError, required = true }: {
  required?: boolean; url: string; setUrl: (url: string) => void; error: TranslationKey | ""; clearError: () => void;
}) {
  const { t } = useI18n();
  return (
          <div className="field">
            <label htmlFor="entry-url">{t.siteAddress}</label>
            <Input
              id="entry-url"
              required={required}
              inputMode="url"
              placeholder={t.addressExample}
              value={url}
              aria-invalid={!!error}
              aria-describedby={error ? "url-error" : undefined}
              onChange={(e) => {
                setUrl(e.target.value);
                clearError();
              }}
            />
            {error && (
              <span role="alert" className="field-error" id="url-error">
                {error && t[error]}
              </span>
            )}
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
  const { t } = useI18n();
  const [link, setLink] = useState(true),
    [name, setName] = useState(""),
    [url, setUrl] = useState(""),
    [location, setLocation] = useState(parent || "home"),
    [error, setError] = useState<TranslationKey | "">("");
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
      setError("invalidAddress");
      return;
    }
    save(
      { id, name: name.trim(), url: address },
      location === "home" ? undefined : location,
    );
  }
  return (
    <form className="modal-form" onSubmit={submit}>
      <div className="modes" role="group" aria-label={t.itemType}>
        <button type="button" aria-pressed={link} onClick={() => setLink(true)}>
          <Link2 /> {t.link}
        </button>
        <button
          type="button"
          aria-pressed={!link}
          onClick={() => {
            setLink(false);
            setError("");
          }}
        >
          <FolderIcon /> {t.folder}
        </button>
      </div>
      <NameField name={name} setName={setName} link={link} />
      <div className="link-fields" data-visible={link} inert={!link}>
        <div className="link-fields-inner">
          <AddressField required={link} url={url} setUrl={setUrl} error={error} clearError={() => setError("")} />
          <ChoiceField
            id="entry-folder"
            label={t.destination}
            options={destinations(folders, t.quickLinks)}
            value={location}
            onChange={setLocation}
          />
        </div>
      </div>
      <Actions
        close={close}
        text={link ? t.addLink : t.createFolder}
      />
    </form>
  );
}
export type Appearance = Pick<Board, "theme" | "size" | "showSearch" | "weatherCity" | "language">;
export function SettingsForm({
  board,
  apply,
  close,
}: {
  board: Board;
  apply: (settings: Appearance) => void;
  close: () => void;
}) {
  const { t, language: savedLanguage } = useI18n();
  const [language, setLanguage] = useState(savedLanguage);
  const themes = [["dusk", t.dusk], ["tide", t.tide], ["ember", t.ember]] as const;
  const [size, setSize] = useState(board.size),
    [theme, setTheme] = useState(board.theme),
    [showSearch, setShowSearch] = useState(board.showSearch !== false),
    [city, setCity] = useState(board.weatherCity || "Москва");
  return (
    <form
      className="modal-form"
      onSubmit={(e) => {
        e.preventDefault();
        apply({ theme, size, showSearch, language, weatherCity: city.trim() || "Москва" });
      }}
    >
      <ChoiceField
        id="density"
        label={t.tileSize}
        value={size}
        onChange={(v) => setSize(v as Size)}
        options={[
          ["small", t.small],
          ["medium", t.medium],
          ["large", t.large],
        ]}
      />
      <ChoiceField id="language" label={t.language} value={language}
        onChange={(value) => setLanguage(value as Language)}
        options={[["ru", "Русский"], ["en", "English"], ["es", "Español"]]} />
      <fieldset className="field">
        <legend>{t.background}</legend>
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
        {t.showSearch}
      </label>
      <div className="field">
        <label htmlFor="weather-city">{t.weatherCity}</label>
        <Input id="weather-city" value={city} maxLength={100}
          placeholder={t.cityExample} onChange={(e) => setCity(e.target.value)} />
      </div>
      <Actions close={close} text={t.apply} />
    </form>
  );
}
function DeleteControls({ isSite: link, disabled, remove, children }: {
  isSite: boolean; disabled: boolean; remove: () => void;
  children: (confirm: boolean) => ReactNode;
}) {
  const { t } = useI18n();
  const [confirm, setConfirm] = useState(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  return <>
      <div className="modal-actions move-actions">
        <Button
          ref={deleteButton}
          disabled={disabled}
          variant="outline"
          className="secondary delete-action"
          type="button"
          aria-expanded={confirm}
          aria-controls="delete-confirmation"
          onClick={() => setConfirm(true)}
        >
          <Trash2 />
          {t.delete}
        </Button>
        {children(confirm)}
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
              ? t.deleteLinkQuestion
              : t.deleteFolderQuestion}
          </p>
          <div className="modal-actions">
            <Button
              disabled={disabled}
              autoFocus
              className="secondary"
              type="button"
              variant="outline"
              onClick={() => {
                setConfirm(false);
                deleteButton.current?.focus();
              }}
            >
              {t.cancel}
            </Button>
            <Button
              className="primary"
              variant="destructive"
              type="button"
              disabled={disabled}
              onClick={remove}
            >
              {link ? t.deleteLink : t.deleteFolder}
            </Button>
          </div>
        </div>
      )}
  </>;
}

export function EditForm({ tile, parent, folders, save, remove, close }: {
  tile: Tile;
  parent?: string;
  folders: Folder[];
  save: (draft: TileDraft) => Promise<TranslationKey | undefined>;
  remove: () => Promise<TranslationKey | undefined>;
  close: () => void;
}) {
  const { t } = useI18n();
  const link = "url" in tile;
  const [name, setName] = useState(tile.name);
  const [url, setUrl] = useState(link ? tile.url : "");
  const [location, setLocation] = useState(parent || "home");
  const [error, setError] = useState<TranslationKey | "">("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { form.current?.querySelector<HTMLInputElement>("#entry-name")?.focus(); }, []);
  const options = destinations(folders, t.quickLinks);
  if (!options.some(([id]) => id === location)) options.push([location, t.missingDestination]);
  async function run(action: () => Promise<TranslationKey | undefined>) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try { setError((await action()) || ""); }
    finally { busy.current = false; setPending(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) { setError("requiredField"); return; }
    const address = link ? siteAddress(url) : undefined;
    if (link && !address) { setError("invalidAddress"); return; }
    void run(() => save(link
      ? { type: "site", name, url: address!, parent: location === "home" ? undefined : location }
      : { type: "folder", name }));
  }
  return <form ref={form} className="modal-form" onSubmit={submit} aria-busy={pending}>
    <fieldset className="editor-fields" disabled={pending}>
      <NameField name={name} setName={setName} link={link} />
      {link && <>
        <AddressField url={url} setUrl={setUrl} error={error === "invalidAddress" ? error : ""} clearError={() => setError("")} />
        <ChoiceField id="move-to" label={t.editDestination} value={location}
          onChange={(value) => { setLocation(value); setError(""); }} options={options} />
      </>}
    </fieldset>
    {error && error !== "invalidAddress" && <p className="field-error" role="alert">{t[error]}</p>}
    <DeleteControls isSite={link} disabled={pending} remove={() => void run(remove)}>
      {(confirm) => <div className="modal-actions">
        <Button type="button" className="secondary" variant="outline" disabled={pending} onClick={close}>{t.cancel}</Button>
        <Button type="submit" className="primary" disabled={pending || confirm}>{t.save}</Button>
      </div>}
    </DeleteControls>
  </form>;
}
