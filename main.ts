// Nonogram solver: exact line solving (forward/backward DP) to a fixed point,
// probing (try each unknown cell both ways), then depth-first search branching
// on the line with the fewest unknown cells, trying its consistent placements.
// All cut-offs are by counted work, never the clock, so two runs write
// identical bytes. Node 22 standard library only; no dependencies.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Nonogram solver — original implementation (prototype).
// Cell states: 0 unknown, 1 filled, 2 empty.
// Design: exact line solving by forward/backward DP, propagation to a fixed
// point, then depth-first search branching on the whole line with the fewest
// consistent placements. All cut-offs are by counted work, never the clock,
// so two runs write identical bytes.

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

function parsePuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(' ').map(Number));
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let s = '';
    for (let x = 0; x < puzzle.width; x++) s += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(s);
  }
  return out.join('\n') + '\n';
}

/** The clues of one line of cells (FILLED or not). */
function lineClue(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

const sameClue = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

/** Whether a complete grid satisfies every clue. */
function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  for (let y = 0; y < H; y++) {
    if (!sameClue(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  }
  const col = new Int8Array(H);
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) col[y] = grid[y * W + x];
    if (!sameClue(lineClue(col), cols[x])) return false;
  }
  return true;
}

/**
 * Exact line solver. `line` holds UNKNOWN/FILLED/EMPTY, `clue` the block
 * lengths. Writes the cells every consistent placement agrees on into `out`
 * and answers true, or false when no placement fits. `ls` is scratch space.
 */
class LineSolver {
  constructor(maxL, maxK) {
    const W1 = maxL + 1;
    const W2 = maxL + 2;
    this.W1 = W1;
    this.W2 = W2;
    this.fwd = new Uint8Array((maxK + 1) * W1);
    this.bwd = new Uint8Array((maxK + 1) * W2);
    this.emptyBefore = new Int32Array(maxL + 1);
    this.filledBefore = new Int32Array(maxL + 1);
    this.canEmpty = new Uint8Array(maxL);
    this.fillMark = new Int32Array(maxL + 1);
  }

  solve(line, clue, out) {
    const L = line.length;
    const k = clue.length;
    const { W1, W2, fwd, bwd, emptyBefore, filledBefore, canEmpty, fillMark } = this;
    // Boundary cells the loops below never write: no block fits in zero
    // cells, so they are 0 (never a stale 1 from a longer line solved before).
    for (let j = 1; j <= k; j++) fwd[j * W1] = 0;
    for (let j = 0; j < k; j++) bwd[j * W2 + L] = 0;
    for (let i = 0; i < L; i++) {
      emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
      filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
    }
    const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
    const noFilled = (a, b) => filledBefore[b] - filledBefore[a] === 0;
    // fwd[j*W1+i]: first j blocks fit in the first i cells.
    for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
    for (let j = 1; j <= k; j++) {
      const len = clue[j - 1];
      const base = j * W1;
      const prev = (j - 1) * W1;
      for (let i = 1; i <= L; i++) {
        let ok = 0;
        if (fwd[base + i - 1] === 1 && line[i - 1] !== FILLED) ok = 1;
        else {
          const s = i - len;
          if (s >= 0 && noEmpty(s, i)) {
            if (j === 1) ok = fwd[s] === 1 ? 1 : 0;
            else if (s >= 1 && line[s - 1] !== FILLED && fwd[prev + s - 1] === 1) ok = 1;
          }
        }
        fwd[base + i] = ok;
      }
    }
    if (fwd[k * W1 + L] !== 1) return false;
    // bwd[j*W2+i]: blocks j..k-1 fit in cells [i, L).
    for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
    for (let j = k - 1; j >= 0; j--) {
      const len = clue[j];
      const base = j * W2;
      const next = (j + 1) * W2;
      for (let i = L - 1; i >= 0; i--) {
        let ok = 0;
        if (line[i] !== FILLED && bwd[base + i + 1] === 1) ok = 1;
        else {
          const e = i + len;
          if (e <= L && noEmpty(i, e)) {
            if (j === k - 1) ok = bwd[k * W2 + e] === 1 ? 1 : 0;
            else if (e < L && line[e] !== FILLED && bwd[next + e + 1] === 1) ok = 1;
          }
        }
        bwd[base + i] = ok;
      }
    }
    // Which cells may be empty.
    for (let c = 0; c < L; c++) {
      if (line[c] === FILLED) {
        canEmpty[c] = 0;
        continue;
      }
      let e = 0;
      for (let j = 0; j <= k; j++) {
        if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
          e = 1;
          break;
        }
      }
      canEmpty[c] = e;
    }
    // Which cells some placement fills, via a difference array.
    fillMark.fill(0, 0, L + 1);
    for (let j = 0; j < k; j++) {
      const len = clue[j];
      for (let s = 0; s + len <= L; s++) {
        if (!noEmpty(s, s + len)) continue;
        const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
        if (!left) continue;
        const e = s + len;
        const right =
          j === k - 1 ? bwd[k * W2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
        if (!right) continue;
        fillMark[s]++;
        fillMark[e]--;
      }
    }
    let run = 0;
    for (let c = 0; c < L; c++) {
      run += fillMark[c];
      if (line[c] === FILLED) {
        out[c] = FILLED;
        continue;
      }
      const f = run > 0;
      const e = canEmpty[c] === 1;
      if (!f && !e) return false;
      out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
    }
    return true;
  }
}

