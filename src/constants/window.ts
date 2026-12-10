export const SHADOW_PAD = 60; // px on each side to prevent CSS shadow clipping

// Keep pill flush to the top edge of the screen when visible
export const ISLAND_HIDDEN_Y = -100 - SHADOW_PAD;
// Offset from the top of the display's work area. This must not be negative:
// macOS does not let a visible window sit above the work area, so a negative
// offset never took effect on screen. With a second display arranged above
// this one it was worse than a no-op: macOS moved the window up into the
// other display first and put it back a few frames later, so the pill jumped
// on every reposition.
export const ISLAND_VISIBLE_Y = 0;

// Base content dimensions for the expanded pill
export const CONTENT_WIDTH = 520;
export const CONTENT_HEIGHT = 600;
export const SETTINGS_CONTENT_HEIGHT = 340;
export const PERMISSIONS_CONTENT_WIDTH = 520;
export const PERMISSIONS_CONTENT_HEIGHT = 320;

// Window envelope includes padding on all sides for shadows
export const ISLAND_WIDTH = CONTENT_WIDTH + SHADOW_PAD * 2;
export const ISLAND_HEIGHT = CONTENT_HEIGHT + SHADOW_PAD * 2;
