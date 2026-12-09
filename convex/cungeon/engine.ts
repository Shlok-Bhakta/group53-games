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
  slime: { name: "Slime", dice: [4], hp: 3, gold: [2, 5] },
  bat: { name: "Cave bat", dice: [6], hp: 2, gold: [3, 6] },
  skeleton: { name: "Skeleton", dice: [8], hp: 5, gold: [6, 10] },
  spider: { name: "Cave spider", dice: [6, 6], hp: 4, gold: [8, 14] },
  troll: { name: "Cave troll", dice: [8, 8], hp: 12, gold: [30, 45] },
} as const satisfies Record<string, { name: string; dice: readonly number[]; hp: number; gold: readonly [number, number] }>;
export type EnemyKind = keyof typeof ENEMIES;
export const ENEMY_KINDS = Object.keys(ENEMIES) as EnemyKind[];

export type Floor = {
  seed: number;
  tiles: Uint8Array;
  rooms: Room[];
  start: number;
  stairs: Spot;
  fire: Spot;
  enemies: (Spot & { kind: EnemyKind })[];
  chests: Spot[];
  shafts: number[];
};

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

export function buildFloor(seed: number): Floor {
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

  const depth = depths(rooms, start);
  rooms.forEach((r, i) => (r.depth = depth[i]));
  const deepest = Math.max(...depth);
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
  const enemies: Floor["enemies"] = [];
  const chests: Spot[] = [];
  const tier = (r: Room): EnemyKind[] => {
    const t = r.depth / Math.max(1, deepest);
    if (t < 0.34) return ["slime", "bat"];
    if (t < 0.67) return ["bat", "skeleton", "slime"];
    return ["skeleton", "spider", "bat"];
  };
  for (const room of rooms) {
    if (room.kind === "lair") {
      const kinds = tier(room);
      for (let i = between(rng, 1, 2); i > 0; i--) {
        const s = take(room);
        if (s) enemies.push({ ...s, kind: kinds[below(rng, kinds.length)] });
      }
    }
    if (room.kind === "treasure") {
      const s = take(room);
      if (s) chests.push(s);
      if (rng() < 0.5) {
        const g = take(room);
        const kinds = tier(room);
        if (g) enemies.push({ ...g, kind: kinds[below(rng, kinds.length)] });
      }
    }
    if (room.kind === "stairs") {
      const s = take(room);
      if (s) enemies.push({ ...s, kind: "troll" });
    }
  }
  const shafts = rooms.filter((r) => r.kind === "camp" || r.kind === "quiet" || r.kind === "stairs" || rng() < 0.3).map((r) => r.id);

  return { seed, tiles, rooms, start, stairs: { x: stairsRoom.x, y: stairsRoom.y }, fire, enemies, chests, shafts };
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
  return near.find((s) => isFloor(f, s.x, s.y) && plan(f, from, s, blockers, foes)) ?? null;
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

export const BOONS = {
  die: { name: "Extra die", does: "Add a d6" },
  hone: { name: "Whetstone", does: "Your smallest die goes up a size" },
  luck: { name: "Rabbit's foot", does: "Reroll your 1s, once each" },
  heart: { name: "Heartroot", does: "+3 max HP, and heal 3" },
  greed: { name: "Golden tooth", does: "+25% gold from everything" },
  edge: { name: "Sharpened edge", does: "+1 to every roll" },
  salve: { name: "Cave salve", does: "Heal to full" },
} as const satisfies Record<string, { name: string; does: string }>;
export type Boon = keyof typeof BOONS;
export const BOON_KEYS = Object.keys(BOONS) as Boon[];

export type Kit = { dice: number[]; hp: number; maxHp: number; luck: number; greed: number; edge: number };

export const freshKit = (): Kit => ({ dice: [...START_DICE], hp: START_HP, maxHp: START_HP, luck: 0, greed: 0, edge: 0 });

export function canTake(kit: Kit, boon: Boon) {
  if (boon === "die") return kit.dice.length < MAX_DICE;
  if (boon === "hone") return kit.dice.some((d) => d < DIE_STEPS[DIE_STEPS.length - 1]);
  if (boon === "salve") return kit.hp < kit.maxHp;
  return true;
}

export function applyBoon(kit: Kit, boon: Boon): Kit {
  const k = { ...kit, dice: [...kit.dice] };
  if (boon === "die") k.dice.push(6);
  if (boon === "hone") {
    const smallest = k.dice.indexOf(Math.min(...k.dice));
    k.dice[smallest] = DIE_STEPS[Math.min(DIE_STEPS.length - 1, DIE_STEPS.indexOf(k.dice[smallest]) + 1)];
    k.dice.sort((a, b) => b - a);
  }
  if (boon === "luck") k.luck += 1;
  if (boon === "heart") {
    k.maxHp += 3;
    k.hp = Math.min(k.maxHp, k.hp + 3);
  }
  if (boon === "greed") k.greed += 1;
  if (boon === "edge") k.edge += 1;
  if (boon === "salve") k.hp = k.maxHp;
  return k;
}

export function offerBoons(rng: Rng, kit: Kit, count = 3): Boon[] {
  return shuffled(
    rng,
    BOON_KEYS.filter((b) => canTake(kit, b)),
  ).slice(0, count);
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
  let left = diff;
  let damage = 0;
  while (left >= damage + 1) {
    damage += 1;
    left -= damage;
  }
  return damage;
}

export type Clash = { mine: number[]; theirs: number[]; myTotal: number; theirTotal: number; toThem: number; toMe: number };

export function clash(rng: Rng, kit: Kit, foe: readonly number[]): Clash {
  const mine = rollDice(rng, kit.dice, kit.luck);
  const theirs = rollDice(rng, foe);
  const myTotal = total(mine, kit.edge);
  const theirTotal = total(theirs);
  const diff = myTotal - theirTotal;
  return { mine, theirs, myTotal, theirTotal, toThem: diff > 0 ? overkill(diff) : 0, toMe: diff < 0 ? overkill(-diff) : 0 };
}

export const ESCAPE_ON = 3;

export function withGreed(gold: number, greed: number) {
  return Math.round(gold * (1 + greed * 0.25));
}

export function lootOf(rng: Rng, kind: EnemyKind, greed: number) {
  const [lo, hi] = ENEMIES[kind].gold;
  return withGreed(between(rng, lo, hi), greed);
}

export function chestGold(faces: readonly number[], greed: number) {
  return withGreed(total(faces) * 2, greed);
}

export const randomSeed = (rng: Rng) => 1 + below(rng, 2_000_000_000);