/**
 * Enumerate the placements of one line consistent with its known cells.
 * A placement is an Int8Array of FILLED/EMPTY for the whole line.
 * Stops once more than `limit` placements exist; then complete is false.
 */
function enumeratePlacements(line, clue, limit) {
  const L = line.length;
  const k = clue.length;
  const placements = [];
  const cur = new Int8Array(L);
  const suffix = new Int32Array(k + 1); // suffix[j] = min cells blocks j..k-1 need
  for (let j = k - 1; j >= 0; j--) suffix[j] = suffix[j + 1] + clue[j] + (j + 1 < k ? 1 : 0);
  let done = false;
  const rec = (j, pos) => {
    if (done) return;
    // The cell just before pos is the separator after the previous block:
    // a FILLED cell there can never be covered.
    if (j > 0 && line[pos - 1] === FILLED) return;
    if (j === k) {
      for (let i = pos; i < L; i++) {
        if (line[i] === FILLED) return;
        cur[i] = EMPTY;
      }
      placements.push(cur.slice());
      if (placements.length > limit) done = true;
      return;
    }
    const len = clue[j];
    const last = L - suffix[j];
    for (let s = pos; s <= last; s++) {
      if (done) return;
      let ok = true;
      for (let i = pos; i < s; i++) if (line[i] === FILLED) { ok = false; break; }
      if (!ok) break; // a FILLED cell in the gap can never be covered later
      for (let i = s; i < s + len; i++) if (line[i] === EMPTY) { ok = false; break; }
      if (!ok) continue;
      for (let i = pos; i < s; i++) cur[i] = EMPTY;
      for (let i = s; i < s + len; i++) cur[i] = FILLED;
      if (s + len < L) cur[s + len] = EMPTY; // the separator after this block
      rec(j + 1, s + len + 1);
    }
  };
  rec(0, 0);
  return { placements, complete: !done };
}

const BUDGET_OUT = Symbol('budget-out');

/** Mutable search state: counted work, its per-puzzle limit, and the shared
 * global budget across the whole set (both cut off by work, never the clock). */
class SearchState {
  constructor(limit, global) {
    this.work = 0;
    this.limit = limit;
    this.global = global;
  }
  spend(n) {
    this.work += n;
    this.global.used += n;
    if (this.work > this.limit || this.global.used > this.global.limit) throw BUDGET_OUT;
  }
}

/**
 * Propagate line solving to a fixed point on `grid` (changed in place).
 * When initRow/initCol name a single changed cell, only its row and column
 * start dirty (for trial propagations); otherwise every line starts dirty.
 * Returns 'solved' | 'stuck' | 'contradiction'. Throws BUDGET_OUT when the
 * work limit is spent.
 */
