import { Decimal } from "./decimal.js";

export const MAX_EXPRESSION_LENGTH = 2000;
export const MAX_EXPRESSION_AST_DEPTH = 20;

export class ExpressionSyntaxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExpressionSyntaxError";
  }
}

export class ExpressionEvaluationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExpressionEvaluationError";
  }
}

export class RuleCycleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuleCycleError";
  }
}

export type ExpressionAst =
  | { type: "number"; value: string }
  | { type: "string"; value: string }
  | { type: "boolean"; value: boolean }
  | { type: "null" }
  | { type: "field"; name: string }
  | { type: "unary"; op: "!" | "-" | "+"; arg: ExpressionAst }
  | {
      type: "binary";
      op: "*" | "/" | "+" | "-" | "<" | "<=" | ">" | ">=" | "==" | "!=" | "&&" | "||";
      left: ExpressionAst;
      right: ExpressionAst;
    }
  | { type: "ternary"; cond: ExpressionAst; whenTrue: ExpressionAst; whenFalse: ExpressionAst }
  | { type: "call"; name: string; args: ExpressionAst[] };

type TokenKind =
  | "number"
  | "string"
  | "boolean"
  | "null"
  | "ident"
  | "op"
  | "lparen"
  | "rparen"
  | "comma"
  | "question"
  | "colon"
  | "eof";

interface Token {
  kind: TokenKind;
  value: string;
  pos: number;
}

const FIELD_IDENT_RE = /^[a-z][a-z0-9_]*$/;
const CALL_IDENT_RE = /^[a-z][a-zA-Z0-9_]*$/;
const DECIMAL_STRING_RE = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9";
}

function isIdentStart(ch: string): boolean {
  return (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || isDigit(ch);
}

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < source.length) {
    const ch = source[i];
    if (ch === undefined) break;

    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i += 1;
      continue;
    }

    if (ch === "(") {
      tokens.push({ kind: "lparen", value: "(", pos: i });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ kind: "rparen", value: ")", pos: i });
      i += 1;
      continue;
    }
    if (ch === ",") {
      tokens.push({ kind: "comma", value: ",", pos: i });
      i += 1;
      continue;
    }
    if (ch === "?") {
      tokens.push({ kind: "question", value: "?", pos: i });
      i += 1;
      continue;
    }
    if (ch === ":") {
      tokens.push({ kind: "colon", value: ":", pos: i });
      i += 1;
      continue;
    }

    // Two-character operators
    const two = source.slice(i, i + 2);
    if (
      two === "==" ||
      two === "!=" ||
      two === "<=" ||
      two === ">=" ||
      two === "&&" ||
      two === "||"
    ) {
      tokens.push({ kind: "op", value: two, pos: i });
      i += 2;
      continue;
    }

    // Single-character operators
    if (
      ch === "+" ||
      ch === "-" ||
      ch === "*" ||
      ch === "/" ||
      ch === "<" ||
      ch === ">" ||
      ch === "!"
    ) {
      tokens.push({ kind: "op", value: ch, pos: i });
      i += 1;
      continue;
    }

    // String literals
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i += 1;
      let str = "";
      let closed = false;
      while (i < source.length) {
        const c = source[i];
        if (c === undefined) break;
        if (c === "\\") {
          const next = source[i + 1];
          if (next === undefined) {
            throw new ExpressionSyntaxError(`Unterminated escape sequence at position ${i}`);
          }
          if (next === "n") str += "\n";
          else if (next === "t") str += "\t";
          else if (next === "r") str += "\r";
          else str += next;
          i += 2;
          continue;
        }
        if (c === quote) {
          closed = true;
          i += 1;
          break;
        }
        str += c;
        i += 1;
      }
      if (!closed) {
        throw new ExpressionSyntaxError(`Unterminated string literal at position ${start}`);
      }
      tokens.push({ kind: "string", value: str, pos: start });
      continue;
    }

    // Numeric literals (digits or .digits)
    if (isDigit(ch) || (ch === "." && isDigit(source[i + 1] ?? ""))) {
      const start = i;
      let hasDot = false;
      while (i < source.length) {
        const c = source[i];
        if (c === undefined) break;
        if (isDigit(c)) {
          i += 1;
        } else if (c === "." && !hasDot) {
          hasDot = true;
          i += 1;
        } else {
          break;
        }
      }
      const raw = source.slice(start, i);
      if (raw.endsWith(".")) {
        throw new ExpressionSyntaxError(`Invalid numeric literal "${raw}" at position ${start}`);
      }
      tokens.push({ kind: "number", value: raw, pos: start });
      continue;
    }

    // Identifiers and keywords
    if (isIdentStart(ch)) {
      const start = i;
      i += 1;
      while (i < source.length && isIdentPart(source[i] ?? "")) {
        i += 1;
      }
      const ident = source.slice(start, i);
      if (ident === "true" || ident === "false") {
        tokens.push({ kind: "boolean", value: ident, pos: start });
      } else if (ident === "null") {
        tokens.push({ kind: "null", value: ident, pos: start });
      } else {
        tokens.push({ kind: "ident", value: ident, pos: start });
      }
      continue;
    }

    throw new ExpressionSyntaxError(`Unexpected character "${ch}" at position ${i}`);
  }

  tokens.push({ kind: "eof", value: "", pos: source.length });
  return tokens;
}

