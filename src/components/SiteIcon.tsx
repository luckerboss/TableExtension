import { useEffect, useState, type CSSProperties } from "react";
import { Link2 } from "lucide-react";
import { siteAddress } from "../lib/siteAddress";
import { readIconCache } from "../siteIcons/cache";
import { resolveSiteIcon } from "../siteIcons/resolve";
import type { MeasuredIcon } from "../siteIcons/candidates";
import { findChromeIcon } from "../platform/chrome";

export function SiteIcon({ address }: { address: string }) {
  const normalized = siteAddress(address);
  const [icon, setIcon] = useState<(MeasuredIcon & { displayUrl: string }) | undefined>();
  useEffect(() => {
    let active = true;
    let objectUrl: string | undefined;
    let resolved = false;
    setIcon(undefined);
    if (!normalized) return;
    function show(result?: MeasuredIcon) {
      if (!active || !result) return;
      const previous = objectUrl;
      objectUrl = result.blob ? URL.createObjectURL(result.blob) : undefined;
      setIcon({ ...result, displayUrl: objectUrl ? objectUrl + new URL(result.sourceUrl).hash : result.sourceUrl });
      if (previous) URL.revokeObjectURL(previous);
    }
    void (async () => {
      show(await readIconCache(normalized));
      // Show a native cached favicon while remote metadata is still being inspected.
      void findChromeIcon(new URL(normalized)).then((url) => {
        if (url && active && !resolved && !objectUrl)
          setIcon({ sourceUrl: url, displayUrl: url, width: 32, height: 32, vector: false, fallback: true });
      }).catch(() => {});
      show(await resolveSiteIcon(normalized));
      resolved = true;
    })();
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [normalized]);
  // Chrome may return an upscaled bitmap; its requested size is not proof of source quality.
  const limit = icon ? Math.min(icon.width, icon.height, icon.fallback ? 16 : Infinity) : 0;
  const style: CSSProperties | undefined = icon && !icon.vector ? {
    maxWidth: `min(100%, calc(${limit}px / var(--site-icon-scale, 1)))`,
    maxHeight: `min(100%, calc(${limit}px / var(--site-icon-scale, 1)))`,
  } : undefined;
  return <span className="mark site-mark" aria-hidden="true">
    {icon ? <img className="site-favicon" src={icon.displayUrl} style={style}
      data-icon-source={icon.sourceUrl} data-icon-width={icon.width} data-icon-vector={icon.vector}
      alt="" referrerPolicy="no-referrer" draggable={false} onError={() => setIcon(undefined)} /> : <Link2 />}
  </span>;
}
