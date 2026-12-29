import React, { useMemo } from "react";

type WeightKey = "bold" | "regular" | "semibold" | string;

// The whole set is about 27 KB and ships inside the panel's own chunk, so an
// icon is drawn in the same frame as the row it belongs to.
const SVG_SOURCES = import.meta.glob<string>(
  "../../assets/sf-symbols/**/*.svg",
  { eager: true, import: "default", query: "?raw" },
);

const svgByName = new Map<string, string>();
for (const [path, svg] of Object.entries(SVG_SOURCES)) {
  const afterRoot = path.substring(
    path.lastIndexOf("sf-symbols/") + "sf-symbols/".length,
  );
  svgByName.set(afterRoot.replace(/\.svg$/i, "").split("/").join("."), svg);
}

function getSvg(name: string, weight?: WeightKey | null): string | null {
  const candidates = weight
    ? [`${name}.${weight}`, `${name}-${weight}`, name]
    : [name];
  for (const candidate of candidates) {
    const svg = svgByName.get(candidate);
    if (svg !== undefined) return svg;
  }
  return null;
}

function sanitizeSvg(svg: string, title?: string): string {
  let cleaned = svg
    .replace(/<\?xml[\s\S]*?\?>/gi, "")
    .replace(/<!DOCTYPE[\s\S]*?>/gi, "")
    .trim();

  cleaned = cleaned.replace(/<svg([^>]*)>/i, (_match, attrs) => {
    const withoutDimensions = attrs
      .replace(/\s+width="[^"]*"/gi, "")
      .replace(/\s+height="[^"]*"/gi, "")
      .replace(/\s+fill="[^"]*"/gi, "")
      .replace(/\s+stroke="[^"]*"/gi, "");
    const fillAttr = /fill=/i.test(attrs) ? "" : ' fill="currentColor"';
    return `<svg${withoutDimensions} width="100%" height="100%"${fillAttr} focusable="false">`;
  });

  cleaned = cleaned.replace(/<title>[\s\S]*?<\/title>/gi, "");

  cleaned = cleaned.replace(/\sfill="([^"]*)"/gi, (_match, value) => {
    const normalized = value.trim().toLowerCase();
    if (normalized === "none" || normalized.startsWith("url(")) {
      return ` fill="${value}"`;
    }
    return ' fill="currentColor"';
  });

  cleaned = cleaned.replace(/\sstroke="([^"]*)"/gi, (_match, value) => {
    const normalized = value.trim().toLowerCase();
    if (normalized === "none" || normalized.startsWith("url(")) {
      return ` stroke="${value}"`;
    }
    return ' stroke="currentColor"';
  });

  if (title) {
    cleaned = cleaned.replace(
      /<svg([^>]*)>/i,
      (_match, attrs) => `<svg${attrs}><title>${escapeHtml(title)}</title>`,
    );
  }

  return cleaned;
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Corrections exist only for icons used as interchangeable siblings in a
// row-action set (trash/edit/copy across Models, Dictionary, and History
// rows) where mismatched fill makes otherwise-equal actions look unequal.
// Standalone/decorative icons (toggle leading icons, tab icons) keep their
// natural proportions — area-normalizing a deliberately wide/short glyph
// like "space" or "eye.fill" toward a square reference would undo Apple's
// own optical tuning for icons that were never meant to match a sibling.
const OPTICAL_SCALE: Record<string, number> = {
  trash: 1.1041,
  "document.on.document": 1.1,
};

export interface SfIconProps {
  name: string; // e.g., "keyboard.badge.eye.fill"
  weight?: WeightKey; // default "bold"
  size?: number; // px, default 16
  className?: string;
  title?: string;
}

const SfIcon: React.FC<SfIconProps> = ({
  name,
  weight = "bold",
  size = 16,
  className = "",
  title,
}) => {
  const normalizedSvg = useMemo(() => {
    const svg = getSvg(name, weight);
    return svg ? sanitizeSvg(svg, title) : null;
  }, [name, weight, title]);

  const scale = OPTICAL_SCALE[name] ?? 1;
  const renderedSize = size * scale;

  if (!normalizedSvg) {
    return (
      <span
        className={className}
        style={{
          display: "inline-flex",
          width: renderedSize,
          height: renderedSize,
        }}
        aria-hidden
      />
    );
  }

  return (
    <span
      className={className}
      role={title ? "img" : undefined}
      aria-label={title ?? undefined}
      aria-hidden={title ? undefined : true}
      style={{
        display: "inline-flex",
        width: renderedSize,
        height: renderedSize,
      }}
      dangerouslySetInnerHTML={{ __html: normalizedSvg }}
    />
  );
};

// Icons are pure leaves. Memoization keeps unchanged SVGs out of parent panel
// updates such as model-download progress renders.
export default React.memo(SfIcon);
