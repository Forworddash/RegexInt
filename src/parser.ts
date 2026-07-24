/**
 * Recursive-descent parser: regex source string -> AST.
 *
 * Grammar (lowest to highest precedence):
 *
 *   alternation := sequence ( '|' sequence )*
 *   sequence    := quantified*
 *   quantified  := atom quantifier?
 *   quantifier  := ( '*' | '+' | '?' | '{' n (',' m?)? '}' ) '?'?
 *   atom        := group | charClass | anchor | shorthand | anyChar | char
 *   group       := '(' ( '?:' )? alternation ')'
 *
 * Alternation binds loosest, quantifiers bind tightest — the same precedence
 * real regex engines use, so `ab|cd` is `(ab)|(cd)` and `ab*` is `a(b*)`.
 */

import type {
  Node,
  ClassMember,
  QuantifierNode,
} from "./ast.js";

export class RegexSyntaxError extends Error {
  constructor(message: string, public readonly pos: number) {
    super(`${message} (at position ${pos})`);
    this.name = "RegexSyntaxError";
  }
}

const SHORTHANDS = new Set(["d", "D", "w", "W", "s", "S"]);
const QUANTIFIABLE = new Set([
  "char",
  "anyChar",
  "charClass",
  "shorthand",
  "group",
]);

export class Parser {
  private pos = 0;
  private captureCount = 0;

  constructor(private readonly src: string) {}

  /** Parse the whole pattern and return the root AST node. */
  parse(): Node {
    const node = this.parseAlternation();
    if (this.pos < this.src.length) {
      // The only way to get here is an unmatched ')'.
      throw new RegexSyntaxError(`Unexpected '${this.peek()}'`, this.pos);
    }
    return node;
  }

  /** Number of capturing groups seen — used to size the groups array. */
  get groupCount(): number {
    return this.captureCount;
  }

  // --- grammar rules ---

  private parseAlternation(): Node {
    const options: Node[] = [this.parseSequence()];
    while (this.peek() === "|") {
      this.next();
      options.push(this.parseSequence());
    }
    return options.length === 1 ? options[0]! : { type: "alternation", options };
  }

  private parseSequence(): Node {
    const items: Node[] = [];
    while (this.pos < this.src.length && this.peek() !== "|" && this.peek() !== ")") {
      items.push(this.parseQuantified());
    }
    if (items.length === 1) return items[0]!;
    return { type: "sequence", items };
  }

  private parseQuantified(): Node {
    const atom = this.parseAtom();
    const c = this.peek();
    if (c === "*" || c === "+" || c === "?" || c === "{") {
      // `{` is only a quantifier if it parses as one; otherwise treat as literal.
      if (c === "{" && !this.looksLikeBrace()) return atom;
      return this.parseQuantifier(atom);
    }
    return atom;
  }

  private parseQuantifier(atom: Node): QuantifierNode {
    if (!QUANTIFIABLE.has(atom.type)) {
      throw new RegexSyntaxError(
        `Quantifier applied to nothing`,
        this.pos,
      );
    }
    let min: number;
    let max: number | null;
    const c = this.next();
    if (c === "*") {
      min = 0;
      max = null;
    } else if (c === "+") {
      min = 1;
      max = null;
    } else if (c === "?") {
      min = 0;
      max = 1;
    } else {
      // c === '{' — parse {n}, {n,}, or {n,m}
      ({ min, max } = this.parseBrace());
    }
    const lazy = this.peek() === "?";
    if (lazy) this.next();
    return { type: "quantifier", child: atom, min, max, lazy };
  }

  /** Look ahead to decide whether `{` opens a valid `{n,m}` quantifier. */
  private looksLikeBrace(): boolean {
    const rest = this.src.slice(this.pos);
    return /^\{\d+(,\d*)?\}/.test(rest);
  }

  private parseBrace(): { min: number; max: number | null } {
    const start = this.pos;
    let digits = "";
    while (/\d/.test(this.peek())) digits += this.next();
    if (digits === "") throw new RegexSyntaxError("Expected number in {}", start);
    const min = Number(digits);
    let max: number | null = min;
    if (this.peek() === ",") {
      this.next();
      let maxDigits = "";
      while (/\d/.test(this.peek())) maxDigits += this.next();
      max = maxDigits === "" ? null : Number(maxDigits);
    }
    if (this.next() !== "}") throw new RegexSyntaxError("Expected '}'", this.pos);
    if (max !== null && max < min) {
      throw new RegexSyntaxError("Quantifier {min,max} has max < min", start);
    }
    return { min, max };
  }