class Parser {
  private pos = 0;

  constructor(private readonly tokens: readonly Token[]) {}

  private peek(): Token {
    return this.tokens[this.pos] ?? { kind: "eof", value: "", pos: -1 };
  }

  private consume(): Token {
    const tok = this.peek();
    if (tok.kind !== "eof") {
      this.pos += 1;
    }
    return tok;
  }

  private expect(kind: TokenKind, expectedDesc: string): Token {
    const tok = this.peek();
    if (tok.kind !== kind) {
      throw new ExpressionSyntaxError(
        `Expected ${expectedDesc} at position ${tok.pos}, got "${tok.value || "EOF"}"`,
      );
    }
    return this.consume();
  }

  parse(): ExpressionAst {
    const ast = this.parseTernary();
    const trailing = this.peek();
    if (trailing.kind !== "eof") {
      throw new ExpressionSyntaxError(
        `Unexpected token "${trailing.value}" at position ${trailing.pos}`,
      );
    }
    const depth = computeAstDepth(ast);
    if (depth > MAX_EXPRESSION_AST_DEPTH) {
      throw new ExpressionSyntaxError(
        `Expression exceeds maximum AST depth of ${MAX_EXPRESSION_AST_DEPTH}`,
      );
    }
    return ast;
  }

  private parseTernary(): ExpressionAst {
    const cond = this.parseOr();
    if (this.peek().kind === "question") {
      this.consume();
      const whenTrue = this.parseTernary();
      this.expect("colon", "':'");
      const whenFalse = this.parseTernary();
      return { type: "ternary", cond, whenTrue, whenFalse };
    }
    return cond;
  }

  private parseOr(): ExpressionAst {
    let left = this.parseAnd();
    while (this.peek().kind === "op" && this.peek().value === "||") {
      this.consume();
      const right = this.parseAnd();
      left = { type: "binary", op: "||", left, right };
    }
    return left;
  }

  private parseAnd(): ExpressionAst {
    let left = this.parseEquality();
    while (this.peek().kind === "op" && this.peek().value === "&&") {
      this.consume();
      const right = this.parseEquality();
      left = { type: "binary", op: "&&", left, right };
    }
    return left;
  }

  private parseEquality(): ExpressionAst {
    let left = this.parseComparison();
    while (
      this.peek().kind === "op" &&
      (this.peek().value === "==" || this.peek().value === "!=")
    ) {
      const op = this.consume().value as "==" | "!=";
      const right = this.parseComparison();
      left = { type: "binary", op, left, right };
    }
    return left;
  }

  private parseComparison(): ExpressionAst {
    let left = this.parseAdditive();
    while (
      this.peek().kind === "op" &&
      (this.peek().value === "<" ||
        this.peek().value === "<=" ||
        this.peek().value === ">" ||
        this.peek().value === ">=")
    ) {
      const op = this.consume().value as "<" | "<=" | ">" | ">=";
      const right = this.parseAdditive();
      left = { type: "binary", op, left, right };
    }
    return left;
  }

  private parseAdditive(): ExpressionAst {
    let left = this.parseMultiplicative();
    while (this.peek().kind === "op" && (this.peek().value === "+" || this.peek().value === "-")) {
      const op = this.consume().value as "+" | "-";
      const right = this.parseMultiplicative();
      left = { type: "binary", op, left, right };
    }
    return left;
  }

