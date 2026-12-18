<p align="center">
  <img src="resources/icon/icon-256.png" width="88" alt="Retic">
</p>

<h1 align="center">Retic</h1>

<p align="center">
  Windows 上的多市场看盘软件 · 免登录 · 国内直连
</p>

<p align="center">
  <a href="https://github.com/Turiumquq/Retic/releases"><img src="https://img.shields.io/badge/release-v1.1.0-57606a?style=flat-square&labelColor=24292f" alt="Release v1.1.0"></a>
  <img src="https://img.shields.io/badge/platform-Windows%20x64-57606a?style=flat-square&labelColor=24292f" alt="Windows x64">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GPL--3.0-57606a?style=flat-square&labelColor=24292f" alt="GPL-3.0 License"></a>
</p>

<p align="center">
  <a href="#下载与安装">下载安装</a> ·
  <a href="#功能一览">功能一览</a> ·
  <a href="#市场与数据源">数据源</a> ·
  <a href="#进阶数据源可选">富途 OpenD / MT5</a> ·
  <a href="#自己编译">自己编译</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img alt="Retic 主界面" src="docs/images/hero.png">
</picture>

A 股、港股、美股、外汇、期货、加密货币，放在同一个窗口里看。不用注册，不用登录，在国内打开就能用。

做它是因为 TradingView 在国内用起来太折腾：要翻墙，好用的功能要付费，A 股数据也一般。国内的行情软件又各管一摊，看美股一个、看币一个、看 A 股再开一个。所以干脆自己写了一个，界面和操作尽量贴近 TradingView，数据全部走国内能直连的源。

自选、画线、脚本和设置全部存在本地，没有账号体系，没有广告弹窗。支持深色和浅色两套主题。

## 市场与数据源

| 市场 | 免费直连源 | 可选专业源 | 说明 |
|---|---|---|---|
| A 股 / 港股 | 东方财富、腾讯、新浪 | 富途 OpenD | A 股支持复权切换，带公司 logo 与财报数据 |
| 美股 | 东方财富、新浪、腾讯 | 富途 OpenD / MT5 | 支持盘前盘后报价；接富途可看连续盘前/盘后/夜盘分钟 K 线 |
| 指数 / 期货 | 东方财富、新浪 | 富途 OpenD | 国内主流期货与全球主要指数；富途可提供部分指数报价 |
| 外汇 / 贵金属 | 新浪、东方财富 | MT5 | 接 MT5 终端可走券商实时行情 |
| 加密货币 | 币安、Gate | — | 现货、永续与交割合约，含深度盘口与逐笔成交 |
| 本地 CSV | 本地文件 | — | 导入自定义历史 K 线，支持周期重采样与回放 |

富途能拿到哪些行情，因你富途账户开通的行情权限而异。

免费源挂了会自动切下一个。同一张图从头到尾只用一个源，不同源的 K 线时间戳对不齐，混着用会出现断层。

## 功能一览

### 一个搜索框搜所有市场

`Ctrl + K` 搜代码或名字，股票、指数、外汇、期货、加密现货、永续合约以及本地 CSV 都在一起。美股有盘前盘后报价，A 股可以选复权方式，A 股和港股显示真实的公司 logo。

![搜索](docs/images/search.png)

### 用 JavaScript 或 Pine Script 写指标

`Ctrl + J` 打开脚本编辑器。同时支持 **Pine Script（v4 / v5）** 和 **JavaScript**，语言会根据代码自动识别——TradingView 上的大部分 Pine 指标可以直接粘进来用。

支持 `plot`、`fill`、`bgcolor`、`plotshape`、`label`/`line`/`box`/`table` 等绘图，以及 `request.security` 跨品种、跨周期取数；参数会按类型显示在指标设置里，报错会直接定位到脚本行号，`alertcondition` 和 `alert()` 也可以直接设成警报。

