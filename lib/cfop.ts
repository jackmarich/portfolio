// A sticker-level 3x3 model and a CFOP solver (cross, F2L, 2-look OLL, 2-look PLL).
//
// Coordinates: x = R, y = U, z = F. A sticker is a cubie position plus the outward
// normal it faces. The state stores, for every sticker, the slot it currently sits in,
// so following a piece is just following one of its stickers.

export type Face = 'U' | 'D' | 'R' | 'L' | 'F' | 'B';
export type Vec = [number, number, number];

export const FACES: Face[] = ['U', 'D', 'R', 'L', 'F', 'B'];
export const FACE_DIR: Record<Face, Vec> = {
  U: [0, 1, 0],
  D: [0, -1, 0],
  R: [1, 0, 0],
  L: [-1, 0, 0],
  F: [0, 0, 1],
  B: [0, 0, -1],
};

// ---------- Stickers ----------
export const STICKERS: { pos: Vec; normal: Vec }[] = [];
const key = (p: Vec, n: Vec) => p.join(',') + '|' + n.join(',');
const INDEX = new Map<string, number>();
for (let x = -1; x <= 1; x++)
  for (let y = -1; y <= 1; y++)
    for (let z = -1; z <= 1; z++)
      for (const f of FACES) {
        const n = FACE_DIR[f];
        if (x * n[0] + y * n[1] + z * n[2] === 1) {
          INDEX.set(key([x, y, z], n), STICKERS.length);
          STICKERS.push({ pos: [x, y, z], normal: n });
        }
      }
export const stickerIndex = (p: Vec, n: Vec) => {
  const i = INDEX.get(key(p, n));
  if (i === undefined) throw new Error(`no sticker at ${key(p, n)}`);
  return i;
};
const faceOfNormal = (n: Vec): Face => FACES.find((f) => FACE_DIR[f].every((v, i) => v === n[i]))!;
export const stickerFace = (s: number) => faceOfNormal(STICKERS[s].normal);

// Quarter turn of one face, clockwise as seen from that face.
const rotate = (v: Vec, axis: number, sign: number): Vec => {
  // right-hand rotation by sign * 90deg about the given axis
  const [x, y, z] = v;
  if (axis === 0) return sign > 0 ? [x, -z, y] : [x, z, -y];
  if (axis === 1) return sign > 0 ? [z, y, -x] : [-z, y, x];
  return sign > 0 ? [-y, x, z] : [y, -x, z];
};

type Perm = Int8Array<ArrayBufferLike>; // perm[loc] = where a sticker at loc ends up

const facePerm = (f: Face): Perm => {
  const d = FACE_DIR[f];
  const axis = d.findIndex((v) => v !== 0);
  const sign = -d[axis]; // clockwise from outside is a negative turn about the outward axis
  const perm = new Int8Array(54);
  STICKERS.forEach((s, i) => {
    if (s.pos[axis] === d[axis]) perm[i] = stickerIndex(rotate(s.pos, axis, sign), rotate(s.normal, axis, sign));
    else perm[i] = i;
  });
  return perm;
};

const compose = (a: Perm, b: Perm): Perm => {
  // a then b
  const out = new Int8Array(54);
  for (let i = 0; i < 54; i++) out[i] = b[a[i]];
  return out;
};
const IDENTITY: Perm = Int8Array.from({ length: 54 }, (_, i) => i);

// ---------- Moves and algorithms ----------
export interface Turn {
  face: Face;
  amount: 1 | 2 | 3; // quarter turns clockwise
}

const QUARTER: Record<Face, Perm> = Object.fromEntries(FACES.map((f) => [f, facePerm(f)])) as Record<Face, Perm>;
const turnPerm = (t: Turn) => {
  let p = IDENTITY;
  for (let i = 0; i < t.amount; i++) p = compose(p, QUARTER[t.face]);
  return p;
};
const TURN_PERMS = new Map<string, Perm>();
for (const f of FACES) for (const a of [1, 2, 3] as const) TURN_PERMS.set(f + a, turnPerm({ face: f, amount: a }));
const permOf = (t: Turn) => TURN_PERMS.get(t.face + t.amount)!;

export const parse = (alg: string): Turn[] =>
  alg
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => ({
      face: tok[0] as Face,
      amount: (tok.endsWith("'") ? 3 : tok.endsWith('2') ? 2 : 1) as 1 | 2 | 3,
    }));

export const format = (turns: Turn[]) =>
  turns.map((t) => t.face + (t.amount === 3 ? "'" : t.amount === 2 ? '2' : '')).join(' ');

const algPerm = (turns: Turn[]): Perm => turns.reduce<Perm>((p, t) => compose(p, permOf(t)), IDENTITY);

