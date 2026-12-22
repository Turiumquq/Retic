const { app, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const out = process.argv[2];
const userData = path.join(out, 'user-data');
fs.rmSync(userData, { recursive: true, force: true });
app.setPath('userData', userData);
app.disableHardwareAcceleration();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
const js = (code) => win.webContents.executeJavaScript(code);

async function until(what, check, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await check();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}

const X = 200;
/** Heights of the horizontal drawings on screen, read from their colour (#2962ff). */
async function lines() {
  const img = await win.webContents.capturePage();
  const { width, height } = img.getSize();
  const px = img.toBitmap();
  const scale = width / win.getContentSize()[0];
  const x = Math.round(X * scale);
  const ys = [];
  for (let y = 0; y < height; y++) {
    const blue = (dx) => {
      const i = (y * width + x + dx) * 4;
      return px[i] > 200 && px[i + 1] < 170 && px[i + 2] < 130;
    };
    if (blue(0) && blue(9) && blue(-9)) ys.push(y / scale);
  }
  return ys.filter((y, i) => i === 0 || y - ys[i - 1] > 3).map(Math.round);
}
const linesShown = (n) =>
  until(`${n} drawing(s) on screen`, async () => {
    const ys = await lines();
    return ys.length === n && ys;
  });

const mouse = (type, x, y, extra) =>
  win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1, ...extra });
async function click(x, y) {
  mouse('mouseMove', x, y);
  await sleep(60);
  mouse('mouseDown', x, y);
  await sleep(30);
  mouse('mouseUp', x, y);
  await sleep(150);
}
async function drag(x, y, dy) {
  mouse('mouseMove', x, y);
  await sleep(60);
  mouse('mouseDown', x, y);
  for (let i = 1; i <= 5; i++) {
    await sleep(30);
    mouse('mouseMove', x, y + (dy * i) / 5, { modifiers: ['leftButtonDown'] });
  }
  await sleep(30);
  mouse('mouseUp', x, y + dy);
  await sleep(400); // saving is debounced
}
const clickEmpty = async () => click(X, (await js('innerHeight')) - 160);

const lockButton = () =>
  js(`(() => {
    const b = [...document.querySelectorAll('.dfb-btn')].find((b) => /锁/.test(b.ariaLabel));
    return b ? b.ariaLabel + (b.disabled ? ' disabled' : '') : 'none';
  })()`);
const press = async (selector) => {
  await js(`document.querySelector(${JSON.stringify(selector)}).click()`);
  await sleep(200);
};
const timeframe = async (tf) => {
  await js(`[...document.querySelectorAll('.tf-btn')].find((b) => b.textContent.trim() === '${tf}').click()`);
  await sleep(400);
};
const symbol = async (s) => {
  await js(`[...document.querySelectorAll('.wl-row')].find((r) => r.textContent.includes('${s}')).click()`);
  await sleep(300);
};
const saved = async (id) =>
  JSON.parse(await js(`JSON.stringify(__e2e.saved['105.${id}'] ?? [])`)).map((d) => ({
    id: d.id,
    value: d.points[0].value,
    ...(d.lock ? { lock: true } : {}),
  }));