  private parseAtom(): Node {
    const c = this.peek();
    switch (c) {
      case "(":
        return this.parseGroup();
      case "[":
        return this.parseCharClass();
      case ".":
        this.next();
        return { type: "anyChar" };
      case "^":
        this.next();
        return { type: "anchor", at: "start" };
      case "$":
        this.next();
        return { type: "anchor", at: "end" };
      case "\\":
        return this.parseEscape();
      case "*":
      case "+":
      case "?":
        throw new RegexSyntaxError(`Nothing to repeat`, this.pos);
      default:
        this.next();
        return { type: "char", value: c };
    }
  }

  private parseGroup(): Node {
    this.next(); // consume '('
    let capturing = true;
    let index: number | null;
    if (this.peek() === "?" && this.src[this.pos + 1] === ":") {
      this.next();
      this.next();
      capturing = false;
      index = null;
    } else {
      index = ++this.captureCount;
    }
    const child = this.parseAlternation();
    if (this.next() !== ")") {
      throw new RegexSyntaxError("Expected ')'", this.pos);
    }
    return { type: "group", capturing, index, child };
  }

  private parseEscape(): Node {
    this.next(); // consume '\'
    if (this.pos >= this.src.length) {
      throw new RegexSyntaxError("Trailing backslash", this.pos);
    }
    const c = this.next();
    if (SHORTHANDS.has(c)) {
      return { type: "shorthand", value: c as "d" | "D" | "w" | "W" | "s" | "S" };
    }
    return { type: "char", value: decodeEscapedChar(c) };
  }

  private parseCharClass(): Node {
    this.next(); // consume '['
    let negated = false;
    if (this.peek() === "^") {
      this.next();
      negated = true;
    }
    const members: ClassMember[] = [];
    // A ']' as the very first member is a literal, matching PCRE behaviour.
    while (this.pos < this.src.length && this.peek() !== "]") {
      members.push(this.parseClassMember());
    }
    if (this.next() !== "]") {
      throw new RegexSyntaxError("Unterminated character class", this.pos);
    }
    return { type: "charClass", negated, members };
  }

  private parseClassMember(): ClassMember {
    let ch = this.readClassChar();
    if (typeof ch !== "string") return ch; // a shorthand like \d
    // Possible range: current char, '-', and a following non-']' char.
    if (this.peek() === "-" && this.src[this.pos + 1] !== "]" && this.pos + 1 < this.src.length) {
      this.next(); // consume '-'
      const to = this.readClassChar();
      if (typeof to !== "string") {
        // `a-\d` is nonsensical; treat '-' as a literal instead.
        return { kind: "char", value: ch };
      }
      if (to.charCodeAt(0) < ch.charCodeAt(0)) {
        throw new RegexSyntaxError("Character class range out of order", this.pos);
      }
      return { kind: "range", from: ch, to };
    }
    return { kind: "char", value: ch };
  }

  /** Read one class element, resolving escapes; returns a shorthand member directly. */
  private readClassChar(): string | ClassMember {
    if (this.peek() === "\\") {
      this.next();
      const c = this.next();
      if (SHORTHANDS.has(c)) {
        return { kind: "shorthand", value: c as "d" | "D" | "w" | "W" | "s" | "S" };
      }
      return decodeEscapedChar(c);
    }
    return this.next();
  }

  // --- low-level cursor helpers ---

  private peek(): string {
    return this.src[this.pos] ?? "";
  }

  private next(): string {
    const c = this.src[this.pos] ?? "";
    this.pos++;
    return c;
  }
}

/** Translate the character after a backslash into the literal it represents. */
function decodeEscapedChar(c: string): string {
  switch (c) {
    case "n":
      return "\n";
    case "t":
      return "\t";
    case "r":
      return "\r";
    case "f":
      return "\f";
    case "v":
      return "\v";
    case "0":
      return "\0";
    default:
      // Escaped metacharacter or ordinary char: the char itself.
      return c;
  }
}

/** Convenience: parse a pattern string into an AST plus its capture count. */
export function parse(pattern: string): { ast: Node; groupCount: number } {
  const p = new Parser(pattern);
  const ast = p.parse();
  return { ast, groupCount: p.groupCount };
}
