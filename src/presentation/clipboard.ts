// Copying from a screen: a text through the page's clipboard, else a hidden field copied the older
// way; a picture as PNG.
export async function copyText(
  text: string,
  doc: Document | undefined = globalDocument(),
): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused without a user gesture on some pages: the field below still copies.
  }
  if (!doc) return false;
  try {
    const field = doc.createElement("textarea");
    field.value = text;
    field.style.position = "fixed";
    field.style.opacity = "0";
    doc.body.appendChild(field);
    field.select();
    const copied = doc.execCommand("copy");
    field.remove();
    return copied;
  } catch {
    return false;
  }
}

function globalDocument(): Document | undefined {
  return typeof document === "undefined" ? undefined : document;
}

function pngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((done) => {
    try {
      canvas.toBlob(done, "image/png");
    } catch {
      done(null);
    }
  });
}

/** Copies a canvas as a PNG, to paste in a chat; false where the page holds no images. */
export async function copyImage(canvas: HTMLCanvasElement): Promise<boolean> {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) return false;
  const blob = await pngBlob(canvas);
  if (!blob) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
    return true;
  } catch {
    return false;
  }
}
