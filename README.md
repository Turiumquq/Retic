<p align="center">
  <img src="resources/icon/icon-256.png" width="96" alt="Retic">
</p>

<h1 align="center">Retic</h1>

一个 Windows 上的看盘软件。A 股、港股、美股、外汇、期货、加密货币，放在同一个窗口里看。

不用注册，不用登录，在国内打开就能用。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-dark.png">
  <img alt="Retic 主界面" src="docs/images/hero.png">
</picture>

做它是因为 TradingView 在国内用起来太折腾：要翻墙，好用的功能要付费，A 股数据也一般。国内的行情软件又各管一摊，看美股一个、看币一个、看 A 股再开一个。所以干脆自己写了一个，界面和操作尽量贴近 TradingView，数据全部走国内能直连的源。

[下载最新版](https://github.com/Turiumquq/Retic/releases) · 目前只有 Windows 版

## 先说富途 OpenD

不接任何账户，Retic 也能用，数据来自东方财富、新浪、腾讯、币安这些免费源。但如果你主要看美股和港股，强烈建议接上富途 OpenD，体验差别很大：

- 美股 1 分钟到 1 小时的 K 线能看到盘前、盘后和夜盘，而且是连续的，不会每天断成一截一截
- 美股、港股、A 股的报价换成券商实时数据
- 能看深度盘口和逐笔成交

接入方法：

1. 准备一个富途账户。牛牛号、手机号、邮箱都行，**不需要开证券户**。第一次登录 OpenD 要做个问卷、点几个协议，做完重新登录就好。
2. 下载 OpenD：[Windows 版](https://www.futunn.com/download/fetch-lasted-link?name=opend-windows)（[其他平台和历史版本](https://www.futunn.com/download/OpenAPI)）
3. 打开 OpenD 登录，然后在 Retic 的「设置 → 数据 → 富途 OpenD」里打开开关。Retic 会自己找 OpenD 装在哪，之后也可以直接在设置里启动它。

### 关于额度

OpenD 有两种额度，富途按你账户的资产自动给，不用申请：

- **订阅额度**：同一时间能订阅多少只股票的实时数据。一只股票订一种数据（报价、盘口、逐笔……）占 1 个，退订就还回来。Retic 只订你正在看的那几只，切走了会自动退订。
- **历史 K 线额度**：最近 7 天里拉过多少只不同股票的历史 K 线。同一只股票 7 天内反复看、换周期，都只算 1 个。

| 账户情况 | 订阅额度 | 历史 K 线额度 |
|---|--:|--:|
| 总资产不到 1 万港元（没开户也算这一档） | 100 | 100 |
| 总资产到 1 万港元 | 300 | 300 |
| 总资产到 50 万港元，或者月交易超过 200 笔 / 成交额超过 200 万港元 | 1000 | 1000 |
| 总资产到 500 万港元，或者月交易超过 2000 笔 / 成交额超过 2000 万港元 | 2000 | 2000 |

自己看盘的话，免费的 100 个基本够用。富途那边连不上的时候，Retic 会自动换回免费数据源，图不会断。

额度规则以[富途官方说明](https://openapi.futunn.com/futu-api-doc/intro/authority.html)为准，他们可能会调整。

## 能做什么

### 一个搜索框搜所有市场

`Ctrl + K` 搜代码或名字，股票、指数、外汇、期货、加密现货和永续合约都在一起。美股有盘前盘后报价，A 股可以选复权方式，A 股和港股显示真实的公司 logo。

数据源挂了会自动换下一个。同一张图从头到尾只用一个源，不同源的 K 线时间戳对不齐，混着用会出现断层。

![搜索](docs/images/search.png)

### 用 JavaScript 写自己的指标

`Ctrl + J` 打开脚本编辑器。写法参考了 TradingView 的 Pine Script，会一点 JS 就能上手：

```js
const fast = input('快线', 5);
const slow = input('慢线', 20);
const a = sma(close, fast);
const b = sma(close, slow);

plot(a, { title: 'MA快', color: '#2962ff' });
plot(b, { title: 'MA慢', color: '#ff9800' });
plotMarker(crossOver(a, b), { text: '金叉', shape: 'triangleUp', position: 'belowBar' });
alertCondition(crossOver(a, b), '金叉');
```

`close`、`high`、`volume` 这些是现成的序列，`sma`、`ema`、`rsi`、`macd`、`boll`、`atr`、`kdj` 等常用指标直接调用。最后一行的 `alertCondition` 会把这个条件交给警报，触发了就提醒你。

![脚本编辑器](docs/images/script.png)

> 脚本跑在应用里面，没有做严格隔离。只运行自己写的，或者你看得懂的脚本。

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

### 多窗口

标签页拖出来就是一个独立窗口，拖回任意一个标签栏就合并回去。一个标签页里也可以分成两格或四格，同时看几个品种。适合多屏用户。

## MT5（可选）

如果你有 MT5 账户，外汇、贵金属和差价合约可以走 MT5 的实时数据。需要本机装好 MT5 终端和 Python 3，然后装一下依赖：

```powershell
pip install -r mt5-gateway/requirements.txt
```

之后在「设置 → 数据 → MT5」里打开就行，Retic 会自己启动本地网关。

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

```powershell
npm install
npm run dev
```

打包成安装包：

```powershell
npm run dist
```

## 说明

免费数据源多少会有延迟，偶尔也会出错。这是个人做的看盘工具，不提供交易功能，里面的任何东西都不构成投资建议。
