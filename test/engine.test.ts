/**
 * Test suite. Run with:  npm test   (uses tsx, no build step needed)
 *
 * Each case is checked against Node's built-in RegExp where behaviour should
 * agree, plus a few targeted cases for captures and edge conditions.
 */

import { Regex, match, RegexSyntaxError } from "../src/index.js";

let passed = 0;
let failed = 0;

function assert(cond: boolean, label: string): void {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error(`  FAIL: ${label}`);
  }
}

function eq<T>(actual: T, expected: T, label: string): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) console.error(`  FAIL: ${label}\n    expected ${JSON.stringify(expected)}\n    got      ${JSON.stringify(actual)}`);
  ok ? passed++ : failed++;
}

/** Cross-check test(): our engine vs the native RegExp on the same pattern. */
function agrees(pattern: string, input: string): void {
  const ours = new Regex(pattern).test(input);
  const native = new RegExp(pattern).test(input);
  assert(ours === native, `test("${pattern}", "${input}") => ${ours}, native ${native}`);
}

// --- literals & concatenation ---
agrees("abc", "abc");
agrees("abc", "xabcx");
agrees("abc", "ab");

// --- '.' any char ---
agrees("a.c", "abc");
agrees("a.c", "a\nc");
agrees("a.c", "ac");

// --- alternation & precedence ---
agrees("ab|cd", "cd");
agrees("ab|cd", "ad");
agrees("^(cat|dog|bird)$", "dog");
agrees("^(cat|dog|bird)$", "fish");

// --- quantifiers ---
agrees("a*", "");
agrees("a*b", "aaab");
agrees("a+b", "b");
agrees("colou?r", "color");
agrees("colou?r", "colour");
agrees("a{2,3}", "a");
agrees("a{2,3}", "aa");
agrees("^a{2,3}$", "aaaa");
agrees("^a{2,}$", "aaaaaa");
agrees("^a{3}$", "aaa");

// --- greedy vs lazy ---
eq(match("a.*c", "axcxc")?.match, "axcxc", "greedy .* spans to last c");
eq(match("a.*?c", "axcxc")?.match, "axc", "lazy .*? stops at first c");

// --- character classes ---
agrees("[abc]+", "cabbage");
agrees("[^abc]", "a");
agrees("[a-z]+", "Hello");
agrees("[0-9]{3}", "42");
agrees("[0-9]{3}", "425");
agrees("[-a]", "-");           // leading '-' is literal
agrees("[a-]", "-");           // trailing '-' is literal

// --- shorthands ---
agrees("\\d+", "abc123");
agrees("\\w+", "  hi_there ");
agrees("\\s", "nospacehere");
agrees("[\\d.]+", "3.14");

// --- anchors ---
agrees("^abc$", "abc");
agrees("^abc$", "abc ");
agrees("^$", "");

// --- escaped metacharacters ---
agrees("a\\.b", "a.b");
agrees("a\\.b", "axb");
agrees("\\(\\)", "()");
agrees("1\\+1", "1+1");

// --- captures ---
eq(match("a(b+)c", "abbbc")?.groups, ["abbbc", "bbb"], "single capture");
eq(match("(a)(b)(c)", "abc")?.groups, ["abc", "a", "b", "c"], "three captures");
eq(match("(?:ab)+", "ababab")?.groups, ["ababab"], "non-capturing group");
eq(match("(\\d+)-(\\d+)", "10-25")?.groups, ["10-25", "10", "25"], "two number captures");
eq(match("(a)|(b)", "b")?.groups, ["b", undefined, "b"], "unmatched branch is undefined");

// --- search index & findAll ---
eq(new Regex("\\d+").search("ab12cd345")?.index, 2, "search index");
eq(new Regex("\\d+").findAll("a1b22c333").map((m) => m.match), ["1", "22", "333"], "findAll numbers");
eq(new Regex("a").findAll("aaa").length, 3, "findAll non-overlapping");

// --- nested groups & backtracking ---
agrees("(ab)+c", "ababc");
agrees("(a|ab)(c|bcd)", "abcd");
agrees("^(a+)+$", "aaaa");     // classic nested quantifier, must still terminate

// --- syntax errors ---
function throwsSyntax(pattern: string): void {
  try {
    new Regex(pattern);
    assert(false, `expected syntax error for "${pattern}"`);
  } catch (e) {
    assert(e instanceof RegexSyntaxError, `syntax error type for "${pattern}"`);
  }
}
throwsSyntax("(abc");
throwsSyntax("abc)");
throwsSyntax("a{2,1}");
throwsSyntax("[abc");
throwsSyntax("*abc");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
