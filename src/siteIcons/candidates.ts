export const MIN_ICON_SIZE = 96;
export type Candidate = { url: string; declaredSize: number; svg: boolean };
export type MeasuredIcon = { sourceUrl: string; width: number; height: number; vector: boolean; blob?: Blob; fallback?: boolean };

export function imageAddress(value: string, base: string): string | undefined {
  try {
    const url = new URL(value, base);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* Ignore malformed metadata. */ }
}
export function declaredSize(sizes = ""): number {
  return Math.max(0, ...sizes.split(/\s+/).map((size) => {
    const match = /^(\d+)x(\d+)$/i.exec(size);
    return match ? Math.min(Number(match[1]), Number(match[2])) : 0;
  }));
}
export function pageIcons(html: string, pageUrl: string): { icons: Candidate[]; manifests: string[] } {
  // Only parse the head, never insert the remote document into the application.
  const head = /<head\b[^>]*>([\s\S]*?)<\/head\s*>/i.exec(html)?.[1] || html.split(/<body\b/i)[0];
  const document = new DOMParser().parseFromString(head, "text/html");
  const base = imageAddress(document.querySelector("base[href]")?.getAttribute("href") || "", pageUrl) || pageUrl;
  const icons: Candidate[] = [], manifests: string[] = [];
  for (const link of document.querySelectorAll("link[href]")) {
    const rel = (link.getAttribute("rel") || "").toLowerCase().split(/\s+/);
    const url = imageAddress(link.getAttribute("href") || "", base);
    if (!url) continue;
    if (rel.includes("manifest")) manifests.push(url);
    if (rel.some((value) => ["icon", "apple-touch-icon", "apple-touch-icon-precomposed"].includes(value))) {
      icons.push({ url, declaredSize: declaredSize(link.getAttribute("sizes") || ""),
        svg: link.getAttribute("type") === "image/svg+xml" || /\.svg(?:[?#]|$)/i.test(url) });
    }
  }
  return { icons: icons.slice(0, 32), manifests: [...new Set(manifests)].slice(0, 2) };
}
export function manifestIcons(value: unknown, manifestUrl: string): Candidate[] {
  if (!value || typeof value !== "object" || !("icons" in value) || !Array.isArray(value.icons)) return [];
  return value.icons.slice(0, 32).flatMap((icon) => {
    if (!icon || typeof icon.src !== "string") return [];
    const url = imageAddress(icon.src, manifestUrl);
    if (!url || (typeof icon.purpose === "string" && icon.purpose.split(/\s+/).every((purpose: string) => purpose === "monochrome"))) return [];
    return [{ url, declaredSize: declaredSize(typeof icon.sizes === "string" ? icon.sizes : ""),
      svg: icon.type === "image/svg+xml" || /\.svg(?:[?#]|$)/i.test(url) }];
  });
}
export function quality(icon: MeasuredIcon): number {
  const smallSide = Math.min(icon.width, icon.height);
  const shape = smallSide / Math.max(icon.width, icon.height);
  if (!(smallSide > 0)) return -1;
  return (icon.vector ? 1e9 : 0) + (smallSide >= MIN_ICON_SIZE ? 1e6 : 0) + Math.min(smallSide, 2048) * shape;
}
export function bestIcon<T extends MeasuredIcon>(icons: readonly T[]): T | undefined {
  return icons.reduce<T | undefined>((best, icon) => quality(icon) > (best ? quality(best) : -1) ? icon : best, undefined);
}
