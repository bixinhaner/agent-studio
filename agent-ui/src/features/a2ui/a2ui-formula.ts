/**
 * A small, safe arithmetic language for the A2UI `Calculator` component.
 *
 * Formulas come from model output, so they are parsed here instead of being
 * evaluated as JavaScript: only numbers, variables, + - * / ^ %, comparisons,
 * parentheses and the functions below exist. Length and nesting are capped.
 *
 *   20 * log10(d) + 20 * log10(f) + 32.45
 *   if(rx >= sens, 1, 0)      round(x, 2)      max(a, b, c)
 */

export type FormulaNode =
  | { type: "num"; value: number }
  | { type: "var"; name: string }
  | { type: "unary"; op: "-" | "+" | "!"; arg: FormulaNode }
  | { type: "binary"; op: string; left: FormulaNode; right: FormulaNode }
  | { type: "call"; name: string; args: FormulaNode[] };

const MAX_LENGTH = 600;
const MAX_DEPTH = 40;

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

const deg = (x: number) => (x * Math.PI) / 180;

const FUNCTIONS: Record<string, { min: number; max: number; fn: (...args: number[]) => number }> = {
  abs: { min: 1, max: 1, fn: Math.abs },
  sqrt: { min: 1, max: 1, fn: Math.sqrt },
  cbrt: { min: 1, max: 1, fn: Math.cbrt },
  exp: { min: 1, max: 1, fn: Math.exp },
  ln: { min: 1, max: 1, fn: Math.log },
  log: { min: 1, max: 2, fn: (x, base) => (base === undefined ? Math.log10(x) : Math.log(x) / Math.log(base)) },
  log10: { min: 1, max: 1, fn: Math.log10 },
  log2: { min: 1, max: 1, fn: Math.log2 },
  pow: { min: 2, max: 2, fn: Math.pow },
  min: { min: 1, max: 20, fn: Math.min },
  max: { min: 1, max: 20, fn: Math.max },
  floor: { min: 1, max: 1, fn: Math.floor },
  ceil: { min: 1, max: 1, fn: Math.ceil },
  round: {
    min: 1,
    max: 2,
    fn: (x, digits = 0) => {
      const factor = 10 ** Math.max(0, Math.min(10, Math.trunc(digits)));
      return Math.round(x * factor) / factor;
    }
  },
  clamp: { min: 3, max: 3, fn: (x, lo, hi) => Math.min(hi, Math.max(lo, x)) },
  sin: { min: 1, max: 1, fn: (x) => Math.sin(deg(x)) },
  cos: { min: 1, max: 1, fn: (x) => Math.cos(deg(x)) },
  tan: { min: 1, max: 1, fn: (x) => Math.tan(deg(x)) },
  atan: { min: 1, max: 1, fn: (x) => (Math.atan(x) * 180) / Math.PI },
  // dB helpers, common in RF work.
  db: { min: 1, max: 1, fn: (x) => 10 * Math.log10(x) },
  undb: { min: 1, max: 1, fn: (x) => 10 ** (x / 10) },
  dbm2mw: { min: 1, max: 1, fn: (x) => 10 ** (x / 10) },
  mw2dbm: { min: 1, max: 1, fn: (x) => 10 * Math.log10(x) },
  if: { min: 3, max: 3, fn: (cond, a, b) => (cond ? a : b) }
};

export const FORMULA_FUNCTION_NAMES = Object.keys(FUNCTIONS);