```pine
//@version=5
indicator("双均线金叉", overlay=true)
fastLen = input.int(10, "快线周期", minval=1)
slowLen = input.int(30, "慢线周期", minval=1)

fast = ta.ema(close, fastLen)
slow = ta.ema(close, slowLen)
bull = ta.crossover(fast, slow)

plot(fast, "快线", color=#2962ff)
plot(slow, "慢线", color=#ff9800)
plotshape(bull, "金叉", shape.triangleup, location.belowbar, color=#26a69a, text="金叉")
alertcondition(bull, "双均线金叉", "EMA 金叉信号")
```

<details>
<summary>查看 JavaScript 脚本示例（交易日 K 线计数）</summary>

JS 写法同样参考了 Pine Script，`input` 定义参数，`time`、`close`、`high`、`volume` 是现成的序列，`syminfo` 带着当前品种的市场信息，`sma`、`ema`、`rsi`、`macd`、`boll`、`atr`、`kdj` 等常用指标可直接调用，想要提醒时用 `alertCondition` 交给警报。

```js
// 主图叠加：K线计数 —— 每个交易日从开盘第 1 根K线重新计数，每隔 N 根在K线下方标注一次
// 自动按品种所在交易所的时区和常规交易时段计数（美股按美东 09:30–16:00，盘前盘后不计数）。
const step = input('每隔几根显示', 2, { min: 1, max: 50, step: 1 });
const fontSize = input('字号', 11, { min: 8, max: 28, step: 1 });
const autoSession = input('按交易所时段(1是/0按本机日期)', 1, { min: 0, max: 1, step: 1 });
const color = '#ff9800'; // 文字颜色，可改成 '#ffffff' 等

// 各市场时段：时区、开盘时间(时*60+分)、时段长度(分钟)。可按需修改。
const SESSIONS = {
  US: { tz: 'America/New_York', start: 9 * 60 + 30, length: 390 },   // 09:30–16:00 美东
  CN_A: { tz: 'Asia/Shanghai', start: 9 * 60 + 30, length: 330 },    // 09:30–15:00
  HK: { tz: 'Asia/Hong_Kong', start: 9 * 60 + 30, length: 390 },     // 09:30–16:00
  FUTURES: { tz: 'Asia/Shanghai', start: 21 * 60, length: 1440 },    // 交易日从 21:00 夜盘开始
  FOREX: { tz: 'America/New_York', start: 17 * 60, length: 1440 },   // 外汇日从美东 17:00 开始
  CRYPTO: { tz: 'UTC', start: 0, length: 1440 },                     // 加密货币按 UTC 0 点
};
const session = autoSession >= 1 ? SESSIONS[syminfo.market] : undefined;

let fmt = null;
if (session) {
  fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: session.tz, hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  });
}
// 把时间戳换算成交易所当地的"墙上时间"（以 UTC 毫秒表示），没有时段配置时用本机时间
function wallClock(ts) {
  if (!fmt) {
    const d = new Date(ts);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes());
  }
  const p = {};
  for (const part of fmt.formatToParts(new Date(ts))) p[part.type] = Number(part.value);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
}

const DAY = 86400000;
const start = session ? session.start : 0;
const length = session ? session.length : 1440;
const labels = new Array(len).fill(null);
let count = 0;
let prevKey = null;
for (let i = 0; i < len; i++) {
  const rel = wallClock(time[i]) - start * 60000;
  const key = Math.floor(rel / DAY);                     // 交易日编号
  const minuteInSession = (((rel % DAY) + DAY) % DAY) / 60000;
  if (minuteInSession >= length) continue;               // 盘前盘后：不计数、不标注
  count = key !== prevKey ? 1 : count + 1;
  prevKey = key;
  if (count % step === 0) labels[i] = String(count);
}

plotLabel(labels, { color, position: 'belowBar', fontSize });
```

</details>

![脚本编辑器](docs/images/script.png)

> 脚本跑在应用里面，没有做严格隔离。只运行自己写的，或者你看得懂的脚本。

### 指标管理

主图和副图指标都会显示当前 K 线的数值。点击指标行右侧的「⋯」或直接右键，可以调整前后顺序、移到主图或新副图、合并进另一个副图（各用各的 Y 轴）、复制、设置只在指定周期显示，或者直接添加警报。

