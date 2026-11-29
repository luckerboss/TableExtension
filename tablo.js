// Логика новой вкладки. Библиотеки интерфейса подключаются из vendor/ui.js.
(function () {
  "use strict";
  const {
    React,
    ReactDOM,
    Dialog,
    DialogContent,
    DialogTitle,
    DialogDescription,
    Button,
    Select,
    SelectTrigger,
    SelectValue,
    SelectIcon,
    SelectPortal,
    SelectContent,
    SelectViewport,
    SelectItem,
    SelectIndicator,
    SelectText,
    ChevronDown,
    Check,
    LinkIcon,
    FolderIcon,
    Trash,
    Grip,
    Settings,
    Search,
    Arrow,
    Grid,
    Plus,
  } = window.TabloUI;
  const h = React.createElement;
  // Начальные плитки и совместимое хранилище доски.
  const site = (id, name, host) => ({
    id,
    brand: id,
    name,
    url: "https://" + host,
  });
  const folder = (id, name, children) => ({ id, name, children });
  const defaultBoard = {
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
  const extension = window.chrome?.runtime?.id ? window.chrome : undefined;
  const storageKey = "tablo.board.v1";
  async function readBoard() {
    const board = extension
      ? (await extension.storage.local.get(storageKey))[storageKey]
      : JSON.parse(localStorage.getItem(storageKey) || "null");
    return board && Array.isArray(board.tiles) ? board : defaultBoard;
  }
  async function writeBoard(board) {
    if (extension) {
      await extension.storage.local.set({ [storageKey]: board });
    } else {
      localStorage.setItem(storageKey, JSON.stringify(board));
    }
  }
  function normalizeAddress(address) {
    const text = address.trim();
    if (!text || /\s/.test(text)) return;
    const hasScheme = /^https?:\/\//i.test(text);
    if (
      !hasScheme &&
      (!text.split(/[/?#]/, 1)[0].includes(".") || text.includes("://"))
    )
      return;
    try {
      const url = new URL(hasScheme ? text : "https://" + text);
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
  function subscribeToBoard(reload) {
    if (extension) {
      const onChange = (changes, area) => {
        if (area === "local" && storageKey in changes) {
          reload();
        }
      };
      extension.storage.onChanged.addListener(onChange);
      return () => extension.storage.onChanged.removeListener(onChange);
    }
    const onStorage = (onChange) => {
      if (
        onChange.storageArea === localStorage &&
        (!onChange.key || onChange.key === storageKey)
      ) {
        reload();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }
  async function updateBoard(transform) {
    return await navigator.locks.request(storageKey, async () => {
      const previous = await readBoard();
      const next = transform(previous);
      if (previous !== next) {
        await writeBoard(next);
      }
      return next;
    });
  }
  function findTile(tiles, id) {
    for (const tile of tiles) {
      if (tile.id === id) return tile;
      if ("children" in tile) {
        const child = tile.children.find((entry) => entry.id === id);
        if (child) return child;
      }
    }
  }
  function moveTile(board, id, folderId, beforeId) {
    const tile = findTile(board.tiles, id);
    if (!tile || id === beforeId || folderId === id) return board;
    const folder = folderId
      ? board.tiles.find((entry) => entry.id === folderId)
      : undefined;
    if (folderId && (!folder || !("children" in folder) || !("url" in tile)))
      return board;
    const destination =
      folder && "children" in folder ? folder.children : board.tiles;
    if (beforeId && !destination.some((entry) => entry.id === beforeId))
      return board;
    const currentIndex = destination.findIndex((entry) => entry.id === id);
    const insertAt = beforeId
      ? destination.findIndex((entry) => entry.id === beforeId)
      : destination.length;
    if (!beforeId && currentIndex !== -1) return board;
    const remaining = board.tiles
      .filter((item) => item.id !== id)
      .map((item) =>
        "children" in item && item.children.some((child) => child.id === id)
          ? {
              ...item,
              children: item.children.filter((child) => child.id !== id),
            }
          : item,
      );
    if (!folderId) {
      remaining.splice(insertAt, 0, tile);
      return { ...board, tiles: remaining };
    }
    const tiles = remaining.map((entry) => {
      if (entry.id !== folderId) return entry;
      const children = entry.children.slice();
      children.splice(insertAt, 0, tile);
      return { ...entry, children };
    });
    return { ...board, tiles };
  }
  function removeTile(board, id) {
    const tile = findTile(board.tiles, id);
    if (!tile) return board;
    const remaining = board.tiles
      .filter((entry) => entry.id !== id)
      .map((entry) =>
        "children" in entry
          ? {
              ...entry,
              children: entry.children.filter((child) => child.id !== id),
            }
          : entry,
      );
    if ("children" in tile) {
      remaining.push(...tile.children);
    }
    return { ...board, tiles: remaining };
  }
  function chromeIconUrl(endpoint, address) {
    const url = new URL(endpoint);
    url.searchParams.set("pageUrl", address);
    url.searchParams.set("size", "128");
    return url.href;
  }
  async function readIconBytes(url) {
    const response = await fetch(url);
    return response.ok
      ? new Uint8Array(await response.arrayBuffer())
      : new Uint8Array();
  }
  let missingIconBytes;
  async function findChromeIcon(page) {
    const endpoint = extension?.runtime?.getURL("/_favicon/");
    if (!endpoint) return;
    missingIconBytes ??= readIconBytes(
      chromeIconUrl(endpoint, "https://missing.invalid/"),
    ).catch(() => new Uint8Array());
    const missing = await missingIconBytes;
    const addresses = new Set([page.href, page.origin + "/"]);
    for (const address of addresses) {
      const url = chromeIconUrl(endpoint, address);
      const bytes = await readIconBytes(url).catch(() => new Uint8Array());
      if (
        bytes.length &&
        (bytes.length !== missing.length ||
          bytes.some((byte, index) => byte !== missing[index]))
      )
        return url;
    }
  }
  // Сначала проверяем крупные значки самого сайта, затем локальный кэш Chrome.
  function SiteIcon({ address }) {
    const [source, setSource] = React.useState(null);
    React.useEffect(() => {
      let active = true;
      const normalized = normalizeAddress(address);
      if (!normalized) return;
      const page = new URL(normalized);
      function loadImage(url) {
        return new Promise((resolve) => {
          const image = new Image();
          image.referrerPolicy = "no-referrer";
          image.onload = () => resolve(image.naturalWidth > 0);
          image.onerror = () => resolve(false);
          image.src = url;
        });
      }
      let upgraded = false;
      async function showFallback() {
        const cached = await findChromeIcon(page).catch(() => null);
        if (active && !upgraded)
          setSource(cached || new URL("/favicon.ico", page).href);
      }
      async function resolveIcon() {
        const paths = [
          "/favicon.svg",
          "/apple-touch-icon.png",
          "/apple-touch-icon-precomposed.png",
          "/android-chrome-192x192.png",
          "/favicon-96x96.png",
          "/favicon-32x32.png",
        ];
        for (const path of paths) {
          if (!active) return;
          const url = new URL(path, page).href;
          if (await loadImage(url)) {
            upgraded = true;
            if (active) setSource(url);
            return;
          }
        }
      }
      showFallback();
      resolveIcon();
      return () => {
        active = false;
      };
    }, [address]);
    return h(
      "span",
      { className: "mark", "aria-hidden": true },
      source
        ? h("img", {
            className: "site-favicon",
            src: source,
            alt: "",
            referrerPolicy: "no-referrer",
            draggable: false,
            onError: () => setSource(null),
          })
        : h(LinkIcon),
    );
  }

  function FolderTitle({ folder, save }) {
    function rename(event) {
      const name = event.target.value;
      save((board) => ({
        ...board,
        tiles: board.tiles.map((tile) =>
          tile.id === folder.id ? { ...tile, name } : tile,
        ),
      }));
    }
    return h("input", {
      className: "folder-title",
      defaultValue: folder.name,
      placeholder: "Без названия",
      "aria-label": "Название папки",
      maxLength: 80,
      onChange: rename,
      onKeyDown: (event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing)
          event.target.blur();
      },
    });
  }

  function TextInput(props) {
    return h("input", { "data-slot": "input", ...props });
  }
  const wallpapers = [
    ["dusk", "Сумерки"],
    ["tide", "Прилив"],
    ["ember", "Янтарь"],
  ];
  // Поля и формы диалогов.
  function SelectField({
    id,
    label,
    value,
    onChange,
    options,
    destination = false,
  }) {
    return h(
      "div",
      { className: "field" },
      h("label", { htmlFor: id }, label),
      h(
        Select,
        { value, onValueChange: onChange },
        h(
          SelectTrigger,
          { id, "data-slot": "select-trigger" },
          h(SelectValue, null),
          h(SelectIcon, { asChild: true }, h(ChevronDown, null)),
        ),
        h(
          SelectPortal,
          null,
          h(
            SelectContent,
            {
              "data-slot": "select-content",
              "data-destination": destination ? "" : undefined,
              position: "popper",
              sideOffset: 4,
            },
            h(
              SelectViewport,
              null,
              options.map(([optionValue, optionLabel]) =>
                h(
                  SelectItem,
                  {
                    "data-slot": "select-item",
                    value: optionValue,
                    key: optionValue,
                  },
                  h(
                    SelectIndicator,
                    { "data-slot": "select-item-indicator" },
                    h(Check, null),
                  ),
                  h(SelectText, null, optionLabel),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
  function destinationOptions(folders) {
    return [
      ["home", "Быстрые ссылки"],
      ...folders.map((folder) => [
        folder.id,
        folder.name || "Папка без названия",
      ]),
    ];
  }
  function FormActions({ close, text }) {
    return h(
      "div",
      { className: "modal-actions" },
      h(
        Button,
        {
          type: "button",
          variant: "outline",
          className: "secondary",
          onClick: close,
        },
        "Отмена",
      ),
      h(
        Button,
        { type: "submit", className: "primary" },
        h("span", { className: "action-label", key: text }, text),
      ),
    );
  }
  function AddForm({ folders, parent, save, close }) {
    const [isLink, setIsLink] = React.useState(true);
    const [name, setName] = React.useState("");
    const [address, setAddress] = React.useState("");
    const [destination, setDestination] = React.useState(parent || "home");
    const [error, setError] = React.useState("");
    function submit(event) {
      event.preventDefault();
      if (isLink && !name.trim()) return;
      const id = crypto.randomUUID();
      if (!isLink) {
        save({ id, name: name.trim(), children: [] });
        return;
      }
      const url = normalizeAddress(address);
      if (!url) {
        setError("Введите адрес сайта, например example.com.");
        return;
      }
      save(
        { id, name: name.trim(), url },
        destination === "home" ? undefined : destination,
      );
    }
    return h(
      "form",
      { className: "modal-form", onSubmit: submit },
      h(
        "div",
        { className: "modes", role: "group", "aria-label": "Тип элемента" },
        h(
          "button",
          {
            type: "button",
            "aria-pressed": isLink,
            onClick: () => setIsLink(true),
          },
          h(LinkIcon, null),
          " Ссылка",
        ),
        h(
          "button",
          {
            type: "button",
            "aria-pressed": !isLink,
            onClick: () => {
              setIsLink(false);
              setError("");
            },
          },
          h(FolderIcon, null),
          " Папка",
        ),
      ),
      h(
        "div",
        { className: "field" },
        h("label", { htmlFor: "entry-name" }, "Название"),
        h(TextInput, {
          id: "entry-name",
          required: isLink,
          maxLength: 80,
          value: name,
          placeholder: isLink ? "Например, Figma" : "Например, Проекты",
          onChange: (event) => setName(event.target.value),
        }),
      ),
      h(
        "div",
        { className: "link-fields", "data-visible": isLink, inert: !isLink },
        h(
          "div",
          { className: "link-fields-inner" },
          h(
            "div",
            { className: "field" },
            h("label", { htmlFor: "entry-url" }, "Адрес сайта"),
            h(TextInput, {
              id: "entry-url",
              required: isLink,
              inputMode: "url",
              placeholder: "https://example.com",
              value: address,
              "aria-invalid": !!error,
              "aria-describedby": error ? "url-error" : undefined,
              onChange: (event) => {
                setAddress(event.target.value);
                setError("");
              },
            }),
            error &&
              h(
                "span",
                { role: "alert", className: "field-error", id: "url-error" },
                error,
              ),
          ),
          h(SelectField, {
            id: "entry-folder",
            label: "Куда добавить",
            options: destinationOptions(folders),
            destination: true,
            value: destination,
            onChange: setDestination,
          }),
        ),
      ),
      h(FormActions, {
        close,
        text: isLink ? "Добавить ссылку" : "Создать папку",
      }),
    );
  }
  function SettingsForm({ board, apply, close }) {
    const [size, setSize] = React.useState(board.size);
    const [theme, setTheme] = React.useState(board.theme);
    const [showSearch, setShowSearch] = React.useState(
      board.showSearch !== false,
    );
    const [city, setCity] = React.useState(board.weatherCity || "Москва");
    return h(
      "form",
      {
        className: "modal-form",
        onSubmit: (value) => {
          value.preventDefault();
          apply({
            theme,
            size,
            showSearch,
            weatherCity: city.trim() || "Москва",
          });
        },
      },
      h(SelectField, {
        id: "density",
        label: "Размер карточек",
        value: size,
        onChange: (value) => setSize(value),
        options: [
          ["small", "Компактные"],
          ["medium", "Обычные"],
          ["large", "Большие"],
        ],
      }),
      h(
        "fieldset",
        { className: "field" },
        h("legend", null, "Фон табло"),
        h(
          "div",
          { className: "wallpaper-picker" },
          wallpapers.map(([value, label]) =>
            h(
              "button",
              {
                type: "button",
                "aria-pressed": theme === value,
                onClick: () => setTheme(value),
                key: value,
              },
              h(
                "span",
                {
                  className: "swatch",
                  style: { backgroundImage: "url(./" + value + ".webp)" },
                },
                value === theme && h(Check, null),
              ),
              label,
            ),
          ),
        ),
      ),
      h(
        "label",
        { className: "search-visibility" },
        h("input", {
          type: "checkbox",
          checked: showSearch,
          onChange: (value) => setShowSearch(value.target.checked),
        }),
        "Показывать строку поиска на табло",
      ),
      h(
        "div",
        { className: "field" },
        h("label", { htmlFor: "weather-city" }, "Город для погоды"),
        h(TextInput, {
          id: "weather-city",
          value: city,
          maxLength: 100,
          placeholder: "Москва",
          onChange: (event) => setCity(event.target.value),
        }),
      ),
      h(FormActions, { close, text: "Применить" }),
    );
  }
  function MoveForm({ tile, parent, folders, move, remove, close }) {
    const [destination, setDestination] = React.useState(parent || "home");
    const [confirmDelete, setConfirmDelete] = React.useState(false);
    const deleteButton = React.useRef(null);
    const isSite = "url" in tile;
    const canMove = isSite && destination !== (parent || "home");
    return h(
      "form",
      {
        className: "modal-form",
        onSubmit: (event) => {
          event.preventDefault();
          if (!confirmDelete) {
            if (canMove) {
              move(destination === "home" ? undefined : destination);
            } else {
              close();
            }
          }
        },
      },
      isSite &&
        h(SelectField, {
          id: "move-to",
          label: "Переместить в",
          destination: true,
          value: destination,
          onChange: setDestination,
          options: destinationOptions(folders),
        }),
      h(
        "div",
        { className: "modal-actions move-actions" },
        h(
          Button,
          {
            ref: deleteButton,
            variant: "outline",
            className: "secondary delete-action",
            type: "button",
            "aria-expanded": confirmDelete,
            "aria-controls": "delete-confirmation",
            onClick: () => setConfirmDelete(true),
          },
          h(Trash, null),
          "Удалить",
        ),
        h(
          Button,
          { className: "primary", type: "submit", disabled: confirmDelete },
          canMove ? "Переместить" : "Готово",
        ),
      ),
      confirmDelete &&
        h(
          "div",
          {
            id: "delete-confirmation",
            className: "delete-confirmation",
            role: "group",
            "aria-labelledby": "delete-question",
          },
          h(
            "p",
            { id: "delete-question" },
            isSite
              ? "Удалить ссылку с табло?"
              : "Удалить папку? Ссылки из неё останутся в быстром доступе.",
          ),
          h(
            "div",
            { className: "modal-actions" },
            h(
              Button,
              {
                autoFocus: true,
                className: "secondary",
                type: "button",
                variant: "outline",
                onClick: () => {
                  setConfirmDelete(false);
                  deleteButton.current?.focus();
                },
              },
              "Отмена",
            ),
            h(
              Button,
              {
                className: "primary",
                variant: "destructive",
                type: "button",
                onClick: remove,
              },
              isSite ? "Удалить ссылку" : "Удалить папку",
            ),
          ),
        ),
    );
  }
  const brandColors = {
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
  function TileIcon({ item }) {
    const brand = item.brand;
    if (!brand || brand === "ozon")
      return h(SiteIcon, { address: item.url, key: item.url });
    const initials = brand === "hh" ? "hh" : brand === "doka" ? "Д" : null;
    return h(
      "span",
      {
        className: "mark " + (brand || ""),
        "aria-hidden": "true",
        style: { color: brandColors[brand || ""] || "#242427" },
      },
      brand === "avito"
        ? h(
            "span",
            { className: "dots" },
            h("i", null),
            h("i", null),
            h("i", null),
            h("i", null),
          )
        : initials
          ? h("strong", null, initials)
          : h("i", {
              className: "glyph",
              style: {
                maskImage: 'url("' + "./brands/" + brand + ".svg" + '")',
              },
            }),
    );
  }
  function Clock({ city }) {
    const [now, setNow] = React.useState(() => new Date());
    React.useEffect(() => {
      const timer = setInterval(() => setNow(new Date()), 10000);
      return () => clearInterval(timer);
    }, []);
    return h(
      "div",
      { className: "clockface" },
      h(
        "time",
        null,
        now.toLocaleTimeString("ru-RU", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      ),
      h(
        "span",
        null,
        now.toLocaleDateString("ru-RU", {
          weekday: "long",
          day: "numeric",
          month: "long",
        }),
      ),
      city && h(window.TabloWeather, { city, key: city }),
    );
  }
  // Новая вкладка: загрузка данных, поиск, перенос плиток и открытие диалогов.
  function Board() {
    const [board, setBoard] = React.useState(defaultBoard);
    const [ready, setReady] = React.useState(false);
    const [error, setError] = React.useState("");
    const [dialog, setDialog] = React.useState({ type: "settings" });
    const [isOpen, setOpen] = React.useState(false);
    const [query, setQuery] = React.useState("");
    const [dragOverId, setDragOverId] = React.useState("");
    const triggerRef = React.useRef(null);
    const searchRef = React.useRef(null);
    const draggedId = React.useRef(null);
    React.useEffect(() => {
      let active = true;
      let revision = 0;
      async function reload() {
        const request = ++revision;
        try {
          const latest = await readBoard();
          if (active && revision === request) {
            setBoard(latest);
            setReady(true);
          }
        } catch {
          if (active) setError("Не удалось загрузить настройки табло.");
        }
      }
      const unsubscribe = subscribeToBoard(reload);
      reload();
      return () => {
        active = false;
        unsubscribe();
      };
    }, []);

    React.useEffect(() => {
      function focusSearch(event) {
        if (
          event.key !== "/" ||
          isOpen ||
          event.isComposing ||
          event.ctrlKey ||
          event.metaKey ||
          !searchRef.current ||
          event.target instanceof HTMLInputElement
        )
          return;
        event.preventDefault();
        searchRef.current.focus();
      }
      window.addEventListener("keydown", focusSearch);
      return () => window.removeEventListener("keydown", focusSearch);
    }, [isOpen]);

    async function saveBoard(transform) {
      try {
        const latest = await updateBoard(transform);
        // Chrome посылает onChanged и в текущую вкладку. localStorage уведомляет только соседние.
        if (!extension) setBoard(latest);
        return true;
      } catch {
        setError("Не удалось сохранить изменения.");
        return false;
      }
    }
    function openDialog(nextDialog) {
      if (!isOpen) triggerRef.current = document.activeElement;
      setDialog(nextDialog);
      setOpen(true);
    }
    const closeDialog = () => setOpen(false);
    async function saveAndClose(transform) {
      if (await saveBoard(transform)) closeDialog();
    }
    const folders = board.tiles.filter((tile) => "children" in tile);
    const activeFolder =
      dialog.type === "folder"
        ? folders.find((tile) => tile.id === dialog.id)
        : undefined;
    const selectedTile =
      dialog.type === "move"
        ? findTile(board.tiles, dialog.item.id) || dialog.item
        : undefined;
    async function submitSearch(event) {
      event.preventDefault();
      const text = query.trim();
      if (!text) return;
      const url = normalizeAddress(text);
      if (!url && extension) {
        try {
          await extension.search.query({ text });
        } catch {
          setError("Не удалось выполнить поиск.");
        }
        return;
      }
      window.open(
        url || "https://www.google.com/search?q=" + encodeURIComponent(text),
        "_blank",
        "noopener,noreferrer",
      );
    }
    function addTile(tile, parentId) {
      saveBoard((result) =>
        parentId &&
        "url" in tile &&
        result.tiles.some(
          (entry) => entry.id === parentId && "children" in entry,
        )
          ? {
              ...result,
              tiles: result.tiles.map((entry) =>
                entry.id === parentId && "children" in entry
                  ? { ...entry, children: [...entry.children, tile] }
                  : entry,
              ),
            }
          : { ...result, tiles: [...result.tiles, tile] },
      ).then((result) => {
        if (result) {
          if (dialog.type === "add" && parentId && parentId === dialog.parent) {
            openDialog({ type: "folder", id: parentId });
          } else {
            closeDialog();
          }
        }
      });
    }
    function renderTile(tile, parentId) {
      const isFolder = "children" in tile;
      const face = h(
        React.Fragment,
        null,
        isFolder
          ? h(
              "span",
              { className: "mosaic" },
              tile.children.length
                ? tile.children
                    .slice(0, 4)
                    .map((child) => h(TileIcon, { item: child, key: child.id }))
                : h(FolderIcon, null),
            )
          : h(TileIcon, { item: tile }),
        h("span", { className: "caption" }, tile.name),
      );
      return h(
        "article",
        {
          className: "tilebox",
          "data-group": isFolder || undefined,
          "data-over": dragOverId === tile.id || undefined,
          draggable: true,
          onDragStart: (event) => {
            draggedId.current = tile.id;
            event.dataTransfer.setData("text/plain", tile.id);
            event.dataTransfer.effectAllowed = "move";
          },
          onDragEnd: () => {
            draggedId.current = null;
            setDragOverId("");
          },
          onDragOver: (event) => {
            if (draggedId.current && draggedId.current !== tile.id) {
              event.preventDefault();
              setDragOverId(tile.id);
            }
          },
          onDragLeave: () => setDragOverId(""),
          onDrop: (event) => {
            event.preventDefault();
            const sourceId = draggedId.current;
            draggedId.current = null;
            setDragOverId("");
            if (!(!sourceId || sourceId === tile.id)) {
              saveBoard((current) => {
                const source = findTile(current.tiles, sourceId);
                return isFolder && source && "url" in source
                  ? moveTile(current, sourceId, tile.id)
                  : moveTile(current, sourceId, parentId, tile.id);
              });
            }
          },
          key: tile.id,
        },
        isFolder
          ? h(
              "button",
              {
                type: "button",
                className: "tileface",
                "aria-label": tile.name || "Папка без названия",
                onClick: () => openDialog({ type: "folder", id: tile.id }),
              },
              face,
            )
          : h(
              "a",
              {
                draggable: false,
                className: "tileface",
                href: tile.url,
                target: "_blank",
                rel: "noopener noreferrer",
              },
              face,
            ),
        h(
          "button",
          {
            type: "button",
            className: "grip",
            "aria-label": "Переместить: " + tile.name,
            onClick: () =>
              openDialog({ type: "move", item: tile, parent: parentId }),
          },
          h(Grip, null),
        ),
      );
    }
    const title =
      dialog.type === "settings"
        ? "Настройки табло"
        : dialog.type === "add"
          ? "Добавить на табло"
          : dialog.type === "move"
            ? "Переместить карточку"
            : activeFolder?.name || "Папка";
    const description =
      dialog.type === "settings"
        ? "Настройте отображение быстрых ссылок."
        : dialog.type === "add"
          ? "Сохраните ссылку или создайте новую папку."
          : dialog.type === "move"
            ? selectedTile?.name
            : "Сайты в папке";
    return h(
      "div",
      { className: "scene" },
      ready &&
        h("img", {
          className: "wallpaper",
          draggable: false,
          alt: "",
          sizes: "(min-aspect-ratio: 25/16) 100vw, 156.25vh",
          srcSet: `./${board.theme}.webp 1500w, ./wallpapers/${board.theme}-3440.webp 3440w`,
          src: `./${board.theme}.webp`,
        }),
      h(
        "header",
        { className: "mast" },
        h(
          "div",
          { className: "identity" },
          h(
            "span",
            { className: "emblem", "aria-hidden": "true" },
            h("i", null),
            h("i", null),
            h("i", null),
            h("i", null),
          ),
          "Табло",
        ),
        h(
          "button",
          {
            type: "button",
            className: "settings-btn",
            disabled: !ready,
            onClick: () => openDialog({ type: "settings" }),
          },
          h(Settings, null),
          "Настройки",
        ),
      ),
      h(
        "main",
        { className: "desk" },
        h(Clock, { city: ready && (board.weatherCity || "Москва") }),
        board.showSearch !== false &&
          h(
            "form",
            { role: "search", className: "omni", onSubmit: submitSearch },
            h(Search, null),
            h(TextInput, {
              ref: searchRef,
              "aria-label": "Поиск в интернете или адрес сайта",
              placeholder: "Введите запрос или адрес сайта",
              value: query,
              onChange: (event) => setQuery(event.target.value),
              onKeyDown: (event) => {
                if (
                  event.key === "Enter" &&
                  (event.nativeEvent.isComposing || event.keyCode === 229)
                ) {
                  event.preventDefault();
                }
              },
            }),
            query
              ? h("button", { "aria-label": "Перейти" }, h(Arrow, null))
              : h("kbd", null, "/"),
          ),
        h(
          "div",
          { className: "shelf" },
          h("h1", null, h(Grid, null), "Быстрый доступ"),
          h(
            "button",
            {
              type: "button",
              disabled: !ready,
              onClick: () => openDialog({ type: "add" }),
            },
            h(Plus, null),
            "Добавить",
          ),
        ),
        h(
          "div",
          { className: "tiles", "data-density": board.size },
          ready && board.tiles.map((tile) => renderTile(tile)),
        ),
      ),
      h(
        Dialog,
        { open: isOpen, onOpenChange: setOpen },
        h(
          DialogContent,
          {
            onOpenAutoFocus: (event) => {
              if (activeFolder) {
                event.preventDefault();
                event.target.focus();
              }
            },
            onCloseAutoFocus: (event) => {
              event.preventDefault();
              if (triggerRef.current?.isConnected) {
                triggerRef.current.focus();
              } else {
                searchRef.current?.focus();
              }
            },
          },
          h(
            "div",
            { className: "modal-head" },
            h("span", { className: "modal-icon" }, h(Settings, null)),
            h(
              "div",
              null,
              h(
                DialogTitle,
                null,
                activeFolder
                  ? h(FolderTitle, {
                      folder: activeFolder,
                      save: saveBoard,
                      key: activeFolder.id,
                    })
                  : title,
              ),
              h(DialogDescription, null, description),
            ),
          ),
          dialog.type === "settings" &&
            h(SettingsForm, {
              board,
              close: closeDialog,
              apply: (changes) =>
                saveAndClose((board) => ({ ...board, ...changes })),
            }),
          dialog.type === "add" &&
            h(AddForm, {
              folders,
              parent: dialog.parent,
              close: closeDialog,
              save: addTile,
            }),
          dialog.type === "move" &&
            selectedTile &&
            h(MoveForm, {
              tile: selectedTile,
              parent: dialog.parent,
              folders,
              close: closeDialog,
              move: (folderId) =>
                saveAndClose((board) =>
                  moveTile(board, selectedTile.id, folderId),
                ),
              remove: () =>
                saveAndClose((board) => removeTile(board, selectedTile.id)),
              key: selectedTile.id,
            }),
          dialog.type === "folder" &&
            activeFolder &&
            h(
              React.Fragment,
              null,
              h(
                "div",
                { className: "folder-tiles", "data-density": board.size },
                activeFolder.children.map((tile) =>
                  renderTile(tile, activeFolder.id),
                ),
              ),
              !activeFolder.children.length &&
                h("p", null, "В этой папке пока нет ссылок."),
              h(
                "button",
                {
                  type: "button",
                  className: "folder-add",
                  onClick: () =>
                    openDialog({ type: "add", parent: activeFolder.id }),
                },
                h(Plus, null),
                "Добавить ссылку",
              ),
            ),
        ),
      ),
      error &&
        h(
          "button",
          {
            type: "button",
            role: "alert",
            className: "board-error",
            onClick: () => setError(""),
          },
          error,
        ),
    );
  }
  ReactDOM.createRoot(document.getElementById("root")).render(h(Board, null));
})();
