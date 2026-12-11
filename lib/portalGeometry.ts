/**
 * lib/portalGeometry.ts
 *
 * Exact portal artwork geometry measured from `public/assets/images/you.png`
 * (1920x1080 transparent portal ring). Anchors the Gateway `@` line directly to
 * the true center of the glowing portal ring across desktop and mobile
 * compact/expanded states. Erasable TypeScript only.
 */

export const PORTAL_ARTWORK_WIDTH = 1920;
export const PORTAL_ARTWORK_HEIGHT = 1080;
export const PORTAL_CENTER_X_RATIO = 954 / 1920;
export const PORTAL_CENTER_Y_RATIO = 526 / 1080;
export const PORTAL_RING_DIAMETER_WIDTH_RATIO = 540 / 1920;
export const PORTAL_INNER_DIAMETER_WIDTH_RATIO = 350 / 1920;

export type PortalLayoutMode = "desktop" | "mobile-compact" | "mobile-expanded";

export interface PortalLayoutInput {
  viewportWidth: number;
  viewportHeight: number;
  isMobile?: boolean;
  expanded?: boolean;
}

export interface PortalLayoutMetrics {
  mode: PortalLayoutMode;
  imgLeft: number;
  imgTop: number;
  imgWidth: number;
  imgHeight: number;
  portalCenterX: number;
  portalCenterY: number;
  portalRingRadius: number;
  portalInnerDiameter: number;
  atLineWidth: number;
  exclusionRadius: number;
}

export function computePortalLayout(input: PortalLayoutInput): PortalLayoutMetrics {
  const vw = Math.max(240, Number.isFinite(input.viewportWidth) ? input.viewportWidth : 1280);
  const vh = Math.max(240, Number.isFinite(input.viewportHeight) ? input.viewportHeight : 720);
  const isMobile = input.isMobile ?? vw < 768;

  if (!isMobile) {
    const scale = Math.min(vw / PORTAL_ARTWORK_WIDTH, vh / PORTAL_ARTWORK_HEIGHT);
    const imgWidth = PORTAL_ARTWORK_WIDTH * scale;
    const imgHeight = PORTAL_ARTWORK_HEIGHT * scale;
    const imgLeft = (vw - imgWidth) / 2;
    const imgTop = (vh - imgHeight) / 2;
    const portalCenterX = imgLeft + imgWidth * PORTAL_CENTER_X_RATIO;
    const portalCenterY = imgTop + imgHeight * PORTAL_CENTER_Y_RATIO;
    const ringDiameter = imgWidth * PORTAL_RING_DIAMETER_WIDTH_RATIO;
    const portalRingRadius = ringDiameter / 2;
    const portalInnerDiameter = imgWidth * PORTAL_INNER_DIAMETER_WIDTH_RATIO;
    const atLineWidth = Math.max(160, Math.min(288, portalInnerDiameter * 0.82));
    const exclusionRadius = Math.max(
      portalRingRadius + Math.max(24, Math.min(vw, vh) * 0.035),
      Math.min(vw, vh) * 0.34
    );

    return {
      mode: "desktop",
      imgLeft,
      imgTop,
      imgWidth,
      imgHeight,
      portalCenterX,
      portalCenterY,
      portalRingRadius,
      portalInnerDiameter,
      atLineWidth,
      exclusionRadius,
    };
  }

  const expanded = Boolean(input.expanded);
  const mode: PortalLayoutMode = expanded ? "mobile-expanded" : "mobile-compact";
  const targetRingDiameter = expanded
    ? Math.min(vw * 0.84, vh * 0.46, 336)
    : Math.min(vw * 0.38, vh * 0.22, 156);

  const portalCenterX = vw / 2;
  const portalCenterY = expanded
    ? vh < 560
      ? Math.max(96, vh * 0.34)
      : vh * 0.45
    : vh * 0.5;
  const imgWidth = targetRingDiameter / PORTAL_RING_DIAMETER_WIDTH_RATIO;
  const imgHeight = imgWidth * (PORTAL_ARTWORK_HEIGHT / PORTAL_ARTWORK_WIDTH);
  const imgLeft = portalCenterX - imgWidth * PORTAL_CENTER_X_RATIO;
  const imgTop = portalCenterY - imgHeight * PORTAL_CENTER_Y_RATIO;
  const portalRingRadius = targetRingDiameter / 2;
  const portalInnerDiameter = imgWidth * PORTAL_INNER_DIAMETER_WIDTH_RATIO;
  const atLineWidth = expanded
    ? Math.max(160, Math.min(268, portalInnerDiameter * 0.85))
    : Math.max(76, Math.min(130, portalInnerDiameter * 0.82));
  const exclusionRadius = portalRingRadius + (expanded ? 24 : 18);

  return {
    mode,
    imgLeft,
    imgTop,
    imgWidth,
    imgHeight,
    portalCenterX,
    portalCenterY,
    portalRingRadius,
    portalInnerDiameter,
    atLineWidth,
    exclusionRadius,
  };
}
