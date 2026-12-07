// Deep two-phase Rubik's Cube solver (single file, Node 22, stdlib only).
//
// Method: Kociemba-style two-phase search over cubie coordinates, deepened
// by enumerating many phase-1 decompositions under a shrinking total-length
// bound, and widened by trying several symmetry views of each cube (three
// choices of the U/D axis, each plain and inverted). All search budgets are
// node counts, never the clock, so runs are byte-for-byte deterministic.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cubies
// Corner order: URF UFL ULB UBR DFR DLF DBL DRB.
// Edge order:   UR UF UL UB DR DF DL DB FR FL BL BR.
// Faces:        0=U 1=R 2=F 3=D 4=L 5=B.  Move index = face*3 + (0 cw, 1 half, 2 ccw).

type Cubie = { cp: Int8Array; co: Int8Array; ep: Int8Array; eo: Int8Array };

const FACE_CP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const FACE_CO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const FACE_EP: number[][] = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const FACE_EO: number[][] = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

function solvedCubie(): Cubie {
  return {
    cp: Int8Array.from([0, 1, 2, 3, 4, 5, 6, 7]),
    co: new Int8Array(8),
    ep: Int8Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
    eo: new Int8Array(12),
  };
}

// out = a followed by b (apply a, then b), Kociemba multiply convention.
function compose(a: Cubie, b: Cubie, out: Cubie): void {
  for (let i = 0; i < 8; i++) {
    out.cp[i] = a.cp[b.cp[i]];
    out.co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    out.ep[i] = a.ep[b.ep[i]];
    out.eo[i] = a.eo[b.ep[i]] ^ b.eo[i];
  }
}

const MOVES: Cubie[] = (() => {
  const list: Cubie[] = [];
  for (let f = 0; f < 6; f++) {
    const q: Cubie = {
      cp: Int8Array.from(FACE_CP[f]), co: Int8Array.from(FACE_CO[f]),
      ep: Int8Array.from(FACE_EP[f]), eo: Int8Array.from(FACE_EO[f]),
    };
    const h = solvedCubie(); compose(q, q, h);
    const c = solvedCubie(); compose(h, q, c);
    list.push(q, h, c);
  }
  return list;
})();

function applyMoveInPlace(c: Cubie, m: number): void {
  const mv = MOVES[m];
  const cp = new Int8Array(8), co = new Int8Array(8), ep = new Int8Array(12), eo = new Int8Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = c.cp[mv.cp[i]]; co[i] = (c.co[mv.cp[i]] + mv.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = c.ep[mv.ep[i]]; eo[i] = c.eo[mv.ep[i]] ^ mv.eo[i]; }
  c.cp.set(cp); c.co.set(co); c.ep.set(ep); c.eo.set(eo);
}

