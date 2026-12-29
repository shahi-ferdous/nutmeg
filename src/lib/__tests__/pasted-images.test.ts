import { describe, expect, it } from "vitest";
import { dedupeImages } from "@/lib/pasted-images";

const file = (name: string, type: string, bytes = 10) =>
  new File([new Uint8Array(bytes)], name, { type });

describe("dedupeImages", () => {
  it("keeps one picture offered in several formats, preferring PNG", () => {
    const out = dedupeImages([
      file("image.tiff", "image/tiff", 40),
      file("image.png", "image/png", 12),
    ]);
    expect(out.map((f) => f.name)).toEqual(["image.png"]);
  });

  it("drops exact repeats of the same file", () => {
    const a = file("shot.png", "image/png");
    expect(dedupeImages([a, file("shot.png", "image/png")])).toHaveLength(1);
  });

  it("keeps several different files pasted together", () => {
    const out = dedupeImages([
      file("one.png", "image/png"),
      file("two.png", "image/png", 11),
      file("three.jpg", "image/jpeg"),
    ]);
    expect(out).toHaveLength(3);
  });
});