  private parseMultiplicative(): ExpressionAst {
    let left = this.parseUnary();
    while (this.peek().kind === "op" && (this.peek().value === "*" || this.peek().value === "/")) {
      const op = this.consume().value as "*" | "/";
      const right = this.parseUnary();
      left = { type: "binary", op, left, right };
    }
    return left;
  }

  private parseUnary(): ExpressionAst {
    const tok = this.peek();
    if (tok.kind === "op" && (tok.value === "!" || tok.value === "-" || tok.value === "+")) {
      this.consume();
      const arg = this.parseUnary();
      return { type: "unary", op: tok.value, arg };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ExpressionAst {
    const tok = this.peek();
    if (tok.kind === "number") {
      this.consume();
      return { type: "number", value: tok.value };
    }
    if (tok.kind === "string") {
      this.consume();
      return { type: "string", value: tok.value };
    }
    if (tok.kind === "boolean") {
      this.consume();
      return { type: "boolean", value: tok.value === "true" };
    }
    if (tok.kind === "null") {
      this.consume();
      return { type: "null" };
    }
    if (tok.kind === "ident") {
      this.consume();
      if (this.peek().kind === "lparen") {
        if (!CALL_IDENT_RE.test(tok.value)) {
          throw new ExpressionSyntaxError(
            `Invalid function name "${tok.value}" at position ${tok.pos}`,
          );
        }
        this.consume(); // '('
        const args: ExpressionAst[] = [];
        if (this.peek().kind !== "rparen") {
          args.push(this.parseTernary());
          while (this.peek().kind === "comma") {
            this.consume();
            args.push(this.parseTernary());
          }
        }
        this.expect("rparen", "')'");
        return { type: "call", name: tok.value, args };
      }
      if (!FIELD_IDENT_RE.test(tok.value)) {
        throw new ExpressionSyntaxError(
          `Invalid field identifier "${tok.value}" at position ${tok.pos}`,
        );
      }
      return { type: "field", name: tok.value };
    }
    if (tok.kind === "lparen") {
      this.consume();
      const expr = this.parseTernary();
      this.expect("rparen", "')'");
      return expr;
    }

    throw new ExpressionSyntaxError(
      `Unexpected token "${tok.value || "EOF"}" at position ${tok.pos}`,
    );
  }
}

function computeAstDepth(node: ExpressionAst): number {
  switch (node.type) {
    case "number":
    case "string":
    case "boolean":
    case "null":
    case "field":
      return 1;
    case "unary":
      return 1 + computeAstDepth(node.arg);
    case "binary":
      return 1 + Math.max(computeAstDepth(node.left), computeAstDepth(node.right));
    case "ternary":
      return (
        1 +
        Math.max(
          computeAstDepth(node.cond),
          computeAstDepth(node.whenTrue),
          computeAstDepth(node.whenFalse),
        )
      );
    case "call": {
      let maxArg = 0;
      for (const arg of node.args) {
        const d = computeAstDepth(arg);
        if (d > maxArg) maxArg = d;
      }
      return 1 + maxArg;
    }
  }
}

export function parseExpression(source: string): ExpressionAst {
  if (typeof source !== "string") {
    throw new ExpressionSyntaxError("Expression must be a string");
  }
  if (source.length > MAX_EXPRESSION_LENGTH) {
    throw new ExpressionSyntaxError(
      `Expression exceeds maximum length of ${MAX_EXPRESSION_LENGTH} characters`,
    );
  }
  if (source.trim().length === 0) {
    throw new ExpressionSyntaxError("Expression cannot be empty");
  }
  const tokens = tokenize(source);
  return new Parser(tokens).parse();
}

type EvalValue = Decimal | string | boolean | null;

function isTruthy(val: EvalValue): boolean {
  if (val === null) return false;
  if (typeof val === "boolean") return val;
  if (val instanceof Decimal) return !val.isZero();
  return val.length > 0;
}

function toDecimal(val: EvalValue, context: string): Decimal {
  if (val instanceof Decimal) {
    return val;
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (DECIMAL_STRING_RE.test(trimmed)) {
      return new Decimal(trimmed);
    }
  }
  throw new ExpressionEvaluationError(`Expected numeric value for ${context}`);
}

function tryToDecimal(val: EvalValue): Decimal | null {
  if (val instanceof Decimal) return val;
  if (typeof val === "string" && DECIMAL_STRING_RE.test(val.trim())) {
    return new Decimal(val.trim());
  }
  return null;
}

function toEvalValue(raw: unknown): EvalValue {
  if (raw === null || raw === undefined) return null;
  if (raw instanceof Decimal) return raw;
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) {
      throw new ExpressionEvaluationError("Non-finite number in record");
    }
    return new Decimal(raw);
  }
  if (typeof raw === "string") return raw;
  return String(raw);
}

