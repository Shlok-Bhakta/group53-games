export const ROOMS_W = 4;
export const ROOMS_H = 4;
export const CELL = 11;
export const W = ROOMS_W * CELL;
export const H = ROOMS_H * CELL;
const MID = 5;

export type Rng = () => number;

export function rngOf(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const below = (rng: Rng, n: number) => Math.floor(rng() * n);
const between = (rng: Rng, lo: number, hi: number) => lo + below(rng, hi - lo + 1);

function shuffled<T>(rng: Rng, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = below(rng, i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export type Spot = { x: number; y: number };
export type RoomKind = "camp" | "stairs" | "treasure" | "lair" | "quiet";
export type Room = { id: number; x: number; y: number; rx: number; ry: number; kind: RoomKind; links: number[]; depth: number };

export const ENEMIES = {
  slime: { name: "Slime", dice: [4], hp: 3, gold: [2, 5], trait: "" },
  bat: { name: "Cave bat", dice: [6], hp: 2, gold: [3, 6], trait: "" },
  skeleton: { name: "Skeleton", dice: [8], hp: 5, gold: [6, 10], trait: "" },
  spider: { name: "Cave spider", dice: [6, 6], hp: 4, gold: [8, 14], trait: "" },
  goblin: { name: "Goblin", dice: [6, 4], hp: 4, gold: [10, 16], trait: "Steals gold when it hits you" },
  ghost: { name: "Ghost", dice: [10], hp: 4, gold: [10, 16], trait: "You can't outrun it" },
  wraith: { name: "Wraith", dice: [10, 6], hp: 6, gold: [14, 22], trait: "Heals when it hits you" },
  golem: { name: "Stone golem", dice: [10, 10], hp: 10, gold: [24, 34], trait: "Takes 1 less from every hit" },
  mimic: { name: "Mimic", dice: [8, 8], hp: 7, gold: [30, 40], trait: "It was a chest" },
  troll: { name: "Cave troll", dice: [8, 6], hp: 12, gold: [30, 45], trait: "Guards the stairs" },
  wyrm: { name: "Cave wyrm", dice: [12, 12, 10], hp: 40, gold: [150, 200], trait: "The deepest thing down here" },
} as const satisfies Record<string, { name: string; dice: readonly number[]; hp: number; gold: readonly [number, number]; trait: string }>;
export type EnemyKind = keyof typeof ENEMIES;
export const ENEMY_KINDS = Object.keys(ENEMIES) as EnemyKind[];

export const MODS = {
  rush: { name: "Gold rush", does: "Everything pays half again" },
  swarm: { name: "Swarming", does: "An extra monster in every lair" },
  blessed: { name: "Blessed", does: "Chests offer four" },
  frenzy: { name: "Frenzy", does: "Monsters roll +1, and pay double" },
} as const satisfies Record<string, { name: string; does: string }>;
export type Mod = keyof typeof MODS;
const MOD_KEYS = Object.keys(MODS) as Mod[];

export type Floor = {
  seed: number;
  depth: number;
  mod: Mod | null;
  tiles: Uint8Array;
  rooms: Room[];
  start: number;
  stairs: Spot;
  fire: Spot;
  merchant: Spot;
  guardian: EnemyKind;
  enemies: (Spot & { kind: EnemyKind; elite: boolean })[];
  chests: (Spot & { mimic: boolean })[];
  shafts: number[];
};

const POOLS: readonly (readonly EnemyKind[])[] = [
  ["slime", "bat", "slime", "skeleton"],
  ["bat", "skeleton", "spider", "goblin"],
  ["skeleton", "goblin", "spider", "ghost"],
  ["goblin", "spider", "ghost", "wraith"],
  ["ghost", "wraith", "goblin", "golem"],
];

export const poolFor = (depth: number) => POOLS[Math.min(POOLS.length, Math.max(1, depth)) - 1];

export function guardianFor(depth: number, final: boolean): EnemyKind {
  if (final) return "wyrm";
  return Math.floor((depth - 1) / 2) % 2 === 0 ? "troll" : "golem";
}

export const idx = (x: number, y: number) => y * W + x;
export const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H;
export const roomAt = (x: number, y: number) => Math.floor(y / CELL) * ROOMS_W + Math.floor(x / CELL);
export const isFloor = (f: Floor, x: number, y: number) => inside(x, y) && f.tiles[idx(x, y)] === 1;

const NEIGHBORS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

function carveRoom(tiles: Uint8Array, rng: Rng, room: Room) {
  for (let dy = -room.ry - 1; dy <= room.ry + 1; dy++)
    for (let dx = -room.rx - 1; dx <= room.rx + 1; dx++) {
      const reach = dx * dx * room.ry * room.ry + dy * dy * room.rx * room.rx;
      const limit = room.rx * room.rx * room.ry * room.ry;
      const rough = reach <= limit || (reach <= limit * 1.45 && rng() < 0.35);
      const x = room.x + dx;
      const y = room.y + dy;
      const cellX = x - Math.floor(room.x / CELL) * CELL;
      const cellY = y - Math.floor(room.y / CELL) * CELL;
      if (rough && cellX >= 1 && cellY >= 1 && cellX <= CELL - 2 && cellY <= CELL - 2) tiles[idx(x, y)] = 1;
    }
}

function carveLink(tiles: Uint8Array, a: Room, b: Room) {
  for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) tiles[idx(x, a.y)] = 1;
  for (let y = Math.min(a.y, b.y); y <= Math.max(a.y, b.y); y++) tiles[idx(a.x, y)] = 1;
}

function keepReachable(tiles: Uint8Array, from: Spot) {
  const reached = new Uint8Array(W * H);
  const queue = [idx(from.x, from.y)];
  reached[queue[0]] = 1;
  while (queue.length) {
    const at = queue.pop()!;
    const x = at % W;
    const y = Math.floor(at / W);
    for (const [dx, dy] of NEIGHBORS) {
      const n = idx(x + dx, y + dy);
      if (inside(x + dx, y + dy) && tiles[n] === 1 && !reached[n]) {
        reached[n] = 1;
        queue.push(n);
      }
    }
  }
  for (let i = 0; i < tiles.length; i++) if (!reached[i]) tiles[i] = 0;
}

function depths(rooms: Room[], from: number) {
  const depth = rooms.map(() => -1);
  depth[from] = 0;
  const queue = [from];
  while (queue.length) {
    const r = queue.shift()!;
    for (const n of rooms[r].links)
      if (depth[n] < 0) {
        depth[n] = depth[r] + 1;
        queue.push(n);
      }
  }
  return depth;
}

function offLine(room: Room, x: number, y: number) {
  return Math.abs(x - room.x) >= 2 && Math.abs(y - room.y) >= 2;
}

function roomSpots(f: { tiles: Uint8Array }, room: Room) {
  const out: Spot[] = [];
  for (let y = room.y - room.ry - 1; y <= room.y + room.ry + 1; y++)
    for (let x = room.x - room.rx - 1; x <= room.x + room.rx + 1; x++) {
      if (!inside(x, y) || !offLine(room, x, y) || f.tiles[idx(x, y)] !== 1) continue;
      const open = NEIGHBORS.filter(([dx, dy]) => inside(x + dx, y + dy) && f.tiles[idx(x + dx, y + dy)] === 1).length;
      if (open >= 2) out.push({ x, y });
    }
  return out;
}

export function buildFloor(seed: number, depth = 1, final = false): Floor {
  const rng = rngOf(seed);
  const tiles = new Uint8Array(W * H);
  const rooms: Room[] = [];
  for (let cy = 0; cy < ROOMS_H; cy++)
    for (let cx = 0; cx < ROOMS_W; cx++)
      rooms.push({
        id: cy * ROOMS_W + cx,
        x: cx * CELL + MID,
        y: cy * CELL + MID,
        rx: between(rng, 3, 4),
        ry: between(rng, 3, 4),
        kind: "lair",
        links: [],
        depth: 0,
      });

  const link = (a: number, b: number) => {
    if (rooms[a].links.includes(b)) return;
    rooms[a].links.push(b);
    rooms[b].links.push(a);
  };
  const near = (r: number) => {
    const cx = r % ROOMS_W;
    const cy = Math.floor(r / ROOMS_W);
    const out: number[] = [];
    if (cx > 0) out.push(r - 1);
    if (cx < ROOMS_W - 1) out.push(r + 1);
    if (cy > 0) out.push(r - ROOMS_W);
    if (cy < ROOMS_H - 1) out.push(r + ROOMS_W);
    return out;
  };
  const corners = [0, ROOMS_W - 1, ROOMS_W * (ROOMS_H - 1), ROOMS_W * ROOMS_H - 1];
  const start = corners[below(rng, corners.length)];
  const seen = new Set([start]);
  const stack = [start];
  while (stack.length) {
    const r = stack[stack.length - 1];
    const next = shuffled(rng, near(r)).find((n) => !seen.has(n));
    if (next === undefined) {
      stack.pop();
      continue;
    }
    link(r, next);
    seen.add(next);
    stack.push(next);
  }
  for (let extra = 0; extra < 3; extra++) {
    const r = below(rng, rooms.length);
    const n = near(r)[below(rng, near(r).length)];
    link(r, n);
  }

  for (const room of rooms) carveRoom(tiles, rng, room);
  for (const room of rooms) for (const n of room.links) if (n > room.id) carveLink(tiles, room, rooms[n]);
  keepReachable(tiles, rooms[start]);

  const steps = depths(rooms, start);
  rooms.forEach((r, i) => (r.depth = steps[i]));
  const deepest = Math.max(...steps);
  const far = rooms.filter((r) => r.depth === deepest);
  const stairsRoom = far[below(rng, far.length)];
  rooms[start].kind = "camp";
  stairsRoom.kind = "stairs";
  const rest = shuffled(
    rng,
    rooms.filter((r) => r.kind === "lair"),
  );
  rest.slice(0, 4).forEach((r) => (r.kind = "treasure"));
  rest.slice(4, 6).forEach((r) => (r.kind = "quiet"));

  const taken = new Set<number>();
  const take = (room: Room) => {
    const free = roomSpots({ tiles }, room).filter((s) => !taken.has(idx(s.x, s.y)));
    if (free.length === 0) return null;
    const s = free[below(rng, free.length)];
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) taken.add(idx(s.x + dx, s.y + dy));
    return s;
  };

  const camp = rooms[start];
  const fire = take(camp) ?? { x: camp.x + 2, y: camp.y + 2 };
  const merchant = take(camp) ?? { x: camp.x - 2, y: camp.y - 2 };
  const mod = depth >= 2 && rng() < 0.6 ? MOD_KEYS[below(rng, MOD_KEYS.length)] : null;
  const guardian = guardianFor(depth, final);
  const enemies: Floor["enemies"] = [];
  const chests: Floor["chests"] = [];
  const pool = poolFor(depth);
  const eliteChance = depth < 2 ? 0 : Math.min(0.4, 0.12 + 0.05 * (depth - 2));
  const kindFor = (r: Room) => {
    const t = r.depth / Math.max(1, deepest);
    const from = t < 0.5 ? 0 : pool.length - 3;
    return pool[from + below(rng, 3)];
  };
  const spawn = (r: Room) => {
    const s = take(r);
    if (s) enemies.push({ ...s, kind: kindFor(r), elite: rng() < eliteChance });
  };
  for (const room of rooms) {
    if (room.kind === "lair") {
      let count = between(rng, 1, 2) + (depth >= 3 && rng() < 0.5 ? 1 : 0) + (mod === "swarm" ? 1 : 0);
      for (; count > 0; count--) spawn(room);
    }
    if (room.kind === "treasure") {
      const s = take(room);
      if (s) chests.push({ ...s, mimic: depth >= 2 && rng() < 0.18 });
      if (rng() < 0.5) spawn(room);
    }
    if (room.kind === "stairs") {
      const s = take(room);
      if (s) enemies.push({ ...s, kind: guardian, elite: false });
    }
  }
  const shafts = rooms.filter((r) => r.kind === "camp" || r.kind === "quiet" || r.kind === "stairs" || rng() < 0.3).map((r) => r.id);

  return {
    seed,
    depth,
    mod,
    tiles,
    rooms,
    start,
    stairs: { x: stairsRoom.x, y: stairsRoom.y },
    fire,
    merchant,
    guardian,
    enemies,
    chests,
    shafts,
  };
}

export function campSpots(f: Floor) {
  const camp = f.rooms[f.start];
  const out: Spot[] = [];
  for (let r = 0; r <= 2 && out.length < 9; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        const x = camp.x + dx;
        const y = camp.y + dy;
        if (Math.max(Math.abs(dx), Math.abs(dy)) === r && isFloor(f, x, y) && !(x === f.fire.x && y === f.fire.y)) out.push({ x, y });
      }
  return out;
}

const DANGER_COST = 40;

export function adjacent(a: Spot, b: Spot) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1;
}

