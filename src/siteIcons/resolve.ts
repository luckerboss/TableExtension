import { canFetchSiteIcon, findChromeIcon, isChromeExtension } from "../platform/chrome";
import { siteAddress } from "../lib/siteAddress";
import { bestIcon, manifestIcons, pageIcons, MIN_ICON_SIZE, type Candidate, type MeasuredIcon } from "./candidates";
import { readIconCache, writeIconCache } from "./cache";
import { iconLookupPaused, pauseIconLookup } from "./retry";

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_AGE = 7 * 24 * 60 * 60 * 1000;
const pending = new Map<string, Promise<MeasuredIcon | undefined>>();
const recent = new Map<string, { result?: MeasuredIcon; time: number }>();

async function readResponse(url: string, signal: AbortSignal, headOnly = false): Promise<{ blob: Blob; url: string }> {
  const remote = /^https?:/i.test(url);
  if (!await canFetchSiteIcon(url) || (remote && await iconLookupPaused(url))) throw new Error("Icon lookup unavailable");
  let response: Response;
  try { response = await fetch(url, { signal, credentials: "omit", referrerPolicy: "no-referrer" }); }
  catch (error) { if (remote) await pauseIconLookup(url); throw error; }
  if (remote && [401, 403, 429].includes(response.status)) await pauseIconLookup(url);
  if (!response.ok || (!headOnly && Number(response.headers.get("content-length")) > MAX_FILE_BYTES)) throw new Error("Invalid icon response");
  // Enforce the limit even when the server omits Content-Length.
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty response");
  const parts: Uint8Array<ArrayBuffer>[] = []; let length = 0;
  const decoder = new TextDecoder(); let tail = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.byteLength > MAX_FILE_BYTES) {
      if (headOnly) { parts.push(value.slice(0, MAX_FILE_BYTES - length) as Uint8Array<ArrayBuffer>); await reader.cancel(); break; }
      await reader.cancel(); throw new Error("Icon response too large");
    }
    length += value.byteLength;
    parts.push(value as Uint8Array<ArrayBuffer>);
    if (headOnly) {
      const chunk = tail + decoder.decode(value, { stream: true });
      if (/<\/head\s*>/i.test(chunk)) { await reader.cancel(); break; }
      tail = chunk.slice(-32);
    }
  }
  return { blob: new Blob(parts, { type: response.headers.get("content-type")?.split(";")[0] || "" }), url: response.url || url };
}

