import { extractBalancedParenContent, splitTopLevelArgs } from './detect.js';

const V4_INPUT_TYPE_MAP: Record<string, string> = {
  'input.integer': 'input.int',
  'input.float': 'input.float',
  'input.bool': 'input.bool',
  'input.string': 'input.string',
  'input.color': 'input.color',
  'input.source': 'input.source',
  'input.resolution': 'input.timeframe',
  'input.session': 'input.session',
  'input.symbol': 'input.symbol',
  'input.time': 'input.time',
};

const V4_TA_FUNCTIONS = new Set([
  'sma',
  'ema',
  'rma',
  'wma',
  'vwma',
  'swma',
  'alma',
  'hma',
  'rsi',
  'macd',
  'atr',
  'bb',
  'bbw',
  'kc',
  'kcw',
  'dmi',
  'cci',
  'mfi',
  'mom',
  'roc',
  'stoch',
  'sar',
  'supertrend',
  'pivothigh',
  'pivotlow',
  'highest',
  'lowest',
  'highestbars',
  'lowestbars',
  'stdev',
  'variance',
  'dev',
  'linreg',
  'change',
  'cum',
  'crossover',
  'crossunder',
  'cross',
  'rising',
  'falling',
  'valuewhen',
  'barssince',
  'percentrank',
  'correlation',
  'median',
  'mode',
  'cog',
  'cmo',
  'tsi',
  'wpr',
  'vwap',
  'tr',
  'accdist',
  'obv',
  'pvt',
  'nvi',
  'pvi',
  'wad',
  'wvad',
]);

const V4_MATH_FUNCTIONS = new Set([
  'abs',
  'acos',
  'asin',
  'atan',
  'avg',
  'ceil',
  'cos',
  'exp',
  'floor',
  'log',
  'log10',
  'max',
  'min',
  'pow',
  'round',
  'sign',
  'sin',
  'sqrt',
  'sum',
  'tan',
  'todegrees',
  'toradians',
]);

const V4_STR_FUNCTIONS = new Set([
  'tostring',
  'tonumber',
]);

const V4_REQUEST_FUNCTIONS = new Set([
  'security',
  'financial',
  'quandl',
  'splits',
  'dividends',
  'earnings',
]);

/**
 * v4 calls that take `transp`, with where their color arguments sit. v5 dropped `transp`
 * (and its positional slot), so it is folded into the colors via TRANSP_HELPER.
 */
const V4_TRANSP_CALLS: Record<
  string,
  { transpPos: number; colors: Array<{ name: string; pos: number; default?: string }> }
> = {
  plot: { transpPos: 5, colors: [{ name: 'color', pos: 2, default: 'color.blue' }] },
  bgcolor: { transpPos: 1, colors: [{ name: 'color', pos: 0 }] },
  fill: { transpPos: 3, colors: [{ name: 'color', pos: 2 }] },
  plotshape: { transpPos: 5, colors: [{ name: 'color', pos: 4, default: 'color.blue' }] },
  plotchar: { transpPos: 5, colors: [{ name: 'color', pos: 4, default: 'color.blue' }] },
  plotarrow: {
    transpPos: 4,
    colors: [
      { name: 'colorup', pos: 2 },
      { name: 'colordown', pos: 3 },
    ],
  },
};

const TRANSP_HELPER_NAME = '__retic_transp';
/** `color.new(na, t)` returns a black color in PineTS, so na must be passed through. */
const TRANSP_HELPER = `${TRANSP_HELPER_NAME}(c, t) => na(c) ? na : color.new(c, t)`;

interface TransformState {
  usesTranspHelper: boolean;
}

/** Collect user-defined function names (e.g. `my_ema(x) =>`) so we never prefix them. */
function collectUserDefinedFunctions(code: string): Set<string> {
  const names = new Set<string>();
  const re = /^\s*(?:export\s+)?([a-zA-Z_]\w*)\s*\([^)]*\)\s*=>/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) {
    names.add(m[1]);
  }
  return names;
}