function propagate(puzzle, grid, ls, st, initRow = -1, initCol = -1) {
  const { width: W, height: H, rows, cols } = puzzle;
  const rowDirty = new Uint8Array(H);
  const colDirty = new Uint8Array(W);
  if (initRow < 0) {
    rowDirty.fill(1);
    colDirty.fill(1);
  } else {
    rowDirty[initRow] = 1;
    colDirty[initCol] = 1;
  }
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unk = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unk++;
      }
      if (unk === 0) continue;
      st.spend(1);
      if (!ls.solve(rowBuf, rows[y], rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unk = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unk++;
      }
      if (unk === 0) continue;
      st.spend(1);
      if (!ls.solve(colBuf, cols[x], colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(puzzle, grid) ? 'solved' : 'contradiction';
}

/**
 * Probing on `grid` (changed in place): after propagation, try every unknown
 * cell both ways with a trial propagation. A value that contradicts is ruled
 * out (the other set); cells both trials agree on are set. Repeats until a
 * full pass moves nothing. Returns 'solved' | 'stuck' | 'contradiction'.
 * Throws BUDGET_OUT when the work limit is spent.
 */
function probe(puzzle, grid, ls, st) {
  const { width: W, height: H } = puzzle;
  const trialA = new Int8Array(grid.length);
  const trialB = new Int8Array(grid.length);
  let status = propagate(puzzle, grid, ls, st);
  if (status !== 'stuck') return status;
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const y = (cell / W) | 0;
      const x = cell % W;
      trialA.set(grid);
      trialA[cell] = FILLED;
      const a = propagate(puzzle, trialA, ls, st, y, x);
      if (a === 'solved') {
        grid.set(trialA);
        return 'solved';
      }
      if (a === 'contradiction') {
        grid[cell] = EMPTY;
        status = propagate(puzzle, grid, ls, st, y, x);
        if (status !== 'stuck') return status;
        moved = true;
        continue;
      }
      trialB.set(grid);
      trialB[cell] = EMPTY;
      const b = propagate(puzzle, trialB, ls, st, y, x);
      if (b === 'solved') {
        grid.set(trialB);
        return 'solved';
      }
      if (b === 'contradiction') {
        grid[cell] = FILLED;
        status = propagate(puzzle, grid, ls, st, y, x);
        if (status !== 'stuck') return status;
        moved = true;
        continue;
      }
      // Both trials stalled: set the cells they agree on.
      let changed = false;
      for (let i = 0; i < grid.length; i++) {
        if (grid[i] === UNKNOWN && trialA[i] !== UNKNOWN && trialA[i] === trialB[i]) {
          grid[i] = trialA[i];
          changed = true;
        }
      }
      if (changed) {
        status = propagate(puzzle, grid, ls, st);
        if (status !== 'stuck') return status;
        moved = true;
      }
    }
  }
  return 'stuck';
}

/**
 * Depth-first search. Returns {grid, solved} — on budget exhaustion the
 * grid is the root propagation's partial grid (unknowns written as empty by
 * the caller), still a well-formed answer. Probing runs at nodes of depth
 * at most probeMaxDepth (0 = the root node only).
 */
function solvePuzzle(puzzle, global) {
  const maxL = Math.max(puzzle.width, puzzle.height);
  const maxK = Math.max(
    ...puzzle.rows.map((c) => c.length),
    ...puzzle.cols.map((c) => c.length),
  );
  const ls = new LineSolver(maxL, maxK);
  const maxSide = Math.max(puzzle.width, puzzle.height);
  // Big puzzles (60-70) never solve with this search: fail fast so the
  // set stays far inside the 60-second wall. Smaller ones get room.
  const cap = maxSide >= 60 ? 100000 : 400000;
  const st = new SearchState(cap, global);
  const root = new Int8Array(puzzle.width * puzzle.height);
  let fallback = null;
  try {
    const status = propagate(puzzle, root, ls, st);
    if (status === 'solved') return { grid: root, solved: true, work: st.work };
    if (status === 'contradiction') return { grid: root, solved: false, work: st.work };
    fallback = root.slice();
    const found = dfs(puzzle, root, ls, st, 0, 0);
    if (found) return { grid: found, solved: true, work: st.work };
    return { grid: fallback, solved: false, work: st.work };
  } catch (e) {
    if (e === BUDGET_OUT) return { grid: fallback ?? root, solved: false, work: st.work, budgetOut: true };
    throw e;
  }
}