function vectorSvg(text: string): boolean {
  const document = new DOMParser().parseFromString(text, "image/svg+xml");
  if (document.documentElement.localName !== "svg" || document.querySelector("parsererror, image, script, foreignObject")) return false;
  const externalCss = (css: string) => /@import/i.test(css) || Array.from(css.matchAll(/url\(([^)]*)\)/gi))
    .some((match) => !match[1].trim().replace(/^["']|["']$/g, "").startsWith("#"));
  return !Array.from(document.querySelectorAll("*")).some((element) =>
    element.namespaceURI !== "http://www.w3.org/2000/svg" ||
    ["image", "script", "foreignObject"].includes(element.localName) ||
    (element.localName === "style" && externalCss(element.textContent || "")) ||
    Array.from(element.attributes).some((attribute) => /^on/i.test(attribute.name) ||
      (/href$/i.test(attribute.name) && !attribute.value.startsWith("#")) || externalCss(attribute.value)));
}

function dimensions(source: string, signal: AbortSignal): Promise<{ width: number; height: number } | undefined> {
  return new Promise((resolve) => {
    const image = new Image(); image.referrerPolicy = "no-referrer";
    const finish = (value?: { width: number; height: number }) => {
      clearTimeout(timer); signal.removeEventListener("abort", abort); image.onload = image.onerror = null; resolve(value);
    };
    const abort = () => { image.src = ""; finish(); };
    const timer = setTimeout(abort, 3000);
    image.onload = () => finish(image.naturalWidth > 0 ? { width: image.naturalWidth, height: image.naturalHeight } : undefined);
    image.onerror = () => finish();
    if (signal.aborted) { abort(); return; }
    signal.addEventListener("abort", abort, { once: true });
    image.src = source;
  });
}

async function inspect(url: string, signal: AbortSignal, fallback = false, svgHint = false): Promise<MeasuredIcon | undefined> {
  let blob: Blob | undefined, vector = false;
  try {
    blob = (await readResponse(url, signal)).blob;
    if (svgHint || blob.type.includes("svg") || /\.svg(?:[?#]|$)/i.test(url)) {
      if (!vectorSvg(await blob.text())) return;
      vector = true; blob = new Blob([blob], { type: "image/svg+xml" });
    }
  } catch { return; } // Do not repeat a failed fetch as another <img> request.
  if (signal.aborted) return;
  const objectUrl = blob ? URL.createObjectURL(blob) : undefined;
  try {
    const size = await dimensions(objectUrl ? objectUrl + new URL(url).hash : url, signal);
    if (!size) return;
    return { sourceUrl: url, ...size, vector, blob, fallback };
  } finally { if (objectUrl) URL.revokeObjectURL(objectUrl); }
}

async function discover(address: string, signal: AbortSignal): Promise<{ declared: Candidate[]; conventional: Candidate[] }> {
  const page = new URL(address);
  let icons: Candidate[] = [];
  try {
    const response = await readResponse(address, signal, true);
    const parsed = pageIcons(await response.blob.text(), response.url);
    icons = parsed.icons;
    const manifests = await Promise.all(parsed.manifests.map(async (url) => {
      try { const response = await readResponse(url, signal); return manifestIcons(JSON.parse(await response.blob.text()), response.url); }
      catch { return []; }
    }));
    icons.push(...manifests.flat());
  } catch { return { declared: [], conventional: [] }; }
  const paths = ["/favicon.svg", "/apple-touch-icon.png", "/apple-touch-icon-precomposed.png", "/android-chrome-192x192.png", "/favicon-96x96.png", "/favicon.ico"];
  const unique = [...new Map(icons.map((icon) => [icon.url, icon])).values()];
  return { declared: unique.sort((a, b) => Number(b.svg) - Number(a.svg) || b.declaredSize - a.declaredSize).slice(0, 20),
    conventional: paths.map((path) => ({ url: new URL(path, page).href, declaredSize: 0, svg: path.endsWith(".svg") }))
      .filter((candidate) => !unique.some((icon) => icon.url === candidate.url)) };
}

function sufficient(icon?: MeasuredIcon): boolean {
  return !!icon && !icon.fallback && (icon.vector || Math.min(icon.width, icon.height) >= MIN_ICON_SIZE);
}

async function resolve(address: string, force: boolean): Promise<MeasuredIcon | undefined> {
  const cached = await readIconCache(address);
  if (!force && sufficient(cached) && cached && Date.now() - cached.updated < MAX_AGE) return cached;
  const accessible = await canFetchSiteIcon(address);
  const paused = await iconLookupPaused(address);
  const signal = AbortSignal.timeout(10000);
  const candidates = accessible && !paused ? await discover(address, signal) : { declared: [], conventional: [] };
  const measured: MeasuredIcon[] = [];
  let index = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (!signal.aborted && index < candidates.declared.length) {
      const candidate = candidates.declared[index++];
      const icon = await inspect(candidate.url, signal, false, candidate.svg);
      if (icon) measured.push(icon);
    }
  }));
  // Only guess filenames if declared icons were insufficient, and stop at a usable result.
  if (!sufficient(bestIcon(measured))) {
    for (const candidate of candidates.conventional) {
      if (signal.aborted || await iconLookupPaused(address)) break;
      const icon = await inspect(candidate.url, signal, false, candidate.svg);
      if (icon) measured.push(icon);
      if (sufficient(icon)) break;
    }
  }
  // A small cached Chrome favicon never replaces a usable site-provided icon.
  if (!measured.length && !cached) {
    const url = await findChromeIcon(new URL(address)).catch(() => undefined);
    if (url) { const icon = await inspect(url, AbortSignal.timeout(3000), true); if (icon) measured.push(icon); }
  }
  // File previews cannot use extension host permissions; one normal image remains a fallback.
  if (!isChromeExtension && !measured.length && !cached && !paused) {
    const url = new URL("/favicon.ico", address).href;
    const size = await dimensions(url, AbortSignal.timeout(3000));
    if (size) measured.push({ sourceUrl: url, ...size, vector: false, fallback: true });
  }
  const fresh = bestIcon(measured);
  const best = force && fresh && (fresh.vector || Math.min(fresh.width, fresh.height) >= MIN_ICON_SIZE)
    ? fresh : bestIcon(cached ? [cached, ...measured] : measured);
  if (best?.blob && best !== cached) await writeIconCache({ ...best, address, updated: Date.now(), blob: best.blob });
  if (accessible && !paused && !sufficient(best)) await pauseIconLookup(address);
  return best;
}

export function resolveSiteIcon(raw: string, force = false): Promise<MeasuredIcon | undefined> {
  const address = siteAddress(raw);
  if (!address) return Promise.resolve(undefined);
  const running = pending.get(address);
  if (running) return force ? running.then(() => resolveSiteIcon(address, true)) : running;
  const last = recent.get(address);
  if (!force && last && Date.now() - last.time < 60000) return Promise.resolve(last.result);
  const task = resolve(address, force).catch(() => readIconCache(address)).then((result) => {
    recent.set(address, { result, time: Date.now() }); return result;
  }).finally(() => pending.delete(address));
  pending.set(address, task);
  return task;
}
