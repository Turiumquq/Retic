import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseScriptFile } from '../electron/scriptImport.js';

describe('Script import', () => {
  const pine = '//@version=5\nindicator("看盘辅助", overlay = true)\nplot(close)\n';

  it('reads a .pine file, taking name and pane from its declaration', () => {
    const [s, ...rest] = parseScriptFile('E:/a/price.pine', pine);
    assert.equal(rest.length, 0);
    assert.equal(s.name, '看盘辅助');
    assert.equal(s.paneType, 'overlay');
    assert.equal(s.language, 'pine');
    assert.equal(s.code, pine);
  });

  it('accepts a byte order mark, Windows line ends and an upper-case extension', () => {
    const [s] = parseScriptFile('E:/a/price.PINE', `\uFEFF${pine.replace(/\n/g, '\r\n')}`);
    assert.equal(s.code, pine);
  });

  it('falls back to the file name and a sub pane', () => {
    const [s] = parseScriptFile('E:/a/my rsi.pine', '//@version=5\nindicator(shorttitle="R")\nplot(ta.rsi(close, 14))');
    assert.equal(s.name, 'my rsi');
    assert.equal(s.paneType, 'sub');
  });

  it('updates the script of a file imported again, but not that of a namesake elsewhere', () => {
    const id = (file: string) => parseScriptFile(file, pine)[0].id;
    assert.equal(id('E:/a/price.pine'), id('E:/a/price.pine'));
    assert.notEqual(id('E:/a/price.pine'), id('E:/b/price.pine'));
  });

  it('rejects an empty .pine file', () => {
    assert.throws(() => parseScriptFile('E:/a/x.pine', ' \r\n'), /空/);
  });

  it('still reads .json backups and skips broken entries', () => {
    const backup = JSON.stringify([
      { id: 'script-1', name: 'A', paneType: 'sub', code: 'plot(close)' },
      { name: 'no code' },
      null,
    ]);
    const list = parseScriptFile('E:/a/retic-scripts.json', `\uFEFF${backup}`);
    assert.deepEqual(list.map((s) => [s.id, s.name, s.paneType]), [['script-1', 'A', 'sub']]);
    assert.throws(() => parseScriptFile('E:/a/x.json', '{}'), /格式无效/);
    assert.throws(() => parseScriptFile('E:/a/x.json', '[]'), /未包含/);
  });
});
