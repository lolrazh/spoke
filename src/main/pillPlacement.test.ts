import { describe, expect, it } from "vitest";

import { sameBounds, shouldRequestBounds } from "./pillPlacement";

const target = { x: 535, y: 38, width: 640, height: 720 };

describe("sameBounds", () => {
  it("compares every field", () => {
    expect(sameBounds(target, { ...target })).toBe(true);
    expect(sameBounds(target, { ...target, y: 39 })).toBe(false);
    expect(sameBounds(target, { ...target, width: 641 })).toBe(false);
  });

  it("is false when either side is missing", () => {
    expect(sameBounds(null, target)).toBe(false);
    expect(sameBounds(target, null)).toBe(false);
  });
});

describe("shouldRequestBounds", () => {
  it("skips when the window is already at the target", () => {
    expect(
      shouldRequestBounds({
        current: { ...target },
        target,
        lastRequested: null,
        onTargetDisplay: true,
      }),
    ).toBe(false);
  });

  it("asks when the window is somewhere else and nothing was asked yet", () => {
    expect(
      shouldRequestBounds({
        current: { ...target, x: 542, y: -1401 },
        target,
        lastRequested: null,
        onTargetDisplay: false,
      }),
    ).toBe(true);
  });

  it("does not repeat a request the OS already adjusted", () => {
    // Asked for y=-22, macOS settled the window at y=38. Asking again would
    // make the window jump up and back.
    const asked = { ...target, y: -22 };
    expect(
      shouldRequestBounds({
        current: target,
        target: asked,
        lastRequested: asked,
        onTargetDisplay: true,
      }),
    ).toBe(false);
  });

  it("asks again when the target changes", () => {
    expect(
      shouldRequestBounds({
        current: target,
        target: { ...target, y: 0 },
        lastRequested: { ...target, y: -22 },
        onTargetDisplay: true,
      }),
    ).toBe(true);
  });

  it("repeats a request if the window left the target display", () => {
    const asked = { ...target };
    expect(
      shouldRequestBounds({
        current: { ...target, x: 542, y: -1401 },
        target: asked,
        lastRequested: asked,
        onTargetDisplay: false,
      }),
    ).toBe(true);
  });
});
