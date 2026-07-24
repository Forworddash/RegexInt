/**
 * Backtracking matcher: walks an AST against an input string.
 *
 * The engine is continuation-passing. Each node's matcher receives the current
 * position and a continuation `k` representing "the rest of the pattern". A node
 * matches by consuming input and calling `k` at the new position; if `k` later
 * fails, the node backtracks and tries an alternative (a shorter quantifier
 * repetition, the next alternation branch, etc.). This is the same strategy
 * PCRE-style engines use, and it's why catastrophic backtracking is possible.
 */

import type { Node, ClassMember } from "./ast.js";

/** A capture slot: the [start, end) span of input a group matched, or null. */
type Capture = { start: number; end: number } | null;

interface MatchState {
  input: string;
  /** captures[i] is the 1-based group i; index 0 is unused for parity with .exec. */
  captures: Capture[];
}

/** A continuation: given a position, return the final end index or -1 on failure. */
type Cont = (pos: number) => number;

const isWord = (c: string): boolean => /[A-Za-z0-9_]/.test(c);
const isDigit = (c: string): boolean => c >= "0" && c <= "9";
const isSpace = (c: string): boolean => /\s/.test(c);

function shorthandMatches(value: string, c: string): boolean {
  switch (value) {
    case "d":
      return isDigit(c);
    case "D":
      return !isDigit(c);
    case "w":
      return isWord(c);
    case "W":
      return !isWord(c);
    case "s":
      return isSpace(c);
    case "S":
      return !isSpace(c);
    default:
      return false;
  }
}

function classMemberMatches(member: ClassMember, c: string): boolean {
  switch (member.kind) {
    case "char":
      return c === member.value;
    case "range":
      return c >= member.from && c <= member.to;
    case "shorthand":
      return shorthandMatches(member.value, c);
  }
}

/**
 * Match `node` at `pos`, calling `k` on success.
 * Returns the final end position, or -1 if no match leads `k` to succeed.
 */
function matchNode(node: Node, state: MatchState, pos: number, k: Cont): number {
  const { input } = state;

  switch (node.type) {
    case "char":
      return pos < input.length && input[pos] === node.value ? k(pos + 1) : -1;

    case "anyChar":
      return pos < input.length && input[pos] !== "\n" ? k(pos + 1) : -1;

    case "shorthand":
      return pos < input.length && shorthandMatches(node.value, input[pos]!)
        ? k(pos + 1)
        : -1;

    case "charClass": {
      if (pos >= input.length) return -1;
      const c = input[pos]!;
      const anyMember = node.members.some((m) => classMemberMatches(m, c));
      const ok = node.negated ? !anyMember : anyMember;
      return ok ? k(pos + 1) : -1;
    }

    case "anchor":
      if (node.at === "start") return pos === 0 ? k(pos) : -1;
      return pos === input.length ? k(pos) : -1;

    case "sequence": {
      // Thread the continuation through each item right-to-left.
      const step = (i: number): Cont => (p: number) =>
        i === node.items.length ? k(p) : matchNode(node.items[i]!, state, p, step(i + 1));
      return step(0)(pos);
    }

    case "alternation": {
      for (const option of node.options) {
        const r = matchNode(option, state, pos, k);
        if (r !== -1) return r;
      }
      return -1;
    }

    case "group": {
      const child = node.child;
      if (!node.capturing || node.index === null) {
        return matchNode(child, state, pos, k);
      }
      const index = node.index;
      const saved = state.captures[index] ?? null;
      const r = matchNode(child, state, pos, (end) => {
        const prev = state.captures[index] ?? null;
        state.captures[index] = { start: pos, end };
        const rr = k(end);
        if (rr === -1) state.captures[index] = prev; // undo on backtrack
        return rr;
      });
      if (r === -1) state.captures[index] = saved;
      return r;
    }

    case "quantifier":
      return matchQuantifier(node, state, pos, k);
  }
}

function matchQuantifier(
  node: Extract<Node, { type: "quantifier" }>,
  state: MatchState,
  pos: number,
  k: Cont,
): number {
  const { child, min, max, lazy } = node;

  // `count` repetitions matched so far; `p` is the current position.
  const tryFrom = (count: number, p: number): number => {
    const canMore = max === null || count < max;

    const matchMore = (): number =>
      canMore
        ? matchNode(child, state, p, (next) => {
            // Guard against zero-width infinite loops (e.g. `(a*)*`).
            if (next === p) return count + 1 >= min ? k(next) : -1;
            return tryFrom(count + 1, next);
          })
        : -1;

    const matchDone = (): number => (count >= min ? k(p) : -1);

    if (lazy) {
      // Prefer as few repetitions as possible.
      const done = matchDone();
      if (done !== -1) return done;
      return matchMore();
    } else {
      // Greedy: prefer more repetitions, fall back to fewer.
      const more = matchMore();
      if (more !== -1) return more;
      return matchDone();
    }
  };

  return tryFrom(0, pos);
}

export interface MatchResult {
  /** The full matched substring. */
  match: string;
  /** Start index of the match within the input. */
  index: number;
  /** Captured groups by number; groups[0] is the whole match, like RegExp.exec. */
  groups: (string | undefined)[];
}

/**
 * Find the first match of `ast` in `input` at or after `startAt`.
 * Tries each start position left-to-right (unanchored search).
 */
export function search(
  ast: Node,
  groupCount: number,
  input: string,
  startAt = 0,
): MatchResult | null {
  for (let start = startAt; start <= input.length; start++) {
    const state: MatchState = {
      input,
      captures: new Array<Capture>(groupCount + 1).fill(null),
    };
    const end = matchNode(ast, state, start, (p) => p);
    if (end !== -1) {
      const groups: (string | undefined)[] = [input.slice(start, end)];
      for (let i = 1; i <= groupCount; i++) {
        const cap = state.captures[i];
        groups.push(cap ? input.slice(cap.start, cap.end) : undefined);
      }
      return { match: input.slice(start, end), index: start, groups };
    }
  }
  return null;
}
