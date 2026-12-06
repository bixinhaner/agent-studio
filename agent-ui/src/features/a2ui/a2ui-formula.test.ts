import { describe, expect, it } from "vitest";
import { buildCalculatorModel, evaluateCalculator, evaluateFormula, formatCalculatorValue, parseFormula } from "./a2ui-formula";

const calc = (source: string, vars: Record<string, number> = {}) => evaluateFormula(parseFormula(source), vars);

describe("Calculator formulas", () => {
  it("follows arithmetic precedence and the supported functions", () => {
    expect(calc("1 + 2 * 3")).toBe(7);
    expect(calc("-2 ^ 2")).toBe(-4);
    expect(calc("2 ^ 3 ^ 2")).toBe(512);
    expect(calc("(1 + 2) * 3")).toBe(9);
    expect(calc("20 * log10(1000)")).toBeCloseTo(60);
    expect(calc("round(3.14159, 2)")).toBe(3.14);
    expect(calc("if(a >= b, 1, 2)", { a: 3, b: 2 })).toBe(1);
    expect(calc("max(1, x, 3)", { x: 9 })).toBe(9);
    expect(calc("sin(90)")).toBeCloseTo(1);
    expect(calc("undb(3)")).toBeCloseTo(1.995, 3);
    expect(calc("2 × 3 ÷ 4")).toBe(1.5);
    expect(calc("pi")).toBeCloseTo(Math.PI);
  });

  it("rejects anything that is not the formula language", () => {
    expect(() => parseFormula("alert(1)")).toThrow("不支持的函数");
    expect(() => parseFormula("constructor.prototype")).toThrow();
    expect(() => parseFormula("1 +")).toThrow();
    expect(() => parseFormula("(1")).toThrow("缺少");
    expect(() => parseFormula("a ; b")).toThrow("无法识别");
    expect(() => parseFormula("x".repeat(700))).toThrow("超过");
    expect(() => parseFormula("(".repeat(60) + "1" + ")".repeat(60))).toThrow("嵌套过深");
    expect(() => calc("toString", {})).toThrow("未定义的变量");
  });

  it("builds a calculator model, chains outputs and reports bad formulas", () => {
    const model = buildCalculatorModel(
      [{ key: "p", label: "功率", value: 43, min: 20, max: 49 }, { key: "f", label: "频率", options: [{ label: "3.5G", value: 3500 }] }],
      [{ key: "mapl", label: "路损", formula: "p + 100" }, { key: "d", label: "半径", formula: "10 ^ ((mapl - 32.45 - 20 * log10(f)) / 20)", primary: true }],
      { input: "p", output: "d" }
    );
    expect(model.errors).toEqual([]);
    expect(model.inputs[1].value).toBe(3500);
    expect(model.sweep).toMatchObject({ input: "p", output: "d", from: 20, to: 49 });
    const results = evaluateCalculator(model, { p: 43, f: 3500 });
    expect(results.mapl).toBe(143);
    expect(results.d).toBeCloseTo(10 ** ((143 - 32.45 - 20 * Math.log10(3500)) / 20));

    const broken = buildCalculatorModel([{ key: "x", value: 1 }], [{ key: "y", label: "Y", formula: "x + z" }, { key: "1bad", formula: "x" }], { input: "q", output: "y" });
    expect(broken.errors.join("\n")).toContain("未定义的变量 z");
    expect(broken.errors.join("\n")).toContain("key「1bad」无效");
    expect(broken.errors.join("\n")).toContain("sweep.input");
  });

  it("formats results for display", () => {
    expect(formatCalculatorValue(1234567.891, 2)).toBe("1,234,567.89");
    expect(formatCalculatorValue(null, 2)).toBe("—");
    expect(formatCalculatorValue(0.00001, 2)).toBe("1.00e-5");
  });
});
