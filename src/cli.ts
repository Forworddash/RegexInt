/**
 * Tiny CLI:  tsx src/cli.ts <pattern> <input>
 *
 * Prints whether the pattern matches, the match span, captured groups,
 * and the parsed AST so you can see how the pattern was interpreted.
 */

import { Regex } from "./index.js";

function main(): void {
  const [pattern, input] = process.argv.slice(2);
  if (pattern === undefined || input === undefined) {
    console.error('Usage: tsx src/cli.ts "<pattern>" "<input>"');
    process.exit(2);
  }

  let re: Regex;
  try {
    re = new Regex(pattern);
  } catch (err) {
    console.error(`Syntax error: ${(err as Error).message}`);
    process.exit(1);
  }

  const result = re.search(input);
  console.log(`pattern : ${JSON.stringify(pattern)}`);
  console.log(`input   : ${JSON.stringify(input)}`);
  console.log(`matches : ${result !== null}`);
  if (result) {
    console.log(`match   : ${JSON.stringify(result.match)} at index ${result.index}`);
    result.groups.forEach((g, i) => {
      if (i === 0) return;
      console.log(`group ${i} : ${g === undefined ? "(unmatched)" : JSON.stringify(g)}`);
    });
  }
  console.log("ast     :");
  console.log(JSON.stringify(re.toAST(), null, 2));
}

main();