function toStringArg(val: EvalValue): string {
  if (val === null) return "";
  if (val instanceof Decimal) return val.toString();
  if (typeof val === "boolean") return val ? "true" : "false";
  return val;
}

function evaluateBuiltin(name: string, args: EvalValue[]): EvalValue {
  switch (name) {
    case "round": {
      if (args.length < 1 || args.length > 2) {
        throw new ExpressionEvaluationError("round() expects 1 or 2 arguments");
      }
      const val = toDecimal(args[0] ?? null, "round()");
      let scale = 0;
      if (args.length === 2) {
        const scaleDec = toDecimal(args[1] ?? null, "round() scale");
        const parsed = Number(scaleDec.toString());
        if (!Number.isInteger(parsed) || parsed < 0 || parsed > 38) {
          throw new ExpressionEvaluationError(`Invalid round() scale: ${scaleDec.toString()}`);
        }
        scale = parsed;
      }
      return val.round(scale, "HALF_UP");
    }
    case "abs": {
      if (args.length !== 1) {
        throw new ExpressionEvaluationError("abs() expects 1 argument");
      }
      return toDecimal(args[0] ?? null, "abs()").abs();
    }
    case "min": {
      if (args.length < 1) {
        throw new ExpressionEvaluationError("min() expects at least 1 argument");
      }
      return Decimal.min(args.map((a) => toDecimal(a, "min()")));
    }
    case "max": {
      if (args.length < 1) {
        throw new ExpressionEvaluationError("max() expects at least 1 argument");
      }
      return Decimal.max(args.map((a) => toDecimal(a, "max()")));
    }
    case "coalesce": {
      for (const arg of args) {
        if (arg !== null && arg !== "") {
          return arg;
        }
      }
      return null;
    }
    case "isEmpty": {
      if (args.length !== 1) {
        throw new ExpressionEvaluationError("isEmpty() expects 1 argument");
      }
      const val = args[0] ?? null;
      return val === null || (typeof val === "string" && val.length === 0);
    }
    case "concat": {
      return args.map(toStringArg).join("");
    }
    case "lower": {
      if (args.length !== 1) {
        throw new ExpressionEvaluationError("lower() expects 1 argument");
      }
      return toStringArg(args[0] ?? null).toLowerCase();
    }
    case "upper": {
      if (args.length !== 1) {
        throw new ExpressionEvaluationError("upper() expects 1 argument");
      }
      return toStringArg(args[0] ?? null).toUpperCase();
    }
    case "len": {
      if (args.length !== 1) {
        throw new ExpressionEvaluationError("len() expects 1 argument");
      }
      return new Decimal(toStringArg(args[0] ?? null).length);
    }
    default:
      throw new ExpressionEvaluationError(`Unknown function "${name}"`);
  }
}

export const ROLLUP_FUNCTIONS = [
  "sumLines",
  "countLines",
  "avgLines",
  "minLines",
  "maxLines",
] as const;

export type RollupFunctionName = (typeof ROLLUP_FUNCTIONS)[number];

export interface EvaluateOptions {
  linesByField?: Record<string, readonly Record<string, unknown>[]>;
}

const ROLLUP_FUNCTION_SET = new Set<string>(ROLLUP_FUNCTIONS);

export function isRollupFunction(name: string): name is RollupFunctionName {
  return ROLLUP_FUNCTION_SET.has(name);
}

function extractRollupArgName(node: ExpressionAst | undefined, context: string): string {
  if (!node) {
    throw new ExpressionEvaluationError(`Missing argument for ${context}`);
  }
  if (node.type === "field") {
    return node.name;
  }
  if (node.type === "string" && FIELD_IDENT_RE.test(node.value)) {
    return node.value;
  }
  throw new ExpressionEvaluationError(`Expected field identifier for ${context}`);
}