export type Walk = { path: Spot[]; engaged: number | null };

export function plan(f: Floor, from: Spot, to: Spot, blockers: readonly Spot[], foes: readonly Spot[]): Walk | null {
  if (!inside(to.x, to.y)) return null;
  const blocked = new Uint8Array(W * H);
  for (const b of blockers) blocked[idx(b.x, b.y)] = 1;
  for (const e of foes) blocked[idx(e.x, e.y)] = 1;
  const danger = new Int16Array(W * H).fill(-1);
  foes.forEach((e, i) => {
    for (const [dx, dy] of NEIGHBORS) if (inside(e.x + dx, e.y + dy)) danger[idx(e.x + dx, e.y + dy)] = i;
  });
  const walkable = (x: number, y: number) => isFloor(f, x, y) && !blocked[idx(x, y)];
  const goalBlocked = !walkable(to.x, to.y);
  const isGoal = (x: number, y: number) => (goalBlocked ? adjacent({ x, y }, to) : x === to.x && y === to.y);
  if (goalBlocked && !isFloor(f, to.x, to.y)) return null;
  if (isGoal(from.x, from.y)) return { path: [], engaged: engagedAt(from, foes, to) };

  const cost = new Float64Array(W * H).fill(Infinity);
  const prev = new Int32Array(W * H).fill(-1);
  const start = idx(from.x, from.y);
  cost[start] = 0;
  const heap: [number, number][] = [[0, start]];
  const push = (item: [number, number]) => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  let found = -1;
  while (heap.length) {
    const [c, at] = pop();
    if (c > cost[at]) continue;
    const x = at % W;
    const y = Math.floor(at / W);
    if (isGoal(x, y)) {
      found = at;
      break;
    }
    for (const [dx, dy] of NEIGHBORS) {
      const nx = x + dx;
      const ny = y + dy;
      if (!walkable(nx, ny)) continue;
      const n = idx(nx, ny);
      const step = c + 1 + (danger[n] >= 0 ? DANGER_COST : 0);
      if (step < cost[n]) {
        cost[n] = step;
        prev[n] = at;
        push([step, n]);
      }
    }
  }
  if (found < 0) return null;
  const path: Spot[] = [];
  for (let at = found; at !== start; at = prev[at]) path.push({ x: at % W, y: Math.floor(at / W) });
  path.reverse();
  for (let i = 0; i < path.length; i++) {
    const hit = danger[idx(path[i].x, path[i].y)];
    if (hit >= 0) {
      const there = path[i];
      return { path: path.slice(0, i + 1), engaged: engagedAt(there, foes, to) ?? hit };
    }
  }
  return { path, engaged: null };
}