### 警报

价格、指标、脚本信号都能设警报，可以加额外条件、设有效期、写自定义提示语。触发后右下角弹卡片，带声音，之后能在警报菜单里翻历史记录。

![警报](docs/images/alert.png)

### 回放和模拟交易

选一个起点，K 线一根一根往后走，看不到未来的数据。过程中可以一键开多、开空，结束后会给一份这次的交易汇总。用来练盘感，或者检验自己的想法。

空格播放和暂停，左右方向键前后一根。

![回放](docs/images/replay.gif)

### 画线

趋势线、水平线、斐波那契、江恩、形态、多空仓位计算……每种工具可以单独设置样式。常用的点个星，放进浮动工具条，拖到窗口里哪儿都行。

![画线](docs/images/drawing.png)

### 基本面和盘口

股票能直接看财报、估值、分红、营收构成、增长热力图，图上会标出财报日和分红日。还有季节性统计和近 30 天表现。加密货币有深度盘口和逐笔成交。

![基本面](docs/images/fundamentals.png)

### 多窗口与分屏

一个标签页支持单图、左右分屏、上下分屏和四格布局，可以同品种对照不同周期或图型（比如左 K 线、右分时），也可以同时看多个品种。分屏下指标图例默认折叠，副图高度按比例随窗口缩放，K 线区始终留出足够空间。

![分屏](docs/images/split.png)

标签页拖出来就是一个独立窗口，拖回任意一个标签栏就能合并回去，方便多屏用户把不同品种铺开来看。

![多窗口](docs/images/multi-window.png)

## 下载与安装