function inverseCubie(c: Cubie): Cubie {
  const inv = solvedCubie();
  for (let i = 0; i < 8; i++) { inv.cp[c.cp[i]] = i; inv.co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { inv.ep[c.ep[i]] = i; inv.eo[c.ep[i]] = c.eo[i]; }
  return inv;
}

function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ------------------------------------------------------- facelet parsing
// Facelet indices: U 0..8, R 9..17, F 18..26, D 27..35, L 36..44, B 45..53.
const CORNER_FACELETS: number[][] = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const EDGE_FACELETS: number[][] = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const FACE_OF_INDEX = (i: number) => Math.floor(i / 9); // 0..5 in U R F D L B order
// cubie colour signature: sorted face ids of its home position
function sigOf(idxs: number[]): string { return idxs.map(FACE_OF_INDEX).sort().join(','); }

function fromFacelets(s: string): Cubie {
  const c = solvedCubie();
  const cornerSig = CORNER_FACELETS.map(sigOf);
  const edgeSig = EDGE_FACELETS.map(sigOf);
  for (let pos = 0; pos < 8; pos++) {
    const fl = CORNER_FACELETS[pos];
    const cols = fl.map((i) => FACE_OF_INDEX_BY_LETTER[s[i]]);
    const key = [...cols].sort().join(',');
    const cub = cornerSig.indexOf(key);
    if (cub < 0) throw new Error('bad corner colours');
    c.cp[pos] = cub;
    let ori = 0;
    for (let k = 0; k < 3; k++) if (cols[k] === 0 || cols[k] === 3) { ori = k; break; }
    c.co[pos] = ori;
  }
  for (let pos = 0; pos < 12; pos++) {
    const fl = EDGE_FACELETS[pos];
    const cols = fl.map((i) => FACE_OF_INDEX_BY_LETTER[s[i]]);
    const key = [...cols].sort().join(',');
    const cub = edgeSig.indexOf(key);
    if (cub < 0) throw new Error('bad edge colours');
    c.ep[pos] = cub;
    // orientation: 0 when the cubie's primary colour (U/D colour if it has
    // one, else its F/B colour) sits on the position's first facelet slot,
    // where slots are listed U/D-face first for U/D edges and F/B first for
    // slice edges (the table above follows that order).
    const homeFaces = EDGE_FACELETS[cub].map(FACE_OF_INDEX);
    const primary = homeFaces.includes(0) || homeFaces.includes(3)
      ? homeFaces.find((x) => x === 0 || x === 3)!
      : homeFaces[0];
    c.eo[pos] = cols[0] === primary ? 0 : 1;
  }
  return c;
}
const FACE_OF_INDEX_BY_LETTER: Record<string, number> = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };

function toFacelets(c: Cubie): string {
  const out = new Array<string>(54);
  const solved = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
  for (let pos = 0; pos < 8; pos++) {
    const cub = c.cp[pos], ori = c.co[pos];
    const home = CORNER_FACELETS[cub], here = CORNER_FACELETS[pos];
    for (let k = 0; k < 3; k++) out[here[(k + ori) % 3]] = solved[home[k]];
  }
  for (let pos = 0; pos < 12; pos++) {
    const cub = c.ep[pos], ori = c.eo[pos];
    const home = EDGE_FACELETS[cub], here = EDGE_FACELETS[pos];
    for (let k = 0; k < 2; k++) out[here[(k + ori) % 2]] = solved[home[k]];
  }
  for (let f = 0; f < 6; f++) out[f * 9 + 4] = solved[f * 9 + 4];
  return out.join('');
}

// ------------------------------------------- whole-cube rotations (views)
// Facelet 3D coordinates: position (x,y,z) and outward normal per facelet.
type V3 = [number, number, number];
const FACELET_XYZ: { p: V3; n: V3 }[] = (() => {
  const arr: { p: V3; n: V3 }[] = new Array(54);
  const put = (idx: number, p: V3, n: V3) => { arr[idx] = { p, n }; };
  for (let r = 0; r < 3; r++) for (let col = 0; col < 3; col++) {
    const x = col - 1, y = 1, z = r - 1;
    put(r * 3 + col, [x, y, z], [0, 1, 0]); // U: rows back->front
    put(27 + r * 3 + col, [x, -1, 1 - r], [0, -1, 0]); // D: rows front->back
  }
  for (let r = 0; r < 3; r++) for (let col = 0; col < 3; col++) {
    const y = 1 - r;
    put(9 + r * 3 + col, [1, y, 1 - col], [1, 0, 0]); // R: cols front->back
    put(36 + r * 3 + col, [-1, y, col - 1], [-1, 0, 0]); // L: cols back->front
    put(18 + r * 3 + col, [col - 1, y, 1], [0, 0, 1]); // F
    put(45 + r * 3 + col, [1 - col, y, -1], [0, 0, -1]); // B: cols right->left seen from back
  }
  return arr;
})();
const XYZ_TO_INDEX = new Map<string, number>();
FACELET_XYZ.forEach((v, i) => XYZ_TO_INDEX.set(v.p.join(',') + '|' + v.n.join(','), i));

