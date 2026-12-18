import type { ScriptLanguage } from '../../../shared/types.js';

export interface PineDeclarationMeta {
  version: number | null;
  kind: 'indicator' | 'strategy' | 'study' | 'library' | null;
  title?: string;
  shorttitle?: string;
  overlay?: boolean;
}

const JS_DECLARATION_RE = /^\s*(?:const|let|var\s+\w+\s*=\s*(?:function|\()|function\s+\w+\s*\()/m;
const PINE_VERSION_RE = /\/\/\s*@version\s*=\s*(\d+)/i;
const PINE_DECL_RE = /^\s*(indicator|strategy|study|library)\s*\(/m;
const PINE_CONSTRUCT_RE =
  /(?:^|[^\w.])(?:input\.(?:int|float|bool|string|color|source|timeframe|session|symbol|price|time)|plotshape|plotchar|plotcandle|plotbar|bgcolor|barcolor|table\.new|label\.new|line\.new|box\.new|request\.security|strategy\.(?:entry|exit|close|order))\s*\(|:=/m;

export function detectScriptLanguage(code: string, explicit?: ScriptLanguage): ScriptLanguage {
  if (explicit === 'pine' || explicit === 'js') return explicit;
  const src = code ?? '';
  if (PINE_VERSION_RE.test(src)) return 'pine';
  if (PINE_DECL_RE.test(src)) return 'pine';
  if (PINE_CONSTRUCT_RE.test(src) && !JS_DECLARATION_RE.test(src)) return 'pine';
  return 'js';
}

/**
 * Extracts title/shorttitle/overlay/version from a Pine script's top-level
 * `indicator(...)` / `study(...)` / `strategy(...)` call, supporting multi-line calls.
 */
export function extractPineMeta(code: string): PineDeclarationMeta {
  const versionMatch = code.match(PINE_VERSION_RE);
  const version = versionMatch ? Number(versionMatch[1]) : null;

  const declMatch = PINE_DECL_RE.exec(code);
  if (!declMatch) {
    return { version, kind: null };
  }

  const kind = declMatch[1] as PineDeclarationMeta['kind'];
  const openIdx = declMatch.index + declMatch[0].length - 1;
  const argsText = extractBalancedParenContent(code, openIdx);
  if (argsText === null) {
    return { version, kind };
  }

  const args = splitTopLevelArgs(argsText);
  let title: string | undefined;
  let shorttitle: string | undefined;
  let overlay: boolean | undefined;

  for (let i = 0; i < args.length; i++) {
    const raw = args[i].trim();
    if (!raw) continue;
    const kwMatch = /^([a-zA-Z_]\w*)\s*=\s*([\s\S]+)$/.exec(raw);
    if (kwMatch) {
      const key = kwMatch[1];
      const val = kwMatch[2].trim();
      if (key === 'title') {
        const s = unquotePineString(val);
        if (s !== undefined) title = s;
      } else if (key === 'shorttitle') {
        const s = unquotePineString(val);
        if (s !== undefined) shorttitle = s;
      } else if (key === 'overlay') {
        if (val === 'true') overlay = true;
        else if (val === 'false') overlay = false;
      }
    } else if (i === 0 && title === undefined) {
      const s = unquotePineString(raw);
      if (s !== undefined) title = s;
    } else if (i === 1 && shorttitle === undefined) {
      const s = unquotePineString(raw);
      if (s !== undefined) shorttitle = s;
    } else if (i === 2 && overlay === undefined) {
      if (raw === 'true') overlay = true;
      else if (raw === 'false') overlay = false;
    }
  }

  // In Pine Script, indicator()/study()/strategy() default to overlay=false (sub-pane) when omitted.
  const resolvedOverlay = overlay ?? false;

  return { version, kind, title, shorttitle, overlay: resolvedOverlay };
}

export function extractBalancedParenContent(code: string, openIdx: number): string | null {
  if (code[openIdx] !== '(') return null;
  let depth = 0;
  let quote: string | null = null;
  let inLineComment = false;
  for (let i = openIdx; i < code.length; i++) {
    const ch = code[i];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && code[i + 1] === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) {
        return code.slice(openIdx + 1, i);
      }
    }
  }
  return null;
}

export function splitTopLevelArgs(argStr: string): string[] {
  const out: string[] = [];
  let start = 0;
  let depthParen = 0;
  let depthBracket = 0;
  let quote: string | null = null;
  let inLineComment = false;

  for (let i = 0; i < argStr.length; i++) {
    const ch = argStr[i];
    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (quote) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && argStr[i + 1] === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen = Math.max(0, depthParen - 1);
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket = Math.max(0, depthBracket - 1);
    else if (ch === ',' && depthParen === 0 && depthBracket === 0) {
      out.push(argStr.slice(start, i));
      start = i + 1;
    }
  }
  out.push(argStr.slice(start));
  return out;
}

function unquotePineString(expr: string): string | undefined {
  const t = expr.trim();
  if (
    (t.startsWith('"') && t.endsWith('"')) ||
    (t.startsWith("'") && t.endsWith("'"))
  ) {
    return t.slice(1, -1).replace(/\\(["'\\])/g, '$1');
  }
  return undefined;
}
