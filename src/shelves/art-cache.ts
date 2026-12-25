// The cache of the store's art for one activation: the one the core opens from the origins and the
// platform an edition gives, or the one the edition gives ready. The data library refuses an origin
// that is more than a scheme and a host, and the port then counts as left out.
import { openArt } from "@shelveslabs/data/art";
import type { ArtCache, ArtCachePort, EnvironmentPort, Logger } from "../ports";

export interface StoreArt {
  /** The cache; none without the port, or with origins the data library refuses. */
  readonly cache?: ArtCache;
  /** The port's name while its origins are refused, for the list of what is unavailable. */
  readonly unavailable: readonly string[];
}

type Opening = Extract<ArtCachePort, { origins: unknown }>;

function opened(port: Opening, clock: EnvironmentPort["clock"], log?: Logger): StoreArt {
  try {
    const cache = openArt({ origins: port.origins, ports: port.platform, clock });
    return { cache, unavailable: [] };
  } catch (error) {
    log?.warn("art: the cache's origins were refused, the port is left out", {
      error: String(error),
    });
    return { unavailable: ["artCache"] };
  }
}

export function storeArt(
  port: ArtCachePort | undefined,
  clock: EnvironmentPort["clock"],
  log?: Logger,
): StoreArt {
  if (!port) return { unavailable: [] };
  if ("cache" in port) return { cache: port.cache, unavailable: [] };
  return opened(port, clock, log);
}
