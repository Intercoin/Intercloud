/**
 * Inter.Rules — SafeScript-compatible expression language for policies
 *
 * A deterministic, sandboxed expression evaluator for policy rules.
 * Expressions are pure functions over state — no side effects, no I/O,
 * no non-determinism. This is critical for consensus: every node must
 * evaluate the same expression to the same result.
 *
 * Features:
 *   - Arithmetic: +, -, *, /, %, **
 *   - Comparison: ==, !=, <, >, <=, >=
 *   - Logical: &&, ||, !
 *   - Ternary: condition ? then : else
 *   - Property access: state.user.balance
 *   - Array/object literals: [1, 2, 3], {a: 1}
 *   - Function calls to whitelisted builtins
 *   - Template literals (no interpolation side effects)
 *
 * Forbidden (for determinism):
 *   - Date.now(), Math.random(), new Date()
 *   - Variable assignment, mutation
 *   - Function definitions
 *   - Loops (for, while)
 *   - Async/await, generators
 *   - eval, Function constructor
 *   - Property assignment
 *   - delete, typeof on unknown
 *
 * Usage:
 *   const rule = Rules.compile('state.balance >= action.payload.amount');
 *   const allowed = rule({ state, action });
 */

// ══════════════════════════════════════════════════════════════════════════════
// Safe Builtins — deterministic functions allowed in expressions
// ══════════════════════════════════════════════════════════════════════════════

const SAFE_MATH = {
  abs: Math.abs,
  ceil: Math.ceil,
  floor: Math.floor,
  round: Math.round,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  sqrt: Math.sqrt,
  sign: Math.sign,
  trunc: Math.trunc,
  // Constants
  PI: Math.PI,
  E: Math.E
};

const SAFE_STRING = {
  toLowerCase: (s) => String(s).toLowerCase(),
  toUpperCase: (s) => String(s).toUpperCase(),
  trim: (s) => String(s).trim(),
  startsWith: (s, prefix) => String(s).startsWith(prefix),
  endsWith: (s, suffix) => String(s).endsWith(suffix),
  includes: (s, search) => String(s).includes(search),
  indexOf: (s, search) => String(s).indexOf(search),
  slice: (s, start, end) => String(s).slice(start, end),
  substring: (s, start, end) => String(s).substring(start, end),
  split: (s, sep, limit) => String(s).split(sep, limit),
  replace: (s, search, replace) => String(s).replace(search, replace),
  length: (s) => String(s).length,
  charAt: (s, i) => String(s).charAt(i),
  charCodeAt: (s, i) => String(s).charCodeAt(i),
  concat: (...args) => args.map(String).join('')
};

const SAFE_ARRAY = {
  length: (arr) => Array.isArray(arr) ? arr.length : 0,
  includes: (arr, item) => Array.isArray(arr) && arr.includes(item),
  indexOf: (arr, item) => Array.isArray(arr) ? arr.indexOf(item) : -1,
  slice: (arr, start, end) => Array.isArray(arr) ? arr.slice(start, end) : [],
  concat: (...arrs) => [].concat(...arrs.filter(Array.isArray)),
  join: (arr, sep) => Array.isArray(arr) ? arr.join(sep) : '',
  reverse: (arr) => Array.isArray(arr) ? [...arr].reverse() : [],
  sort: (arr) => Array.isArray(arr) ? [...arr].sort() : [],
  first: (arr) => Array.isArray(arr) && arr.length > 0 ? arr[0] : undefined,
  last: (arr) => Array.isArray(arr) && arr.length > 0 ? arr[arr.length - 1] : undefined,
  isEmpty: (arr) => !Array.isArray(arr) || arr.length === 0,
  // Higher-order (limited — predicate must be a string path or simple comparison)
  filter: (arr, predicate) => {
    if (!Array.isArray(arr)) return [];
    if (typeof predicate === 'string') {
      // Simple path check: filter(arr, 'active') keeps items where item.active is truthy
      return arr.filter(item => item && item[predicate]);
    }
    return arr; // Can't evaluate arbitrary predicates safely
  },
  map: (arr, path) => {
    if (!Array.isArray(arr)) return [];
    if (typeof path === 'string') {
      // Simple path extraction: map(arr, 'name') extracts item.name
      return arr.map(item => item && item[path]);
    }
    return arr;
  },
  find: (arr, predicate) => {
    if (!Array.isArray(arr)) return undefined;
    if (typeof predicate === 'string') {
      return arr.find(item => item && item[predicate]);
    }
    return undefined;
  },
  some: (arr, predicate) => {
    if (!Array.isArray(arr)) return false;
    if (typeof predicate === 'string') {
      return arr.some(item => item && item[predicate]);
    }
    return false;
  },
  every: (arr, predicate) => {
    if (!Array.isArray(arr)) return true;
    if (typeof predicate === 'string') {
      return arr.every(item => item && item[predicate]);
    }
    return true;
  },
  reduce: (arr, initial) => {
    // Limited: just sum numbers or concat strings
    if (!Array.isArray(arr)) return initial;
    if (typeof initial === 'number') {
      return arr.reduce((acc, x) => acc + (typeof x === 'number' ? x : 0), initial);
    }
    if (typeof initial === 'string') {
      return arr.reduce((acc, x) => acc + String(x), initial);
    }
    return initial;
  }
};

