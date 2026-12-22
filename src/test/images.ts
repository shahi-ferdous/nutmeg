/** Byte fixtures with real image magic numbers, for signature verification tests. */

function pad(bytes: number[], size: number, filler = 0): Uint8Array {
  const out = new Uint8Array(Math.max(size, bytes.length));
  out.set(bytes);
  out.fill(filler, bytes.length);
  return out;
}

export function pngBytes(size = 64): Uint8Array {
  return pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], size);
}

export function jpegBytes(size = 64): Uint8Array {
  return pad([0xff, 0xd8, 0xff, 0xe0], size);
}

export function gifBytes(size = 64): Uint8Array {
  return pad(
    [..."GIF89a"].map((c) => c.charCodeAt(0)),
    size,
  );
}

export function webpBytes(size = 64): Uint8Array {
  return pad(
    [
      ...[..."RIFF"].map((c) => c.charCodeAt(0)),
      0,
      0,
      0,
      0,
      ...[..."WEBP"].map((c) => c.charCodeAt(0)),
    ],
    size,
  );
}

/** A payload that claims to be an image but is not. */
export function htmlBytes(): Uint8Array {
  return new TextEncoder().encode("<html><script>alert(1)</script></html>");
}
