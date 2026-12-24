import fs from "node:fs";
import { build } from "esbuild";
import { chromium } from "@playwright/test";
import { BIOMES } from "../convex/golf/biomes";
import { buildHole, slotOf } from "../convex/golf/build";
import { layoutOf } from "../convex/golf/wilds/room";
import type { Course } from "../convex/golf/engine";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(`--${k}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const seeds = arg("seeds", "1").split(",").map(Number);
const holes = Number(arg("holes", "3"));
const biome = 1 + BIOMES.findIndex((b) => b.key === arg("biome", ""));
const out = arg("out", "e2e/.state/golf-gen");
const width = Number(arg("width", "360"));

const page = await build({
  stdin: {
    contents: `import { still } from "./src/games/golf/toy"; window.draw = (c, w) => still(c, w).toDataURL("image/png");`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  format: "iife",
  target: "es2022",
});
const browser = await chromium.launch();
const tab = await browser.newPage();
await tab.addScriptTag({ content: page.outputFiles[0].text });
fs.mkdirSync(out, { recursive: true });
for (const seed of seeds) {
  const settings = { course: 0, seed, holes, biome, mega: Number(arg("mega", "1")), chain: Number(arg("chain", "0")), boxes: 2 };
  let before: Course | null = null;
  for (let n = 0; n < holes; n++) {
    const from = performance.now();
    const c = buildHole(settings, n, `seed-${seed}-${n + 1}`, undefined, before);
    const took = performance.now() - from;
    before = c;
    const url = await tab.evaluate(([course, w]) => (window as unknown as { draw: (c: Course, w: number) => string }).draw(course, w), [
      c,
      width,
    ] as const);
    fs.writeFileSync(`${out}/${seed}-${n + 1}.png`, Buffer.from(url.split(",")[1], "base64"));
    fs.writeFileSync(`${out}/${seed}-${n + 1}.json`, JSON.stringify(c));
    const { biome: key, plan } = layoutOf({ seed, biome, slot: slotOf(settings, n) });
    console.log(
      `seed ${seed} hole ${n + 1}: ${c.name}, ${key} ${plan}, par ${c.par}, ${Math.round(took)} ms, ${JSON.stringify(c).length} bytes`,
    );
  }
}
await browser.close();