const AIM_REACH = 2;

export function aimFor(f: Floor, from: Spot, tap: Spot, blockers: readonly Spot[], foes: readonly Spot[]): Spot | null {
  if (plan(f, from, tap, blockers, foes)) return tap;
  const near: Spot[] = [];
  for (let dy = -AIM_REACH; dy <= AIM_REACH; dy++)
    for (let dx = -AIM_REACH; dx <= AIM_REACH; dx++) if (dx || dy) near.push({ x: tap.x + dx, y: tap.y + dy });
  const gap = (s: Spot) => (s.x - tap.x) * (s.x - tap.x) + (s.y - tap.y) * (s.y - tap.y);
  near.sort((a, b) => gap(a) - gap(b));
  const open = (s: Spot) => isFloor(f, s.x, s.y) && !blockers.some((b) => b.x === s.x && b.y === s.y);
  return near.find((s) => open(s) && plan(f, from, s, blockers, foes)) ?? null;
}

function engagedAt(at: Spot, foes: readonly Spot[], target: Spot) {
  const aimed = foes.findIndex((e) => e.x === target.x && e.y === target.y && adjacent(e, at));
  if (aimed >= 0) return aimed;
  const any = foes.findIndex((e) => adjacent(e, at));
  return any >= 0 ? any : null;
}