type Token = { kind: "num"; value: number } | { kind: "id"; value: string } | { kind: "op"; value: string };

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    const number = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(source.slice(index));
    if (number) {
      tokens.push({ kind: "num", value: Number(number[0]) });
      index += number[0].length;
      continue;
    }
    const identifier = /^[A-Za-z_一-鿿][A-Za-z0-9_一-鿿]*/.exec(source.slice(index));
    if (identifier) {
      tokens.push({ kind: "id", value: identifier[0] });
      index += identifier[0].length;
      continue;
    }
    const operator = /^(<=|>=|==|!=|&&|\|\||\*\*|[-+*/^%(),<>!×÷])/.exec(source.slice(index));
    if (operator) {
      const value = operator[0] === "**" ? "^" : operator[0] === "×" ? "*" : operator[0] === "÷" ? "/" : operator[0];
      tokens.push({ kind: "op", value });
      index += operator[0].length;
      continue;
    }
    throw new Error(`公式中有无法识别的字符「${char}」`);
  }
  return tokens;
}

const BINARY_LEVELS: string[][] = [["||"], ["&&"], ["==", "!="], ["<", "<=", ">", ">="], ["+", "-"], ["*", "/", "%"]];

/** Parses a formula; throws an Error with a readable message. */
export function parseFormula(source: string): FormulaNode {
  if (typeof source !== "string" || !source.trim()) throw new Error("公式为空");
  if (source.length > MAX_LENGTH) throw new Error(`公式超过 ${MAX_LENGTH} 个字符`);
  const tokens = tokenize(source);
  let position = 0;
  let depth = 0;

  const peek = () => tokens[position];
  const opAt = (): string | undefined => {
    const token = peek();
    return token?.kind === "op" ? token.value : undefined;
  };
  const isOp = (value: string) => opAt() === value;
  const expect = (value: string) => {
    if (!isOp(value)) throw new Error(`公式缺少「${value}」`);
    position += 1;
  };

  const parseBinary = (level: number): FormulaNode => {
    if (level >= BINARY_LEVELS.length) return parseUnary();
    let left = parseBinary(level + 1);
    let op: string | undefined;
    while ((op = opAt()) !== undefined && BINARY_LEVELS[level].includes(op)) {
      position += 1;
      left = { type: "binary", op, left, right: parseBinary(level + 1) };
    }
    return left;
  };

  const parseUnary = (): FormulaNode => {
    if (isOp("-") || isOp("+") || isOp("!")) {
      const op = opAt() as "-" | "+" | "!";
      position += 1;
      return { type: "unary", op, arg: parseUnary() };
    }
    return parsePower();
  };

  // Right-associative, binds tighter than unary minus on its left: -2^2 = -4.
  const parsePower = (): FormulaNode => {
    const base = parsePrimary();
    if (isOp("^")) {
      position += 1;
      return { type: "binary", op: "^", left: base, right: parseUnary() };
    }
    return base;
  };

  const parsePrimary = (): FormulaNode => {
    const token = peek();
    if (!token) throw new Error("公式不完整");
    if (token.kind === "num") {
      position += 1;
      return { type: "num", value: token.value };
    }
    if (token.kind === "id") {
      position += 1;
      if (isOp("(")) {
        const name = token.value.toLowerCase();
        if (!FUNCTIONS[name]) throw new Error(`不支持的函数「${token.value}」`);
        position += 1;
        const args: FormulaNode[] = [];
        if (!isOp(")")) {
          args.push(nested());
          while (isOp(",")) {
            position += 1;
            args.push(nested());
          }
        }
        expect(")");
        const spec = FUNCTIONS[name];
        if (args.length < spec.min || args.length > spec.max) throw new Error(`函数「${name}」的参数个数不对`);
        return { type: "call", name, args };
      }
      return { type: "var", name: token.value };
    }
    if (token.value === "(") {
      position += 1;
      const inner = nested();
      expect(")");
      return inner;
    }
    throw new Error(`公式中「${token.value}」的位置不对`);
  };

  const nested = (): FormulaNode => {
    depth += 1;
    if (depth > MAX_DEPTH) throw new Error("公式嵌套过深");
    const node = parseBinary(0);
    depth -= 1;
    return node;
  };

  const tree = nested();
  if (position < tokens.length) throw new Error(`公式中「${tokens[position].kind === "num" ? tokens[position].value : tokens[position].value}」的位置不对`);
  return tree;
}

