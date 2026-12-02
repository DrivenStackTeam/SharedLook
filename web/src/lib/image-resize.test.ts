import { describe, expect, it } from "vitest";

import { fitWithin, MAX_LONG_SIDE } from "./image-resize";

describe("fitWithin", () => {
  it("shrinks a landscape photo to the long-side limit", () => {
    // A typical 12 MP phone photo.
    expect(fitWithin({ width: 4032, height: 3024 }, MAX_LONG_SIDE)).toEqual({
      width: 1600,
      height: 1200,
    });
  });

  it("keeps portrait photos portrait", () => {
    expect(fitWithin({ width: 3024, height: 4032 }, MAX_LONG_SIDE)).toEqual({
      width: 1200,
      height: 1600,
    });
  });

  it("leaves a photo already at the limit unchanged", () => {
    expect(fitWithin({ width: 1600, height: 900 }, MAX_LONG_SIDE)).toEqual({
      width: 1600,
      height: 900,
    });
  });

  it("never upscales a small photo", () => {
    expect(fitWithin({ width: 800, height: 600 }, MAX_LONG_SIDE)).toEqual({
      width: 800,
      height: 600,
    });
  });

  it("rounds the short side to whole pixels", () => {
    // 2000 * (1600 / 3000) = 1066.67 -> 1067
    expect(fitWithin({ width: 3000, height: 2000 }, MAX_LONG_SIDE)).toEqual({
      width: 1600,
      height: 1067,
    });
  });

  it("treats a square as landscape", () => {
    expect(fitWithin({ width: 2000, height: 2000 }, MAX_LONG_SIDE)).toEqual({
      width: 1600,
      height: 1600,
    });
  });

  it("never rounds the short side down to zero", () => {
    expect(fitWithin({ width: 5000, height: 1 }, MAX_LONG_SIDE)).toEqual({
      width: 1600,
      height: 1,
    });
  });

  it("returns nonsense dimensions unchanged", () => {
    expect(fitWithin({ width: 0, height: 0 }, MAX_LONG_SIDE)).toEqual({
      width: 0,
      height: 0,
    });
  });
});