export const START_DICE = [6, 6];
export const START_HP = 10;
export const DIE_STEPS = [4, 6, 8, 10, 12, 20];
export const MAX_DICE = 6;
export const BAG_SIZE = 3;

export const ITEMS = {
  die: { name: "Extra die", does: "Add a d6", tier: 1, bag: false, stacks: true },
  hone: { name: "Whetstone", does: "Your smallest die goes up a size", tier: 1, bag: false, stacks: true },
  luck: { name: "Rabbit's foot", does: "Reroll one 1 every roll", tier: 1, bag: false, stacks: true },
  heart: { name: "Heartroot", does: "+3 max HP, and heal 3", tier: 1, bag: false, stacks: true },
  greed: { name: "Golden tooth", does: "+25% gold from everything", tier: 1, bag: false, stacks: true },
  salve: { name: "Cave salve", does: "Heal to full", tier: 1, bag: false, stacks: true },
  potion: { name: "Red potion", does: "Drink any time to heal 6", tier: 1, bag: true, stacks: true },
  bomb: { name: "Bomb", does: "Throw in a fight for 4 damage", tier: 1, bag: true, stacks: true },
  smoke: { name: "Smoke bomb", does: "Leave any fight, no roll", tier: 1, bag: true, stacks: true },
  edge: { name: "Sharpened edge", does: "+1 to every roll", tier: 2, bag: false, stacks: true },
  fang: { name: "Vampire fang", does: "Heal 1 every time you hit", tier: 2, bag: false, stacks: true },
  spikes: { name: "Spiked mail", does: "Whatever hits you takes 1 back", tier: 2, bag: false, stacks: true },
  plate: { name: "Iron plate", does: "Hits of 2 or more do 1 less", tier: 2, bag: false, stacks: false },
  twins: { name: "Twin charm", does: "Roll a pair and hit for 2 more", tier: 2, bag: false, stacks: false },
  coin: { name: "Lucky coin", does: "Ties hit them for 1", tier: 2, bag: false, stacks: false },
  boots: { name: "Swift boots", does: "Running always works", tier: 2, bag: false, stacks: false },
  lantern: { name: "Lantern", does: "See the stairs on every floor", tier: 2, bag: false, stacks: false },
  map: { name: "Cave map", does: "Read it to see the whole floor", tier: 2, bag: true, stacks: true },
  axe: { name: "Executioner's axe", does: "Hit anything at half health for 2 more", tier: 3, bag: false, stacks: false },
  feather: { name: "Phoenix feather", does: "Once: get back up at half health", tier: 3, bag: false, stacks: false },
  glass: { name: "Glass dagger", does: "+3 to every roll, but -4 max HP", tier: 3, bag: false, stacks: false },
  rage: { name: "Berserker band", does: "+1 to rolls for every 3 HP you're missing", tier: 3, bag: false, stacks: false },
  giant: { name: "Giant's die", does: "Add a d12", tier: 3, bag: false, stacks: true },
  crown: { name: "Cursed crown", does: "Double gold, but monsters roll +2", tier: 3, bag: false, stacks: false },
} as const satisfies Record<string, { name: string; does: string; tier: 1 | 2 | 3; bag: boolean; stacks: boolean }>;
export type Item = keyof typeof ITEMS;
export const ITEM_KEYS = Object.keys(ITEMS) as Item[];
export const isItem = (s: string): s is Item => s in ITEMS;