// A rotation is a signed permutation matrix given as images of basis axes.
function rotationPermutation(rot: (v: V3) => V3): { perm: Int16Array; faceMap: number[]; rename: number[] } {
  const perm = new Int16Array(54);
  for (let i = 0; i < 54; i++) {
    const { p, n } = FACELET_XYZ[i];
    const j = XYZ_TO_INDEX.get(rot(p).join(',') + '|' + rot(n).join(','));
    if (j === undefined) throw new Error('rotation table broken');
    perm[i] = j; // sticker at i moves to j
  }
  const normals: V3[] = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
  // faceMap[f] = original face whose turn equals the rotated frame's face f:
  // the rotated frame's face f has normal rot(n) for the original face with
  // normal n mapping onto it, i.e. n = rot^-1(normal_f).  We compute it by
  // finding which original normal lands on normal_f under rot.
  const faceMap = new Array<number>(6);
  for (let f = 0; f < 6; f++) {
    for (let g = 0; g < 6; g++) {
      const rn = rot(normals[g]);
      if (rn[0] === normals[f][0] && rn[1] === normals[f][1] && rn[2] === normals[f][2]) faceMap[f] = g;
    }
  }
  // rename[g] = the rotated frame's face that original face g lands on;
  // after rotating the stickers, colour letters are renamed by it so the
  // view is again a cube whose centres sit on their own faces.
  const rename = new Array<number>(6);
  for (let f = 0; f < 6; f++) rename[faceMap[f]] = f;
  return { perm, faceMap, rename };
}
function renameFacelets(s: string, rename: number[]): string {
  const letters = 'URFDLB';
  let out = '';
  for (const ch of s) out += letters[rename[FACE_OF_INDEX_BY_LETTER[ch]]];
  return out;
}
function rotateFacelets(s: string, perm: Int16Array): string {
  const out = new Array<string>(54);
  for (let i = 0; i < 54; i++) out[perm[i]] = s[i];
  return out.join('');
}

// ------------------------------------------------------------ coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
const Cnk: number[][] = [];
for (let n = 0; n <= 12; n++) { Cnk.push([]); for (let k = 0; k <= 12; k++) Cnk[n].push(k > n ? 0 : FACT[n] / (FACT[k] * FACT[n - k])); }

function twistOf(co: Int8Array): number {
  let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t;
}
function flipOf(eo: Int8Array): number {
  let f = 0; for (let i = 0; i < 11; i++) f = f * 2 + eo[i]; return f;
}
function sliceOf(ep: Int8Array): number {
  let s = 0, seen = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { seen++; s += Cnk[i][seen]; }
  return s;
}
const SLICE_SOLVED = 494; // sliceOf(solved)
function slicePermOf(ep: Int8Array): number {
  // rank of the sequence ep[8..11] as a permutation of 8..11
  let rank = 0;
  for (let i = 0; i < 4; i++) {
    let smaller = 0;
    for (let j = i + 1; j < 4; j++) if (ep[8 + j] < ep[8 + i]) smaller++;
    rank += smaller * FACT[3 - i];
  }
  return rank;
}
function permRank(p: ArrayLike<number>, n: number): number {
  let rank = 0;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    rank += smaller * FACT[n - 1 - i];
  }
  return rank;
}
function permUnrank(rank: number, n: number, base: number, out: Int8Array, off: number): void {
  const used = new Array<boolean>(n).fill(false);
  for (let i = 0; i < n; i++) {
    let k = Math.floor(rank / FACT[n - 1 - i]); rank %= FACT[n - 1 - i];
    for (let j = 0; j < n; j++) { if (used[j]) continue; if (k === 0) { out[off + i] = base + j; used[j] = true; break; } k--; }
  }
}

// Move tables per coordinate, indexed [coord * 18 + move].
let twistMove: Uint16Array, flipMove: Uint16Array, sliceMove: Uint16Array;
let cpermMove: Uint16Array, epermMove: Uint16Array, slicePermMove: Uint16Array;

