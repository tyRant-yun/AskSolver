import { expect, type Locator } from "@playwright/test";

const coordinates = ["x", "y", "width", "height"] as const;
type ControlBounds = Record<(typeof coordinates)[number], number>;
type Controls = Record<string, Locator>;

export async function measureControls(controls: Controls) {
  const measurements = await Promise.all(
    Object.entries(controls).map(async ([name, control]) => {
      await expect(control, name).toBeVisible();
      const bounds = await control.boundingBox();
      if (!bounds) throw Error(`${name} has no bounding box`);
      return [name, bounds] as const;
    }),
  );
  return Object.fromEntries(measurements);
}

export async function expectStableControls(
  controls: Controls,
  before: Record<string, ControlBounds>,
  state: string,
) {
  const after = await measureControls(controls);
  for (const [name, bounds] of Object.entries(after)) {
    for (const coordinate of coordinates) {
      expect(
        Math.abs(bounds[coordinate] - before[name][coordinate]),
        `${state} · ${name} ${coordinate} (${before[name][coordinate]} → ${bounds[coordinate]})`,
      ).toBeLessThanOrEqual(1);
    }
  }
  return after;
}