export type Kit = { dice: number[]; hp: number; maxHp: number; luck: number; greed: number; edge: number; items: Item[]; bag: Item[] };

export const freshKit = (): Kit => ({
  dice: [...START_DICE],
  hp: START_HP,
  maxHp: START_HP,
  luck: 0,
  greed: 0,
  edge: 0,
  items: [],
  bag: [],
});

export const has = (kit: Pick<Kit, "items">, item: Item) => kit.items.includes(item);
const COUNTERS = ["luck", "greed", "edge"] as const;
const INSTANT: readonly Item[] = ["die", "hone", "heart", "salve", "giant"];

export function canTake(kit: Kit, item: Item) {
  const it = ITEMS[item];
  if (it.bag) return kit.bag.length < BAG_SIZE;
  if (item === "die" || item === "giant") return kit.dice.length < MAX_DICE;
  if (item === "hone") return kit.dice.some((d) => d < DIE_STEPS[DIE_STEPS.length - 1]);
  if (item === "salve") return kit.hp < kit.maxHp;
  if (item === "glass") return !has(kit, item) && kit.maxHp > 6;
  if (!it.stacks) return !has(kit, item);
  return true;
}

export function applyItem(kit: Kit, item: Item): Kit {
  const k: Kit = { ...kit, dice: [...kit.dice], items: [...kit.items], bag: [...kit.bag] };
  if (ITEMS[item].bag) {
    k.bag.push(item);
    return k;
  }
  if (item === "die") k.dice.push(6);
  if (item === "giant") k.dice.push(12);
  if (item === "hone") {
    const smallest = k.dice.indexOf(Math.min(...k.dice));
    k.dice[smallest] = DIE_STEPS[Math.min(DIE_STEPS.length - 1, DIE_STEPS.indexOf(k.dice[smallest]) + 1)];
  }
  k.dice.sort((a, b) => b - a);
  if (item === "heart") {
    k.maxHp += 3;
    k.hp = Math.min(k.maxHp, k.hp + 3);
  }
  if (item === "salve") k.hp = k.maxHp;
  if (item === "glass") {
    k.maxHp -= 4;
    k.hp = Math.min(k.hp, k.maxHp);
  }
  for (const c of COUNTERS) if (item === c) k[c] += 1;
  if (!INSTANT.includes(item) && !(COUNTERS as readonly string[]).includes(item)) k.items.push(item);
  return k;
}

