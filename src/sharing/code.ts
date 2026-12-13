// The share code: `DSS1.` and the package's UTF-8 JSON compressed with raw deflate, in base64url
// without padding.

const PREFIX = "DSS1.";
const CODE = /DSS1\.([A-Za-z0-9_-]+)/;

/** The longest code "Copy code" puts in the clipboard. */
export const CODE_LIMIT = 64 * 1024;
/** The largest package read, as a file or once inflated. */
export const PACKAGE_LIMIT = 1024 * 1024;

const TOO_LARGE = "too_large";

async function collect(
  stream: ReadableStream<Uint8Array>,
  limit: number,
): Promise<Uint8Array | typeof TOO_LARGE> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return joined(parts, size);
    size += value.length;
    if (size > limit) return reader.cancel().then(() => TOO_LARGE);
    parts.push(value);
  }
}

function joined(parts: readonly Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | undefined {
  try {
    const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  } catch {
    return undefined;
  }
}

const streamOf = (bytes: Uint8Array<ArrayBuffer>) =>
  new ReadableStream<BufferSource>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });

export async function encodeShare(json: string): Promise<string> {
  const deflated = streamOf(new TextEncoder().encode(json)).pipeThrough(
    new CompressionStream("deflate-raw"),
  );
  const bytes = await collect(deflated, Number.POSITIVE_INFINITY);
  return `${PREFIX}${toBase64Url(bytes as Uint8Array)}`;
}

/** The JSON of the first code in a text; none when there is no code or it does not inflate. */
export async function decodeShare(text: string): Promise<string | typeof TOO_LARGE | undefined> {
  const bytes = fromBase64Url(CODE.exec(text)?.[1] ?? "");
  if (!bytes?.length) return undefined;
  try {
    const inflated = streamOf(bytes).pipeThrough(new DecompressionStream("deflate-raw"));
    const out = await collect(inflated, PACKAGE_LIMIT);
    return out === TOO_LARGE ? out : new TextDecoder("utf-8", { fatal: true }).decode(out);
  } catch {
    return undefined;
  }
}
