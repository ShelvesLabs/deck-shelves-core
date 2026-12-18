// The library's tabs as the editor offers them: the client's own first, each as the place lists it
// when it does, then the place's others; the client's own named by text key in any language, and
// the collections tab left out.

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
  ready_to_play: new Set(["readytoplay", "ready_to_play", "prontos_para_jogar"]),
  soundtracks: new Set(["soundtracks", "trilhas_sonoras"]),
  great_on_machine: new Set(["greatonmachine", "great_on_machine", "otimos_na_steam_machine"]),
  great_on_frame: new Set(["greatonframe", "great_on_frame", "otimos_no_frame"]),
  steamos_compatible: new Set([
    "steamoscompatible",
    "steamos_compatible",
    "compativeis_com_o_steamos",
  ]),
  controller_friendly: new Set([
    "xbox",
    "xbox_controller",
    "controller_friendly",
    "controle_de_xbox",
    "compativeis_com_controle",
  ]),
  dualshock: new Set(["ps4", "dualshock_controller", "controle_dualshock"]),
  dualsense: new Set(["ps5", "dualsense_controller", "controle_dualsense"]),
};

const NATIVE_TEXT: Readonly<Record<string, string>> = {
  all: "tab_all",
  favorites: "tab_favorites",
  installed: "tab_installed",
  hidden: "tab_hidden",
  nonsteam: "tab_nonsteam",
  ready_to_play: "tab_ready_to_play",
  soundtracks: "tab_soundtracks",
  great_on_machine: "tab_great_on_machine",
  great_on_frame: "tab_great_on_frame",
  steamos_compatible: "tab_steamos_compatible",
  controller_friendly: "tab_controller_friendly",
  dualshock: "tab_dualshock",
  dualsense: "tab_dualsense",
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

type Tab = { readonly id: string; readonly name: string };

/** The client's own tabs, as offered when the place lists none of them. */
export const DEFAULT_TABS: readonly Tab[] = [
  { id: "all", name: "All Games" },
  { id: "favorites", name: "Favorites" },
  { id: "installed", name: "Installed" },
  { id: "hidden", name: "Hidden" },
  { id: "nonsteam", name: "Non-Steam" },
  { id: "ready_to_play", name: "Ready to Play" },
  { id: "soundtracks", name: "Soundtracks" },
  { id: "great_on_machine", name: "Great on Steam Machine" },
  { id: "great_on_frame", name: "Great on Steam Frame" },
  { id: "steamos_compatible", name: "SteamOS Compatible" },
  { id: "controller_friendly", name: "Controller Friendly" },
  { id: "dualshock", name: "DualShock Controller" },
  { id: "dualsense", name: "DualSense Controller" },
];

/** The client's own, each as the place lists it when it does, then the other tabs it lists. */
export function offeredTabs<T extends Tab>(listed: readonly T[]): (T | Tab)[] {
  const natives = DEFAULT_TABS.map(
    (own) => listed.find((tab) => nativeTabText(tab) === nativeTabText(own)) ?? own,
  );
  return [...natives, ...listed.filter((tab) => !natives.includes(tab))];
}
