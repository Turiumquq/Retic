// Setup window logic. Inside the setup exe it calls the Rust commands; opened in a browser it
// uses the mock below. URL parameters stop at a step to look at it:
//   ?installed=0.0.9   an older version is installed (update)
//   ?state=busy&p=0.6  installing, progress held at 60%
//   ?state=done / ?state=fail
'use strict';

const tauri = window.__TAURI__;
const params = new URLSearchParams(location.search);
const invoke = tauri ? tauri.core.invoke : mock;
const $ = (id) => document.getElementById(id);
const body = document.body;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function mock(cmd) {
  const dir = 'C:\\Users\\Turium\\AppData\\Local\\Programs\\Retic';
  const installed = params.get('installed');
  if (cmd === 'info') {
    return Promise.resolve({ version: '0.1.0', installed: installed ? { version: installed, dir } : null, defaultDir: dir, shortcut: true, demo: true });
  }
  if (cmd === 'install') return sleep(5000).then(() => (params.has('fail') ? Promise.reject('安装程序返回错误代码 2') : null));
  return Promise.resolve(null);
}

// First install, update, same version again, older over newer. The last three keep the folder.
const TEXT = {
  install: { go: '安装', busy: '正在安装', done: '安装完成', fail: '安装未完成' },
  update: { go: '更新', busy: '正在更新', done: '更新完成', fail: '更新未完成' },
  reinstall: { go: '重新安装', busy: '正在安装', done: '安装完成', fail: '安装未完成' },
  downgrade: { go: '继续安装', busy: '正在安装', done: '安装完成', fail: '安装未完成' },
};

let info;
let mode = 'install';
let dir = '';
let raf = 0;
let p = 0;

function compare(a, b) {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

// Long paths keep the drive and the last two folders.
function shortPath(path) {
  if (path.length <= 40) return path;
  const parts = path.split('\\');
  return parts.length > 3 ? `${parts[0]}\\…\\${parts.slice(-2).join('\\')}` : path;
}

function say(h1, sub) {
  for (const [el, text] of [[$('h1'), h1], [$('sub'), sub]]) {
    el.textContent = text;
    el.classList.remove('enter');
    void el.offsetWidth;
    el.classList.add('enter');
  }
}

function startText() {
  $('go').textContent = TEXT[mode].go;
  if (mode === 'install') say('Retic', '');
  else if (mode === 'update') say('Retic', `${info.installed.version} → ${info.version}`);
  else if (mode === 'reinstall') say('Retic', `已安装 ${info.version}`);
  else say('Retic', `已安装较新的 ${info.installed.version}`);
}

function setP(value) {
  p = value;
  body.style.setProperty('--p', p.toFixed(4));
  $('pct').textContent = `${Math.round(p * 100)}%`;
  window.dawn.set({ light: 0.15 + 0.7 * p });
}

// A silent install reports no progress: advance on time, slowing down, and wait at 92%.
function startProgress() {
  const t0 = performance.now();
  const tick = (now) => {
    setP(0.92 * (1 - Math.exp(-(now - t0) / 6000)));
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

async function finishProgress() {
  cancelAnimationFrame(raf);
  const from = p;
  const t0 = performance.now();
  await new Promise((done) => {
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / 450);
      setP(from + (1 - from) * (1 - (1 - k) ** 3));
      if (k < 1) requestAnimationFrame(tick);
      else done();
    };
    requestAnimationFrame(tick);
  });
  await sleep(250);
}

function setState(state) {
  body.dataset.state = state;
  const t = TEXT[mode];
  if (state === 'start') {
    startText();
    window.dawn.set({ light: 0, energy: 0.35 });
  } else if (state === 'busy') {
    say(t.busy, '');
    window.dawn.set({ energy: 1 });
  } else if (state === 'done') {
    say(t.done, '');
    window.dawn.set({ light: 1, energy: 0.45 });
    window.dawn.pulse();
  } else if (state === 'fail') {
    say(t.fail, '');
    window.dawn.set({ light: 0.05, energy: 0.15 });
  }
}

async function install() {
  setP(0);
  setState('busy');
  startProgress();
  try {
    await invoke('install', { dir: mode === 'install' ? dir : null });
    await finishProgress();
    setState('done');
  } catch (e) {
    cancelAnimationFrame(raf);
    setState('fail');
    $('sub').textContent = String(e);
  }
}

$('go').addEventListener('click', install);
$('retry').addEventListener('click', install);
$('change').addEventListener('click', async () => {
  const picked = await invoke('pick_folder', { current: dir });
  if (picked) {
    dir = picked;
    $('path').textContent = shortPath(dir);
  }
});
$('launch').addEventListener('click', () => invoke('finish', { launch: true, shortcut: $('shortcut').checked }));
$('min').addEventListener('click', () => invoke('minimize'));
$('close').addEventListener('click', () => {
  if (body.dataset.state === 'busy') return;
  if (body.dataset.state === 'done') invoke('finish', { launch: false, shortcut: $('shortcut').checked });
  else invoke('quit');
});

// An installer, not a web page: no context menu, reload, print or find.
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'f5' || (e.ctrlKey && ['r', 'p', 'f', 'g', 'j', 'u'].includes(k))) e.preventDefault();
});

(async () => {
  info = await invoke('info');
  if (info.installed) {
    const c = compare(info.installed.version, info.version);
    mode = c < 0 ? 'update' : c === 0 ? 'reinstall' : 'downgrade';
    dir = info.installed.dir;
    $('change').hidden = true;
  } else {
    dir = info.defaultDir;
  }
  $('path').textContent = shortPath(dir);
  $('shortcut').checked = info.shortcut;
  setState('start');

  // In a browser: stop at the requested step.
  const state = !tauri && params.get('state');
  if (state) {
    const held = state === 'busy' ? Number(params.get('p') ?? 0.6) : state === 'start' ? 0 : 1;
    setState(state);
    setP(held);
    if (state === 'fail') {
      window.dawn.jump({ light: 0.05, energy: 0.15 });
      $('sub').textContent = '安装程序返回错误代码 2';
    } else {
      window.dawn.jump({ light: state === 'start' ? 0 : 0.15 + 0.7 * held });
    }
  }

  await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
  requestAnimationFrame(() => requestAnimationFrame(() => invoke('ready')));
})();
