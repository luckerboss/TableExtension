import { siteAddress } from "../lib/siteAddress";
import { isChromeExtension, searchInChrome } from "./chrome";

// Native links and explicit navigation share the current tab.
export async function searchOrNavigate(text: string) {
  const address = siteAddress(text);
  if (!address && isChromeExtension) {
    await searchInChrome(text);
    return;
  }
  window.location.assign(
    address || "https://www.google.com/search?q=" + encodeURIComponent(text),
  );
}