/** Variable names a formula reads, excluding constants. */
export function formulaVariables(node: FormulaNode, into = new Set<string>()): Set<string> {
  switch (node.type) {
    case "var":
      if (!(node.name.toLowerCase() in CONSTANTS)) into.add(node.name);
      break;
    case "unary":
      formulaVariables(node.arg, into);
      break;
    case "binary":
      formulaVariables(node.left, into);
      formulaVariables(node.right, into);
      break;
    case "call":
      node.args.forEach((arg) => formulaVariables(arg, into));
      break;
  }
  return into;
}

export function evaluateFormula(node: FormulaNode, variables: Record<string, number>): number {
  switch (node.type) {
    case "num":
      return node.value;
    case "var": {
      if (Object.prototype.hasOwnProperty.call(variables, node.name)) return variables[node.name];
      const constant = CONSTANTS[node.name.toLowerCase()];
      if (constant !== undefined) return constant;
      throw new Error(`公式引用了未定义的变量「${node.name}」`);
    }
    case "unary": {
      const value = evaluateFormula(node.arg, variables);
      return node.op === "-" ? -value : node.op === "!" ? (value ? 0 : 1) : value;
    }
    case "binary": {
      const left = evaluateFormula(node.left, variables);
      const right = evaluateFormula(node.right, variables);
      switch (node.op) {
        case "+": return left + right;
        case "-": return left - right;
        case "*": return left * right;
        case "/": return left / right;
        case "%": return left % right;
        case "^": return left ** right;
        case "<": return left < right ? 1 : 0;
        case "<=": return left <= right ? 1 : 0;
        case ">": return left > right ? 1 : 0;
        case ">=": return left >= right ? 1 : 0;
        case "==": return left === right ? 1 : 0;
        case "!=": return left !== right ? 1 : 0;
        case "&&": return left && right ? 1 : 0;
        case "||": return left || right ? 1 : 0;
      }
      throw new Error(`不支持的运算符「${node.op}」`);
    }
    case "call":
      return FUNCTIONS[node.name].fn(...node.args.map((arg) => evaluateFormula(arg, variables)));
  }
}

export type CalculatorInput = {
  key: string;
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit: string;
  options?: { label: string; value: number }[];
};

export type CalculatorOutput = {
  key: string;
  label: string;
  formula: string;
  unit: string;
  precision: number;
  primary: boolean;
  hint: string;
  tree: FormulaNode | null;
  error: string;
};

export type CalculatorSweep = { input: string; output: string; from: number; to: number; points: number };

export type CalculatorModel = { inputs: CalculatorInput[]; outputs: CalculatorOutput[]; sweep: CalculatorSweep | null; errors: string[] };

const KEY_PATTERN = /^[A-Za-z_一-鿿][A-Za-z0-9_一-鿿]*$/;

function num(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return undefined;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object" && !Array.isArray(entry)) : [];
}

/**
 * Normalises the Calculator props into a model and reports every problem the
 * validator should show the model (bad keys, formulas that do not parse,
 * unknown variables, results that are not finite with the default inputs).
 */