const PLACEMENT_CAP = 64;

function dfs(puzzle, grid, ls, st, depth, probeMaxDepth) {
  let status = propagate(puzzle, grid, ls, st);
  if (status === 'solved') return grid;
  if (status === 'contradiction') return null;
  if (depth <= probeMaxDepth) {
    status = probe(puzzle, grid, ls, st);
    if (status === 'solved') return grid;
    if (status === 'contradiction') return null;
  }
  // Branch on the line with the fewest unknown cells (rows first, then
  // columns): its placements are the fewest too, and finding it is cheap.
  const { width: W, height: H, rows, cols } = puzzle;
  const rowBuf = new Int8Array(W);
  const colBuf = new Int8Array(H);
  let bestRow = -1;
  let bestRowUnk = Infinity;
  for (let y = 0; y < H; y++) {
    let unk = 0;
    for (let x = 0; x < W; x++) {
      rowBuf[x] = grid[y * W + x];
      if (rowBuf[x] === UNKNOWN) unk++;
    }
    if (unk > 0 && unk < bestRowUnk) {
      bestRowUnk = unk;
      bestRow = y;
      if (unk === 1) break;
    }
  }
  let bestCol = -1;
  let bestColUnk = Infinity;
  for (let x = 0; x < W; x++) {
    let unk = 0;
    for (let y = 0; y < H; y++) {
      colBuf[y] = grid[y * W + x];
      if (colBuf[y] === UNKNOWN) unk++;
    }
    if (unk > 0 && unk < bestColUnk) {
      bestColUnk = unk;
      bestCol = x;
      if (unk === 1) break;
    }
  }
  const useRow = bestRow >= 0 && (bestCol < 0 || bestRowUnk <= bestColUnk);
  const index = useRow ? bestRow : bestCol;
  const buf = useRow ? rowBuf : colBuf;
  // Re-read the chosen line into buf (the scan above may have left another).
  if (useRow) {
    for (let x = 0; x < W; x++) buf[x] = grid[index * W + x];
  } else {
    for (let y = 0; y < H; y++) buf[y] = grid[y * W + index];
  }
  const clue = useRow ? rows[index] : cols[index];
  const { placements, complete } = enumeratePlacements(buf, clue, PLACEMENT_CAP);
  st.spend(placements.length);
  if (complete && placements.length >= 2) {
    for (const p of placements) {
      const g = grid.slice();
      if (useRow) {
        for (let x = 0; x < W; x++) g[index * W + x] = p[x];
      } else {
        for (let y = 0; y < H; y++) g[y * W + index] = p[y];
      }
      const found = dfs(puzzle, g, ls, st, depth + 1, probeMaxDepth);
      if (found) return found;
    }
    return null;
  }
  // The line still has many placements: branch on a single cell of it.
  let cell = -1;
  if (useRow) {
    for (let x = 0; x < W; x++) {
      if (grid[index * W + x] === UNKNOWN) {
        cell = index * W + x;
        break;
      }
    }
  } else {
    for (let y = 0; y < H; y++) {
      if (grid[y * W + index] === UNKNOWN) {
        cell = y * W + index;
        break;
      }
    }
  }
  if (cell < 0) return null;
  for (const v of [FILLED, EMPTY]) {
    const g = grid.slice();
    g[cell] = v;
    const found = dfs(puzzle, g, ls, st, depth + 1, probeMaxDepth);
    if (found) return found;
  }
  return null;
}

// One wall budget for the whole set, counted in work (deterministic): the
// solvable puzzles need well under 100,000 work together, and the big ones
// are capped per puzzle, so a run stays far inside the 60-second wall.
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const global = { used: 0, limit: 1000000 };
for (const id of readdirSync(I).sort()) {
  const puzzle = parsePuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const { grid } = solvePuzzle(puzzle, global);
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
}
