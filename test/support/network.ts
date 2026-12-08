// The Network port over answers by address, refusing what a binding must refuse, and the
// Coexistence port over copies the test makes arrive.
import {
  type CoexistencePort,
  type CopyState,
  NETWORK_HOSTS,
  NetworkError,
  type NetworkFailure,
  type NetworkPort,
  type NetworkResponse,
} from "../../src/ports";

export interface FakeNetwork extends NetworkPort {
  /** The addresses sent, in order. */
  readonly sent: string[];
}

function onList(address: string): boolean {
  const url = URL.parse(address);
  return url?.protocol === "https:" && NETWORK_HOSTS.includes(url.hostname);
}

function answer(reply: NetworkResponse | NetworkFailure | undefined): NetworkResponse {
  if (typeof reply === "object") return reply;
  throw new NetworkError(reply ?? "failed");
}

export function fakeNetwork(
  replies: Readonly<Record<string, NetworkResponse | NetworkFailure>> = {},
  wishlist?: readonly number[] | NetworkFailure,
): FakeNetwork {
  const sent: string[] = [];
  return {
    sent,
    async request({ address }) {
      if (!onList(address)) throw new NetworkError("refused", `not on the list: ${address}`);
      sent.push(address);
      return answer(replies[address]);
    },
    ...(wishlist === undefined
      ? {}
      : {
          async wishlist() {
            if (typeof wishlist === "string") throw new NetworkError(wishlist);
            return wishlist;
          },
        }),
  };
}

export interface FakeCoexistence extends CoexistencePort {
  /** This copy's state while published. */
  own(): CopyState | undefined;
  /** Another copy publishes; the answer withdraws it. */
  arrive(state: CopyState): () => void;
}

export function fakeCoexistence(): FakeCoexistence {
  let own: CopyState | undefined;
  const others = new Set<CopyState>();
  const heard = new Set<() => void>();
  const tell = () => {
    for (const listener of [...heard]) listener();
  };
  const withdrawn = (state: CopyState) => () => {
    if (own === state) own = undefined;
  };
  return {
    own: () => own,
    publish(state) {
      own = state;
      return withdrawn(state);
    },
    others: () => [...others],
    subscribe(listener) {
      heard.add(listener);
      return () => heard.delete(listener);
    },
    arrive(state) {
      others.add(state);
      tell();
      return () => {
        others.delete(state);
        tell();
      };
    },
  };
}
