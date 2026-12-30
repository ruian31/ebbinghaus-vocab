import { describe, expect, it } from 'vitest';
import { computeAnchoredModalGeometry, parseCssTranslatePx } from '../ui/modalOrigin';

describe('computeAnchoredModalGeometry', () => {
  const viewport = { width: 1440, height: 900 };
  const centeredModal = { left: 420, top: 150, width: 600, height: 600 }; // center (720, 450)

  it('falls back to centered emergence when no origin is provided', () => {
    const geom = computeAnchoredModalGeometry(centeredModal, null, viewport, { fallbackY: 16 });
    expect(geom).toEqual({
      fromX: 0,
      fromY: 16,
      fromScale: 0.92,
      exitX: 0,
      exitY: 10,
      exitScale: 0.96,
      anchored: false,
    });
  });

  it('respects fallbackY = 0 for WebGL centered fallback', () => {
    const geom = computeAnchoredModalGeometry(centeredModal, null, viewport, { fallbackY: 0 });
    expect(geom.fromY).toBe(0);
    expect(geom.exitY).toBe(0);
    expect(geom.anchored).toBe(false);
  });

  it('preserves exact direction vector from modal center to trigger button', () => {
    // Button in top-left quadrant: center (120, 50) -> rawDx = -600, rawDy = -400
    const origin = { x: 120, y: 50, width: 120, height: 36 };
    const geom = computeAnchoredModalGeometry(centeredModal, origin, viewport);

    expect(geom.anchored).toBe(true);
    expect(geom.fromX).toBeLessThan(0);
    expect(geom.fromY).toBeLessThan(0);

    // Angle ratio should match rawDx / rawDy = 1.5 closely (modulo integer rounding)
    const ratio = geom.fromX / geom.fromY;
    expect(ratio).toBeCloseTo(1.5, 1);

    // Exit glides back in the exact same quadrant
    expect(geom.exitX).toBeLessThan(0);
    expect(geom.exitY).toBeLessThan(0);
    expect(Math.abs(geom.exitX)).toBeLessThanOrEqual(Math.abs(geom.fromX));
    expect(Math.abs(geom.exitY)).toBeLessThanOrEqual(Math.abs(geom.fromY));
  });

  it('soft-caps extreme corner travel on ultrawide monitors', () => {
    const ultrawide = { width: 3440, height: 1440 };
    const modal = { left: 1420, top: 420, width: 600, height: 600 }; // center (1720, 720)
    const cornerButton = { x: 60, y: 40, width: 80, height: 36 };

    const geom = computeAnchoredModalGeometry(modal, cornerButton, ultrawide);
    const travelDist = Math.hypot(geom.fromX, geom.fromY);
    expect(travelDist).toBeLessThanOrEqual(561);
    expect(travelDist).toBeGreaterThan(420);
  });

  it('clamps initial scale cleanly between 0.24 and 0.56', () => {
    // Tiny heatmap cell
    const tiny = computeAnchoredModalGeometry(
      centeredModal,
      { x: 500, y: 300, width: 14, height: 14 },
      viewport
    );
    expect(tiny.fromScale).toBe(0.24);
    expect(tiny.exitScale).toBeGreaterThanOrEqual(0.27);

    // Very large trigger surface relative to small dialog
    const smallDialog = { left: 560, top: 350, width: 320, height: 200 };
    const largeTrigger = computeAnchoredModalGeometry(
      smallDialog,
      { x: 720, y: 450, width: 280, height: 160 },
      viewport
    );
    expect(largeTrigger.fromScale).toBe(0.56);
    expect(largeTrigger.exitScale).toBeLessThanOrEqual(0.64);
  });
});

describe('parseCssTranslatePx', () => {
  it('returns [0, 0] for empty or none values', () => {
    expect(parseCssTranslatePx(undefined)).toEqual([0, 0]);
    expect(parseCssTranslatePx(null)).toEqual([0, 0]);
    expect(parseCssTranslatePx('')).toEqual([0, 0]);
    expect(parseCssTranslatePx('none')).toEqual([0, 0]);
  });

  it('parses 1D, 2D, and 3D pixel translate values', () => {
    expect(parseCssTranslatePx('142px')).toEqual([142, 0]);
    expect(parseCssTranslatePx('142.5px -68.25px')).toEqual([142.5, -68.25]);
    expect(parseCssTranslatePx('-30px 45px 0px')).toEqual([-30, 45]);
  });

  it('resolves percentage translate values against element dimensions', () => {
    expect(parseCssTranslatePx('-50% 25%', 320, 400)).toEqual([-160, 100]);
  });
});
