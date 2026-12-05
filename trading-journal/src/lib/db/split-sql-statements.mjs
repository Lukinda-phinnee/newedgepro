export function splitSqlStatements(source) {
  const statements = [];
  let start = 0;
  let index = 0;
  let singleQuote = false;
  let escapeString = false;
  let doubleQuote = false;
  let lineComment = false;
  let blockCommentDepth = 0;
  let dollarTag = null;

  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];

    if (lineComment) {
      if (char === "\n") lineComment = false;
      index += 1;
      continue;
    }
    if (blockCommentDepth > 0) {
      if (char === "/" && next === "*") {
        blockCommentDepth += 1;
        index += 2;
      } else if (char === "*" && next === "/") {
        blockCommentDepth -= 1;
        index += 2;
      } else {
        index += 1;
      }
      continue;
    }
    if (dollarTag) {
      if (source.startsWith(dollarTag, index)) {
        index += dollarTag.length;
        dollarTag = null;
      } else {
        index += 1;
      }
      continue;
    }
    if (singleQuote) {
      if (escapeString && char === "\\") {
        index += Math.min(2, source.length - index);
      } else if (char === "'" && next === "'") {
        index += 2;
      } else if (char === "'") {
        singleQuote = false;
        index += 1;
      } else {
        index += 1;
      }
      continue;
    }
    if (doubleQuote) {
      if (char === '"' && next === '"') {
        index += 2;
      } else if (char === '"') {
        doubleQuote = false;
        index += 1;
      } else {
        index += 1;
      }
      continue;
    }

    if (char === "-" && next === "-") {
      lineComment = true;
      index += 2;
      continue;
    }
    if (char === "/" && next === "*") {
      blockCommentDepth = 1;
      index += 2;
      continue;
    }
    if (char === '"') {
      doubleQuote = true;
      index += 1;
      continue;
    }
    if (char === "'") {
      const previous = source[index - 1];
      const beforePrevious = source[index - 2];
      escapeString = (previous === "E" || previous === "e") && (!beforePrevious || !/[\w$]/.test(beforePrevious));
      singleQuote = true;
      index += 1;
      continue;
    }
    if (char === "$") {
      const tag = source.slice(index).match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/)?.[0];
      if (tag) {
        dollarTag = tag;
        index += tag.length;
        continue;
      }
    }
    if (char === ";") {
      const statement = source.slice(start, index).trim();
      if (statement) statements.push(statement);
      start = index + 1;
    }
    index += 1;
  }

  if (singleQuote || doubleQuote || blockCommentDepth > 0 || dollarTag) {
    throw new Error("SQL input contains an unterminated quote, comment, or dollar-quoted block.");
  }
  const remainder = source.slice(start).trim();
  if (remainder) statements.push(remainder);
  return statements;
}
