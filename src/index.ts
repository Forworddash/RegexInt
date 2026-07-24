/**
 * RegexInt — a small regex interpreter.
 *
 * Public API. Compile a pattern once, then test/search/match many strings.
 *
 *   import { Regex } from "regexint";
 *   const re = new Regex("a(b+)c");
 *   re.test("abbbc");        // true
 *   re.search("xxabcyy");    // { match: "abc", index: 2, groups: ["abc", "b"] }
 *   re.findAll("a1b22c333"); // finds each \d+ run, etc.
 */

import { parse } from "./parser.js";
import { search, type MatchResult } from "./matcher.js";
import type { Node } from "./ast.js";

export { RegexSyntaxError } from "./parser.js";
export type { MatchResult } from "./matcher.js";
export type { Node } from "./ast.js";

export class Regex {
  private readonly ast: Node;
  private readonly groupCount: number;

  constructor(public readonly source: string) {
    const { ast, groupCount } = parse(source);
    this.ast = ast;
    this.groupCount = groupCount;
  }

  /** True if the pattern matches anywhere in `input`. */
  test(input: string): boolean {
    return search(this.ast, this.groupCount, input) !== null;
  }

  /** Return the first match (with captures), or null. */
  search(input: string): MatchResult | null {
    return search(this.ast, this.groupCount, input);
  }

  /** Return every non-overlapping match, left to right. */
  findAll(input: string): MatchResult[] {
    const results: MatchResult[] = [];
    let from = 0;
    while (from <= input.length) {
      const m = search(this.ast, this.groupCount, input, from);
      if (!m) break;
      results.push(m);
      // Advance past the match; step by 1 on a zero-width match to avoid looping.
      from = m.index + Math.max(1, m.match.length);
    }
    return results;
  }

  /** Expose the parsed AST — handy for teaching / debugging. */
  toAST(): Node {
    return this.ast;
  }
}

/** One-shot convenience matching `RegExp`-like ergonomics. */
export function match(pattern: string, input: string): MatchResult | null {
  return new Regex(pattern).search(input);
}