const LOCK_ALL = '[data-tooltip="锁定全部画线"], [data-tooltip="解锁全部画线"]';
const tests = {
  'the sidebar shows the day reset to 0.00 before the open (intended)': async () => {
    const text = await until('the day range', () =>
      js(`document.querySelector('.sd-range-wrap')?.parentElement.innerText`),
    );
    assert.match(text, /低 0\.00/);
    assert.match(text, /高 0\.00/);
    assert.match(text, /今开\s+0\.00/);
  },
  'a locked drawing stays locked across timeframes and cannot be dragged': async () => {
    const [top] = await linesShown(2);
    await click(X, top);
    assert.equal(await lockButton(), '锁定');
    await press('.dfb-btn[aria-label="锁定"]');
    await timeframe('1h');
    await timeframe('5m');
    const [again] = await linesShown(2);
    await click(X, again);
    assert.equal(await lockButton(), '解锁');
    await clickEmpty();
    await drag(X, again, 40);
    assert.deepEqual((await saved('AAA'))[0], { id: 'a1', value: 104, lock: true });
  },
  'lock all keeps each drawing its own lock': async () => {
    await press(LOCK_ALL);
    const [top, bottom] = await linesShown(2);
    await click(X, bottom);
    assert.equal(await lockButton(), '解锁 disabled');
    await press(LOCK_ALL);
    assert.equal(await lockButton(), '锁定');
    await click(X, top);
    assert.equal(await lockButton(), '解锁');
  },
  'the first click selects a drawing after a timeframe switch, hide / show and undo': async () => {
    let [, bottom] = await linesShown(2);
    await click(X, bottom);
    assert.equal(await lockButton(), '锁定');
    await timeframe('1h');
    await timeframe('5m');
    assert.equal(await lockButton(), 'none');
    [, bottom] = await linesShown(2);
    await click(X, bottom);
    assert.equal(await lockButton(), '锁定', 'after a timeframe switch');
    await press('.rail-btn[data-tooltip="隐藏全部画线"], .rail-btn[aria-label="隐藏全部画线"]');
    await linesShown(0);
    await press('.rail-btn[data-tooltip="显示全部画线"], .rail-btn[aria-label="显示全部画线"]');
    await linesShown(2);
    await click(X, bottom);
    assert.equal(await lockButton(), '锁定', 'after hide / show');
    await press('.dfb-btn[aria-label="删除"]');
    await linesShown(1);
    await press('[aria-label="撤回"]');
    await linesShown(2);
    await click(X, bottom);
    assert.equal(await lockButton(), '锁定', 'after undo');
    await clickEmpty();
    assert.equal(await lockButton(), 'none');
  },
  'editing the old drawings while another symbol loads does not touch that symbol': async () => {
    const before = await saved('BBB');
    const [, bottom] = await linesShown(2);
    await js(`void __e2e.hold.add('BBB')`);
    await symbol('BBB');
    await drag(X, bottom, 30);
    await js('__e2e.release()');
    await linesShown(1);
    assert.deepEqual(await saved('BBB'), before);
    assert.deepEqual((await saved('AAA')).map((d) => d.id), ['a1', 'a2']);
  },
  'a symbol that fails to load keeps its own drawings': async () => {
    const before = await saved('CCC');
    const [y] = await linesShown(1);
    await js(`void __e2e.fail.add('CCC')`);
    await symbol('CCC');
    await drag(X, y, 30);
    assert.deepEqual(await saved('CCC'), before);
    assert.deepEqual((await saved('BBB')).map((d) => d.id), ['b1']);
  },
};

app.whenReady().then(async () => {
  win = new BrowserWindow({
    width: 1400,
    height: 860,
    show: false,
    webPreferences: {
      offscreen: true,
      backgroundThrottling: false,
      contextIsolation: false,
      sandbox: false,
      preload: path.join(out, 'preload.cjs'),
    },
  });
  const errors = [];
  win.webContents.on('console-message', (e) => {
    if (e.level === 'error') errors.push(e.message);
  });
  await win.loadFile(path.join(out, 'renderer', 'index.html'));
  let failed = 0;
  for (const [name, run] of Object.entries(tests)) {
    try {
      await run();
      console.log(`ok   ${name}`);
    } catch (err) {
      failed += 1;
      console.log(`FAIL ${name}\n     ${err.message.split('\n').join('\n     ')}`);
      const shot = path.join(out, `fail-${failed}.png`);
      fs.writeFileSync(shot, (await win.webContents.capturePage()).toPNG());
      console.log(`     ${shot}`);
    }
  }
  if (errors.length > 0) console.log(`console errors:\n${[...new Set(errors)].join('\n')}`);
  app.exit(failed > 0 ? 1 : 0);
});
