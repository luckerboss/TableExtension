type StorageListener = (changes: Record<string, unknown>, area: string) => void;
type ChromeApi = {
  runtime?: { id?: string; getURL: (path: string) => string };
  storage: {
    onChanged: {
      addListener: (listener: StorageListener) => void;
      removeListener: (listener: StorageListener) => void;
    };
    local: {
      get: (key: string) => Promise<Record<string, unknown>>;
      set: (values: Record<string, unknown>) => Promise<void>;
    };
  };
  search: { query: (options: { text: string; disposition: "CURRENT_TAB" }) => Promise<void> };
  permissions?: { contains: (permissions: { origins: string[] }) => Promise<boolean> };
};
declare global {
  interface Window {
    chrome?: ChromeApi;
  }
}
const extension = window.chrome?.runtime?.id ? window.chrome : undefined;

export const isChromeExtension = !!extension;

export async function readExtensionValue(key: string): Promise<unknown> {
  return (await extension!.storage.local.get(key))[key];
}
export async function writeExtensionValue(key: string, value: unknown) {
  await extension!.storage.local.set({ [key]: value });
}
export function listenForExtensionValue(key: string, refresh: () => void) {
  const listener: StorageListener = (changes, area) => {
    if (area === "local" && key in changes) refresh();
  };
  extension!.storage.onChanged.addListener(listener);
  return () => extension!.storage.onChanged.removeListener(listener);
}
export async function searchInChrome(text: string) {
  await extension!.search.query({ text, disposition: "CURRENT_TAB" });
}

export async function hasAllSiteIconAccess(): Promise<boolean> {
  if (!extension) return true;
  return extension.permissions?.contains({ origins: ["https://*/*", "http://*/*"] }).catch(() => false) || false;
}

export async function canFetchSiteIcon(url: string): Promise<boolean> {
  if (!extension) return true;
  try {
    const address = new URL(url);
    if (address.protocol === "chrome-extension:") return address.hostname === extension.runtime?.id;
    if (!["http:", "https:"].includes(address.protocol)) return false;
    return await extension.permissions?.contains({ origins: [`${address.protocol}//${address.hostname}/*`] }) || false;
  } catch { return false; }
}


function chromeIconUrl(endpoint: string, address: string) {
  const url = new URL(endpoint);
  url.searchParams.set("pageUrl", address);
  url.searchParams.set("size", "128");
  return url.href;
}
async function readIconBytes(url: string) {
  const response = await fetch(url);
  return response.ok
    ? new Uint8Array(await response.arrayBuffer())
    : new Uint8Array();
}
let missingIconBytes: Promise<Uint8Array> | undefined;
export async function findChromeIcon(page: URL) {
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