function buildMoveTables(): void {
  const tmp = solvedCubie(), res = solvedCubie();
  twistMove = new Uint16Array(2187 * 18);
  for (let t = 0; t < 2187; t++) {
    const c = solvedCubie(); let x = t, sum = 0;
    for (let i = 6; i >= 0; i--) { c.co[i] = x % 3; x = Math.floor(x / 3); sum += c.co[i]; }
    c.co[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) { compose(c, MOVES[m], res); twistMove[t * 18 + m] = twistOf(res.co); }
  }
  flipMove = new Uint16Array(2048 * 18);
  for (let f = 0; f < 2048; f++) {
    const c = solvedCubie(); let sum = 0;
    for (let i = 10; i >= 0; i--) { c.eo[i] = (f >> (10 - i)) & 1; sum += c.eo[i]; }
    c.eo[11] = sum % 2;
    for (let m = 0; m < 18; m++) { compose(c, MOVES[m], res); flipMove[f * 18 + m] = flipOf(res.eo); }
  }
  sliceMove = new Uint16Array(495 * 18);
  {
    // representative ep for each slice coordinate: slice cubies on the
    // chosen positions (in increasing cubie order), others in order.
    const reps: Int8Array[] = [];
    for (let a = 0; a < 9; a++) for (let b = a + 1; b < 10; b++) for (let d = b + 1; d < 11; d++) for (let e = d + 1; e < 12; e++) {
      const ep = new Int8Array(12); const pos = [a, b, d, e];
      let sIdx = 0, oIdx = 0;
      for (let i = 0; i < 12; i++) ep[i] = pos.includes(i) ? 8 + sIdx++ : oIdx++;
      reps[sliceOf(ep)] = ep;
    }
    for (let s = 0; s < 495; s++) {
      const c = solvedCubie(); c.ep.set(reps[s]);
      for (let m = 0; m < 18; m++) { compose(c, MOVES[m], res); sliceMove[s * 18 + m] = sliceOf(res.ep); }
    }
  }
  cpermMove = new Uint16Array(40320 * 18);
  for (let p = 0; p < 40320; p++) {
    const c = solvedCubie(); permUnrank(p, 8, 0, c.cp, 0);
    for (let m = 0; m < 18; m++) { compose(c, MOVES[m], res); cpermMove[p * 18 + m] = permRank(res.cp, 8); }
  }
  epermMove = new Uint16Array(40320 * 18);
  slicePermMove = new Uint16Array(24 * 18);
  for (let p = 0; p < 40320; p++) {
    const c = solvedCubie(); permUnrank(p, 8, 0, c.ep, 0);
    for (let m = 0; m < 18; m++) { compose(c, MOVES[m], res); epermMove[p * 18 + m] = permRank(res.ep.subarray(0, 8), 8); }
  }
  for (let p = 0; p < 24; p++) {
    const c = solvedCubie(); permUnrank(p, 4, 8, c.ep, 8);
    for (let m = 0; m < 18; m++) { compose(c, MOVES[m], res); slicePermMove[p * 18 + m] = slicePermOf(res.ep); }
  }
  void tmp;
}

// Pruning tables: exact BFS distances of paired coordinates.
function buildPrun(sizeA: number, sizeB: number, moveA: Uint16Array, moveB: Uint16Array, moves: number[], goalB: number): Uint8Array {
  const dist = new Uint8Array(sizeA * sizeB).fill(255);
  const queue = new Int32Array(sizeA * sizeB);
  let qh = 0, qt = 0;
  dist[goalB] = 0; queue[qt++] = goalB; // goal A coordinate is 0
  while (qh < qt) {
    const cur = queue[qh++];
    const a = Math.floor(cur / sizeB), b = cur % sizeB, d = dist[cur] + 1;
    for (const m of moves) {
      const na = moveA[a * 18 + m], nb = moveB[b * 18 + m];
      const ni = na * sizeB + nb;
      if (dist[ni] === 255) { dist[ni] = d; queue[qt++] = ni; }
    }
  }
  return dist;
}

const ALL_MOVES = Array.from({ length: 18 }, (_, i) => i);
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 16, 7]; // U,U2,U',D,D2,D',R2,F2,L2,B2 (move indices)
let prunTwistSlice: Uint8Array, prunFlipSlice: Uint8Array, prunTwistFlip: Uint8Array;
let prunCPerm: Uint8Array, prunEPerm: Uint8Array;

