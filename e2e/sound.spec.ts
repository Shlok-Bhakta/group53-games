import type { Page } from "@playwright/test";
import { createPlayer, expect, test } from "./fixtures";

const sounds = (page: Page) => page.evaluate(() => (window as unknown as { __sfx: string[] }).__sfx);

test.describe("sound", () => {
  test("sound settings: pick music and an effects pack, and they stick", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me, notifications: "granted" });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto("/you");
    const musicRow = page.getByRole("button", { name: /^Music/ });
    const sfxRow = page.getByRole("button", { name: /^Sound effects/ });
    await expect(musicRow).toContainText("53_1");
    await expect(sfxRow).toContainText("Wood");
    await expect(page.getByRole("switch", { name: "Play on silent" })).toBeChecked();
    type Audio = { musicGain: () => number };
    const gain = () => page.evaluate(() => (window as unknown as { __audio: Audio }).__audio.musicGain());
    await musicRow.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __music?: string }).__music)).toBe("53_1");
    await expect(page.getByRole("dialog").getByRole("radiogroup", { name: "Made by a human" }).getByRole("radio")).toHaveText([
      /53_1.*By Alex/,
      /Off/,
    ]);
    await page.getByRole("dialog").getByRole("radio", { name: /Off/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __music?: string }).__music)).toBe("off");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("slider", { name: "Music volume" })).toHaveCount(0);
    await musicRow.click();
    await page.getByRole("dialog").getByRole("radio", { name: /53_1/ }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __music?: string }).__music)).toBe("53_1");
    await page.keyboard.press("Escape");
    const volume = page.getByRole("slider", { name: "Music volume" });
    await expect(volume).toHaveAttribute("aria-valuenow", "0.6");
    await expect.poll(gain).toBeGreaterThan(0.1);
    const before = await gain();
    await volume.focus();
    for (let i = 0; i < 30; i++) await page.keyboard.press("ArrowLeft");
    await expect(volume).toHaveAttribute("aria-valuenow", "0.3");
    await expect.poll(gain).toBeLessThan(before * 0.3);
    await sfxRow.click();
    await page.getByRole("dialog").getByRole("radio", { name: /Thock/ }).click();
    expect(await sounds(page)).toContain("preview");
    await page.keyboard.press("Escape");
    await page.reload();
    await expect(page.getByRole("button", { name: /^Music/ })).toContainText("53_1");
    await expect(page.getByRole("slider", { name: "Music volume" })).toHaveAttribute("aria-valuenow", "0.3");
    await expect(page.getByRole("button", { name: /^Sound effects/ })).toContainText("Thock");
    await page.getByRole("switch", { name: "Play on silent" }).click();
    expect(JSON.parse((await page.evaluate(() => localStorage.getItem("sound")))!)).toMatchObject({
      music: "53_1",
      volume: 0.3,
      sfx: "keys",
      onSilent: false,
    });
    expect(errors).toEqual([]);
  });

  test("phones that saved a generated track get 53_1, and music that was off stays off", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me, notifications: "granted" });
    await page.goto("/you");
    await page.evaluate(() =>
      localStorage.setItem("sound", JSON.stringify({ sfx: "keys", music: "nightcap", lastMusic: "nightcap", onSilent: true })),
    );
    await page.reload();
    await expect(page.getByRole("button", { name: /^Music/ })).toContainText("53_1");
    await expect(page.getByRole("button", { name: /^Sound effects/ })).toContainText("Thock");
    await expect(page.getByRole("slider", { name: "Music volume" })).toHaveAttribute("aria-valuenow", "0.6");
    await page.evaluate(() => localStorage.setItem("sound", JSON.stringify({ sfx: "wood", music: "off", onSilent: true })));
    await page.reload();
    await expect(page.getByRole("button", { name: /^Music/ })).toContainText("Off");
  });

  test("53_1 decodes to its exact length, loops sample for sample, and sits under the game at any volume", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me });
    await page.goto("/you");
    type Lab = {
      loop: (id: string) => Promise<{ length: number; loopStart: number; loopEnd: number; seconds: number; seam: number; nearby: number }>;
      music: (t: string, s: number, v?: number) => Promise<{ peak: number; rms: number }>;
    };
    const { loop, song, loud, quiet } = await page.evaluate(async () => {
      const lab = (window as unknown as { __soundLab: Lab }).__soundLab;
      return {
        loop: await lab.loop("53_1"),
        song: await lab.music("53_1", 20),
        loud: await lab.music("53_1", 20, 1),
        quiet: await lab.music("53_1", 20, 0.3),
      };
    });
    expect(loop.loopStart).toBe(2048 / 44100);
    expect(loop.length).toBeGreaterThan(Math.round(loop.loopEnd * 44100) + 1024);
    expect(loop.seam).toBeLessThan(0.01);
    expect(loop.seam).toBeLessThan(loop.nearby);
    expect(song.peak).toBeGreaterThan(0.01);
    expect(song.rms).toBeLessThan(0.02);
    expect(quiet.rms).toBeLessThan(song.rms * 0.4);
    expect(loud.rms).toBeGreaterThan(song.rms * 2);
    expect(loud.peak).toBeLessThan(0.99);
  });

  test("sound survives leaving the app and coming straight back", async ({ phones }) => {
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me, notifications: "granted" });
    await page.goto("/you");
    await page.getByRole("heading", { name: "You" }).click();
    type Audio = { state: () => string; rebuilds: () => number; break: () => void };
    const audio = () => page.evaluate(() => (window as unknown as { __audio: Audio }).__audio.state());
    const music = () => page.evaluate(() => (window as unknown as { __music?: string }).__music);
    await expect.poll(audio).toBe("running");
    await expect.poll(music).toBe("53_1");
    const visible = (shown: boolean) =>
      page.evaluate((shown) => {
        Object.defineProperty(document, "hidden", { configurable: true, get: () => !shown });
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (shown ? "visible" : "hidden") });
        document.dispatchEvent(new Event("visibilitychange"));
      }, shown);
    await visible(false);
    await visible(true);
    await expect.poll(audio).toBe("running");
    await visible(false);
    await expect.poll(audio).toBe("suspended");
    await visible(true);
    await expect.poll(audio).toBe("running");
    expect(await music()).toBe("53_1");
    await page.evaluate(() => (window as unknown as { __audio: Audio }).__audio.break());
    await page.getByRole("heading", { name: "You" }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __audio: Audio }).__audio.rebuilds())).toBe(1);
    await expect.poll(audio).toBe("running");
    await expect.poll(music).toBe("53_1");
  });

  test("every effects pack and music track makes sound, and none of it clips", async ({ phones }) => {
    test.setTimeout(240_000);
    const me = await createPlayer("Shlok");
    const page = await phones.open({ player: me });
    await page.goto("/you");
    const report = await page.evaluate(async () => {
      type Lab = {
        packs: string[];
        tracks: string[];
        sfx: (p: string, n: string) => Promise<{ peak: number; rms: number }>;
        music: (t: string, s: number) => Promise<{ peak: number; rms: number }>;
      };
      const lab = (window as unknown as { __soundLab: Lab }).__soundLab;
      const names = [
        "pick",
        "place",
        "recall",
        "shuffle",
        "play",
        "bingo",
        "invalid",
        "turn",
        "ghost",
        "land",
        "tick",
        "win",
        "lose",
        "preview",
        "deal",
        "flip",
        "chips",
        "knock",
        "sweep",
        "slam",
        "payout",
      ];
      const out: Record<string, { peak: number; rms: number }> = {};
      for (const p of lab.packs) (await Promise.all(names.map((n) => lab.sfx(p, n)))).forEach((r, i) => (out[`sfx ${p} ${names[i]}`] = r));
      (await Promise.all(lab.tracks.map((t) => lab.music(t, 10)))).forEach((r, i) => (out[`music ${lab.tracks[i]}`] = r));
      return out;
    });
    expect(Object.keys(report).length).toBeGreaterThan(100);
    const silent = Object.entries(report)
      .filter(([k, r]) => r.peak < (k.includes("ghost") ? 0.002 : 0.01))
      .map(([k]) => k);
    const clipping = Object.entries(report)
      .filter(([, r]) => r.peak >= 0.99)
      .map(([k]) => k);
    expect(silent).toEqual([]);
    expect(clipping).toEqual([]);
    for (const [k, r] of Object.entries(report)) if (k.startsWith("music")) expect(r.rms, k).toBeLessThan(0.2);
  });

  test("poker's sounds sit at the level of every other sound in their pack", async ({ phones }) => {
    test.setTimeout(180_000);
    const page = await phones.open({ player: await createPlayer("Shlok"), notifications: "granted" });
    await page.goto("/you");
    const levels = await page.evaluate(async () => {
      type Lab = { packs: string[]; sfx: (p: string, n: string) => Promise<{ peak: number; rms: number }> };
      const lab = (window as unknown as { __soundLab: Lab }).__soundLab;
      const level = async (pack: string, name: string) => {
        const runs = await Promise.all([0, 1, 2, 3].map(() => lab.sfx(pack, name)));
        return { peak: runs.reduce((a, r) => a + r.peak, 0) / runs.length, rms: runs.reduce((a, r) => a + r.rms, 0) / runs.length };
      };
      const out: { pack: string; name: string; peak: number; rms: number; loudest: number; loudestRms: number }[] = [];
      const poker = ["deal", "flip", "chips", "knock", "sweep", "slam", "payout"];
      for (const pack of lab.packs) {
        const [rest, ours] = await Promise.all([
          Promise.all(["pick", "place", "recall", "shuffle", "play", "land", "turn", "win"].map((n) => level(pack, n))),
          Promise.all(poker.map((n) => level(pack, n))),
        ]);
        const loudest = Math.max(...rest.map((r) => r.peak));
        const loudestRms = Math.max(...rest.map((r) => r.rms));
        poker.forEach((name, i) => out.push({ pack, name, ...ours[i], loudest, loudestRms }));
      }
      return out;
    });
    const tooLoud = levels
      .filter((l) => l.peak > l.loudest * 1.1 || l.rms > l.loudestRms)
      .map(
        (l) =>
          `${l.pack} ${l.name}: peak ${l.peak.toFixed(3)} of ${l.loudest.toFixed(3)}, rms ${l.rms.toFixed(3)} of ${l.loudestRms.toFixed(3)}`,
      );
    expect(tooLoud).toEqual([]);
  });
});