const SAFE_OBJECT = {
  keys: (obj) => obj && typeof obj === 'object' ? Object.keys(obj) : [],
  values: (obj) => obj && typeof obj === 'object' ? Object.values(obj) : [],
  entries: (obj) => obj && typeof obj === 'object' ? Object.entries(obj) : [],
  hasOwn: (obj, key) => obj && typeof obj === 'object' && Object.hasOwn(obj, key),
  isEmpty: (obj) => !obj || typeof obj !== 'object' || Object.keys(obj).length === 0,
  size: (obj) => obj && typeof obj === 'object' ? Object.keys(obj).length : 0,
  get: (obj, path, defaultValue) => {
    if (!obj || typeof obj !== 'object') return defaultValue;
    const parts = String(path).split('.');
    let current = obj;
    for (const part of parts) {
      if (current == null || typeof current !== 'object') return defaultValue;
      current = current[part];
    }
    return current !== undefined ? current : defaultValue;
  }
};

const SAFE_TYPE = {
  isNull: (x) => x === null,
  isUndefined: (x) => x === undefined,
  isNullish: (x) => x == null,
  isNumber: (x) => typeof x === 'number' && !Number.isNaN(x),
  isInteger: (x) => Number.isInteger(x),
  isString: (x) => typeof x === 'string',
  isBoolean: (x) => typeof x === 'boolean',
  isArray: (x) => Array.isArray(x),
  isObject: (x) => x !== null && typeof x === 'object' && !Array.isArray(x),
  isFunction: () => false, // Functions are not allowed in data
  typeOf: (x) => {
    if (x === null) return 'null';
    if (Array.isArray(x)) return 'array';
    return typeof x;
  },
  toNumber: (x) => Number(x),
  toString: (x) => String(x),
  toBoolean: (x) => Boolean(x)
};

const SAFE_LOGIC = {
  not: (x) => !x,
  and: (...args) => args.every(Boolean),
  or: (...args) => args.some(Boolean),
  xor: (a, b) => Boolean(a) !== Boolean(b),
  implies: (a, b) => !a || Boolean(b),
  iff: (a, b) => Boolean(a) === Boolean(b),
  ifThenElse: (cond, then, els) => cond ? then : els,
  coalesce: (...args) => args.find(x => x != null),
  default: (x, def) => x != null ? x : def
};

const SAFE_COMPARISON = {
  eq: (a, b) => a === b,
  ne: (a, b) => a !== b,
  lt: (a, b) => a < b,
  le: (a, b) => a <= b,
  gt: (a, b) => a > b,
  ge: (a, b) => a >= b,
  between: (x, lo, hi) => x >= lo && x <= hi,
  inRange: (x, lo, hi) => x >= lo && x < hi,
  clamp: (x, lo, hi) => Math.min(Math.max(x, lo), hi)
};