// Merge neighbouring turns of the same face (R R -> R2, R R' -> nothing).
export const simplify = (turns: Turn[]): Turn[] => {
  const out: Turn[] = [];
  for (const t of turns) {
    const last = out[out.length - 1];
    if (last && last.face === t.face) {
      const amount = (last.amount + t.amount) % 4;
      out.pop();
      if (amount) out.push({ face: t.face, amount: amount as 1 | 2 | 3 });
    } else out.push({ ...t });
  }
  return out;
};

// Relabel an algorithm through a whole-cube rotation about U (F -> R -> B -> L).
const Y_MAP: Record<Face, Face> = { U: 'U', D: 'D', F: 'R', R: 'B', B: 'L', L: 'F' };
const yRelabel = (turns: Turn[], times: number) =>
  turns.map((t) => {
    let f = t.face;
    for (let i = 0; i < times; i++) f = Y_MAP[f];
    return { ...t, face: f };
  });

// ---------- State ----------
// where[s] = current slot of the sticker whose home is s. twist[f] = quarter turns of that center.
export interface CubeState {
  where: Perm;
  twist: Record<Face, number>;
}

export const solvedState = (): CubeState => ({
  where: IDENTITY.slice(),
  twist: { U: 0, D: 0, R: 0, L: 0, F: 0, B: 0 },
});

export const apply = (state: CubeState, turns: Turn[]) => {
  for (const t of turns) {
    const p = permOf(t);
    for (let s = 0; s < 54; s++) state.where[s] = p[state.where[s]];
    state.twist[t.face] = (state.twist[t.face] + t.amount) % 4;
  }
  return state;
};

export const isSolved = (s: CubeState) =>
  s.where.every((w, i) => w === i) && FACES.every((f) => s.twist[f] === 0);

// ---------- Pieces ----------
const at = (p: Vec, f: Face) => stickerIndex(p, FACE_DIR[f]);
// Reference stickers: the U/D-colored sticker of a piece, or for middle edges its F/B sticker.
const D_EDGES = [at([0, -1, 1], 'D'), at([1, -1, 0], 'D'), at([0, -1, -1], 'D'), at([-1, -1, 0], 'D')];

interface Slot {
  name: string;
  corner: number; // D sticker of the slot's corner
  edge: number; // F/B sticker of the slot's edge
  triggers: Turn[][];
}
const FR_TRIGGERS = ["R U R'", "R U' R'", "R U2 R'", "F' U F", "F' U' F", "F' U2 F"].map(parse);
const SLOTS: Slot[] = [
  { name: 'FR', corner: at([1, -1, 1], 'D'), edge: at([1, 0, 1], 'F'), triggers: FR_TRIGGERS },
  { name: 'BR', corner: at([1, -1, -1], 'D'), edge: at([1, 0, -1], 'B'), triggers: FR_TRIGGERS.map((a) => yRelabel(a, 1)) },
  { name: 'BL', corner: at([-1, -1, -1], 'D'), edge: at([-1, 0, -1], 'B'), triggers: FR_TRIGGERS.map((a) => yRelabel(a, 2)) },
  { name: 'FL', corner: at([-1, -1, 1], 'D'), edge: at([-1, 0, 1], 'F'), triggers: FR_TRIGGERS.map((a) => yRelabel(a, 3)) },
];

const LL_PIECES = [
  at([0, 1, 1], 'U'), at([1, 1, 0], 'U'), at([0, 1, -1], 'U'), at([-1, 1, 0], 'U'),
  at([1, 1, 1], 'U'), at([1, 1, -1], 'U'), at([-1, 1, -1], 'U'), at([-1, 1, 1], 'U'),
];
const U_FACE_SLOTS = new Set(STICKERS.map((_, i) => i).filter((i) => stickerFace(i) === 'U'));

const AUF = ['U', "U'", 'U2'].map(parse);
const OLL_ALGS = [
  "R U R' U R U2 R'", // Sune
  "R U2 R' U' R U' R'", // Antisune
  "F R U R' U' F'", // edge orientation
  "F U R U' R' F'",
].map(parse);
const PLL_ALGS = [
  "R U R' U' R' F R2 U' R' U' R U R' F'", // T
  "F R U' R' U' R U R' F' R U R' U' R' F R F'", // Y
  "R U' R U R U R U' R' U' R2", // Ua
  "R2 U R U R' U' R' U' R' U R'", // Ub
].map(parse);

// Center fixes for the printed face art. Each leaves every piece in place and only
// turns centers (found by searching powers of short sequences; verified in tests).
const CENTER_HALF = parse("R U R' U2 R' U2 R U2 R U R' U2 R' U2 R U2"); // U center 180
const CENTER_PAIR_1 = parse("R2 U' R2 U2 R' U2 ".repeat(3)); // U and R centers +1 each
const CENTER_PAIR_3 = parse("R2 U R2 U2 R U2 ".repeat(3)); // U and R centers -1 each