export function weightOf(item: Item, depth: number) {
  const tier = ITEMS[item].tier;
  if (tier === 1) return 10;
  if (tier === 2) return 3 + depth;
  return depth >= 2 ? depth : 0.5;
}

function pickWeighted(rng: Rng, items: readonly Item[], depth: number) {
  const total = items.reduce((a, i) => a + weightOf(i, depth), 0);
  let r = rng() * total;
  for (const i of items) {
    r -= weightOf(i, depth);
    if (r < 0) return i;
  }
  return items[items.length - 1];
}

export function offerItems(rng: Rng, kit: Kit, depth = 1, count = 3): Item[] {
  const open = ITEM_KEYS.filter((i) => canTake(kit, i));
  const out: Item[] = [];
  while (out.length < count && out.length < open.length) {
    const i = pickWeighted(
      rng,
      open.filter((o) => !out.includes(o)),
      depth,
    );
    out.push(i);
  }
  return out;
}

export type Ware = { item: Item; price: number };

export function priceOf(item: Item, depth: number) {
  const base = item === "potion" ? 10 : [0, 14, 32, 60][ITEMS[item].tier];
  return Math.round(base * (1 + 0.15 * (depth - 1)));
}

export function stockOf(seed: number, depth: number): Ware[] {
  const rng = rngOf(seed ^ 0x5eed);
  const wares: Item[] = ["potion"];
  const rest = ITEM_KEYS.filter((i) => i !== "potion" && i !== "salve");
  while (wares.length < 4)
    wares.push(
      pickWeighted(
        rng,
        rest.filter((i) => !wares.includes(i)),
        depth + 1,
      ),
    );
  return wares.map((item) => ({ item, price: priceOf(item, depth) }));
}

