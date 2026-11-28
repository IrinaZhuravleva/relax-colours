// Builds test-explorer/index.html: a page that explains what the project's tests verify.
//
//   node test-explorer/build.mjs
//
// The test list comes from the test runners (Playwright --list, Vitest list).
// Steps are derived from the syntax tree of the test code (the parser that ships
// with Vite), so no extra packages are needed. Nothing in the project is modified.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSync } from 'vite';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

// ---------------------------------------------------------------------------
// Configuration that is specific to this project
// ---------------------------------------------------------------------------

// Written from the folder contents. A folder without an entry keeps its name.
const AREAS = {
  e2e: {
    title: 'Browser tests (end to end)',
    covers:
      'Runs the app in a browser: CSV download and upload, protection against formulas and other malicious content, icons and app metadata, ready-made color pairs, page rendering and the published license file.',
  },
  'src/ColorPicker': {
    title: 'Color picker logic',
    covers: 'Reading typed color codes (accepted and rejected forms) and converting between hex and HSV colors.',
  },
  'src/SavedPairs': {
    title: 'Saved color pairs',
    covers: 'Writing and reading the CSV file, loading and saving color pairs in browser storage, and the ready-made pairs.',
  },
};

// Classification heuristics, derived from the words used in this project's test titles.
// Only test titles are matched (plus 4xx/5xx status assertions).
const PERMISSION_WORDS = [/\bpermissions?\b/i, /\bforbidden\b/i, /\bunauthori[sz]ed\b/i, /\bdenied\b/i, /\b403\b/];
const NEGATIVE_WORDS = [
  /\brejects?\b/i,
  /\bdrops?\b/i,
  /\bskips?\b/i,
  /\bignores?\b/i,
  /\binvalid\b/i,
  /\bmalicious\b/i,
  /\bformulas?\b/i,
  /\bfail(s|ed|ure)?\b/i,
  /\bthrows?\b/i,
  /\bblocked\b/i,
  /\bdisabled\b/i,
  /\bcancell?ed\b/i,
  /\bnever\b/i,
  /\bdo(es)? not reach\b/i,
  /\bchanges nothing\b/i,
  /\bonly the valid\b/i,
  /\bonly color codes\b/i,
  /\bkeeps the list after\b/i,
  /\bempty list for stored value\b/i,
];

// ---------------------------------------------------------------------------
// Files and parsing
// ---------------------------------------------------------------------------

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', 'test-results', 'playwright-report', 'test-explorer']);
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;

function walkDir(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : walkDir(join(dir, entry.name));
    return TEST_FILE.test(entry.name) ? [join(dir, entry.name)] : [];
  });
}

const modules = new Map();

function loadModule(path) {
  if (modules.has(path)) return modules.get(path);
  const source = readFileSync(path, 'utf8');
  const result = parseSync(path, source);
  if (result.errors.length) throw new Error(`Cannot parse ${path}: ${result.errors[0].message}`);
  const mod = { path, source, program: result.program, comments: result.comments, scope: null };
  modules.set(path, mod);
  mod.scope = moduleScope(mod);
  return mod;
}

const lineOf = (mod, offset) => mod.source.slice(0, offset).split('\n').length;

// source text of a node, without the indentation it had inside its block
function codeOf(mod, node) {
  const lineStart = mod.source.lastIndexOf('\n', node.start) + 1;
  const indent = /^[ \t]*/.exec(mod.source.slice(lineStart, node.start))[0].length;
  return mod.source
    .slice(node.start, node.end)
    .split('\n')
    .map((line, i) => (i && line.slice(0, indent).trim() === '' ? line.slice(indent) : line))
    .join('\n');
}

// comments written directly above a line of code
function noteAbove(mod, start) {
  const found = [];
  let end = start;
  for (const comment of [...mod.comments].reverse()) {
    if (comment.end > end) continue;
    const between = mod.source.slice(comment.end, end);
    const ownLine = /(^|\n)[ \t]*$/.test(mod.source.slice(0, comment.start));
    if (!ownLine || !/^\s*$/.test(between) || between.split('\n').length > 2) break;
    found.unshift(comment.value.trim());
    end = comment.start;
  }
  return found.join(' ');
}

// ---------------------------------------------------------------------------
// Scopes: what each name in the code stands for
// ---------------------------------------------------------------------------

class Scope {
  constructor(parent, mod) {
    this.parent = parent;
    this.mod = mod ?? parent?.mod;
    this.names = new Map();
  }
  get(name) {
    return this.names.get(name) ?? this.parent?.get(name);
  }
  set(name, binding) {
    this.names.set(name, binding);
  }
}