function evaluateRollupCall(
  name: RollupFunctionName,
  args: readonly ExpressionAst[],
  options?: EvaluateOptions,
): EvalValue {
  if (name === "countLines") {
    if (args.length !== 1) {
      throw new ExpressionEvaluationError("countLines() expects 1 argument");
    }
    const o2mField = extractRollupArgName(args[0], "countLines()");
    const lines = options?.linesByField?.[o2mField];
    return new Decimal(lines ? lines.length : 0);
  }

  if (args.length !== 2) {
    throw new ExpressionEvaluationError(`${name}() expects 2 arguments`);
  }
  const o2mField = extractRollupArgName(args[0], `${name}()`);
  const childField = extractRollupArgName(args[1], `${name}()`);
  const lines = options?.linesByField?.[o2mField] ?? [];

  if (name === "sumLines") {
    let total = new Decimal(0);
    for (const line of lines) {
      const dec = tryToDecimal(toEvalValue(line[childField]));
      if (dec !== null) {
        total = total.add(dec);
      }
    }
    return total;
  }

  const values: Decimal[] = [];
  for (const line of lines) {
    const dec = tryToDecimal(toEvalValue(line[childField]));
    if (dec !== null) {
      values.push(dec);
    }
  }

  if (values.length === 0) {
    return null;
  }

  if (name === "minLines") {
    return Decimal.min(values);
  }
  if (name === "maxLines") {
    return Decimal.max(values);
  }

  // avgLines
  let sum = new Decimal(0);
  for (const v of values) {
    sum = sum.add(v);
  }
  return sum.div(new Decimal(values.length));
}

function evaluateNode(
  node: ExpressionAst,
  record: Record<string, unknown>,
  options?: EvaluateOptions,
): EvalValue {
  switch (node.type) {
    case "number":
      return new Decimal(node.value);
    case "string":
      return node.value;
    case "boolean":
      return node.value;
    case "null":
      return null;
    case "field":
      return toEvalValue(record[node.name]);
    case "unary": {
      const arg = evaluateNode(node.arg, record, options);
      if (node.op === "!") {
        return !isTruthy(arg);
      }
      const num = toDecimal(arg, `unary '${node.op}'`);
      return node.op === "-" ? num.neg() : num;
    }
    case "binary": {
      if (node.op === "&&") {
        const left = evaluateNode(node.left, record, options);
        if (!isTruthy(left)) return false;
        return isTruthy(evaluateNode(node.right, record, options));
      }
      if (node.op === "||") {
        const left = evaluateNode(node.left, record, options);
        if (isTruthy(left)) return true;
        return isTruthy(evaluateNode(node.right, record, options));
      }

      const left = evaluateNode(node.left, record, options);
      const right = evaluateNode(node.right, record, options);

      if (node.op === "==" || node.op === "!=") {
        let eq: boolean;
        if (left === null || right === null) {
          eq = left === right;
        } else if (typeof left === "boolean" || typeof right === "boolean") {
          eq = left === right;
        } else if (left instanceof Decimal || right instanceof Decimal) {
          const lDec = tryToDecimal(left);
          const rDec = tryToDecimal(right);
          eq = lDec !== null && rDec !== null && lDec.eq(rDec);
        } else {
          eq = left === right;
        }
        return node.op === "==" ? eq : !eq;
      }

      const lNum = toDecimal(left, `operator '${node.op}'`);
      const rNum = toDecimal(right, `operator '${node.op}'`);

      switch (node.op) {
        case "+":
          return lNum.add(rNum);
        case "-":
          return lNum.sub(rNum);
        case "*":
          return lNum.mul(rNum);
        case "/": {
          if (rNum.isZero()) {
            throw new ExpressionEvaluationError("Division by zero");
          }
          return lNum.div(rNum);
        }
        case "<":
          return lNum.lt(rNum);
        case "<=":
          return lNum.lte(rNum);
        case ">":
          return lNum.gt(rNum);
        case ">=":
          return lNum.gte(rNum);
      }
      break;
    }
    case "ternary": {
      const cond = evaluateNode(node.cond, record, options);
      return isTruthy(cond)
        ? evaluateNode(node.whenTrue, record, options)
        : evaluateNode(node.whenFalse, record, options);
    }
    case "call": {
      if (isRollupFunction(node.name)) {
        return evaluateRollupCall(node.name, node.args, options);
      }
      const evaluatedArgs = node.args.map((arg) => evaluateNode(arg, record, options));
      return evaluateBuiltin(node.name, evaluatedArgs);
    }
  }
}