function buildPruning(): void {
  prunTwistSlice = buildPrun(2187, 495, twistMove, sliceMove, ALL_MOVES, SLICE_SOLVED);
  prunFlipSlice = buildPrun(2048, 495, flipMove, sliceMove, ALL_MOVES, SLICE_SOLVED);
  prunTwistFlip = buildPrun(2187, 2048, twistMove, flipMove, ALL_MOVES, 0);
  prunCPerm = buildPrun(40320, 24, cpermMove, slicePermMove, P2_MOVES, 0);
  prunEPerm = buildPrun(40320, 24, epermMove, slicePermMove, P2_MOVES, 0);
}

// --------------------------------------------------------------- search
const BUDGET_ERR = new Error('budget');
const P2CAP_ERR = new Error('p2cap');
const FACE_OF_MOVE = new Int8Array(18);
for (let m = 0; m < 18; m++) FACE_OF_MOVE[m] = Math.floor(m / 3);
const OPP = [3, 4, 5, 0, 1, 2]; // opposite face

// Move-sequence pruning shared by both phases: never repeat the previous
// face, never sandwich a face around its opposite (A B A with B opposite A
// merges into a shorter equivalent), and keep opposite-face pairs in a
// canonical order (they commute, so one order suffices).
function moveAllowed(face: number, lastFace: number, lastFace2: number): boolean {
  if (face === lastFace) return false;
  if (lastFace >= 0 && OPP[face] === lastFace && face < lastFace) return false;
  if (face === lastFace2 && lastFace >= 0 && OPP[face] === lastFace) return false;
  return true;
}

type Ctx = {
  budget: { left: number };
  p2left: number;
  bestLen: number;
  best: number[] | null;
  start: Cubie;
};

const p2Path: number[] = new Array(24).fill(0);
const p2CandM = new Int8Array(26 * 10);
const p2CandH = new Int8Array(26 * 10);
function phase2DFS(cp: number, ep: number, sp: number, depth: number, lastFace: number, lastFace2: number, len: number, ctx: Ctx): boolean {
  if (--ctx.budget.left < 0) throw BUDGET_ERR;
  if (--ctx.p2left < 0) throw P2CAP_ERR;
  const h = Math.max(prunCPerm[cp * 24 + sp], prunEPerm[ep * 24 + sp]);
  if (h > depth) return false;
  if (depth === 0) return cp === 0 && ep === 0 && sp === 0;
  const base = len * 10;
  let n = 0;
  for (const m of P2_MOVES) {
    const face = FACE_OF_MOVE[m];
    if (!moveAllowed(face, lastFace, lastFace2)) continue;
    const ncp = cpermMove[cp * 18 + m], nep = epermMove[ep * 18 + m], nsp = slicePermMove[sp * 18 + m];
    const nh = Math.max(prunCPerm[ncp * 24 + nsp], prunEPerm[nep * 24 + nsp]);
    if (nh > depth - 1) continue;
    let i = n++;
    while (i > 0 && p2CandH[base + i - 1] > nh) { p2CandM[base + i] = p2CandM[base + i - 1]; p2CandH[base + i] = p2CandH[base + i - 1]; i--; }
    p2CandM[base + i] = m; p2CandH[base + i] = nh;
  }
  for (let i = 0; i < n; i++) {
    const m = p2CandM[base + i];
    p2Path[len] = m;
    if (phase2DFS(cpermMove[cp * 18 + m], epermMove[ep * 18 + m], slicePermMove[sp * 18 + m], depth - 1, FACE_OF_MOVE[m], lastFace, len + 1, ctx)) return true;
  }
  return false;
}

