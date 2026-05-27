# Ina_jiang 自动化矩阵

这是一个本地 Node.js 自动化工作台，用来把获客、天猫经营数据、推广数据、本地 SQLite 数据库、BI 看板和日报输出串在一起。项目以 `AA_Central_Control/main_launcher.cjs` 作为总入口，各业务 App 通过共享配置、共享下载目录和共享数据库协同工作。

## 功能概览

- `App1_Study_Abroad`：小红书留学获客线索抓取，结果写入共享下载目录。
- `App2_Tmall_Data`：天猫数据集成主链路，包括生意经销售数据下载、CSV 入库、万相台推广数据下载、类目映射同步和本地 BI 看板。
- `App3_Super_Admin`：超级管理后台占位模块，已接入共享数据库。
- `App4_Competitor_Monitor`：竞品价格监控占位模块，已接入共享数据库。
- `App5_Viomi_Omnichannel`：云米全渠道价格监控占位模块，已接入共享数据库。
- `App6_Data_Report (App6_数据汇报引擎)`：从中央数据库读取经营数据，生成 Markdown 日报并写入 Obsidian 仓库。

## 目录结构

```text
C:\Ina_jiang
├── 00_Shared_Config          # 全局路径配置
├── 00_Shared_Database        # SQLite 数据库、登录状态等共享数据
├── 00_Shared_Downloads       # 自动化下载和导出的文件
├── 00_Shared_Profiles        # 浏览器持久化登录配置
├── 00_Shared_Utils           # 共享工具目录
├── AA_Central_Control        # 总控启动器
├── App1_Study_Abroad         # 留学获客自动化
├── App2_Tmall_Data           # 天猫数据链路和看板
├── App3_Super_Admin          # 超级管理占位模块
├── App4_Competitor_Monitor   # 竞品监控占位模块
├── App5_Viomi_Omnichannel    # 云米全渠道占位模块
├── App6_Data_Report (...)    # Markdown 日报引擎
├── 商品类目匹配表.xlsx          # 商品类目和运营负责人映射表
├── check.cjs                 # 数据库检查脚本
└── cleaner.cjs               # App2 模块清理脚本
```

## 环境要求

- Windows 本地环境。
- Node.js 18 或更高版本。
- 已安装依赖包：`playwright`、`playwright-extra`、`better-sqlite3`、`sqlite3`、`xlsx` 等。
- 自动化登录依赖本地浏览器配置，首次运行时通常需要在弹出的浏览器里手动扫码或验证。
- `App2` 的万相台下载模块使用 Microsoft Edge 渠道；如果本机没有 Edge，需要调整 `App2_Tmall_Data/modules/promo_downloader.cjs` 里的浏览器配置。

安装依赖：

```powershell
npm install
```

## 快速启动

启动总控菜单：

```powershell
node AA_Central_Control\main_launcher.cjs
```

菜单中可以选择单个 App，或选择 `A` 一键顺序执行全部已注册 App。

也可以直接运行重点模块：

```powershell
node App2_Tmall_Data\controller.cjs
node "App6_Data_Report (App6_数据汇报引擎)\controller.cjs"
node check.cjs
```

## App2 数据链路

`App2_Tmall_Data/controller.cjs` 会先检查中央数据库中是否已有昨天的数据：

1. 如果昨天的销售数据和推广数据都已存在，直接进入快速模式。
2. 如果数据缺失，会依次执行：
   - 生意经近 30 天销售 CSV 下载。
   - `baobeitrans-YYYY-MM-DD.csv` 文件解析入库。
   - 万相台推广报表下载并入库。
   - `商品类目匹配表.xlsx` 同步到 `category_mapping` 表。
   - 启动本地 BI 看板。

看板启动后访问：

```text
http://localhost:8888
```

看板接口：

```text
GET /api/data
GET /api/data?start=2026-05-01&end=2026-05-24
```

## 数据输入和输出

- 生意经 CSV 文件：放在 `00_Shared_Downloads`，文件名需符合 `baobeitrans-YYYY-MM-DD.csv`。
- 处理后的 CSV 备份：移动到 `00_Shared_Downloads/Backup_CSVs`。
- 商品类目映射：根目录下的 `商品类目匹配表.xlsx`。
- 中央数据库：`00_Shared_Database/InaMatrix.db`。
- 小红书线索输出：`00_Shared_Downloads/high_intent_clients_v3.csv`。
- App6 日报输出：当前写入 `md_generator.cjs` 中配置的 Obsidian 目录。

## 数据库表

项目会自动创建或维护以下主要表：

- `global_sku_master`：全局 SKU 主数据。
- `app2_tmall_sales`：App2 销售数据预留表。
- `app_price_monitor`：价格监控数据预留表。
- `syj_daily_sales`：生意经每日销售数据。
- `tmall_promotion_stats`：万相台推广表现数据。
- `category_mapping`：商品 ID、类目、运营负责人映射。

## 登录状态和敏感文件

以下目录和文件可能包含登录状态、业务数据或客户线索，不建议上传到公开仓库：

- `00_Shared_Profiles`
- `00_Shared_Database/xhs_auth.json`
- `00_Shared_Database/InaMatrix.db`
- `00_Shared_Downloads`
- `商品类目匹配表.xlsx`

第一次运行小红书、淘宝、天猫、万相台相关自动化时，如果浏览器要求登录或验证，请在弹出的浏览器窗口里完成操作。登录状态会保存在对应 profile 或 auth 文件中，后续运行会复用。

## 常见问题

### 看板没有数据

先运行：

```powershell
node check.cjs
```

如果 `syj_daily_sales` 没有数据，检查 `00_Shared_Downloads` 是否有命名规范的 `baobeitrans-YYYY-MM-DD.csv` 文件，或重新运行 `App2_Tmall_Data/controller.cjs`。

### 类目或负责人显示未分配

检查根目录的 `商品类目匹配表.xlsx` 是否存在，并确认表头包含商品 ID、类目、运营负责人相关列。App2 每次启动看板前都会重新同步该文件。

### 端口 8888 被占用

看板端口写在 `App2_Tmall_Data/modules/bi_dashboard.cjs` 的 `PORT` 常量中，可以改成其他未占用端口。

### App6 日报没有生成

App6 默认读取昨天的数据。如果昨天的数据未入库，日报生成会失败或为空。先跑 App2 补齐数据，再运行 App6。

## 开发备注

- 共享路径统一在 `00_Shared_Config/env_config.cjs` 中维护。
- 总控入口在 `AA_Central_Control/main_launcher.cjs` 中注册 App。
- 新增 App 时，建议复用共享数据库和共享下载目录，避免在业务模块中硬编码根路径。
- `App3`、`App4`、`App5` 目前是占位实现，后续可以在保持 controller 入口不变的前提下补充真实业务逻辑。