export type ExpressionResult = string | boolean | null;

export function evaluateExpression(
  sourceOrAst: string | ExpressionAst,
  record: Record<string, unknown>,
  options?: EvaluateOptions,
): ExpressionResult {
  const ast = typeof sourceOrAst === "string" ? parseExpression(sourceOrAst) : sourceOrAst;
  const result = evaluateNode(ast, record, options);
  if (result instanceof Decimal) {
    return result.toString();
  }
  return result;
}

export function extractExpressionFieldRefs(sourceOrAst: string | ExpressionAst): string[] {
  const ast = typeof sourceOrAst === "string" ? parseExpression(sourceOrAst) : sourceOrAst;
  const refs = new Set<string>();

  function walk(node: ExpressionAst): void {
    switch (node.type) {
      case "number":
      case "string":
      case "boolean":
      case "null":
        return;
      case "field":
        refs.add(node.name);
        return;
      case "unary":
        walk(node.arg);
        return;
      case "binary":
        walk(node.left);
        walk(node.right);
        return;
      case "ternary":
        walk(node.cond);
        walk(node.whenTrue);
        walk(node.whenFalse);
        return;
      case "call":
        if (isRollupFunction(node.name)) {
          const firstArg = node.args[0];
          if (firstArg?.type === "field") {
            refs.add(firstArg.name);
          } else if (firstArg?.type === "string" && FIELD_IDENT_RE.test(firstArg.value)) {
            refs.add(firstArg.value);
          }
          return;
        }
        for (const arg of node.args) {
          walk(arg);
        }
        return;
    }
  }

  walk(ast);
  return [...refs];
}

export interface SortableRule {
  name: string;
  targetField?: string | null;
  expression: string;
  conditionExpr?: string | null;
  watchField?: string | null;
}

export function topologicalSortRules<T extends SortableRule>(rules: readonly T[]): T[] {
  if (rules.length === 0) {
    return [];
  }

  const byTargetField = new Map<string, number[]>();
  for (let i = 0; i < rules.length; i += 1) {
    const rule = rules[i];
    if (!rule?.targetField) continue;
    const list = byTargetField.get(rule.targetField) ?? [];
    list.push(i);
    byTargetField.set(rule.targetField, list);
  }

  const adj: Array<Set<number>> = Array.from({ length: rules.length }, () => new Set<number>());
  const inDegree = new Array<number>(rules.length).fill(0);

  for (let i = 0; i < rules.length; i += 1) {
    const rule = rules[i];
    if (!rule) continue;
    const refs = new Set<string>(extractExpressionFieldRefs(rule.expression));
    if (rule.conditionExpr && rule.conditionExpr.trim().length > 0) {
      for (const r of extractExpressionFieldRefs(rule.conditionExpr)) {
        refs.add(r);
      }
    }
    if (rule.watchField && rule.watchField.trim().length > 0) {
      refs.add(rule.watchField);
    }

    for (const ref of refs) {
      const producers = byTargetField.get(ref);
      if (!producers) continue;
      for (const p of producers) {
        if (p === i) {
          throw new RuleCycleError(
            `Rule "${rule.name}" has a circular self-dependency on field "${ref}"`,
          );
        }
        const edges = adj[p];
        if (edges && !edges.has(i)) {
          edges.add(i);
          inDegree[i] = (inDegree[i] ?? 0) + 1;
        }
      }
    }
  }

  const ready: number[] = [];
  for (let i = 0; i < rules.length; i += 1) {
    if ((inDegree[i] ?? 0) === 0) {
      ready.push(i);
    }
  }
  const sortReady = (): void => {
    ready.sort((a, b) => (rules[a]?.name ?? "").localeCompare(rules[b]?.name ?? ""));
  };
  sortReady();

  const sorted: T[] = [];
  while (ready.length > 0) {
    const idx = ready.shift();
    if (idx === undefined) break;
    const rule = rules[idx];
    if (rule) {
      sorted.push(rule);
    }
    const dependents = adj[idx];
    if (dependents) {
      for (const dep of dependents) {
        const nextDeg = (inDegree[dep] ?? 0) - 1;
        inDegree[dep] = nextDeg;
        if (nextDeg === 0) {
          ready.push(dep);
        }
      }
      sortReady();
    }
  }

  if (sorted.length !== rules.length) {
    throw new RuleCycleError("Circular dependency detected among rules");
  }

  return sorted;
}