const isFunction = (node) => /^(ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/.test(node?.type);

function moduleScope(mod) {
  const scope = new Scope(null, mod);
  for (const statement of mod.program.body) {
    if (statement.type === 'ImportDeclaration') {
      importNames(scope, mod, statement);
      continue;
    }
    const node = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
    if (node?.type === 'FunctionDeclaration') {
      scope.set(node.id.name, { type: 'fn', name: node.id.name, node, scope, mod });
    } else if (node?.type === 'VariableDeclaration') {
      for (const declaration of node.declarations) bindDeclaration(scope, declaration, node);
    }
  }
  return scope;
}

function importNames(scope, mod, statement) {
  const from = statement.source.value;
  if (!from.startsWith('.')) return;
  const base = resolve(dirname(mod.path), from);
  const target = [base, `${base}.ts`, `${base}.js`, `${base}.tsx`, `${base}.jsx`].find(
    (p) => existsSync(p) && /\.[jt]sx?$/.test(p),
  );
  if (!target) return;
  const imported = loadModule(target);
  // helpers that live next to the tests are explained step by step,
  // functions of the application itself are "the code under test"
  const isTestHelper = relative(ROOT, target).startsWith('e2e');
  for (const specifier of statement.specifiers) {
    if (specifier.type !== 'ImportSpecifier') continue;
    const binding = imported.scope.get(specifier.imported.name);
    if (!binding) continue;
    scope.set(specifier.local.name, binding.type === 'fn' && !isTestHelper ? { ...binding, type: 'unit' } : binding);
  }
}

const LOCATOR_METHODS = new Set([
  'locator', 'getByRole', 'getByText', 'getByLabel', 'getByPlaceholder', 'getByTestId', 'getByTitle', 'getByAltText',
  'first', 'last', 'nth', 'filter',
]);

function isLocator(node, scope) {
  node = strip(node);
  if (node?.type === 'Identifier') return scope.get(node.name)?.type === 'locator';
  if (node?.type !== 'CallExpression') return false;
  if (node.callee.type === 'Identifier') {
    const binding = scope.get(node.callee.name);
    return binding?.type === 'fn' && binding.node.body.type !== 'BlockStatement' && isLocator(binding.node.body, binding.scope);
  }
  return node.callee.type === 'MemberExpression' && LOCATOR_METHODS.has(node.callee.property.name);
}

function isLiteralData(node, scope) {
  node = strip(node);
  if (!node) return false;
  switch (node.type) {
    case 'Literal':
      return true;
    case 'TemplateLiteral':
      return node.expressions.every((e) => isLiteralData(e, scope));
    case 'UnaryExpression':
      return isLiteralData(node.argument, scope);
    case 'ArrayExpression':
      return node.elements.every((e) => e && e.type !== 'SpreadElement' && isLiteralData(e, scope));
    case 'ObjectExpression':
      return node.properties.every((p) => p.type === 'Property' && isLiteralData(p.value, scope));
    case 'Identifier':
      return node.name === 'undefined' || scope.get(node.name)?.type === 'literal';
    case 'BinaryExpression':
      return isLiteralData(node.left, scope) && isLiteralData(node.right, scope);
    default:
      return false;
  }
}

function bindDeclaration(scope, declaration, statement) {
  const { id, init } = declaration;
  const code = codeOf(scope.mod, statement);
  if (id.type !== 'Identifier') {
    for (const name of patternNames(id)) scope.set(name, { type: 'var', name });
    return;
  }
  const name = id.name;
  const base = { name, node: init, scope, mod: scope.mod, code };
  if (isFunction(init)) scope.set(name, { ...base, type: 'fn' });
  else if (init && isLocator(init, scope)) scope.set(name, { ...base, type: 'locator' });
  else if (init && isLiteralData(init, scope) && !(init.type === 'ArrayExpression' && !init.elements.length)) {
    scope.set(name, { ...base, type: 'literal' });
  } else scope.set(name, { ...base, type: 'const' });
}

function patternNames(pattern) {
  if (!pattern) return [];
  if (pattern.type === 'Identifier') return [pattern.name];
  if (pattern.type === 'ArrayPattern') return pattern.elements.flatMap(patternNames);
  if (pattern.type === 'ObjectPattern') return pattern.properties.flatMap((p) => patternNames(p.value ?? p.argument));
  if (pattern.type === 'AssignmentPattern') return patternNames(pattern.left);
  if (pattern.type === 'RestElement') return patternNames(pattern.argument);
  return [];
}

function childScope(parent, params = []) {
  const scope = new Scope(parent);
  for (const name of params.flatMap(patternNames)) scope.set(name, { type: 'var', name });
  return scope;
}

// ---------------------------------------------------------------------------
// Translation into plain English
// ---------------------------------------------------------------------------

// removes wrappers that do not change the meaning for a reader
function strip(node) {
  while (
    node &&
    /^(AwaitExpression|TSNonNullExpression|TSAsExpression|TSSatisfiesExpression|ParenthesizedExpression|ChainExpression)$/.test(
      node.type,
    )
  ) {
    node = node.argument ?? node.expression;
  }
  return node;
}

const ACRONYMS = { csv: 'CSV', hsv: 'HSV', png: 'PNG', url: 'URL', json: 'JSON' };

function humanize(name) {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .toLowerCase()
    .split(' ')
    .map((word) => ACRONYMS[word] ?? word)
    .join(' ');
}

// strings are shown in quotes; line breaks and the byte order mark are made visible
function quote(text) {
  return JSON.stringify(text)
    .replace(/\\\\|\\r\\n|\\r|\\n/g, (m) => ({ '\\r\\n': '⏎', '\\n': '⏎LF', '\\r': '⏎CR' })[m] ?? m)
    .replace(/\uFEFF/g, '⟨BOM⟩');
}

const propName = (node) => node.property?.name ?? node.property?.value;
const keyName = (property) => property.key.name ?? property.key.value;

// state collected while one step is translated
function context(scope) {
  return { scope, helpers: new Map(), defs: new Map(), replace: new Map(), methods: new Set() };
}
const inScope = (ctx, scope) => ({ ...ctx, scope });

let fallbacks = [];
function fallback(ctx, node, text) {
  fallbacks.push(`${relative(ROOT, ctx.scope.mod.path)}:${lineOf(ctx.scope.mod, node.start)}  ${text}`);
  return text;
}

function remember(ctx, binding, seen = new Set()) {
  if (!binding?.code || seen.has(binding)) return;
  seen.add(binding);
  const visit = (node) => {
    if (!node || typeof node.type !== 'string') return;
    if (node.type === 'Identifier') {
      const used = binding.scope.get(node.name);
      if (used && used !== binding && (used.type === 'literal' || used.type === 'const')) remember(ctx, used, seen);
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') visit(value);
    }
  };
  visit(binding.node);
  ctx.defs.set(binding.name + binding.code, binding.code);
}

const list = (nodes, ctx) => nodes.map((node) => val(node, ctx)).join(', ');

// a value, as a noun phrase
function val(node, ctx) {
  if (ctx.replace.has(node)) return ctx.replace.get(node);
  node = strip(node);
  if (!node) return 'nothing';
  if (ctx.replace.has(node)) return ctx.replace.get(node);

  switch (node.type) {
    case 'Literal':
      if (node.regex) return `pattern /${node.regex.pattern}/${node.regex.flags}`;
      return typeof node.value === 'string' ? quote(node.value) : String(node.value);
    case 'TemplateLiteral':
      return quote(
        node.quasis
          .map((quasi, i) => {
            const expression = node.expressions[i];
            return quasi.value.cooked + (expression ? inline(expression, ctx) : '');
          })
          .join(''),
      );
    case 'Identifier': {
      if (node.name === 'undefined') return 'undefined';
      const binding = ctx.scope.get(node.name);
      if (binding?.type === 'literal') return val(binding.node, inScope(ctx, binding.scope));
      if (binding?.type === 'bound') return binding.text;
      if (binding?.type === 'locator') {
        remember(ctx, binding);
        return loc(binding.node, inScope(ctx, binding.scope));
      }
      if (binding?.type === 'const') remember(ctx, binding);
      return `<${node.name}>`;
    }
    case 'ArrayExpression':
      return node.elements.length ? `[${list(node.elements, ctx)}]` : '[] (empty list)';
    case 'SpreadElement':
      return `all items of (${val(node.argument, ctx)})`;
    case 'ObjectExpression': {
      const [first, ...others] = node.properties;
      if (first?.type === 'SpreadElement' && others.length && others.every((p) => p.type === 'Property')) {
        return `(${val(first.argument, ctx)} with ${val({ ...node, properties: others }, ctx)})`;
      }
      return `{${node.properties
        .map((p) => {
          if (p.type === 'SpreadElement') return `everything from ${val(p.argument, ctx)}`;
          return `${keyName(p)}: ${val(p.value, ctx)}`;
        })
        .join(', ')}}`;
    }
    case 'UnaryExpression':
      if (node.operator === '!') return `not ${val(node.argument, ctx)}`;
      return `${node.operator}${val(node.argument, ctx)}`;
    case 'BinaryExpression':
    case 'LogicalExpression': {
      const words = { '===': 'is', '==': 'is', '!==': 'is not', '!=': 'is not', '&&': 'and', '||': 'or', '??': ', or if that is empty' };
      const operator = words[node.operator] ?? node.operator;
      const left = val(node.left, ctx);
      const right = val(node.right, ctx);
      if (node.operator === '??') return `(${left}${operator} ${right})`;
      if (node.operator === '+' && /^"/.test(left)) return `${left} followed by ${right}`;
      return `${left} ${operator} ${right}`;
    }
    case 'ConditionalExpression':
      return `${val(node.consequent, ctx)} if ${val(node.test, ctx)}, otherwise ${val(node.alternate, ctx)}`;
    case 'MemberExpression': {
      const source = strip(node.object);
      if (node.computed && source.type === 'CallExpression' && source.callee.property?.name === 'headers') {
        return `header ${val(node.property, ctx)} of ${val(source.callee.object, ctx)}`;
      }
      const object = val(node.object, ctx);
      const property = node.computed ? val(node.property, ctx) : propName(node);
      const path = /^<(.*)>$/.exec(object);
      if (path && !node.computed) return `<${path[1]} › ${property}>`;
      return `“${String(property).replace(/"/g, '')}” of ${object}`;
    }
    case 'ArrowFunctionExpression':
    case 'FunctionExpression': {
      const scope = childScope(ctx.scope, node.params);
      const only = node.body.body?.length === 1 && node.body.body[0];
      if (only?.type === 'ThrowStatement') return `function that throws ${val(only.argument, inScope(ctx, scope))}`;
      if (node.body.type !== 'BlockStatement') return `function returning ${val(node.body, inScope(ctx, scope))}`;
      return `function that does: ${statements(node.body.body, scope).map((s) => s.text).join('; ')}`;
    }
    case 'NewExpression':
      if (node.callee.name === 'Error') return `error ${list(node.arguments, ctx)}`;
      return `new ${node.callee.name} from ${list(node.arguments, ctx)}`;
    case 'CallExpression':
      if (isLocator(node, ctx.scope)) return loc(node, ctx);
      return call(node, ctx).noun;
    default:
      return fallback(ctx, node, `<${codeOf(ctx.scope.mod, node)}>`);
  }
}

// a value placed inside a longer string
function inline(node, ctx) {
  const text = val(node, ctx);
  if (/^".*"$/.test(text)) {
    const marks = { '⏎LF': '\\n', '⏎CR': '\\r', '⏎': '\\r\\n', '⟨BOM⟩': '\\uFEFF' };
    return JSON.parse(text.replace(/⏎LF|⏎CR|⏎|⟨BOM⟩/g, (m) => marks[m]));
  }
  return /Expression$/.test(strip(node).type) && /^(Binary|Logical|Conditional)/.test(strip(node).type) ? `(${text})` : text;
}

// what the user sees on the page, instead of a selector
function loc(node, ctx) {
  node = strip(node);
  if (node.type === 'Identifier') return val(node, ctx);
  const { callee, arguments: args } = node;

  if (callee.type === 'Identifier') {
    const binding = ctx.scope.get(callee.name);
    remember(ctx, binding);
    const scope = new Scope(binding.scope);
    binding.node.params.forEach((param, i) => scope.set(param.name, { type: 'bound', text: val(args[i], ctx) }));
    return loc(binding.node.body, inScope(ctx, scope));
  }

  const method = callee.property.name;
  const owner = strip(callee.object);
  const outer = isLocator(owner, ctx.scope) ? `${loc(owner, ctx)}` : '';
  const chain = (text) => (outer ? `${outer} › ${text}` : text);
  const options = Object.fromEntries(
    (args.find((a) => a.type === 'ObjectExpression')?.properties ?? []).map((p) => [keyName(p), p.value]),
  );
  const exact = options.exact?.value ? ' (exact name)' : '';
  const named = (value) => {
    const regex = strip(value).regex;
    if (!regex) return val(value, ctx);
    const prefix = /^\^([\w ,'-]+)$/.exec(regex.pattern);
    return prefix ? `starting with ${quote(prefix[1])}` : `matching pattern /${regex.pattern}/`;
  };

  switch (method) {
    case 'getByRole': {
      const role = args[0].value === 'textbox' ? 'text field' : args[0].value;
      if (!options.name) return chain(role);
      if (strip(options.name).regex) return chain(`${role} with a name ${named(options.name)}`);
      return chain(`${val(options.name, ctx)} ${role}${exact}`);
    }
    case 'getByText':
      return chain(`text ${named(args[0])}${exact}`);
    case 'getByLabel':
      return chain(`element labeled ${named(args[0])}${exact}`);
    case 'getByPlaceholder':
      return chain(`element with placeholder ${named(args[0])}`);
    case 'getByTestId':
      return chain(`element with test id ${named(args[0])}`);
    case 'getByTitle':
      return chain(`element with title ${named(args[0])}`);
    case 'getByAltText':
      return chain(`image with alt text ${named(args[0])}`);
    case 'locator':
      return chain(`element ${val(args[0], ctx)}`);
    case 'first':
      return `first ${outer}`;
    case 'last':
      return `last ${outer}`;
    case 'nth':
      return `item number ${Number(args[0].value) + 1} of ${outer}`;
    case 'filter':
      return `${outer} containing ${options.hasText ? val(options.hasText, ctx) : list(args, ctx)}`;
    default:
      return fallback(ctx, node, codeOf(ctx.scope.mod, node));
  }
}

const result = (text, noun, kind = 'action', extra = {}) => ({ text, noun, kind, ...extra });

// a call: `text` is the sentence used as a step, `noun` is used inside other sentences
function call(node, ctx) {
  const { callee, arguments: args } = node;

  if (callee.type === 'Identifier') {
    const name = callee.name;
    const binding = ctx.scope.get(name);
    const words = humanize(name);

    if (binding?.type === 'unit') {
      const using = args.length ? ` with ${args.map((a) => wrapNoun(a, ctx)).join(', ')}` : '';
      return result(`Call “${words}”${using}`, `result of “${words}”${using}`, 'unit');
    }
    if (binding?.type === 'fn') return helperCall(binding, args, ctx);
    if (name === 'readFile') {
      const noun = `contents of the file at ${val(args[0], ctx)}${args[1] ? `, read as ${val(args[1], ctx)} text` : ''}`;
      return result(`Read the ${noun}`, noun);
    }
    if (name === 'Boolean' || name === 'String' || name === 'Number') {
      const noun = `${list(args, ctx)} as a ${name.toLowerCase()}`;
      return result(`Convert ${noun}`, noun);
    }
    const text = `Call “${words}”${args.length ? ` with ${list(args, ctx)}` : ''}`;
    fallback(ctx, node, text);
    return result(text, `result of “${words}”`);
  }

  const method = propName(callee);
  const target = strip(callee.object);
  const owner = target.type === 'Identifier' ? target.name : target.property?.name;
  const on = () => val(target, ctx);
  const a = (i) => val(args[i], ctx);
  const simple = (text, noun = text.charAt(0).toLowerCase() + text.slice(1), kind = 'action') => result(text, noun, kind);

  // actions on page elements
  if (isLocator(target, ctx.scope)) {
    const element = loc(target, ctx);
    const verbs = {
      click: () => simple(`Click the ${element}`),
      fill: () => simple(`Enter ${a(0)} into the ${element}`),
      press: () => simple(`Press the ${a(0)} key in the ${element}`),
      check: () => simple(`Check the ${element}`),
      uncheck: () => simple(`Uncheck the ${element}`),
      selectOption: () => simple(`Select ${a(0)} in the ${element}`),
      hover: () => simple(`Hover over the ${element}`),
      getAttribute: () => result(`Read attribute ${a(0)} of the ${element}`, `attribute ${a(0)} of the ${element}`),
      evaluateAll: () => {
        const fn = args[0];
        const scope = childScope(ctx.scope);
        if (fn.params[0]) scope.set(fn.params[0].name, { type: 'bound', text: `the matches of ${element}` });
        const noun = val(fn.body, inScope(ctx, scope));
        return result(`Read ${noun}`, noun);
      },
    };
    if (verbs[method]) return verbs[method]();
  }

  if (owner === 'page') {
    if (method === 'goto') return simple(`Open the page ${a(0)}`, undefined, 'setup');
    if (method === 'reload') return simple('Reload the page');
    if (method === 'waitForEvent') {
      const noun = `${args[0].value} event`;
      return result(`Wait for the ${noun}`, noun, 'action', { waiter: noun });
    }
    if (method === 'on' || method === 'once') {
      const when = method === 'on' ? 'Every time' : 'The next time';
      const { body, params } = args[1];
      const scope = childScope(ctx.scope, params);
      const children =
        body.type === 'BlockStatement' ? statements(body.body, scope) : [expressionStep(body, body, scope)];
      return result(`${when} the page raises a ${quote(args[0].value)} event, do the following`, 'event listener', 'setup', {
        children,
      });
    }
    if (method === 'evaluate') {
      const [fn, input] = args;
      const scope = childScope(ctx.scope, fn.params);
      const bind = (pattern, value) => {
        if (!pattern || !value) return;
        if (pattern.type === 'Identifier') scope.set(pattern.name, { type: 'bound', text: val(value, ctx) });
        else if (pattern.type === 'ArrayPattern' && strip(value).type === 'ArrayExpression') {
          pattern.elements.forEach((element, i) => bind(element, strip(value).elements[i]));
        }
      };
      bind(fn.params[0], input);
      const body = fn.body.type === 'BlockStatement' ? val(fn, ctx) : call(strip(fn.body), inScope(ctx, scope));
      const text = typeof body === 'string' ? body : body.text;
      return result(`Inside the browser page: ${text}`, `value read inside the page: ${body.noun ?? body}`);
    }
    if (method === 'title') return result('Read the page title', 'page title');
    if (method === 'url') return result('Read the page address', 'page address');
  }

  if (owner === 'request' && /^(get|post|put|patch|delete|head)$/.test(method)) {
    const options = args[1] ? ` with ${a(1)}` : '';
    const text = `Send ${method.toUpperCase()} request to ${a(0)}${options}`;
    ctx.methods.add(method.toUpperCase());
    return result(text, `response to ${method.toUpperCase()} ${a(0)}${options}`, 'request');
  }

  if (owner === 'localStorage') {
    if (method === 'setItem') return simple(`Save ${a(1)} in browser storage under ${a(0)}`);
    if (method === 'getItem') {
      return result(`Read browser storage entry ${a(0)}`, `browser storage entry ${a(0)}`);
    }
  }

  if (owner === 'vi') {
    if (method === 'fn') {
      const noun = args.length ? `mock ${val(args[0], ctx)}` : 'mock function';
      return result(`Create a ${noun}`, noun, 'setup');
    }
    if (method === 'stubGlobal') return simple(`Replace the global ${a(0)} with ${a(1)}`, undefined, 'setup');
    if (method === 'unstubAllGlobals') return simple('Restore all replaced global objects', undefined, 'setup');
    if (method === 'mock') return simple(`Mock module ${a(0)}`, undefined, 'setup');
  }
  if (/^mock(Resolved|Rejected|Return)(ed)?Value(Once)?$/.test(method)) {
    const verb = method.startsWith('mockResolved') ? 'resolve with' : method.startsWith('mockRejected') ? 'reject with' : 'return';
    return simple(`Make ${on()} ${verb} ${a(0)}`, undefined, 'setup');
  }

  if (owner === 'JSON') {
    const noun = method === 'stringify' ? `${a(0)} written as JSON text` : `${a(0)} read as JSON`;
    return result(`Convert ${noun}`, noun);
  }
  if (owner === 'Buffer' && method === 'from') {
    return result(`Make bytes from ${a(0)}`, `bytes ${a(0)}`);
  }
  if (owner === 'Array' && method === 'from' && args[1]) {
    const fn = args[1];
    const scope = childScope(ctx.scope, fn.params);
    const length = args[0].properties?.find((p) => keyName(p) === 'length')?.value;
    const position = fn.params[1] ? ` (where <${fn.params[1].name}> counts from 0)` : '';
    const noun = `list of ${length ? val(length, ctx) : a(0)} items, each being ${val(fn.body, inScope(ctx, scope))}${position}`;
    return result(`Make a ${noun}`, noun, 'setup');
  }
  if (method === 'fill' && target.type === 'CallExpression' && target.callee.name === 'Array') {
    const noun = `${val(target.arguments[0], ctx)} copies of ${a(0)}`;
    return result(`Make ${noun}`, noun, 'setup');
  }

  if (method === 'join') {
    const separator = args[0] ? a(0) : '","';
    const noun = separator === '""' ? `${on()}, joined together` : `${on()}, joined with ${separator}`;
    return result(`Join ${noun}`, noun, 'setup');
  }
  if (method === 'getAttribute') return result(`Read attribute ${a(0)} of ${on()}`, `attribute ${a(0)} of ${on()}`);
  const bytes = { readUInt32BE: '4-byte number', readUInt8: '1-byte number' }[method];
  if (bytes) {
    const noun = `${bytes} at byte ${a(0)} of ${on()}`;
    return result(`Read the ${noun}`, noun);
  }
  if (method === 'map' || method === 'flatMap') {
    const fn = args[0];
    const scope = childScope(ctx.scope, fn.params);
    const body = strip(fn.body);
    const own = (object) => strip(object)?.name === fn.params[0]?.name;
    const noun =
      body.type === 'CallExpression' && body.callee.property?.name === 'getAttribute' && own(body.callee.object)
        ? `list of attribute ${val(body.arguments[0], ctx)} from each of ${on()}`
        : body.type === 'MemberExpression' && own(body.object)
        ? `list of “${propName(body)}” from each item of ${on()}`
        : `list made from each <${fn.params[0]?.name}> in ${on()}: ${val(body, inScope(ctx, scope))}`;
    return result(`Make a ${noun}`, noun);
  }
  if (method === 'slice') {
    const [from, to] = args;
    const noun =
      from?.value === 0 && to ? `first ${a(1)} items of ${on()}` : `items of ${on()} from position ${list(args, ctx).replace(', ', ' to ')}`;
    return result(`Take the ${noun}`, noun);
  }
  if (method === 'push') return simple(`Add ${list(args, ctx)} to ${on()}`);
  if (method === 'toString' && !args.length) return result(`Convert ${on()} to text`, `${on()} as text`);

  // objects handed over by the browser
  const noArgs = {
    dismiss: () => simple(`Dismiss the dialog ${on()}`),
    accept: () => simple(`Accept the dialog ${on()}`),
    message: () => result(`Read the message of ${on()}`, `message of ${on()}`),
    suggestedFilename: () => result(`Read the file name of ${on()}`, `suggested file name of ${on()}`),
    path: () => result(`Locate ${on()}`, `saved file of ${on()}`),
    ok: () => result(`Check that ${on()} succeeded`, `success flag of ${on()}`),
    headers: () => result(`Read the headers of ${on()}`, `headers of ${on()}`),
    body: () => result(`Read the body of ${on()}`, `body of ${on()}`),
    text: () => result(`Read the text of ${on()}`, `text of ${on()}`),
    json: () => result(`Read ${on()} as JSON`, `${on()} read as JSON`),
  };
  if (noArgs[method]) return noArgs[method]();
  if (method === 'setFiles') return simple(`In ${on()}, choose the file ${a(0)}`);

  const text = `Call “${humanize(method)}” on ${on()}${args.length ? ` with ${list(args, ctx)}` : ''}`;
  fallback(ctx, node, text);
  return result(text, `result of “${humanize(method)}” on ${on()}${args.length ? ` with ${list(args, ctx)}` : ''}`);
}

function wrapNoun(node, ctx) {
  const inner = strip(node);
  const text = val(node, ctx);
  return inner?.type === 'CallExpression' && !ctx.replace.has(inner) ? `(${text})` : text;
}

const helperCache = new Map();

// a function written for the tests: named, with an expandable list of what it does
function helperCall(binding, args, ctx) {
  const fn = binding.node;
  const words = humanize(binding.name);
  const passed = fn.params
    .map((param, i) => {
      if (!args[i]) return null;
      const name = param.type === 'RestElement' ? param.argument.name : param.name;
      if (name === 'page' || name === 'request') return null;
      if (param.type === 'RestElement') return `${name} = ${list(args.slice(i), ctx)}`;
      return `${name} = ${val(args[i], ctx)}`;
    })
    .filter(Boolean);
  const using = passed.length ? ` (${passed.join('; ')})` : '';

  if (!helperCache.has(fn)) {
    helperCache.set(fn, { steps: [], setup: false, methods: [] });
    const scope = childScope(binding.scope, fn.params);
    const steps =
      fn.body.type === 'BlockStatement'
        ? statements(fn.body.body, scope)
        : [returnStep(fn.body, fn.body, scope)];
    helperCache.set(fn, {
      steps,
      check: steps.length > 0 && steps.every((s) => s.kw === 'then'),
      data: !/\b(page|request)\b/.test(codeOf(binding.mod, fn)),
      setup: /\.goto\(|stubGlobal/.test(codeOf(binding.mod, fn)),
      methods: [...new Set(steps.flatMap((s) => s.methods ?? []))],
    });
  }
  const info = helperCache.get(fn);
  info.methods.forEach((m) => ctx.methods.add(m));
  ctx.helpers.set(binding.name, {
    name: words,
    file: relative(ROOT, binding.mod.path),
    steps: info.steps,
    note: noteAbove(binding.mod, binding.mod.source.lastIndexOf('\n', fn.start) + 1),
    code: binding.code ?? codeOf(binding.mod, fn),
  });
  const kind = info.check ? 'check' : info.setup || info.data ? 'setup' : 'action';
  return result(`Helper “${words}”${using}`, `result of helper “${words}”${using}`, kind);
}

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------

function expectChain(node) {
  node = strip(node);
  if (node?.type !== 'CallExpression' || node.callee.type !== 'MemberExpression') return null;
  const modifiers = [];
  let current = node.callee.object;
  while (current.type === 'MemberExpression') {
    modifiers.push(propName(current));
    current = current.object;
  }
  if (current.type !== 'CallExpression') return null;
  const root = current.callee.name ?? current.callee.object?.name;
  if (root !== 'expect') return null;
  return { matcher: propName(node.callee), args: node.arguments, modifiers, subject: current.arguments[0], message: current.arguments[1] };
}

function matcherText(matcher, args, negated, ctx) {
  const a = (i) => val(args[i], ctx);
  const is = negated ? 'is not' : 'is';
  const does = (verb, plural) => (negated ? `does not ${verb}` : plural);
  const table = {
    toBe: () => `${does('equal', 'equals')} ${a(0)}`,
    toEqual: () => `${does('equal', 'equals')} ${a(0)}`,
    toStrictEqual: () => `${does('strictly equal', 'strictly equals')} ${a(0)}`,
    toBeNull: () => `${is} null (no value)`,
    toBeUndefined: () => `${is} undefined`,
    toBeTruthy: () => `${is} truthy`,
    toBeFalsy: () => `${is} falsy`,
    toBeVisible: () => `${is} visible`,
    toBeHidden: () => `${is} hidden`,
    toBeDisabled: () => `${is} disabled`,
    toBeEnabled: () => `${is} enabled`,
    toBeChecked: () => `${is} checked`,
    toHaveValue: () => `${does('have', 'has')} the value ${a(0)}`,
    toHaveText: () => `${does('have', 'has')} the text ${a(0)}`,
    toContainText: () => `${does('contain', 'contains')} the text ${a(0)}`,
    toHaveCount: () => `${does('appear', 'appears')} ${a(0)} time(s)`,
    toHaveURL: () => `${does('have', 'has')} the address ${a(0)}`,
    toHaveTitle: () => `${does('have', 'has')} the title ${a(0)}`,
    toHaveAttribute: () => `${does('have', 'has')} attribute ${a(0)}${args[1] ? ` ${strip(args[1]).regex ? 'matching' : 'equal to'} ${a(1)}` : ''}`,
    toContain: () => `${does('contain', 'contains')} ${a(0)}`,
    toHaveLength: () => `${does('have', 'has')} length ${a(0)}`,
    toMatchObject: () => `${does('include', 'includes')} the fields ${a(0)}`,
    toHaveBeenCalledWith: () => `was ${negated ? 'not ' : ''}called with ${list(args, ctx)}`,
    toHaveBeenCalled: () => `was ${negated ? 'not ' : ''}called`,
    toThrow: () => `${does('throw', 'throws')}${args.length ? ` ${a(0)}` : ' an error'}`,
  };
  if (table[matcher]) return table[matcher]();
  return fallback(ctx, args[0] ?? { start: 0 }, `${negated ? 'not ' : ''}${humanize(matcher)} ${list(args, ctx)}`);
}

// the call whose result is being checked, if the check has one inside
function actedCall(node, scope) {
  node = strip(node);
  while (node) {
    if (node.type === 'MemberExpression') node = strip(node.object);
    else if (node.type === 'CallExpression') {
      if (isLocator(node, scope)) return null;
      if (node.callee.type === 'Identifier') {
        const type = scope.get(node.callee.name)?.type;
        return type === 'unit' || type === 'fn' ? node : null;
      }
      if (strip(node.callee.object).name === 'request') return node;
      node = strip(node.callee.object);
    } else return null;
  }
  return null;
}

function describeSubject(node, ctx) {
  const inner = strip(node);
  if (inner.type === 'Identifier' && inner.name === 'page') return 'the page';
  if (inner.type === 'Identifier') {
    const text = val(inner, ctx);
    return /^</.test(text) || ctx.scope.get(inner.name)?.type === 'locator' ? text : `<${inner.name}>`;
  }
  return val(node, ctx);
}

function assertionSteps(chain, statement, scope) {
  const steps = [];
  const code = codeOf(scope.mod, statement);
  const subjectCtx = context(scope);

  const acted = actedCall(chain.subject, scope);
  if (acted) {
    const ctx = context(scope);
    const info = call(acted, ctx);
    steps.push(finish({ kw: info.kind === 'setup' ? 'setup' : 'action', text: info.text, code }, ctx));
    subjectCtx.replace.set(acted, 'the result');
  }

  let subject = describeSubject(chain.subject, subjectCtx);
  const negated = chain.modifiers.includes('not');
  const asynchronous = chain.modifiers.includes('rejects') ? 'rejection of ' : chain.modifiers.includes('resolves') ? 'resolved value of ' : '';
  const succeeded = /^success flag of (.*)$/.exec(subject);
  const expected = chain.args[0]?.value;
  let text =
    succeeded && chain.matcher === 'toBe' && typeof expected === 'boolean'
      ? `${succeeded[1]} is ${expected === negated ? 'not ' : ''}successful (ok)`
      : `${asynchronous}${subject} ${matcherText(chain.matcher, chain.args, negated, subjectCtx)}`;
  if (chain.message) text += ` (checked for ${val(chain.message, subjectCtx)})`;
  if (!text.startsWith('the ')) text = text.charAt(0).toUpperCase() + text.slice(1);
  steps.push(finish({ kw: 'then', text, code }, subjectCtx));
  return steps;
}

// ---------------------------------------------------------------------------
// Statements
// ---------------------------------------------------------------------------

function finish(step, ctx) {
  if (ctx.helpers.size) step.helpers = [...ctx.helpers.values()];
  if (ctx.defs.size) step.defs = [...ctx.defs.values()];
  if (ctx.methods.size) step.methods = [...ctx.methods];
  return step;
}

const roleOf = (info) => ({ setup: 'setup', check: 'then' })[info.kind] ?? 'action';

function returnStep(argument, node, scope) {
  const ctx = context(scope);
  const inner = strip(argument);
  const answer = ['dismiss', 'accept'].includes(inner.callee?.property?.name);
  const text = answer ? call(inner, ctx).text : `Return ${val(argument, ctx)}`;
  return finish({ kw: 'action', text, code: codeOf(scope.mod, node) }, ctx);
}

function expressionStep(expression, statement, scope) {
  const node = strip(expression);
  const code = codeOf(scope.mod, statement);
  const ctx = context(scope);

  if (node.type === 'CallExpression') {
    const method = node.callee.type === 'MemberExpression' ? propName(node.callee) : null;
    if (method === 'step' && node.callee.object.name === 'test') {
      return { kw: 'action', text: `Step: ${val(node.arguments[0], ctx)}`, code, children: statements(node.arguments[1].body.body, childScope(scope)) };
    }
    const info = call(node, ctx);
    const step = { kw: roleOf(info), text: info.text, code };
    if (info.children) step.children = info.children;
    return finish(step, ctx);
  }
  if (node.type === 'AssignmentExpression') {
    return finish({ kw: 'action', text: `Set ${val(node.left, ctx)} to ${val(node.right, ctx)}`, code }, ctx);
  }
  if (node.type === 'Identifier' && expression.type === 'AwaitExpression') {
    const binding = scope.get(node.name);
    return { kw: 'action', text: `Wait until the ${binding?.waiter ?? 'operation'} <${node.name}> happens`, code };
  }
  return finish({ kw: 'action', text: val(node, ctx), code }, ctx);
}

function declarationStep(declaration, statement, scope) {
  const { id, init } = declaration;
  const code = codeOf(scope.mod, statement);
  // functions, page elements and fixed values are shown where they are used
  bindDeclaration(scope, declaration, statement);
  const binding = id.type === 'Identifier' ? scope.get(id.name) : null;
  if (binding && ['fn', 'locator', 'literal'].includes(binding.type)) return null;

  const names = patternNames(id);
  // from here on the name stands for a value produced while the test runs, not for fixed data
  for (const name of names) scope.set(name, { type: 'var', name });
  const saveAs = names.map((n) => `<${n}>`).join(' and ');
  const ctx = context(scope);
  const node = strip(init);
  const done = (step) => finish({ ...step, code }, ctx);

  if (!node) return done({ kw: 'setup', text: `Declare ${saveAs}` });
  if (node.type === 'ArrayExpression' && !node.elements.length) {
    return done({ kw: 'setup', text: `Start with an empty list ${saveAs}` });
  }
  if (id.type === 'ObjectPattern') ctx.pattern = names.map((n) => `its “${n}” as <${n}>`).join(' and ');
  if (node.type === 'Identifier' && init.type === 'AwaitExpression' && scope.get(node.name)?.waiter) {
    return done({ kw: 'action', text: `Wait until the ${scope.get(node.name).waiter} happens (kept as ${saveAs})` });
  }
  // a request nested inside the value gets its own step
  const acted = node.type === 'CallExpression' && actedCall(node, scope);
  if (acted && acted !== node && strip(acted.callee.object)?.name === 'request') {
    const sendCtx = context(scope);
    const send = finish({ kw: 'action', text: call(acted, sendCtx).text, code }, sendCtx);
    ctx.replace.set(acted, 'the response');
    return [send, done({ kw: 'action', text: `Let ${saveAs} be ${val(node, ctx)}` })];
  }
  if (node.type === 'CallExpression' && !isLocator(node, scope)) {
    const info = call(node, ctx);
    if (info.waiter) {
      const waiting = init.type !== 'AwaitExpression';
      scope.set(id.name, { type: 'var', name: id.name, waiter: info.waiter });
      return done({ kw: 'action', text: `${waiting ? 'Start waiting' : 'Wait'} for the ${info.waiter} (kept as ${saveAs})` });
    }
    const keep = ctx.pattern ? `keep ${ctx.pattern}` : `keep the result as ${saveAs}`;
    const text = /^(Call|Helper|Send)/.test(info.text) ? `${info.text}, and ${keep}` : `Let ${saveAs} be the ${info.noun}`;
    return done({ kw: roleOf(info), text });
  }
  const kind = node.type === 'ObjectExpression' ? 'setup' : 'action';
  return done({ kw: kind, text: `Let ${saveAs} be ${val(node, ctx)}` });
}

function statements(nodes, scope) {
  const steps = [];
  for (const node of nodes) {
    const first = steps.length;
    if (node.type === 'ExpressionStatement') {
      const chain = expectChain(node.expression);
      if (chain) steps.push(...assertionSteps(chain, node, scope));
      else steps.push(expressionStep(node.expression, node, scope));
    } else if (node.type === 'VariableDeclaration') {
      for (const declaration of node.declarations) {
        const step = declarationStep(declaration, node, scope);
        if (step) steps.push(...[step].flat());
      }
    } else if (node.type === 'ReturnStatement') {
      if (node.argument) steps.push(returnStep(node.argument, node, scope));
    } else if (node.type === 'ForOfStatement') {
      const ctx = context(scope);
      const names = patternNames(node.left.declarations[0].id);
      const text = `For each ${names.map((n) => `<${n}>`).join(', ')} in ${val(node.right, ctx)}`;
      const body = node.body.type === 'BlockStatement' ? node.body.body : [node.body];
      const children = statements(body, childScope(scope, [node.left.declarations[0].id]));
      const kw = children.some((c) => c.kw === 'then') ? 'then' : 'action';
      steps.push(finish({ kw, text, code: codeOf(scope.mod, node), children }, ctx));
    } else if (node.type === 'IfStatement') {
      const ctx = context(scope);
      const block = (n) => statements(n.type === 'BlockStatement' ? n.body : [n], childScope(scope));
      steps.push(finish({ kw: 'action', text: `If ${val(node.test, ctx)}`, code: codeOf(scope.mod, node), children: block(node.consequent) }, ctx));
      if (node.alternate) steps.push({ kw: 'action', text: 'Else', code: codeOf(scope.mod, node.alternate), children: block(node.alternate) });
    } else if (node.type === 'ThrowStatement') {
      const ctx = context(scope);
      steps.push(finish({ kw: 'action', text: `Throw ${val(node.argument, ctx)}`, code: codeOf(scope.mod, node) }, ctx));
    } else {
      const ctx = context(scope);
      const code = codeOf(scope.mod, node);
      steps.push({ kw: 'action', text: fallback(ctx, node, `Code that is not translated: ${code}`), code });
    }
    const note = node.start !== undefined && noteAbove(scope.mod, node.start);
    if (note && steps[first]) steps[first].note = note;
  }
  return steps;
}

// setup/action/then -> Given / When / Then, with And for repeats
function keywords(steps, background = false) {
  let phase = 'Given';
  let previous = '';
  return steps.map((step) => {
    if (step.kw === 'then') phase = 'Then';
    else if (background) phase = 'Given';
    else if (step.kw === 'action') phase = 'When';
    else if (phase !== 'Given') phase = 'When';
    const kw = phase === previous ? 'And' : phase;
    previous = phase;
    return { ...step, kw, role: phase.toLowerCase(), children: step.children && nested(step.children) };
  });
}
// steps inside a helper, loop or listener: no Given/When/Then, only a check mark for checks
const nested = (steps) =>
  steps.map((s) => ({
    ...s,
    kw: s.kw === 'then' ? 'Check' : '•',
    role: s.kw === 'then' ? 'then' : 'sub',
    children: s.children && nested(s.children),
  }));

function finalizeHelpers(steps) {
  return steps.map((step) => ({
    ...step,
    helpers: step.helpers?.map((h) => ({ ...h, steps: nested(h.steps.map((s) => ({ ...s }))) })),
    children: step.children && finalizeHelpers(step.children),
  }));
}

// ---------------------------------------------------------------------------
// Test structure
// ---------------------------------------------------------------------------

// recognizes test(), it(), test.each(table)(), test.describe(), hooks and their variants
function testCall(node) {
  node = strip(node);
  if (node?.type !== 'CallExpression') return null;
  const path = [];
  let table = null;
  let current = node.callee;
  if (current.type === 'CallExpression') {
    table = current.arguments[0];
    current = current.callee;
  }
  while (current.type === 'MemberExpression') {
    path.unshift(propName(current));
    current = current.object;
  }
  if (current.type !== 'Identifier') return null;
  path.unshift(current.name);
  const [root, ...rest] = path;
  if (!['test', 'it', 'describe', 'xit', 'beforeEach', 'afterEach', 'beforeAll', 'afterAll'].includes(root)) return null;
  const hook = path.find((p) => /^(before|after)(Each|All)$/.test(p));
  if (hook) return { type: 'hook', hook, fn: node.arguments[0] };
  const fn = node.arguments.findLast(isFunction);
  const title = node.arguments[0];
  const flags = rest.filter((p) => ['skip', 'todo', 'only', 'fixme', 'fail', 'slow'].includes(p));
  if (root === 'xit') flags.push('skip');
  if (path.includes('describe')) return { type: 'suite', title, fn, flags };
  if (rest.some((p) => !['skip', 'todo', 'only', 'fixme', 'fail', 'slow', 'each'].includes(p))) return null;
  if (!title || (!fn && !flags.includes('todo'))) return null;
  return { type: 'test', title, fn, flags, table: rest.includes('each') ? table : null, options: node.arguments[1], node };
}

// the title exactly as written in the source (quotes removed)
function titleText(node, mod) {
  if (node.type === 'Literal') return node.value;
  return mod.source.slice(node.start + 1, node.end - 1);
}

function arrayElements(node, scope) {
  node = strip(node);
  if (node.type === 'ArrayExpression') return { elements: node.elements, scope };
  if (node.type === 'Identifier') {
    const binding = scope.get(node.name);
    if (binding?.node) return arrayElements(binding.node, binding.scope);
  }
  return null;
}

// parametrized tests: the data as an Examples table
function examplesFrom(source, pattern, params, scope, spread) {
  const data = arrayElements(source, scope);
  if (!data) return null;
  const header = pattern
    ? patternNames(pattern)
    : params.map((p, i) => (p.name === '_' ? 'title value' : (p.name ?? `value ${i + 1}`)));
  const defs = new Map();
  const helpers = new Map();
  const spreadRows = pattern
    ? pattern.type === 'ArrayPattern'
    : spread && data.elements.every((e) => e.type === 'ArrayExpression');
  const rows = data.elements.map((element) => {
    const cells = spreadRows && element.type === 'ArrayExpression' ? element.elements : [element];
    return cells.map((cell) => {
      const ctx = context(data.scope);
      const text = val(cell, ctx);
      for (const [k, v] of ctx.defs) defs.set(k, v);
      for (const [k, v] of ctx.helpers) helpers.set(k, v);
      return { v: text, code: codeOf(data.scope.mod, cell) };
    });
  });
  const width = Math.max(...rows.map((r) => r.length));
  while (header.length < width) header.push(`value ${header.length + 1}`);
  return {
    header: header.slice(0, width),
    rows,
    defs: [...defs.values()],
    helpers: [...helpers.values()].map((h) => ({ ...h, steps: nested(h.steps) })),
  };
}

function classify(name, steps) {
  const find = (words) => words.map((re) => re.exec(name)?.[0]).find(Boolean);
  const permission = find(PERMISSION_WORDS);
  if (permission) return { kind: 'perm', why: `title contains “${permission}”` };
  const status = steps.map((s) => /status.*equals ([45]\d\d)\b/i.exec(s.text)?.[1]).find(Boolean);
  if (status === '401' || status === '403') return { kind: 'perm', why: `expects status ${status}` };
  if (!/\(successful\)/i.test(name)) {
    const negative = find(NEGATIVE_WORDS);
    if (negative) return { kind: 'neg', why: `title contains “${negative}”` };
  }
  if (status) return { kind: 'neg', why: `expects status ${status}` };
  return { kind: 'pos', why: 'no negative or permission keyword in the title' };
}

const allSteps = (steps = []) =>
  steps.flatMap((s) => [s, ...allSteps(s.children), ...(s.helpers ?? []).flatMap((h) => allSteps(h.steps))]);

function readSuites(path) {
  const mod = loadModule(path);
  const file = relative(ROOT, path);
  const suites = [];

  function visit(nodes, scope, suite, inherited, loop) {
    // hooks apply to every test of the block, wherever they are written
    const before = [...inherited.before];
    const after = [...inherited.after];
    for (const node of nodes) {
      const found = node.type === 'ExpressionStatement' && testCall(node.expression);
      if (found?.type !== 'hook') continue;
      const hookScope = childScope(scope, found.fn.params);
      const body = found.fn.body.type === 'BlockStatement' ? found.fn.body.body : [{ type: 'ExpressionStatement', expression: found.fn.body, ...pos(found.fn.body) }];
      (found.hook.startsWith('before') ? before : after).push(...statements(body, hookScope));
    }

    for (const node of nodes) {
      if (node.type === 'VariableDeclaration' && suite.scopeNode !== null) {
        if (scope !== mod.scope) for (const d of node.declarations) bindDeclaration(scope, d, node);
        continue;
      }
      if (node.type === 'ForOfStatement') {
        const declarationId = node.left.declarations[0].id;
        visit(node.body.body, childScope(scope, [declarationId]), suite, { before, after }, { pattern: declarationId, source: node.right, scope });
        continue;
      }
      if (node.type !== 'ExpressionStatement') continue;
      const found = testCall(node.expression);
      if (!found || found.type === 'hook') continue;

      if (found.type === 'suite') {
        const inner = newSuite(titleText(found.title, mod), lineOf(mod, node.start), found.flags);
        visit(found.fn.body.body, childScope(scope), inner, { before, after }, loop);
        continue;
      }

      const target = suite.target ?? (suite.target = newSuite(null, 1, []));
      const testScope = childScope(scope, found.fn?.params ?? []);
      const body = found.fn?.body;
      const raw = !body
        ? []
        : body.type === 'BlockStatement'
          ? statements(body.body, testScope)
          : [expressionStep(body, body, testScope)];
      const steps = finalizeHelpers(keywords(raw));
      const name = titleText(found.title, mod);

      let examples = null;
      if (found.table) examples = examplesFrom(found.table, null, found.fn.params, scope, true);
      else if (loop) examples = examplesFrom(loop.source, loop.pattern, [], loop.scope, false);
      if ((found.table || loop) && !examples) fallback(context(scope), node, `Test data cannot be read: ${name}`);

      const tags = [...name.matchAll(/(?<![\w.])@[a-z][\w-]*(?![\w(-])/gi)].map((m) => m[0]);
      const tagOption = found.options?.properties?.find((p) => keyName(p) === 'tag')?.value;
      if (tagOption) tags.push(...(tagOption.elements ?? [tagOption]).map((e) => e.value));

      target.background = finalizeHelpers(keywords(before, true));
      target.after = nested(finalizeHelpers(after.map((s) => ({ ...s }))));
      target.scenarios.push({
        note: noteAbove(mod, node.start),
        name,
        line: lineOf(mod, node.start),
        endLine: lineOf(mod, node.end),
        outline: Boolean(found.table || loop),
        tags,
        flags: [...new Set([...target.flags, ...found.flags])],
        steps,
        examples: examples ? [examples] : [],
        code: codeOf(mod, node),
        ...classify(name, allSteps(steps)),
      });
    }
  }

  function newSuite(title, line, flags) {
    const suite = { title, line, flags, background: [], after: [], scenarios: [] };
    suite.target = suite;
    suites.push(suite);
    return suite;
  }

  const rootSuite = { target: null, flags: [] };
  visit(mod.program.body, mod.scope, rootSuite, { before: [], after: [] }, null);

  return suites
    .filter((s) => s.scenarios.length)
    .map(({ target, ...s }) => ({
      ...s,
      file,
      dir: dirname(file),
      title: s.title ?? file.split('/').pop(),
      fromFile: s.title === null,
    }));
}

const pos = (node) => ({ start: node.start, end: node.end });

// ---------------------------------------------------------------------------
// Test lists from the runners
// ---------------------------------------------------------------------------

function runJson(bin, args) {
  const out = execFileSync(join(ROOT, 'node_modules/.bin', bin), args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  return JSON.parse(out);
}

function playwrightList() {
  const report = runJson('playwright', ['test', '--list', '--reporter=json']);
  const tests = [];
  const visit = (suite) => {
    for (const spec of suite.specs ?? []) {
      tests.push({
        runner: 'Playwright',
        file: relative(ROOT, resolve(report.config.rootDir, spec.file)),
        line: spec.line,
        name: spec.title,
        projects: spec.tests.map((t) => t.projectName),
      });
    }
    (suite.suites ?? []).forEach(visit);
  };
  report.suites.forEach(visit);
  if (report.errors?.length) throw new Error(`Playwright: ${report.errors[0].message}`);
  return tests;
}

function vitestList() {
  return runJson('vitest', ['list', '--json', '--no-static-parse', '--includeTaskLocation']).map((t) => ({
    runner: 'Vitest',
    file: relative(ROOT, t.file),
    line: t.location.line,
    name: t.name.split(' > ').pop(),
    projects: [],
  }));
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

const files = walkDir(ROOT).sort();
const listed = [
  ...(existsSync(join(ROOT, 'node_modules/.bin/playwright')) ? playwrightList() : []),
  ...(existsSync(join(ROOT, 'node_modules/.bin/vitest')) ? vitestList() : []),
];

const suites = files.flatMap(readSuites);
const problems = [];
const unmatched = new Set(listed);

for (const suite of suites) {
  for (const scenario of suite.scenarios) {
    const runs = listed.filter((t) => t.file === suite.file && t.line >= scenario.line && t.line <= scenario.endLine);
    runs.forEach((t) => unmatched.delete(t));
    const expected = scenario.examples.length ? scenario.examples.reduce((n, e) => n + e.rows.length, 0) : 1;
    if (runs.length !== expected) {
      problems.push(`${suite.file}:${scenario.line} "${scenario.name}": parser found ${expected} check(s), runner lists ${runs.length}`);
    }
    scenario.cases = runs.length;
    scenario.runs = runs.map((t) => t.name);
    suite.runner = runs[0]?.runner ?? suite.runner;
    suite.projects = runs[0]?.projects ?? suite.projects ?? [];
  }
  const everything = [...allSteps(suite.background), ...suite.scenarios.flatMap((s) => allSteps(s.steps))];
  suite.methods = [...new Set(everything.flatMap((s) => s.methods ?? []))].sort();
  for (const scenario of suite.scenarios) {
    scenario.methods = [...new Set(allSteps(scenario.steps).flatMap((s) => s.methods ?? []))].sort();
    const code = scenario.code + suite.background.map((s) => s.code).join('\n');
    if (suite.runner === 'Vitest') scenario.type = 'Unit';
    else {
      const ui = /\bpage\b/.test(code);
      const api = /\brequest\b/.test(code);
      scenario.type = ui && api ? 'UI + API' : api ? 'API' : 'UI';
    }
    delete scenario.endLine;
  }
  suite.types = [...new Set(suite.scenarios.map((s) => s.type))];
}

for (const t of unmatched) problems.push(`${t.file}:${t.line} "${t.name}": listed by ${t.runner}, not found by the parser`);

// independent count of test declarations in the source text, like grep -c
const declared = files.reduce(
  (n, f) => n + (readFileSync(f, 'utf8').match(/^[ \t]*(test|it)(\.(each|skip|only|fixme|todo|fail))?\(/gm)?.length ?? 0),
  0,
);
const scenarios = suites.flatMap((s) => s.scenarios);
if (declared !== scenarios.length) problems.push(`text search finds ${declared} test declarations, parser found ${scenarios.length}`);

// the keyword patterns as plain words: optional endings and word boundaries removed
function readable(patterns) {
  return patterns.map((r) =>
    r.source
      .replace(/\\b/g, '')
      .replace('l?', '')
      .replace('[sz]', 'z')
      .replace(/\([^)]*\)\?/g, '')
      .replace(/s\?$/, ''),
  );
}

const dirs = [...new Set(suites.map((s) => s.dir))].sort();
const playwrightConfig = ['playwright.config.ts', 'playwright.config.js'].map((f) => join(ROOT, f)).find(existsSync);
const retries = playwrightConfig && /^\s*retries:\s*(.+?),?\s*$/m.exec(readFileSync(playwrightConfig, 'utf8'))?.[1];

const data = {
  project: JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).name,
  generated: new Date().toISOString().slice(0, 10),
  files: files.length,
  retries: retries ?? null,
  fallbacks: fallbacks.length,
  keywords: { neg: readable(NEGATIVE_WORDS), perm: readable(PERMISSION_WORDS) },
  areas: dirs.map((dir) => ({ dir, title: AREAS[dir]?.title ?? dir, covers: AREAS[dir]?.covers ?? '' })),
  suites,
};

const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const template = readFileSync(join(HERE, 'template.html'), 'utf8');
const PLACEHOLDER = '/*__DATA__*/null';
if (!template.includes(PLACEHOLDER)) throw new Error('template.html has no data placeholder');
writeFileSync(join(HERE, 'index.html'), template.replace(PLACEHOLDER, () => json));

const count = (kind) => scenarios.filter((s) => s.kind === kind).length;
const checks = (runner) => suites.filter((s) => s.runner === runner).flatMap((s) => s.scenarios).reduce((n, s) => n + s.cases, 0);
console.log(`Files:     ${files.length}`);
console.log(`Suites:    ${suites.length}`);
console.log(`Scenarios: ${scenarios.length} (text search: ${declared})`);
console.log(`Checks:    ${checks('Vitest') + checks('Playwright')} = ${checks('Vitest')} Vitest + ${checks('Playwright')} Playwright (runners list ${listed.length})`);
console.log(`Kinds:     ${count('pos')} positive, ${count('neg')} negative, ${count('perm')} permission (approximate)`);
console.log(`Generic translations: ${fallbacks.length}`);
for (const line of fallbacks) console.log(`  ${line}`);

if (process.argv.includes('--print')) {
  const print = (steps, depth) => {
    for (const s of steps) {
      console.log(`${'  '.repeat(depth)}${s.kw} ${s.text}`);
      if (s.children) print(s.children, depth + 1);
    }
  };
  const helpers = new Map();
  for (const suite of suites) {
    console.log(`\n=== ${suite.file} :: ${suite.title}`);
    if (suite.background.length) print(suite.background, 1);
    if (suite.after.length) {
      console.log('  [after]');
      print(suite.after, 1);
    }
    for (const s of suite.scenarios) {
      console.log(` - [${s.kind}] [${s.type}] ${s.name} (${s.cases}) ${s.methods.join()}`);
      print(s.steps, 2);
      for (const e of s.examples) {
        console.log(`    | ${e.header.join(' | ')}`);
        for (const row of e.rows) console.log(`    | ${row.map((c) => c.v).join(' | ')}`);
      }
      for (const step of allSteps([...suite.background, ...s.steps])) for (const h of step.helpers ?? []) helpers.set(h.name, h);
    }
  }
  for (const h of helpers.values()) {
    console.log(`\n### helper ${h.name}`);
    print(h.steps, 1);
  }
}

if (problems.length) {
  console.error(`\nCounts do not match:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`Written:   ${relative(ROOT, join(HERE, 'index.html'))}`);