/**
 * Upgrades Pine Script v3/v4 code to v5 syntax so PineTS (which supports v5 & v6)
 * can execute legacy community scripts seamlessly.
 *
 * Scripts already marked `//@version=5` or `//@version=6` are returned untouched.
 */
export function upgradePineV4ToV5(code: string): string {
  return upgradePineV4ToV5WithLineMap(code).code;
}

export interface PineUpgradeResult {
  code: string;
  /** Maps a 1-based line of the upgraded code back to the user's source line. */
  toSourceLine(line: number): number;
}

export function upgradePineV4ToV5WithLineMap(code: string): PineUpgradeResult {
  const versionMatch = /\/\/\s*@version\s*=\s*(\d+)/i.exec(code);
  const version = versionMatch ? Number(versionMatch[1]) : null;
  if (version !== null && version >= 5) {
    return { code, toSourceLine: (line) => line };
  }

  const hasLegacyDecl = /^\s*study\s*\(/m.test(code);
  if (version === null && !hasLegacyDecl) {
    // No version directive and not v4 `study(` — prepend //@version=5 so PineTS accepts it
    return { code: `//@version=5\n${code}`, toSourceLine: lineMapper([1]) };
  }

  const userFns = collectUserDefinedFunctions(code);
  /** Lines added to the upgraded code, 1-based in the upgraded numbering. */
  const inserted: number[] = [];

  // 1. Replace or prepend //@version=5
  let src: string;
  if (versionMatch) {
    src = code.replace(/\/\/\s*@version\s*=\s*\d+/i, '//@version=5');
  } else {
    src = `//@version=5\n${code}`;
    inserted.push(1);
  }

  // 2. Transform function calls & tokens while preserving strings and comments
  const state: TransformState = { usesTranspHelper: false };
  src = transformOutsideStringsAndComments(src, userFns, state);

  // 3. Define the transparency helper right below the version line
  if (state.usesTranspHelper) {
    const versionAt = /\/\/\s*@version\s*=\s*5/i.exec(src)!.index;
    const nl = src.indexOf('\n', versionAt);
    const versionLine = src.slice(0, versionAt).split('\n').length;
    src =
      nl === -1
        ? `${src}\n${TRANSP_HELPER}`
        : `${src.slice(0, nl + 1)}${TRANSP_HELPER}\n${src.slice(nl + 1)}`;
    inserted.push(versionLine + 1);
  }
  return { code: src, toSourceLine: lineMapper(inserted) };
}

function lineMapper(inserted: number[]): (line: number) => number {
  return (line) => {
    let before = 0;
    for (const l of inserted) if (l <= line) before++;
    return Math.max(1, line - before);
  };
}

function isIdentStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentChar(ch: string): boolean {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}

function skipWs(s: string, i: number): number {
  while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++;
  return i;
}

function prevNonWsChar(s: string, idx: number): string {
  for (let i = idx - 1; i >= 0; i--) {
    const ch = s[i];
    if (ch !== ' ' && ch !== '\t') return ch;
  }
  return '';
}

function rewriteV4InputCall(argsText: string): string {
  const args = splitTopLevelArgs(argsText);
  let targetFn: string | null = null;
  const kept: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const raw = args[i];
    const trimmed = raw.trim();
    const kwMatch = /^type\s*=\s*(input\.\w+)$/.exec(trimmed);
    if (kwMatch && V4_INPUT_TYPE_MAP[kwMatch[1]]) {
      targetFn = V4_INPUT_TYPE_MAP[kwMatch[1]];
      continue;
    }
    // 3rd positional arg: input(defval, title, input.color)
    if (i === 2 && V4_INPUT_TYPE_MAP[trimmed]) {
      targetFn = V4_INPUT_TYPE_MAP[trimmed];
      continue;
    }
    // v4 resolution parameter in input(..., type=input.resolution)
    kept.push(raw);
  }

  if (!targetFn) {
    return `input(${argsText})`;
  }

  // Clean up leading/trailing commas left by removed arg while preserving multiline formatting
  const joined = kept
    .map((part, idx) => (idx === 0 ? part.replace(/^\s*,/, '') : part))
    .join(',');
  return `${targetFn}(${joined})`;
}