export function cantBuy(kit: Kit, { item, price }: Ware, gold: number, bought: readonly string[]) {
  if (item !== "potion" && bought.includes(item)) return "You already bought that here. The merchant restocks next floor.";
  if (gold < price) return `That's ${price} gold. You have ${gold}.`;
  if (!canTake(kit, item)) return ITEMS[item].bag ? "Your bag is full." : "You can't use another one.";
  return null;
}

export function rollDice(rng: Rng, dice: readonly number[], luck = 0) {
  let rerolls = luck;
  return dice.map((sides) => {
    let face = 1 + below(rng, sides);
    while (face === 1 && rerolls > 0) {
      rerolls--;
      face = 1 + below(rng, sides);
    }
    return face;
  });
}

export const total = (faces: readonly number[], edge = 0) => faces.reduce((a, b) => a + b, 0) + edge;

export function overkill(diff: number) {
  return Math.max(0, Math.ceil(diff / 3));
}

const HP_GROWTH = 0.45;
export const fury = (depth: number) => depth - 1;

export type Foe = { kind: EnemyKind; dice: readonly number[]; hp: number; maxHp: number; fury: number };

export const grow = (depth: number) => Math.floor((depth - 1) / 2);

export function foeStats(kind: EnemyKind, depth: number, elite: boolean, party = 1, mod: Mod | null = null) {
  const base = ENEMIES[kind];
  const steps = kind === "wyrm" ? 0 : grow(depth);
  const dice: number[] = base.dice.map((d) => DIE_STEPS[Math.min(DIE_STEPS.length - 1, DIE_STEPS.indexOf(d) + steps)]);
  if (elite) dice.push(Math.max(...dice));
  if (depth > 5) for (let extra = Math.floor((depth - 2) / 3); extra > 0; extra--) dice.push(dice[dice.length - 1]);
  let hp = base.hp * (1 + HP_GROWTH * (depth - 1));
  if (kind === "troll" || kind === "golem") hp = base.hp * (1 + 0.3 * (depth - 1)) * (0.6 + 0.25 * party);
  if (kind === "wyrm") hp = base.hp * (1 + 0.2 * (depth - 1)) * (0.5 + 0.5 * party);
  if (elite) hp *= 1.5;
  return { dice, hp: Math.max(1, Math.round(hp)), fury: fury(depth) + (mod === "frenzy" ? 1 : 0) };
}

export function rollBonus(kit: Kit, allies = 0) {
  return kit.edge + allies + (has(kit, "glass") ? 3 : 0) + (has(kit, "rage") ? Math.floor((kit.maxHp - kit.hp) / 3) : 0);
}

const pairIn = (faces: readonly number[]) => faces.some((f, i) => faces.indexOf(f) !== i);

export type Clash = {
  mine: number[];
  theirs: number[];
  myTotal: number;
  theirTotal: number;
  toThem: number;
  toMe: number;
  heal: number;
  perks: Item[];
};

