type Style = { name: string; place: 1 | 2 | 3 | 4; color: string };

export const STYLES: Record<string, Style> = {
  d: { name: "Front Runners", place: 4, color: "var(--color-uma-front)" },
  c: { name: "Pace Chasers", place: 3, color: "var(--color-uma-pace)" },
  s: { name: "Late Surgers", place: 2, color: "var(--color-uma-late)" },
  h: { name: "End Closers", place: 1, color: "var(--color-uma-end)" },
};

const HIGH_TO_LOW = "AKQJT98765432";

export const RUNNERS: Record<string, readonly string[]> = {
  d: [
    "Silence Suzuka",
    "Kitasan Black",
    "Daiwa Scarlet",
    "Twin Turbo",
    "Daitaku Helios",
    "Seiun Sky",
    "Maruzensky",
    "Mihono Bourbon",
    "Aston Machan",
    "Mayano Top Gun",
    "Sakura Bakushin O",
    "Mejiro Palmer",
    "Smart Falcon",
  ],
  c: [
    "Oguri Cap",
    "Tokai Teio",
    "Agnes Tachyon",
    "Rice Shower",
    "Mejiro McQueen",
    "TM Opera O",
    "Symboli Rudolf",
    "Meisho Doto",
    "Matikanetannhauser",
    "Narita Top Road",
    "Cheval Grand",
    "El Condor Pasa",
    "Super Creek",
  ],
  s: [
    "Manhattan Cafe",
    "Special Week",
    "King Halo",
    "Jungle Pocket",
    "Haru Urara",
    "Nice Nature",
    "Satono Diamond",
    "Vodka",
    "Agnes Digital",
    "Matikanefukukitaru",
    "Grass Wonder",
    "Sakura Laurel",
    "Gold City",
  ],
  h: [
    "Gold Ship",
    "Tamamo Cross",
    "Admire Vega",
    "Mr. C.B.",
    "Narita Taishin",
    "Hishi Amazon",
    "Duramente",
    "Air Shakur",
    "Inari One",
    "Tanino Gimlet",
    "Orfevre",
    "Sweep Tosho",
    "Mejiro Bright",
  ],
};

export const runnerOf = (card: string) => RUNNERS[card[1]][HIGH_TO_LOW.indexOf(card[0])];

const PORTRAITS = import.meta.glob<string>("./runners/*.webp", { eager: true, query: "?url", import: "default" });
const fileOf = (runner: string) => `./runners/${runner.toLowerCase().replaceAll(".", "").replaceAll(" ", "-")}.webp`;

export const portraitOf = (card: string) => PORTRAITS[fileOf(runnerOf(card))];

let asked = false;
export function preloadPortraits() {
  if (asked) return;
  asked = true;
  for (const src of Object.values(PORTRAITS)) new Image().src = src;
}