// Combined builtins namespace
const BUILTINS = {
  Math: SAFE_MATH,
  String: SAFE_STRING,
  Array: SAFE_ARRAY,
  Object: SAFE_OBJECT,
  Type: SAFE_TYPE,
  Logic: SAFE_LOGIC,
  Compare: SAFE_COMPARISON,

  // Top-level convenience functions
  abs: SAFE_MATH.abs,
  min: SAFE_MATH.min,
  max: SAFE_MATH.max,
  floor: SAFE_MATH.floor,
  ceil: SAFE_MATH.ceil,
  round: SAFE_MATH.round,
  len: (x) => {
    if (typeof x === 'string') return x.length;
    if (Array.isArray(x)) return x.length;
    if (x && typeof x === 'object') return Object.keys(x).length;
    return 0;
  },
  keys: SAFE_OBJECT.keys,
  values: SAFE_OBJECT.values,
  has: (obj, key) => obj && typeof obj === 'object' && key in obj,
  get: SAFE_OBJECT.get,
  includes: (haystack, needle) => {
    if (typeof haystack === 'string') return haystack.includes(needle);
    if (Array.isArray(haystack)) return haystack.includes(needle);
    return false;
  },

  // Boolean
  true: true,
  false: false,
  null: null,
  undefined: undefined,

  // Constants
  PI: Math.PI,
  E: Math.E,
  Infinity: Infinity,
  NaN: NaN
};

// ══════════════════════════════════════════════════════════════════════════════
// Expression Parser — builds an AST from expression strings
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Token types
 */
const TokenType = {
  NUMBER: 'NUMBER',
  STRING: 'STRING',
  IDENTIFIER: 'IDENTIFIER',
  OPERATOR: 'OPERATOR',
  PUNCTUATION: 'PUNCTUATION',
  EOF: 'EOF'
};

/**
 * Tokenize an expression string
 * @param {string} source
 * @returns {Array<{type: string, value: any, start: number, end: number}>}
 */
function tokenize(source) {
  const tokens = [];
  let i = 0;

  while (i < source.length) {
    const start = i;
    const ch = source[i];

    // Skip whitespace
    if (/\s/.test(ch)) {
      i++;
      continue;
    }

    // Numbers
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(source[i + 1]))) {
      let num = '';
      while (i < source.length) {
        const c = source[i];
        const next = source[i + 1];

        // Digits and decimal point
        if (/[\d.]/.test(c)) {
          num += c;
          i++;
        }
        // Scientific notation: e or E followed by optional sign and digits
        else if ((c === 'e' || c === 'E') && (next === '+' || next === '-' || /\d/.test(next))) {
          num += c;
          i++;
          // Consume optional sign
          if (source[i] === '+' || source[i] === '-') {
            num += source[i];
            i++;
          }
        }
        else {
          break;
        }
      }
      tokens.push({ type: TokenType.NUMBER, value: parseFloat(num), start, end: i });
      continue;
    }

    // Strings
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let str = '';
      i++; // skip opening quote
      while (i < source.length && source[i] !== quote) {
        if (source[i] === '\\' && i + 1 < source.length) {
          i++;
          const esc = source[i];
          if (esc === 'n') str += '\n';
          else if (esc === 't') str += '\t';
          else if (esc === 'r') str += '\r';
          else if (esc === '\\') str += '\\';
          else if (esc === quote) str += quote;
          else str += esc;
        } else {
          str += source[i];
        }
        i++;
      }
      if (source[i] === quote) i++; // skip closing quote
      tokens.push({ type: TokenType.STRING, value: str, start, end: i });
      continue;
    }

    // Template literals (backtick)
    if (ch === '`') {
      let str = '';
      i++; // skip opening backtick
      while (i < source.length && source[i] !== '`') {
        if (source[i] === '\\' && i + 1 < source.length) {
          i++;
          str += source[i];
        } else {
          str += source[i];
        }
        i++;
      }
      if (source[i] === '`') i++; // skip closing backtick
      tokens.push({ type: TokenType.STRING, value: str, start, end: i });
      continue;
    }

    // Identifiers
    if (/[a-zA-Z_$]/.test(ch)) {
      let ident = '';
      while (i < source.length && /[a-zA-Z0-9_$]/.test(source[i])) {
        ident += source[i];
        i++;
      }
      tokens.push({ type: TokenType.IDENTIFIER, value: ident, start, end: i });
      continue;
    }

    // Multi-character operators
    const twoChar = source.slice(i, i + 2);
    const threeChar = source.slice(i, i + 3);

    if (['===', '!==', '&&=', '||=', '??=', '...'].includes(threeChar)) {
      tokens.push({ type: TokenType.OPERATOR, value: threeChar, start, end: i + 3 });
      i += 3;
      continue;
    }

    if (['==', '!=', '<=', '>=', '&&', '||', '??', '**', '=>', '?.', '++', '--'].includes(twoChar)) {
      tokens.push({ type: TokenType.OPERATOR, value: twoChar, start, end: i + 2 });
      i += 2;
      continue;
    }

    // Single-character operators and punctuation
    if ('+-*/%<>=!&|^~?:.'.includes(ch)) {
      tokens.push({ type: TokenType.OPERATOR, value: ch, start, end: i + 1 });
      i++;
      continue;
    }

    if ('()[]{},:;'.includes(ch)) {
      tokens.push({ type: TokenType.PUNCTUATION, value: ch, start, end: i + 1 });
      i++;
      continue;
    }

    // Unknown character
    throw new Error(`Inter.Rules: unexpected character '${ch}' at position ${i}`);
  }

  tokens.push({ type: TokenType.EOF, value: null, start: i, end: i });
  return tokens;
}

