/**
 * AST node types for the regex interpreter.
 *
 * A pattern parses into a tree of these nodes. The matcher (see matcher.ts)
 * walks the tree recursively to test an input string.
 */

/** Matches a single literal character, e.g. `a`. */
export interface CharNode {
  type: "char";
  value: string;
}

/** Matches any single character except newline — the `.` metacharacter. */
export interface AnyCharNode {
  type: "anyChar";
}

/** A single member of a character class: either one char or an inclusive range. */
export type ClassMember =
  | { kind: "char"; value: string }
  | { kind: "range"; from: string; to: string }
  | { kind: "shorthand"; value: "d" | "D" | "w" | "W" | "s" | "S" };

/** Matches one character against a set, e.g. `[a-z0-9_]` or `[^abc]`. */
export interface CharClassNode {
  type: "charClass";
  negated: boolean;
  members: ClassMember[];
}

/** A `\d`, `\w`, `\s` (or negated) shorthand used outside a class. */
export interface ShorthandNode {
  type: "shorthand";
  value: "d" | "D" | "w" | "W" | "s" | "S";
}

/** Start-of-string `^` or end-of-string `$` anchor. */
export interface AnchorNode {
  type: "anchor";
  at: "start" | "end";
}

/** A sequence of nodes matched in order, e.g. `abc`. */
export interface SequenceNode {
  type: "sequence";
  items: Node[];
}

/** Alternation `a|b|c` — matches if any branch matches. */
export interface AlternationNode {
  type: "alternation";
  options: Node[];
}

/**
 * A quantifier applied to a child node: `*`, `+`, `?`, or `{min,max}`.
 * `max === null` means unbounded (e.g. `{2,}` or `*`).
 * `lazy` marks the non-greedy form (e.g. `a+?`).
 */
export interface QuantifierNode {
  type: "quantifier";
  child: Node;
  min: number;
  max: number | null;
  lazy: boolean;
}

/** A parenthesised group. `capturing` distinguishes `(...)` from `(?:...)`. */
export interface GroupNode {
  type: "group";
  capturing: boolean;
  /** 1-based capture index, or null for non-capturing groups. */
  index: number | null;
  child: Node;
}

export type Node =
  | CharNode
  | AnyCharNode
  | CharClassNode
  | ShorthandNode
  | AnchorNode
  | SequenceNode
  | AlternationNode
  | QuantifierNode
  | GroupNode;