前往 [Releases 页面](https://github.com/Turiumquq/Retic/releases) 下载最新的 Windows 安装包（`Retic-Setup-*.exe`，仅支持 Windows x64）。

- 支持自定义安装目录，用户数据独立保存在 `%APPDATA%\Retic`，覆盖升级不会丢失自选、画线和脚本。
- 个人项目未购买代码签名证书，首次运行如果弹出 Windows SmartScreen 拦截提示，点击「更多信息 → 仍要运行」即可。

## 进阶数据源（可选）

不接任何账户，Retic 也能用。如果你需要更完整的美股盘前盘后分钟图或实时盘口，可以按需接入以下数据源。

### 富途 OpenD（推荐使用）

如果你主要看美股和港股，建议接上富途 OpenD，体验差别很大：

- 美股 1 分钟到 1 小时的 K 线能看到盘前、盘后和夜盘，而且是连续的，不会每天断成一截一截
- 美股、港股、A 股的报价换成券商实时数据
- 能看深度盘口和逐笔成交

接入方法：

1. **准备富途账户并下载 OpenD**
   牛牛号、手机号、邮箱都行，**不需要开证券户**。下载 OpenD：[Windows 版](https://www.futunn.com/download/fetch-lasted-link?name=opend-windows)（[其他平台和历史版本](https://www.futunn.com/download/OpenAPI)）。首次登录 OpenD 需要完成富途的问卷和协议，做完后重新登录一次。
2. **在 OpenD 里开启 WebSocket**
   Retic 走的是 WebSocket 端口（默认 `33333`），不是 OpenD 默认开启的 TCP 端口 `11111`，登录前需要先配好：
   - 图形界面版：点击右侧「高级设置」旁的 **更多选项**，填好 **WebSocket监听地址**（`127.0.0.1`）、**WebSocket端口**（`33333`）和 **WebSocket鉴权密钥**（自定义，如 `123`）；私钥和证书留空即可，然后点击登录。
   - 命令行版：在 `FutuOpenD.xml` 中配置 `<websocket_port>33333</websocket_port>` 和 `<websocket_key_md5>`。

   展开「高级设置 → 更多选项」：

   ![OpenD 展开更多选项](docs/images/opend-step1.png)

   填写 WebSocket 监听地址、端口与鉴权密钥：

   ![OpenD 配置 WebSocket](docs/images/opend-step2.jpg)

3. **在 Retic 里启用并填好密钥**
   打开「设置 → 数据 → 富途 OpenD」，勾选 **启用富途 OpenD**（地址 `127.0.0.1`、端口 `33333` 默认不用改）。如果 OpenD 设了密钥，在 **WebSocket 密钥** 里填同样的**明文**即可（内部会自动做 MD5）。
4. **自动启动（可选）**
   勾选 **随终端自动打开 OpenD** 后，Retic 会自动扫描常见安装目录拉起它。如果 OpenD 解压在桌面或下载目录没检测到，在 **OpenD 程序** 右侧点「选择」手动指定一次 `Futu_OpenD.exe` 即可。

富途连不上的时候，Retic 会自动换回免费数据源，图不会断。

<details>
<summary>查看富途 OpenD 额度说明</summary>

OpenD 有两种额度，富途按账户资产自动给，不用申请：

- **订阅额度**：同一时间能订阅多少只股票的实时数据。一只股票订一种数据（报价、盘口、逐笔……）占 1 个，退订就还回来。Retic 只订你正在看的那几只，切走了会自动退订。
- **历史 K 线额度**：最近 7 天里拉过多少只不同股票的历史 K 线。同一只股票 7 天内反复看、换周期，都只算 1 个。

| 账户情况 | 订阅额度 | 历史 K 线额度 |
|---|--:|--:|
| 总资产不到 1 万港元（没开户也算这一档） | 100 | 100 |
| 总资产到 1 万港元 | 300 | 300 |
| 总资产到 50 万港元，或者月交易超过 200 笔 / 成交额超过 200 万港元 | 1000 | 1000 |
| 总资产到 500 万港元，或者月交易超过 2000 笔 / 成交额超过 2000 万港元 | 2000 | 2000 |

自己看盘的话，免费的 100 个基本够用。额度规则以[富途官方说明](https://openapi.futunn.com/futu-api-doc/intro/authority.html)为准，他们可能会调整。

</details>

### MT5

如果你有 MT5 账户，外汇、贵金属和差价合约可以走 MT5 的实时数据。本机装好 MT5 终端并登录账户，然后在「设置 → 数据 → MT5」里打开开关，Retic 会自动启动本地网关。网关需要的 Python 环境已经打在安装包里，不用另外安装。

从源码运行时，网关会使用系统里的 `python`（64 位，3.10–3.12），需要先装依赖：

```powershell
pip install -r mt5-gateway/requirements.txt
```

## 常用快捷键

| 按键 | 作用 |
|---|---|
| `Ctrl + K` | 搜索品种 |
| `Ctrl + J` | 脚本编辑器 |
| `数字键` | 直接输入周期 |
| `Alt + T / H / F` | 趋势线 / 水平线 / 斐波那契 |
| `Ctrl + Shift + F` | 专注模式 |
| `Alt + D` | 切换深色和浅色 |

完整列表在设置里。

## 自己编译

需要 Node.js 20+：

```powershell
npm install
npm run dev
```

打包成完整安装包（包含自定义安装向导，需要本机已装 Rust 工具链，以及带 pip 的 Python 用来下载 MT5 网关依赖）：

```powershell
npm run dist
```

如果本地没有 Rust，也可以只打标准 NSIS 安装包：

```powershell
npm run build
npm run mt5-python
npx electron-builder --win
```

## 说明

- **支持平台**：目前只做 Windows，暂无 macOS / Linux 计划。
- **数据与免责**：免费数据源多少会有延迟，偶尔也会出错。这是个人做的看盘工具，不提供交易功能，里面的任何东西都不构成投资建议。

## 致谢与协议

图表渲染基于 [KLineChart](https://github.com/klinecharts/KLineChart)，Pine Script 运行时基于 [PineTS](https://github.com/LuxAlgo/PineTS)（AGPL-3.0），桌面框架使用 Electron 与 React。

本项目采用 [GNU General Public License v3.0](LICENSE) 开源。