export function buildCalculatorModel(rawInputs: unknown, rawOutputs: unknown, rawSweep?: unknown): CalculatorModel {
  const errors: string[] = [];
  const inputs: CalculatorInput[] = [];
  for (const entry of records(rawInputs).slice(0, 12)) {
    const key = str(entry.key);
    if (!KEY_PATTERN.test(key)) {
      errors.push(`输入 key「${key}」无效：只能用字母、数字、下划线，且不能以数字开头`);
      continue;
    }
    const options = records(entry.options)
      .map((option) => ({ label: str(option.label), value: num(option.value) }))
      .filter((option): option is { label: string; value: number } => option.value !== undefined && Boolean(option.label));
    const min = num(entry.min);
    const max = num(entry.max);
    const value = num(entry.value) ?? options[0]?.value ?? min ?? 0;
    inputs.push({ key, label: str(entry.label) || key, value, min, max, step: num(entry.step), unit: str(entry.unit), options: options.length ? options : undefined });
  }
  if (!inputs.length) errors.push("Calculator 至少需要一个输入");

  const outputs: CalculatorOutput[] = [];
  const known = new Set(inputs.map((input) => input.key));
  const defaults: Record<string, number> = Object.fromEntries(inputs.map((input) => [input.key, input.value]));
  records(rawOutputs)
    .slice(0, 8)
    .forEach((entry, index) => {
      const key = str(entry.key) || `out${index + 1}`;
      const formula = str(entry.formula);
      let tree: FormulaNode | null = null;
      let error = "";
      try {
        if (!KEY_PATTERN.test(key)) throw new Error(`输出 key「${key}」无效`);
        tree = parseFormula(formula);
        const unknown = [...formulaVariables(tree)].filter((name) => !known.has(name));
        if (unknown.length) throw new Error(`引用了未定义的变量 ${unknown.join(", ")}（只能用输入 key 和前面输出的 key）`);
        const value = evaluateFormula(tree, defaults);
        if (!Number.isFinite(value)) throw new Error("用默认输入计算的结果不是有限数字");
        defaults[key] = value;
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
        errors.push(`输出「${str(entry.label) || key}」：${error}`);
        tree = null;
      }
      known.add(key);
      outputs.push({
        key,
        label: str(entry.label) || key,
        formula,
        unit: str(entry.unit),
        precision: Math.max(0, Math.min(6, Math.trunc(num(entry.precision) ?? 2))),
        primary: entry.primary === true,
        hint: str(entry.hint),
        tree,
        error
      });
    });
  if (!outputs.length) errors.push("Calculator 至少需要一个输出");

  let sweep: CalculatorSweep | null = null;
  const rawSweepRecord = records([rawSweep])[0];
  if (rawSweepRecord) {
    const input = str(rawSweepRecord.input);
    const output = str(rawSweepRecord.output);
    const target = inputs.find((entry) => entry.key === input);
    const from = num(rawSweepRecord.from) ?? target?.min;
    const to = num(rawSweepRecord.to) ?? target?.max;
    if (!target) errors.push(`sweep.input「${input}」不是输入 key`);
    else if (!outputs.some((entry) => entry.key === output)) errors.push(`sweep.output「${output}」不是输出 key`);
    else if (from === undefined || to === undefined || from === to) errors.push("sweep 需要不同的 from 和 to（或输入带 min/max）");
    else sweep = { input, output, from, to, points: Math.max(5, Math.min(24, Math.trunc(num(rawSweepRecord.points) ?? 20))) };
  }

  return { inputs, outputs, sweep, errors };
}

/** Evaluates every output in order for the given input values. */
export function evaluateCalculator(model: CalculatorModel, values: Record<string, number>): Record<string, number | null> {
  const scope: Record<string, number> = { ...values };
  const results: Record<string, number | null> = {};
  for (const output of model.outputs) {
    let value: number | null = null;
    if (output.tree) {
      try {
        const computed = evaluateFormula(output.tree, scope);
        value = Number.isFinite(computed) ? computed : null;
      } catch {
        value = null;
      }
    }
    results[output.key] = value;
    if (value !== null) scope[output.key] = value;
  }
  return results;
}

export function formatCalculatorValue(value: number | null, precision: number): string {
  if (value === null) return "—";
  const fixed = Math.abs(value) >= 1e9 || (Math.abs(value) > 0 && Math.abs(value) < 10 ** -precision) ? value.toExponential(2) : value.toFixed(precision);
  const [integer, fraction] = fixed.split(".");
  if (fixed.includes("e")) return fixed;
  return `${integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}${fraction ? `.${fraction}` : ""}`;
}