/**
 * Parse tokens into an AST
 */
class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.pos = 0;
  }

  peek() {
    return this.tokens[this.pos];
  }

  advance() {
    return this.tokens[this.pos++];
  }

  expect(type, value = null) {
    const token = this.peek();
    if (token.type !== type || (value !== null && token.value !== value)) {
      throw new Error(
        `Inter.Rules: expected ${type}${value ? ` '${value}'` : ''}, got ${token.type} '${token.value}'`
      );
    }
    return this.advance();
  }

  parse() {
    const expr = this.parseExpression();
    this.expect(TokenType.EOF);
    return expr;
  }

  parseExpression() {
    return this.parseTernary();
  }

  parseTernary() {
    let expr = this.parseNullCoalesce();

    if (this.peek().value === '?') {
      this.advance(); // consume ?
      const consequent = this.parseExpression();
      this.expect(TokenType.OPERATOR, ':');
      const alternate = this.parseExpression();
      return { type: 'ConditionalExpression', test: expr, consequent, alternate };
    }

    return expr;
  }

  parseNullCoalesce() {
    let left = this.parseLogicalOr();

    while (this.peek().value === '??') {
      this.advance();
      const right = this.parseLogicalOr();
      left = { type: 'BinaryExpression', operator: '??', left, right };
    }

    return left;
  }

  parseLogicalOr() {
    let left = this.parseLogicalAnd();

    while (this.peek().value === '||') {
      this.advance();
      const right = this.parseLogicalAnd();
      left = { type: 'LogicalExpression', operator: '||', left, right };
    }

    return left;
  }

  parseLogicalAnd() {
    let left = this.parseEquality();

    while (this.peek().value === '&&') {
      this.advance();
      const right = this.parseEquality();
      left = { type: 'LogicalExpression', operator: '&&', left, right };
    }

    return left;
  }

  parseEquality() {
    let left = this.parseComparison();

    while (['==', '!=', '===', '!=='].includes(this.peek().value)) {
      const operator = this.advance().value;
      const right = this.parseComparison();
      left = { type: 'BinaryExpression', operator, left, right };
    }

    return left;
  }

  parseComparison() {
    let left = this.parseAdditive();

    while (['<', '>', '<=', '>='].includes(this.peek().value)) {
      const operator = this.advance().value;
      const right = this.parseAdditive();
      left = { type: 'BinaryExpression', operator, left, right };
    }

    return left;
  }

  parseAdditive() {
    let left = this.parseMultiplicative();

    while (['+', '-'].includes(this.peek().value)) {
      const operator = this.advance().value;
      const right = this.parseMultiplicative();
      left = { type: 'BinaryExpression', operator, left, right };
    }

    return left;
  }

  parseMultiplicative() {
    let left = this.parseExponent();

    while (['*', '/', '%'].includes(this.peek().value)) {
      const operator = this.advance().value;
      const right = this.parseExponent();
      left = { type: 'BinaryExpression', operator, left, right };
    }

    return left;
  }

  parseExponent() {
    let left = this.parseUnary();

    if (this.peek().value === '**') {
      this.advance();
      const right = this.parseExponent(); // Right-associative
      return { type: 'BinaryExpression', operator: '**', left, right };
    }

    return left;
  }

  parseUnary() {
    const token = this.peek();

    if (['-', '+', '!'].includes(token.value)) {
      this.advance();
      const argument = this.parseUnary();
      return { type: 'UnaryExpression', operator: token.value, argument };
    }

    return this.parsePostfix();
  }

  parsePostfix() {
    let expr = this.parsePrimary();

    while (true) {
      const token = this.peek();

      // Property access: foo.bar
      if (token.value === '.') {
        this.advance();
        const property = this.expect(TokenType.IDENTIFIER);
        expr = {
          type: 'MemberExpression',
          object: expr,
          property: { type: 'Identifier', name: property.value },
          computed: false
        };
      }
      // Optional chaining: foo?.bar
      else if (token.value === '?.') {
        this.advance();
        const property = this.expect(TokenType.IDENTIFIER);
        expr = {
          type: 'OptionalMemberExpression',
          object: expr,
          property: { type: 'Identifier', name: property.value },
          computed: false
        };
      }
      // Computed access: foo[bar]
      else if (token.value === '[') {
        this.advance();
        const property = this.parseExpression();
        this.expect(TokenType.PUNCTUATION, ']');
        expr = {
          type: 'MemberExpression',
          object: expr,
          property,
          computed: true
        };
      }
      // Function call: foo(args)
      else if (token.value === '(') {
        this.advance();
        const args = [];

        while (this.peek().value !== ')') {
          args.push(this.parseExpression());
          if (this.peek().value === ',') {
            this.advance();
          } else {
            break;
          }
        }

        this.expect(TokenType.PUNCTUATION, ')');
        expr = { type: 'CallExpression', callee: expr, arguments: args };
      }
      else {
        break;
      }
    }

    return expr;
  }

  parsePrimary() {
    const token = this.peek();

    // Number literal
    if (token.type === TokenType.NUMBER) {
      this.advance();
      return { type: 'Literal', value: token.value };
    }

    // String literal
    if (token.type === TokenType.STRING) {
      this.advance();
      return { type: 'Literal', value: token.value };
    }

    // Identifier
    if (token.type === TokenType.IDENTIFIER) {
      this.advance();
      return { type: 'Identifier', name: token.value };
    }

    // Parenthesized expression
    if (token.value === '(') {
      this.advance();
      const expr = this.parseExpression();
      this.expect(TokenType.PUNCTUATION, ')');
      return expr;
    }

    // Array literal
    if (token.value === '[') {
      this.advance();
      const elements = [];

      while (this.peek().value !== ']') {
        if (this.peek().value === ',') {
          elements.push({ type: 'Literal', value: undefined }); // Sparse array
          this.advance();
        } else {
          elements.push(this.parseExpression());
          if (this.peek().value === ',') {
            this.advance();
          }
        }
      }

      this.expect(TokenType.PUNCTUATION, ']');
      return { type: 'ArrayExpression', elements };
    }

    // Object literal
    if (token.value === '{') {
      this.advance();
      const properties = [];

      while (this.peek().value !== '}') {
        // Key
        let key;
        if (this.peek().type === TokenType.IDENTIFIER) {
          key = { type: 'Identifier', name: this.advance().value };
        } else if (this.peek().type === TokenType.STRING) {
          key = { type: 'Literal', value: this.advance().value };
        } else if (this.peek().type === TokenType.NUMBER) {
          key = { type: 'Literal', value: String(this.advance().value) };
        } else {
          throw new Error(`Inter.Rules: expected object key, got ${this.peek().type}`);
        }

        // Colon and value
        this.expect(TokenType.OPERATOR, ':');
        const value = this.parseExpression();

        properties.push({ type: 'Property', key, value });

        if (this.peek().value === ',') {
          this.advance();
        }
      }

      this.expect(TokenType.PUNCTUATION, '}');
      return { type: 'ObjectExpression', properties };
    }

    throw new Error(`Inter.Rules: unexpected token ${token.type} '${token.value}'`);
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Expression Evaluator — safely evaluates AST nodes
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Evaluate an AST node against a context
 * @param {Object} node - AST node
 * @param {Object} context - Variable bindings
 * @returns {any}
 */
function evaluate(node, context) {
  switch (node.type) {
    case 'Literal':
      return node.value;

    case 'Identifier': {
      const name = node.name;
      // Check context first
      if (name in context) {
        return context[name];
      }
      // Check builtins
      if (name in BUILTINS) {
        return BUILTINS[name];
      }
      return undefined;
    }

    case 'UnaryExpression': {
      const arg = evaluate(node.argument, context);
      switch (node.operator) {
        case '-': return -arg;
        case '+': return +arg;
        case '!': return !arg;
        default:
          throw new Error(`Inter.Rules: unknown unary operator '${node.operator}'`);
      }
    }

    case 'BinaryExpression': {
      const left = evaluate(node.left, context);
      const right = evaluate(node.right, context);

      switch (node.operator) {
        case '+': return left + right;
        case '-': return left - right;
        case '*': return left * right;
        case '/': return left / right;
        case '%': return left % right;
        case '**': return left ** right;
        case '<': return left < right;
        case '>': return left > right;
        case '<=': return left <= right;
        case '>=': return left >= right;
        case '==': return left == right;
        case '!=': return left != right;
        case '===': return left === right;
        case '!==': return left !== right;
        case '??': return left ?? right;
        default:
          throw new Error(`Inter.Rules: unknown binary operator '${node.operator}'`);
      }
    }

    case 'LogicalExpression': {
      const left = evaluate(node.left, context);

      // Short-circuit evaluation
      if (node.operator === '&&') {
        return left ? evaluate(node.right, context) : left;
      }
      if (node.operator === '||') {
        return left ? left : evaluate(node.right, context);
      }

      throw new Error(`Inter.Rules: unknown logical operator '${node.operator}'`);
    }

    case 'ConditionalExpression': {
      const test = evaluate(node.test, context);
      return test ? evaluate(node.consequent, context) : evaluate(node.alternate, context);
    }

    case 'MemberExpression': {
      const object = evaluate(node.object, context);
      if (object == null) return undefined;

      let property;
      if (node.computed) {
        property = evaluate(node.property, context);
      } else {
        property = node.property.name;
      }

      // Block prototype pollution
      if (property === '__proto__' || property === 'constructor' || property === 'prototype') {
        return undefined;
      }

      return object[property];
    }

    case 'OptionalMemberExpression': {
      const object = evaluate(node.object, context);
      if (object == null) return undefined;

      const property = node.property.name;

      // Block prototype pollution
      if (property === '__proto__' || property === 'constructor' || property === 'prototype') {
        return undefined;
      }

      return object[property];
    }

    case 'CallExpression': {
      const callee = evaluate(node.callee, context);

      if (typeof callee !== 'function') {
        throw new Error(`Inter.Rules: '${formatNode(node.callee)}' is not a function`);
      }

      const args = node.arguments.map(arg => evaluate(arg, context));

      // Safety: don't allow arbitrary function calls
      // Only builtin functions are allowed
      if (!isSafeFunction(callee)) {
        throw new Error(`Inter.Rules: function call not allowed`);
      }

      return callee(...args);
    }

    case 'ArrayExpression': {
      return node.elements.map(el => evaluate(el, context));
    }

    case 'ObjectExpression': {
      const obj = {};
      for (const prop of node.properties) {
        const key = prop.key.type === 'Identifier' ? prop.key.name : prop.key.value;
        obj[key] = evaluate(prop.value, context);
      }
      return obj;
    }

    default:
      throw new Error(`Inter.Rules: unknown AST node type '${node.type}'`);
  }
}

/**
 * Check if a function is safe to call
 */
function isSafeFunction(fn) {
  // Check all builtin functions
  for (const ns of Object.values(BUILTINS)) {
    if (typeof ns === 'object' && ns !== null) {
      for (const f of Object.values(ns)) {
        if (f === fn) return true;
      }
    }
    if (ns === fn) return true;
  }
  return false;
}

/**
 * Format a node for error messages
 */
function formatNode(node) {
  if (node.type === 'Identifier') return node.name;
  if (node.type === 'MemberExpression') {
    return formatNode(node.object) + '.' + (node.computed ? '[...]' : node.property.name);
  }
  return '<expression>';
}

// ══════════════════════════════════════════════════════════════════════════════
// Rule Compiler — creates executable rule functions
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Compile an expression string into an executable rule
 * @param {string} source - Expression source code
 * @returns {{evaluate: Function, ast: Object, source: string}}
 */
function compile(source) {
  const tokens = tokenize(source);
  const parser = new Parser(tokens);
  const ast = parser.parse();

  return {
    source,
    ast,

    /**
     * Evaluate the rule against a context
     * @param {Object} context - Variable bindings (e.g., { state, action, prev })
     * @returns {any}
     */
    evaluate(context = {}) {
      return evaluate(ast, context);
    }
  };
}

/**
 * Evaluate an expression string directly
 * @param {string} source
 * @param {Object} context
 * @returns {any}
 */
function exec(source, context = {}) {
  return compile(source).evaluate(context);
}

/**
 * Check if an expression is valid
 * @param {string} source
 * @returns {{valid: boolean, error?: string}}
 */
function validate(source) {
  try {
    tokenize(source);
    const parser = new Parser(tokenize(source));
    parser.parse();
    return { valid: true };
  } catch (e) {
    return { valid: false, error: e.message };
  }
}

// ══════════════════════════════════════════════════════════════════════════════
// Policy Rule Helpers
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Create a policy rule that must return true
 * @param {string} source
 * @returns {{check: Function, source: string}}
 */
function require(source) {
  const rule = compile(source);

  return {
    source,

    /**
     * Check the rule — returns true if allowed, false if denied
     * @param {Object} context
     * @returns {boolean}
     */
    check(context) {
      return Boolean(rule.evaluate(context));
    },

    /**
     * Assert the rule — throws if denied
     * @param {Object} context
     * @param {string} message
     */
    assert(context, message = 'Policy check failed') {
      if (!this.check(context)) {
        throw new Error(`${message}: ${source}`);
      }
    }
  };
}

/**
 * Combine multiple rules with AND
 * @param  {...string} sources
 * @returns {{check: Function, sources: string[]}}
 */
function all(...sources) {
  const rules = sources.map(require);

  return {
    sources,

    check(context) {
      return rules.every(rule => rule.check(context));
    },

    checkDetailed(context) {
      return rules.map((rule, i) => ({
        source: sources[i],
        passed: rule.check(context)
      }));
    }
  };
}

/**
 * Combine multiple rules with OR
 * @param  {...string} sources
 * @returns {{check: Function, sources: string[]}}
 */
function any(...sources) {
  const rules = sources.map(require);

  return {
    sources,

    check(context) {
      return rules.some(rule => rule.check(context));
    }
  };
}

// ══════════════════════════════════════════════════════════════════════════════
// Default Export
// ══════════════════════════════════════════════════════════════════════════════

const Rules = {
  compile,
  exec,
  validate,
  require,
  all,
  any,
  BUILTINS,
  tokenize,
  Parser
};

export {
  compile,
  exec,
  validate,
  require,
  all,
  any,
  BUILTINS,
  tokenize,
  Parser
};

export default Rules;
