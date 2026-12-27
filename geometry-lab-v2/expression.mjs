// A small grammar for real functions. An AST contains only arrays, finite
// literals, x, pi, named unary operations and explicit binary operations.
import { requireThat } from "./contract.mjs";

// Use the original endpoints. Reconstructing hi from lo + (hi - lo)
// can cross a closed domain boundary by one or more floating-point steps.
export function sampleAt(lo, hi, index, count) {
  if (index === 0) return lo;
  if (index === count) return hi;
  return index <= count / 2 ? lo + (hi - lo) * (index / count)
    : hi - (hi - lo) * ((count - index) / count);
}

export const plotColors = [[18, 102, 171], [189, 83, 45], [20, 129, 112], [117, 73, 169],
  [161, 49, 99], [75, 113, 38], [112, 82, 55], [72, 89, 135]];
const calls = ["sqrt", "abs", "sin", "cos", "tan", "ln", "exp"];
const binary = ["+", "-", "*", "/"];
const exponentOK = n => Number.isInteger(n) && n !== 0 && Math.abs(n) <= 12;
const literalOK = n => Number.isFinite(n) && (n === 0 || Math.abs(n) >= 1e-9) && Math.abs(n) <= 10000;

export function parseExpression(source, path = "expr") {
  const guard = (ok, msg) => requireThat(ok, "EXPRESSION", path, msg);
  guard(typeof source === "string" && source.length >= 1 && source.length <= 200,
    "Biểu thức cần từ 1 đến 200 ký tự.");
  const stream = [];
  const lexer = /(?:[0-9]+(?:\.[0-9]+)?|[a-z]+|[()+\-*/^]|[ \t]+)/y;
  for (let offset = 0; offset < source.length;) {
    lexer.lastIndex = offset;
    const token = lexer.exec(source);
    guard(token, "Ký tự không hợp lệ tại vị trí " + (offset + 1) + ".");
    if (token[0].trim()) stream.push(token[0]);
    offset = lexer.lastIndex;
  }
  guard(stream.length > 0 && stream.length <= 100, "Biểu thức trống hoặc vượt quá 100 thành phần.");
  let i = 0;
  const eat = t => (stream[i] === t && (++i, true));
  const next = () => stream[i++];
  function atom() {
    const t = next();
    if (t === "x" || t === "pi") return [t];
    if (/^[0-9]/.test(t)) {
      guard(literalOK(Number(t)) && (t.split(".")[1]?.length ?? 0) <= 9,
        "Hằng số tối đa 10.000 và 9 chữ số thập phân.");
      return ["num", Number(t)];
    }
    const call = calls.includes(t);
    guard(t === "(" || (call && eat("(")), "Chỉ dùng x, pi, số, phép toán và hàm được hỗ trợ.");
    const a = sum();
    guard(eat(")"), "Thiếu dấu đóng ngoặc.");
    return call ? [t, a] : a;
  }
  function unary() {
    if (eat("-")) return ["neg", unary()];
    if (eat("+")) return unary();
    const a = atom();
    if (!eat("^")) return a;
    const wrapped = eat("(");
    const sign = eat("-") ? -1 : 1;
    const t = next();
    const exponent = sign * Number(t);
    guard(/^[0-9]+$/.test(t) && exponentOK(exponent) && (!wrapped || eat(")")),
      "Số mũ phải là số nguyên khác 0 trong khoảng −12 đến 12.");
    return ["^", a, exponent];
  }
  function product() {
    let a = unary();
    while (stream[i] === "*" || stream[i] === "/") a = [next(), a, unary()];
    return a;
  }
  function sum() {
    let a = product();
    while (stream[i] === "+" || stream[i] === "-") a = [next(), a, product()];
    return a;
  }
  const tree = sum();
  guard(i === stream.length, "Thừa thành phần. Viết rõ dấu nhân * và kiểm tra ngoặc.");
  // Enforce exactly the same depth and node bounds as the renderer.
  formula(tree, n => String(n), path);
  return tree;
}

// Serialize from scratch at both trust boundaries. Never interpolate input text.
export function formula(tree, decimal, path = "GeoGebra") {
  const guard = ok => requireThat(ok, "AST", path, "Cây biểu thức không hợp lệ hoặc quá phức tạp.");
  let count = 0;
  function visit(t, depth) {
    guard(depth <= 18 && ++count <= 72 && Array.isArray(t) && typeof t[0] === "string");
    const [op, a, b] = t;
    const walk = child => visit(child, depth + 1);
    if (op === "x" || op === "pi") {
      guard(t.length === 1);
      return op;
    }
    if (op === "num") {
      guard(t.length === 2 && literalOK(a) && a >= 0 && Number(a.toFixed(9)) === a);
      return decimal(a);
    }
    if (op === "neg" || calls.includes(op)) {
      guard(t.length === 2);
      const u = walk(a);
      return op === "neg" ? "(-(" + u + "))" : op + "(" + u + ")";
    }
    guard(t.length === 3);
    if (op === "^") {
      guard(exponentOK(b));
      return "((" + walk(a) + ")^(" + b + "))";
    }
    guard(binary.includes(op));
    return "(" + walk(a) + op + walk(b) + ")";
  }
  return visit(tree, 0);
}

// Undefined real inputs propagate even when a surrounding operator could erase them.
export function valueAt([op, a, b], x) {
  if (op === "x") return x;
  if (op === "num") return a;
  if (op === "pi") return Math.PI;
  const u = valueAt(a, x);
  if (!Number.isFinite(u)) return NaN;
  if (op === "neg") return -u;
  if (op === "^") return u === 0 && b < 0 ? NaN : u ** b;
  if (op === "tan" && Math.abs(Math.cos(u)) <= 1e-12) return NaN;
  if (calls.includes(op)) return (op === "ln" ? Math.log : Math[op])(u);
  const v = valueAt(b, x);
  if (!Number.isFinite(v)) return NaN;
  if (op === "+") return u + v;
  if (op === "-") return u - v;
  if (op === "*") return u * v;
  return v === 0 ? NaN : u / v;
}


// Parameters are mapped into the same bounded single-variable AST. Only the
// compiler's fixed token is substituted when serializing a native curve.
export function parseParameter(source, path) {
  requireThat(typeof source === "string" && !/\bx\b/.test(source), "EXPRESSION", path,
    "Dùng t cho đường tham số, không dùng x.");
  return parseExpression(source.replace(/\bt\b/g, "x"), path);
}
export function parameterFormula(tree, decimal) {
  return formula(tree, decimal).replace(/\bx\b/g, "t");
}


// Exact membership at piecewise boundaries, shared by kernel and renderer.
const inPiece = (piece,x) => (piece.leftClosed ? x >= piece.interval[0] : x > piece.interval[0]) &&
  (piece.rightClosed ? x <= piece.interval[1] : x < piece.interval[1]);
export function piecewiseValue(pieces,x) {
  const p=pieces.find(piece=>inPiece(piece,x));
  return p ? valueAt(p.tree,x) : NaN;
}