// ---------- Search helpers ----------
// Breadth-first search over a few tracked stickers, using whole algorithms as steps.
// Algorithms only move stickers, so tracking just the reference stickers is exact.
const searchMacros = (
  start: number[],
  macros: Turn[][],
  goal: (locs: number[]) => boolean,
  maxStates = 400000
): Turn[] | null => {
  const perms = macros.map(algPerm);
  const enc = (l: number[]) => l.join(',');
  const seen = new Map<string, { prev: string | null; macro: number }>();
  let frontier = [start];
  seen.set(enc(start), { prev: null, macro: -1 });
  if (goal(start)) return [];
  while (frontier.length && seen.size < maxStates) {
    const next: number[][] = [];
    for (const locs of frontier) {
      const k = enc(locs);
      for (let m = 0; m < perms.length; m++) {
        const p = perms[m];
        const n = locs.map((l) => p[l]);
        const nk = enc(n);
        if (seen.has(nk)) continue;
        seen.set(nk, { prev: k, macro: m });
        if (goal(n)) {
          const path: Turn[][] = [];
          let cur: string | null = nk;
          while (cur) {
            const e: { prev: string | null; macro: number } = seen.get(cur)!;
            if (e.macro >= 0) path.unshift(macros[e.macro]);
            cur = e.prev;
          }
          return path.flat();
        }
        next.push(n);
      }
    }
    frontier = next;
  }
  return null;
};

const ALL_TURNS: Turn[][] = FACES.flatMap((f) => ([1, 2, 3] as const).map((a) => [{ face: f, amount: a }]));

// ---------- Stages ----------
export interface Stage {
  name: 'Cross' | 'F2L' | 'OLL' | 'PLL' | 'Centers';
  turns: Turn[];
}

// Cross: distance table over the four D-edge stickers (24 edge-sticker slots each), built once.
const EDGE_SLOTS = STICKERS.map((_, i) => i).filter((i) => STICKERS[i].pos.filter((v) => v !== 0).length === 2);
const EDGE_ID = new Int8Array(54).fill(-1);
EDGE_SLOTS.forEach((loc, i) => (EDGE_ID[loc] = i));
let crossTable: Int8Array | null = null;
const crossCode = (l: number[]) => ((EDGE_ID[l[0]] * 24 + EDGE_ID[l[1]]) * 24 + EDGE_ID[l[2]]) * 24 + EDGE_ID[l[3]];
const crossDecode = (c: number) => [EDGE_SLOTS[Math.floor(c / 13824)], EDGE_SLOTS[Math.floor(c / 576) % 24], EDGE_SLOTS[Math.floor(c / 24) % 24], EDGE_SLOTS[c % 24]];

const buildCrossTable = () => {
  const table = new Int8Array(24 ** 4).fill(-1);
  const perms = ALL_TURNS.map(algPerm);
  let frontier = [crossCode(D_EDGES)];
  table[frontier[0]] = 0;
  for (let depth = 0; frontier.length; depth++) {
    const next: number[] = [];
    for (const c of frontier) {
      const l = crossDecode(c);
      for (const p of perms) {
        const n = crossCode(l.map((v) => p[v]));
        if (table[n] < 0) {
          table[n] = depth + 1;
          next.push(n);
        }
      }
    }
    frontier = next;
  }
  return table;
};

const solveCross = (s: CubeState) => {
  crossTable ??= buildCrossTable();
  const perms = ALL_TURNS.map(algPerm);
  let l = D_EDGES.map((e) => s.where[e]);
  const out: Turn[] = [];
  while (crossTable[crossCode(l)] > 0) {
    const d = crossTable[crossCode(l)];
    const m = perms.findIndex((p) => crossTable![crossCode(l.map((v) => p[v]))] === d - 1);
    l = l.map((v) => perms[m][v]);
    out.push(ALL_TURNS[m][0]);
  }
  return out;
};

const slotSolved = (s: CubeState, slot: Slot) => s.where[slot.corner] === slot.corner && s.where[slot.edge] === slot.edge;

const solveF2L = (s: CubeState) => {
  const all: Turn[] = [];
  for (;;) {
    const open = SLOTS.filter((slot) => !slotSolved(s, slot));
    if (!open.length) return all;
    // Do whichever open pair is quickest to insert next.
    let best: Turn[] | null = null;
    for (const slot of open) {
      const macros = [...AUF, ...open.flatMap((o) => o.triggers)];
      const start = [s.where[slot.corner], s.where[slot.edge]];
      const path = searchMacros(start, macros, (l) => l[0] === slot.corner && l[1] === slot.edge);
      if (path && (!best || simplify(path).length < simplify(best).length)) best = path;
    }
    if (!best) throw new Error('F2L search failed');
    apply(s, best);
    all.push(...best);
  }
};

