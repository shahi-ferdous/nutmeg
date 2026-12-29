/**
 * The image files in a paste or drop, each picture once.
 *
 * Browsers fill `files`, `items` or both, and some apps put the same
 * screenshot on the clipboard in more than one format (PNG and TIFF, say).
 * Uploading every entry would insert one screenshot twice.
 */
export function imagesFrom(data: DataTransfer | null | undefined): File[] {
  if (!data) return [];
  let files = Array.from(data.files ?? []);
  if (files.length === 0) {
    for (const item of Array.from(data.items ?? [])) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
  }
  files = files.filter((file) => file.type.startsWith("image/"));
  return dedupeImages(files);
}

export function dedupeImages(files: File[]): File[] {
  const seen = new Set<string>();
  const unique = files.filter((file) => {
    const key = `${file.name}|${file.size}|${file.type}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  // One picture offered in several formats shares its name ("image.png",
  // "image.tiff"); real multi-file pastes from a file manager have their own.
  const stems = new Set(
    unique.map((file) => file.name.replace(/\.[^.]*$/, "")),
  );
  const types = new Set(unique.map((file) => file.type));
  if (unique.length > 1 && stems.size === 1 && types.size === unique.length) {
    return [unique.find((file) => file.type === "image/png") ?? unique[0]];
  }
  return unique;
}