function rewriteIffCall(argsText: string): string | null {
  const args = splitTopLevelArgs(argsText);
  if (args.length !== 3) return null;
  return `((${args[0].trim()}) ? (${args[1].trim()}) : (${args[2].trim()}))`;
}

const NAMED_ARG_RE = /^\s*([a-zA-Z_]\w*)\s*=(?!=)/;

/**
 * Drops `transp` (named or positional) and wraps the call's color arguments in the
 * transparency helper. Newlines of the dropped argument are kept so line numbers hold.
 * Returns null when the call has no `transp`.
 */
function rewriteTranspArgs(
  argsText: string,
  spec: (typeof V4_TRANSP_CALLS)[string],
  state: TransformState,
): string | null {
  const args = splitTopLevelArgs(argsText);
  const names = args.map((a) => NAMED_ARG_RE.exec(a)?.[1] ?? null);
  const firstNamed = names.findIndex((n) => n !== null);
  const positionalCount = firstNamed === -1 ? args.length : firstNamed;
  const indexOf = (name: string, pos: number): number => {
    const named = names.indexOf(name);
    if (named !== -1) return named;
    return pos < positionalCount ? pos : -1;
  };

  const transpIdx = indexOf('transp', spec.transpPos);
  if (transpIdx === -1) return null;
  const transpArg = args[transpIdx];
  const transpExpr = (names[transpIdx] ? transpArg.slice(transpArg.indexOf('=') + 1) : transpArg).trim();

  if (!/^0+(\.0*)?$/.test(transpExpr)) {
    for (const c of spec.colors) {
      const idx = indexOf(c.name, c.pos);
      if (idx === -1) {
        // `plot(x, transp=100)` hides a plot that only feeds fill(): keep the v4 default color.
        if (c.default) {
          args.push(` ${c.name}=${TRANSP_HELPER_NAME}(${c.default}, ${transpExpr})`);
          state.usesTranspHelper = true;
        }
        continue;
      }
      const arg = args[idx];
      const head = names[idx] ? arg.slice(0, arg.indexOf('=') + 1) : '';
      const body = arg.slice(head.length);
      const lead = /^\s*/.exec(body)![0];
      const trail = /\s*$/.exec(body)![0];
      const expr = body.trim();
      if (!expr || expr === 'na') continue;
      args[idx] = `${head}${lead}${TRANSP_HELPER_NAME}(${expr}, ${transpExpr})${trail}`;
      state.usesTranspHelper = true;
    }
  }

  const newlines = transpArg.replace(/[^\n]/g, '');
  args.splice(transpIdx, 1);
  if (newlines) {
    if (transpIdx < args.length) args[transpIdx] = newlines + args[transpIdx];
    else if (args.length > 0) args[args.length - 1] += newlines;
  }
  return args.join(',');
}