export function clash(rng: Rng, kit: Kit, foe: Foe, allies = 0): Clash {
  const mine = rollDice(rng, kit.dice, kit.luck);
  const theirs = rollDice(rng, foe.dice);
  const myTotal = total(mine, rollBonus(kit, allies));
  const theirTotal = total(theirs, foe.fury + (has(kit, "crown") ? 2 : 0));
  const diff = myTotal - theirTotal;
  const perks: Item[] = [];
  let toThem = diff > 0 ? overkill(diff) : 0;
  let toMe = diff < 0 ? overkill(-diff) : 0;
  if (diff > 0 && has(kit, "twins") && pairIn(mine)) {
    toThem += 2;
    perks.push("twins");
  }
  if (diff > 0 && has(kit, "axe") && foe.hp * 2 <= foe.maxHp) {
    toThem += 2;
    perks.push("axe");
  }
  if (diff === 0 && has(kit, "coin")) {
    toThem = 1;
    perks.push("coin");
  }
  if (toMe >= 2 && has(kit, "plate")) {
    toMe -= 1;
    perks.push("plate");
  }
  const spikes = kit.items.filter((i) => i === "spikes").length;
  if (toMe > 0 && spikes) {
    toThem += spikes;
    perks.push("spikes");
  }
  if (foe.kind === "golem" && toThem > 0) toThem -= 1;
  const fangs = kit.items.filter((i) => i === "fang").length;
  const heal = toThem > 0 ? fangs : 0;
  if (heal) perks.push("fang");
  return { mine, theirs, myTotal, theirTotal, toThem, toMe, heal, perks };
}

export type Duel = { mine: number[]; theirs: number[]; myTotal: number; theirTotal: number; toThem: number; toMe: number };

export function duel(rng: Rng, a: Kit, b: Kit): Duel {
  const mine = rollDice(rng, a.dice, a.luck);
  const theirs = rollDice(rng, b.dice, b.luck);
  const myTotal = total(mine, rollBonus(a));
  const theirTotal = total(theirs, rollBonus(b));
  const diff = myTotal - theirTotal;
  return { mine, theirs, myTotal, theirTotal, toThem: diff > 0 ? overkill(diff) : 0, toMe: diff < 0 ? overkill(-diff) : 0 };
}

export const MUG_STEAL = 8;
export const ESCAPE_ON = 3;
export const BOMB_DAMAGE = 4;
export const POTION_HEAL = 6;

export function goldScale(depth: number, mod: Mod | null) {
  return (1 + 0.25 * (depth - 1)) * (mod === "rush" ? 1.5 : 1) * (mod === "frenzy" ? 2 : 1);
}

export function withGreed(gold: number, kit: Pick<Kit, "greed" | "items">) {
  return Math.round(gold * (1 + kit.greed * 0.25) * (has(kit, "crown") ? 2 : 1));
}

export function lootOf(rng: Rng, kind: EnemyKind, elite: boolean, depth: number, mod: Mod | null) {
  const [lo, hi] = ENEMIES[kind].gold;
  return Math.round(between(rng, lo, hi) * goldScale(depth, mod) * (elite ? 2 : 1));
}

export function chestGold(faces: readonly number[], depth: number, mod: Mod | null) {
  return Math.round(total(faces) * 2 * goldScale(depth, mod));
}

export const MODES = {
  coop: { name: "Co-op", floors: 5, does: "Beat the cave wyrm on floor 5 together" },
  versus: { name: "Versus", floors: 4, does: "Most gold when the wyrm on floor 4 falls wins" },
  endless: { name: "Endless", floors: 0, does: "Go as deep as you can before everyone's down" },
} as const satisfies Record<string, { name: string; floors: number; does: string }>;
export type Mode = keyof typeof MODES;
export const MODE_KEYS = Object.keys(MODES) as Mode[];
export const isMode = (s: string): s is Mode => s in MODES;

export const ENDLESS_WYRM_EVERY = 5;

export function isFinal(mode: Mode, depth: number) {
  const floors = MODES[mode].floors;
  return floors > 0 ? depth >= floors : false;
}

export function hasWyrm(mode: Mode, depth: number) {
  return isFinal(mode, depth) || (mode === "endless" && depth % ENDLESS_WYRM_EVERY === 0);
}

export const randomSeed = (rng: Rng) => 1 + below(rng, 2_000_000_000);
