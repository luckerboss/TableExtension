export function siteAddress(raw: string): string | undefined {
  const input = raw.trim();
  if (!input || /\s/.test(input)) return;
  const explicit = /^https?:\/\//i.test(input);
  if (
    !explicit &&
    (!input.split(/[/?#]/, 1)[0].includes(".") || input.includes("://"))
  )
    return;
  try {
    const url = new URL(explicit ? input : "https://" + input);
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