// Try to complete a phase-1 goal state (given by its phase-2 coordinates
// and the phase-1 path length) with a phase-2 solution short enough to
// beat ctx.bestLen.
function tryPhase2(cp: number, ep8: number, sp: number, pathLen: number, ctx: Ctx): void {
  const limit = ctx.bestLen - 1 - pathLen;
  if (limit < 0) return;
  const h = Math.max(prunCPerm[cp * 24 + sp], prunEPerm[ep8 * 24 + sp]);
  for (let d2 = h; d2 <= limit; d2++) {
    ctx.p2left = 25_000;
    try {
      if (phase2DFS(cp, ep8, sp, d2, -1, -1, 0, ctx)) {
        ctx.best = [...p1Path.slice(0, pathLen), ...p2Path.slice(0, d2)];
        ctx.bestLen = pathLen + d2;
        return;
      }
    } catch (e) { if (e !== P2CAP_ERR) throw e; return; }
  }
}

const p1Path: number[] = new Array(24).fill(0);
const p1CandM = new Int8Array(26 * 18);
const p1CandH = new Int8Array(26 * 18);
const p1EpStack: Int8Array[] = Array.from({ length: 28 }, () => new Int8Array(12));
function phase1DFS(tw: number, fl: number, sl: number, cp: number, depth: number, lastFace: number, lastFace2: number, len: number, ctx: Ctx): void {
  if (--ctx.budget.left < 0) throw BUDGET_ERR;
  if (tw === 0 && fl === 0 && sl === SLICE_SOLVED) {
    const epArr = p1EpStack[len];
    tryPhase2(cp, permRank(epArr.subarray(0, 8), 8), slicePermOf(epArr), len, ctx);
    if (depth === 0) return;
  }
  if (depth === 0) return;
  const h = Math.max(prunTwistSlice[tw * 495 + sl], prunFlipSlice[fl * 495 + sl]);
  if (h > depth) return;
  const base = len * 18;
  let n = 0;
  for (let m = 0; m < 18; m++) {
    const face = FACE_OF_MOVE[m];
    if (!moveAllowed(face, lastFace, lastFace2)) continue;
    const ntw = twistMove[tw * 18 + m], nfl = flipMove[fl * 18 + m], nsl = sliceMove[sl * 18 + m];
    const nh = Math.max(prunTwistSlice[ntw * 495 + nsl], prunFlipSlice[nfl * 495 + nsl]);
    if (nh > depth - 1) continue;
    let i = n++;
    while (i > 0 && p1CandH[base + i - 1] > nh) { p1CandM[base + i] = p1CandM[base + i - 1]; p1CandH[base + i] = p1CandH[base + i - 1]; i--; }
    p1CandM[base + i] = m; p1CandH[base + i] = nh;
  }
  const epArr = p1EpStack[len];
  for (let i = 0; i < n; i++) {
    const m = p1CandM[base + i];
    p1Path[len] = m;
    const mv = MOVES[m], next = p1EpStack[len + 1];
    for (let k = 0; k < 12; k++) next[k] = epArr[mv.ep[k]];
    phase1DFS(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], cpermMove[cp * 18 + m], depth - 1, FACE_OF_MOVE[m], lastFace, len + 1, ctx);
    if (len + 1 >= ctx.bestLen) return; // bound already beaten everywhere below
  }
}

function solveView(start: Cubie, nodeBudget: number, bestLenIn: number): { best: number[] | null; bestLen: number } {
  const ctx: Ctx = { budget: { left: nodeBudget }, p2left: 0, bestLen: bestLenIn, best: null, start };
  const tw = twistOf(start.co), fl = flipOf(start.eo), sl = sliceOf(start.ep);
  const cp0 = permRank(start.cp, 8);
  p1EpStack[0].set(start.ep);
  const h0 = Math.max(prunTwistSlice[tw * 495 + sl], prunFlipSlice[fl * 495 + sl], prunTwistFlip[tw * 2048 + fl]);
  try {
    for (let d1 = h0; d1 < ctx.bestLen; d1++) {
      phase1DFS(tw, fl, sl, cp0, d1, -1, -1, 0, ctx);
    }
  } catch (e) {
    if (e !== BUDGET_ERR) throw e;
  }
  return { best: ctx.best, bestLen: ctx.bestLen };
}

