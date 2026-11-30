// The library's tabs as the editor offers them: the client's own named by text key in any
// language, the collections tab left out, and five defaults when the place lists none.

const slug = (s: string) =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "_");

// English is always among them: tabs other parties add keep English names on every system.
const NATIVE_NAMES: Readonly<Record<string, ReadonlySet<string>>> = {
  all: new Set([
    "all",
    "all_games",
    "todos_os_jogos",
    "todos_los_juegos",
    "tous_les_jeux",
    "alle_spiele",
    "tutti_i_giochi",
    "alle_games",
    "wszystkie_gry",
    "vse_igry",
    "usi_igri",
    "tum_oyunlar",
    "subete_no_geemu",
    "modeun_geim",
    "suoyou_youxi",
  ]),
  favorites: new Set([
    "favorites",
    "favoritos",
    "favoris",
    "favoriten",
    "preferiti",
    "favorieten",
    "ulubione",
    "izbrannoe",
    "obrane",
    "favoriler",
    "okiniiri",
    "jeulgyeochajgi",
    "shoucangjia",
  ]),
  installed: new Set([
    "installed",
    "instalados",
    "instalado",
    "installes",
    "installiert",
    "installati",
    "geinstalleerd",
    "zainstalowane",
    "ustanovlennye",
    "vstanovleni",
    "yuklu",
    "insutoorudumi",
    "seolchidoem",
    "yianzhuang",
  ]),
  hidden: new Set([
    "hidden",
    "ocultos",
    "oculto",
    "masques",
    "ausgeblendet",
    "nascosti",
    "verborgen",
    "ukryte",
    "skrytye",
    "prikhovani",
    "gizli",
    "hihyouji",
    "sumgim",
    "yincang",
  ]),
  nonsteam: new Set([
    "nonsteam",
    "non_steam",
    "nao_steam",
    "no_steam",
    "nicht_steam",
    "niet_steam",
    "spoza_steam",
    "ne_iz_steam",
    "ne_zi_steam",
    "steam_disi",
    "steam_iwai",
    "steam_oe",
    "feisteam",
  ]),
};

const NATIVE_TEXT: Readonly<Record<string, string>> = {
  all: "tab_all",
  favorites: "tab_favorites",
  installed: "tab_installed",
  hidden: "tab_hidden",
  nonsteam: "tab_nonsteam",
};

/** The text key of one of the client's own tabs, by its id or its name in any language. */
export function nativeTabText(tab: {
  readonly id: string;
  readonly name: string;
}): string | undefined {
  const id = slug(tab.id);
  const name = slug(tab.name);
  for (const [native, text] of Object.entries(NATIVE_TEXT)) {
    if (id === native) return text;
    const names = NATIVE_NAMES[native] as ReadonlySet<string>;
    if (names.has(id) || names.has(name)) return text;
  }
  return undefined;
}

// The collections tab lists groups, not games.
const UNSUPPORTED = new Set([
  "collections",
  "collection",
  "colecoes",
  "colecao",
  "colecciones",
  "coleccion",
  "collezioni",
  "sammlungen",
  "kolekcje",
  "kollektsii",
  "kolektsiyi",
  "koleksiyonlar",
  "korekushon",
  "kolleksyeon",
  "shoucang",
  "shoucangji",
]);

export const isUnsupportedTab = (tab: { readonly id: string; readonly name: string }) =>
  UNSUPPORTED.has(slug(tab.id)) || UNSUPPORTED.has(slug(tab.name));

/** The tabs to offer when the place lists none. */
export const DEFAULT_TABS: readonly { readonly id: string; readonly name: string }[] = [
  { id: "all", name: "All Games" },
  { id: "favorites", name: "Favorites" },
  { id: "installed", name: "Installed" },
  { id: "hidden", name: "Hidden" },
  { id: "nonsteam", name: "Non-Steam" },
];
