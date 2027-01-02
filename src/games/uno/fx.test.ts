import { expect, test } from "vitest";
import { geometry, tilt, UNDER_THE_NAMES } from "./fx";

const TABLE_HEIGHTS = [236, 260, 300, 340, 420];

test("however a card on the pile tilts, it stays under the names and on the table", () => {
  const tilts = Array.from({ length: 2000 }, (_, i) => tilt(`1:${i}`));
  for (const height of TABLE_HEIGHTS)
    for (const width of [300, 361, 393]) {
      const { pile, pileW } = geometry(width, height, [1, 2]);
      const edges = tilts.map(({ rotate, y }) => {
        const angle = (Math.abs(rotate) * Math.PI) / 180;
        const reach = pileW * (0.7 * Math.cos(angle) + 0.5 * Math.sin(angle));
        return { top: pile.y + y - reach, bottom: pile.y + y + reach };
      });
      expect(Math.min(...edges.map((e) => e.top)), `${width}x${height}`).toBeGreaterThanOrEqual(UNDER_THE_NAMES);
      expect(Math.max(...edges.map((e) => e.bottom)), `${width}x${height}`).toBeLessThanOrEqual(height);
      expect(pileW).toBeGreaterThanOrEqual(63);
    }
});