function transformOutsideStringsAndComments(
  src: string,
  userFns: Set<string>,
  state: TransformState,
): string {
  let out = '';
  let i = 0;
  const n = src.length;

  while (i < n) {
    const ch = src[i];

    // Line comment
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      if (nl === -1) {
        out += src.slice(i);
        break;
      }
      out += src.slice(i, nl + 1);
      i = nl + 1;
      continue;
    }

    // String literal
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < n) {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      out += src.slice(i, j);
      i = j;
      continue;
    }

    // Identifier
    if (isIdentStart(ch)) {
      let j = i + 1;
      while (j < n && isIdentChar(src[j])) j++;
      const ident = src.slice(i, j);
      const prevCh = prevNonWsChar(src, i);
      const afterWs = skipWs(src, j);
      const isCall = src[afterWs] === '(';
      const isMember = prevCh === '.';

      // v4 `study(` -> `indicator(`
      if (!isMember && isCall && ident === 'study') {
        out += 'indicator';
        i = j;
        continue;
      }

      // v4 `input(...)` -> `input.int/float/bool/string/color/source/...(...)`
      if (!isMember && isCall && ident === 'input') {
        const argsText = extractBalancedParenContent(src, afterWs);
        if (argsText !== null) {
          const transformedArgs = transformOutsideStringsAndComments(argsText, userFns, state);
          out += rewriteV4InputCall(transformedArgs);
          i = afterWs + argsText.length + 2;
          continue;
        }
      }

      // v4 `iff(c, a, b)` -> `((c) ? (a) : (b))`
      if (!isMember && isCall && ident === 'iff' && !userFns.has('iff')) {
        const argsText = extractBalancedParenContent(src, afterWs);
        if (argsText !== null) {
          const transformedArgs = transformOutsideStringsAndComments(argsText, userFns, state);
          const rewritten = rewriteIffCall(transformedArgs);
          if (rewritten) {
            out += rewritten;
            i = afterWs + argsText.length + 2;
            continue;
          }
        }
      }

      // v4 `transp=` on plot/bgcolor/fill/plotshape/plotchar/plotarrow
      const transpSpec = V4_TRANSP_CALLS[ident];
      if (!isMember && isCall && transpSpec && !userFns.has(ident)) {
        const argsText = extractBalancedParenContent(src, afterWs);
        if (argsText !== null) {
          const transformedArgs = transformOutsideStringsAndComments(argsText, userFns, state);
          const rewritten = rewriteTranspArgs(transformedArgs, transpSpec, state);
          out += `${ident}${src.slice(j, afterWs)}(${rewritten ?? transformedArgs})`;
          i = afterWs + argsText.length + 2;
          continue;
        }
      }

      // v4 unprefixed stdlib function calls
      if (!isMember && isCall && !userFns.has(ident)) {
        // Ensure it's not a function definition `fn(...) =>`
        const argsText = extractBalancedParenContent(src, afterWs);
        const afterClose = argsText !== null ? skipWs(src, afterWs + argsText.length + 2) : -1;
        const isFnDef = afterClose >= 0 && src.slice(afterClose, afterClose + 2) === '=>';
        if (!isFnDef) {
          if (V4_STR_FUNCTIONS.has(ident)) {
            out += `str.${ident}`;
            i = j;
            continue;
          }
          if (V4_REQUEST_FUNCTIONS.has(ident)) {
            out += `request.${ident}`;
            i = j;
            continue;
          }
          if (V4_TA_FUNCTIONS.has(ident)) {
            out += `ta.${ident}`;
            i = j;
            continue;
          }
          if (V4_MATH_FUNCTIONS.has(ident)) {
            out += `math.${ident}`;
            i = j;
            continue;
          }
        }
      }

      // v4 `tr` standalone built-in variable (not followed by `(` or `=` assignment or `.`)
      if (!isMember && !isCall && ident === 'tr' && !userFns.has('tr')) {
        const nextCh = src[afterWs];
        const isAssign =
          nextCh === '=' && src[afterWs + 1] !== '=' && prevCh !== '!' && prevCh !== '<' && prevCh !== '>';
        if (!isAssign && nextCh !== '.') {
          out += 'ta.tr';
          i = j;
          continue;
        }
      }

      // v4 `nz` is valid in v5 too, keep as-is
      // v4 `tickerid` -> `syminfo.tickerid`
      if (!isMember && !isCall && ident === 'tickerid') {
        out += 'syminfo.tickerid';
        i = j;
        continue;
      }
      if (!isMember && !isCall && ident === 'period') {
        // Only replace standalone `period` if it looks like a timeframe arg? Skip to avoid breaking user vars named `period`.
      }

      out += ident;
      i = j;
      continue;
    }

    out += ch;
    i++;
  }

  return out;
}
