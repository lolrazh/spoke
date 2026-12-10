/**
 * Pill Placement
 *
 * Pure decisions about when to ask the OS to move the pill window. Kept free
 * of Electron's runtime so it can be unit tested.
 */

import type { Rectangle } from "electron";

export function sameBounds(
  a: Rectangle | null,
  b: Rectangle | null,
): boolean {
  if (!a || !b) return false;
  return (
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
  );
}

/**
 * Whether a bounds request should be sent to the OS.
 *
 * macOS is free to adjust a request (it will not let a window sit above the
 * work area, for one), so the window's real bounds can differ from what was
 * asked for and stay that way. Comparing only against the real bounds would
 * then re-send the same request on every display sync. A re-sent request is
 * not harmless: with a second display arranged above this one, macOS first
 * moves the window to where it was asked, then puts it back a few frames
 * later, which shows up as the pill jumping.
 *
 * So an identical request is sent once. It is sent again only if the window
 * has since ended up on a different display than the one it is meant for.
 */
export function shouldRequestBounds(input: {
  current: Rectangle;
  target: Rectangle;
  lastRequested: Rectangle | null;
  onTargetDisplay: boolean;
}): boolean {
  const { current, target, lastRequested, onTargetDisplay } = input;
  if (sameBounds(current, target)) return false;
  if (onTargetDisplay && sameBounds(lastRequested, target)) return false;
  return true;
}
