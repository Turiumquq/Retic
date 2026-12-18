import { StreamLanguage } from '@codemirror/language';

const KEYWORDS = new Set([
  'if',
  'else',
  'for',
  'to',
  'by',
  'in',
  'while',
  'switch',
  'break',
  'continue',
  'var',
  'varip',
  'const',
  'simple',
  'series',
  'export',
  'import',
  'as',
  'type',
  'method',
  'enum',
  'and',
  'or',
  'not',
]);

const TYPES = new Set([
  'int',
  'float',
  'bool',
  'string',
  'color',
  'line',
  'label',
  'box',
  'table',
  'array',
  'matrix',
  'map',
  'polyline',
  'chart',
]);

const ATOMS = new Set(['true', 'false', 'na']);

const BUILTINS = new Set([
  'indicator',
  'strategy',
  'study',
  'library',
  'plot',
  'plotshape',
  'plotchar',
  'plotcandle',
  'plotbar',
  'hline',
  'fill',
  'bgcolor',
  'barcolor',
  'alert',
  'alertcondition',
  'input',
  'nz',
  'fixnan',
  'timestamp',
  'time',
  'time_close',
  'open',
  'high',
  'low',
  'close',
  'volume',
  'hl2',
  'hlc3',
  'ohlc4',
  'hlcc4',
  'bar_index',
  'last_bar_index',
  'dayofweek',
  'dayofmonth',
  'hour',
  'minute',
  'second',
  'month',
  'year',
  'ta',
  'math',
  'str',
  'request',
  'syminfo',
  'timeframe',
  'barstate',
  'session',
  'ticker',
  'format',
  'size',
  'shape',
  'location',
  'yloc',
  'xloc',
  'extend',
  'position',
  'text',
  'display',
  'currency',
  'scale',
]);

export const pineLanguage = StreamLanguage.define({
  name: 'pinescript',
  token(stream) {
    if (stream.eatSpace()) return null;

    // Comments (including //@version=5)
    if (stream.match('//')) {
      if (stream.match(/@\w+/)) {
        stream.skipToEnd();
        return 'meta';
      }
      stream.skipToEnd();
      return 'comment';
    }

    // Strings
    if (stream.peek() === '"' || stream.peek() === "'") {
      const quote = stream.next()!;
      while (!stream.eol()) {
        const ch = stream.next();
        if (ch === '\\') {
          stream.next();
        } else if (ch === quote) {
          break;
        }
      }
      return 'string';
    }

    // Hex color literals (#RRGGBB or #RRGGBBAA)
    if (stream.match(/^#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?\b/)) {
      return 'atom';
    }

    // Numbers
    if (stream.match(/^\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/)) {
      return 'number';
    }

    // Operators
    if (stream.match(/^(:=|=>|==|!=|<=|>=|\+=|-=|\*=|\/=|%=|[+\-*/%<>=?:])/)) {
      return 'operator';
    }

    // Identifiers
    if (stream.match(/^[a-zA-Z_]\w*/)) {
      const word = stream.current();
      if (KEYWORDS.has(word)) return 'keyword';
      if (ATOMS.has(word)) return 'atom';
      if (TYPES.has(word)) return 'typeName';
      if (BUILTINS.has(word)) return 'variableName.standard';
      if (stream.peek() === '(') return 'function';
      return 'variableName';
    }

    stream.next();
    return null;
  },
});