const solveOLL = (s: CubeState) =>
  searchMacros(
    LL_PIECES.map((p) => s.where[p]),
    [...AUF, ...OLL_ALGS],
    (l) => l.every((v) => U_FACE_SLOTS.has(v))
  );

const solvePLL = (s: CubeState) =>
  searchMacros(
    LL_PIECES.map((p) => s.where[p]),
    [...AUF, ...PLL_ALGS],
    (l) => l.every((v, i) => v === LL_PIECES[i])
  );

// Relabel an algorithm through the whole-cube rotation that takes U to `up` and R to `right`.
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const orient = (alg: Turn[], up: Face, right: Face) => {
  const X = FACE_DIR[right];
  const Y = FACE_DIR[up];
  const Z = cross(X, Y);
  return alg.map((t) => {
    const d = FACE_DIR[t.face];
    const v: Vec = [0, 1, 2].map((i) => d[0] * X[i] + d[1] * Y[i] + d[2] * Z[i]) as Vec;
    return { ...t, face: faceOfNormal(v) };
  });
};
const adjacent = (a: Face) => FACES.find((f) => dot(FACE_DIR[f], FACE_DIR[a]) === 0)!;

// Turn twisted centers back upright with the fewest moves. The twists of six centers make
// only 4^6 states, so a shortest-path search over every orientation of the three fixes is cheap.
let centerTable: { prev: Int16Array; via: Int16Array; macros: Turn[][] } | null = null;
const twistCode = (t: number[]) => t.reduce((a, v) => a * 4 + v, 0);

const buildCenterTable = () => {
  const macros: Turn[][] = [];
  for (const up of FACES)
    for (const right of FACES) {
      if (dot(FACE_DIR[up], FACE_DIR[right]) !== 0) continue;
      macros.push(orient(CENTER_PAIR_1, up, right), orient(CENTER_PAIR_3, up, right));
      if (right === adjacent(up)) macros.push(orient(CENTER_HALF, up, right));
    }
  const effects = macros.map((m) => {
    const t = apply(solvedState(), m).twist;
    return FACES.map((f) => t[f]);
  });
  // Dijkstra outward from solved; every macro is its own inverse's sibling, so walk backwards.
  const size = 4096;
  const dist = new Float64Array(size).fill(Infinity);
  const prev = new Int16Array(size).fill(-1);
  const via = new Int16Array(size).fill(-1);
  dist[0] = 0;
  const done = new Uint8Array(size);
  for (;;) {
    let u = -1;
    for (let i = 0; i < size; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0) break;
    done[u] = 1;
    const tw = Array.from({ length: 6 }, (_, i) => Math.floor(u / 4 ** (5 - i)) % 4);
    effects.forEach((e, m) => {
      // state v reaches u by applying macro m
      const v = twistCode(tw.map((x, i) => (x - e[i] + 4) % 4));
      const d = dist[u] + macros[m].length;
      if (d < dist[v]) {
        dist[v] = d;
        prev[v] = u;
        via[v] = m;
      }
    });
  }
  return { prev, via, macros };
};

const solveCenters = (s: CubeState): Turn[] => {
  centerTable ??= buildCenterTable();
  const out: Turn[] = [];
  let code = twistCode(FACES.map((f) => s.twist[f]));
  while (code !== 0) {
    const m = centerTable.via[code];
    if (m < 0) throw new Error('centers unreachable');
    const alg = centerTable.macros[m];
    apply(s, alg);
    out.push(...alg);
    code = centerTable.prev[code];
  }
  return out;
};

export const solve = (input: CubeState): Stage[] => {
  const s: CubeState = { where: input.where.slice(), twist: { ...input.twist } };
  const stages: Stage[] = [];
  const run = (name: Stage['name'], turns: Turn[] | null) => {
    if (!turns) throw new Error(`${name} search failed`);
    const t = simplify(turns);
    if (name !== 'F2L') apply(s, t); // F2L applies as it goes
    if (t.length) stages.push({ name, turns: t });
  };
  run('Cross', solveCross(s));
  run('F2L', solveF2L(s));
  run('OLL', solveOLL(s));
  run('PLL', solvePLL(s));
  run('Centers', solveCenters(s));
  return stages;
};

export const scramble = (length = 20, rand = Math.random): Turn[] => {
  const out: Turn[] = [];
  const opposite: Record<Face, Face> = { U: 'D', D: 'U', R: 'L', L: 'R', F: 'B', B: 'F' };
  while (out.length < length) {
    const f = FACES[Math.floor(rand() * 6)];
    const last = out[out.length - 1];
    const prev = out[out.length - 2];
    if (last && (last.face === f || (prev && prev.face === f && opposite[last.face] === f))) continue;
    out.push({ face: f, amount: (1 + Math.floor(rand() * 3)) as 1 | 2 | 3 });
  }
  return out;
};
