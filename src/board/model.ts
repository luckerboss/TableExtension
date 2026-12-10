export type Site = { id: string; name: string; url: string; brand?: string };
export type Folder = { id: string; name: string; children: Site[] };
export type Tile = Site | Folder;
export type Theme = "dusk" | "tide" | "ember";
export type Size = "small" | "medium" | "large";
export type Language = "ru" | "en" | "es";
export type Board = {
  tiles: Tile[];
  theme: Theme;
  size: Size;
  showSearch?: boolean;
  weatherCity?: string;
  language?: Language;
};

// Defaults apply only when no valid saved board exists. Saved tiles are never seeded.
export const initial: Board = {
  theme: "dusk",
  size: "medium",
  tiles: [],
  language: "ru",
};
