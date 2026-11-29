import { useEffect, useState } from "react";
import { Link2 } from "lucide-react";
import { extension, siteAddress } from "../data";

function nativeIconUrl(base: string, address: string) {
  const url = new URL(base);
  url.searchParams.set("pageUrl", address);
  url.searchParams.set("size", "64");
  return url.href;
}
async function iconBytes(url: string) {
  const response = await fetch(url);
  if (!response.ok) return new Uint8Array();
  return new Uint8Array(await response.arrayBuffer());
}

let missingIcon: Promise<Uint8Array> | undefined;
async function cachedIcon(page: URL) {
  const base = extension?.runtime?.getURL("/_favicon/");
  if (!base) return;
  // Chrome may return its default globe for a page missing from the icon cache.
  missingIcon ??= iconBytes(
    nativeIconUrl(base, "https://missing.invalid/"),
  ).catch(() => new Uint8Array());
  const empty = await missingIcon;
  const pages = new Set([page.href, page.origin + "/"]);
  for (const address of pages) {
    const url = nativeIconUrl(base, address);
    const icon = await iconBytes(url).catch(() => new Uint8Array());
    if (
      icon.length &&
      (icon.length !== empty.length ||
        icon.some((byte, i) => byte !== empty[i]))
    )
      return url;
  }
}

export function SiteIcon({ address }: { address: string }) {
  const [sources, setSources] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    let active = true;
    const valid = siteAddress(address);
    if (!valid) return;
    const page = new URL(valid);
    const bundled = ["ozon.ru", "www.ozon.ru"].includes(page.hostname)
      ? "./brands/ozon.png"
      : undefined;
    async function resolve() {
      const cached = bundled || (await cachedIcon(page).catch(() => undefined));
      const paths = [
        "/favicon.ico",
        "/favicon.svg",
        "/apple-touch-icon.png",
        "/favicon-32x32.png",
      ];
      if (active) {
        setIndex(0);
        setSources([
          ...(cached ? [cached] : []),
          ...paths.map((path) => new URL(path, page).href),
        ]);
      }
    }
    void resolve();
    return () => {
      active = false;
    };
  }, [address]);
  return (
    <span className="mark" aria-hidden="true">
      {sources[index] ? (
        <img
          className="site-favicon"
          src={sources[index]}
          alt=""
          referrerPolicy="no-referrer"
          draggable={false}
          onError={() => setIndex(index + 1)}
        />
      ) : (
        <Link2 />
      )}
    </span>
  );
}