// ------------------------------------------------------------ post-fixes
const POWER_Q = [1, 2, 3]; // move power index -> quarter turns
const Q_POWER = [0, 0, 1, 2]; // quarter turns -> power index (0 unused)
function mergeAdjacent(moves: number[]): number[] {
  let cur = moves;
  for (;;) {
    const out: number[] = [];
    for (const m of cur) {
      const face = Math.floor(m / 3), q = POWER_Q[m % 3];
      const last = out[out.length - 1];
      if (last !== undefined && Math.floor(last / 3) === face) {
        const sum = (POWER_Q[last % 3] + q) % 4;
        out.pop();
        if (sum !== 0) out.push(face * 3 + Q_POWER[sum]);
      } else out.push(m);
    }
    if (out.length === cur.length) return out;
    cur = out;
  }
}
function invertSequence(moves: number[]): number[] {
  const out: number[] = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    const m = moves[i], face = Math.floor(m / 3), p = m % 3;
    out.push(face * 3 + (p === 1 ? 1 : p === 0 ? 2 : 0));
  }
  return out;
}
const MOVE_NAME = (m: number) => 'URFDLB'[Math.floor(m / 3)] + (m % 3 === 1 ? '2' : m % 3 === 2 ? "'" : '');

// ----------------------------------------------------------------- views
const ROT_IDENTITY = rotationPermutation((v) => v);
const ROT_PITCH = rotationPermutation(([x, y, z]) => [x, -z, y]); // U axis <- B/F axis
const ROT_ROLL = rotationPermutation(([x, y, z]) => [y, -x, z]); // U axis <- R/L axis

function solveCube(facelets: string, budgets: number[]): number[] {
  const rotations = [ROT_IDENTITY, ROT_PITCH, ROT_ROLL];
  let best: number[] | null = null;
  let bestLen = 24;
  for (let r = 0; r < rotations.length; r++) {
    const rot = rotations[r];
    const viewFacelets = r === 0 ? facelets : renameFacelets(rotateFacelets(facelets, rot.perm), rot.rename);
    const base = fromFacelets(viewFacelets);
    for (let inv = 0; inv < 2; inv++) {
      const viewIndex = r * 2 + inv;
      const state = inv === 0 ? base : inverseCubie(base);
      const res = solveView(state, budgets[viewIndex] ?? 1_000_000, bestLen);
      if (res.best) {
        let moves = res.best;
        if (inv === 1) moves = invertSequence(moves);
        if (r !== 0) moves = moves.map((m) => rot.faceMap[Math.floor(m / 3)] * 3 + (m % 3));
        moves = mergeAdjacent(moves);
        if (!best || moves.length < best.length) { best = moves; bestLen = moves.length; }
      }
    }
  }
  if (!best) {
    // Fallback: one more single-view search, kept inside the same overall
    // node discipline so the set's time budget still holds. If even this
    // finds nothing, the caller writes an empty answer for this instance
    // rather than failing the whole set.
    const state = fromFacelets(facelets);
    const res = solveView(state, 2_000_000, 24);
    best = res.best ? mergeAdjacent(res.best) : [];
  }
  return best;
}

// ------------------------------------------------------------------ main
function main(): void {
  buildMoveTables();
  buildPruning();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  // Per-view node budgets (views: id, id-inv, pitch, pitch-inv, roll, roll-inv).
  const budgets = [2_500_000, 1_500_000, 1_500_000, 1_000_000, 1_000_000, 800_000];
  for (const id of readdirSync(I).sort()) {
    const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
    const moves = solveCube(facelets, budgets);
    // Self-check before writing: a solution that fails verification is
    // dropped to an empty answer for this instance only, never allowed to
    // fail the whole run.
    const check = fromFacelets(facelets);
    for (const m of moves) applyMoveInPlace(check, m);
    mkdirSync(join(O, id), { recursive: true });
    if (isSolved(check)) {
      writeFileSync(join(O, id, 'solution.txt'), moves.map(MOVE_NAME).join(' ') + '\n');
    } else {
      process.stderr.write(`warning: dropping unverified solution for ${id}\n`);
      writeFileSync(join(O, id, 'solution.txt'), '\n');
    }
  }
}
main();
