// Copying a text from a screen: the page's clipboard, else a hidden field copied the older way.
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
