# 运行手册（RUNBOOK）

> 2026-12-16 读额度事故后建立（webdev-harness R20）。出事时照"故障处置"一节做；平时每月核对一次"供应商与配额"。

## 供应商与配额

| 资源 | 计量单位 | 月额度 | 重置 | 到 100% 时 | 超额 |
|---|---|---|---|---|---|
| Turso（Developer 档，$4.99/月） | 行读取（扫过的每一行都算） | 25 亿 | 每月 1 日 | **封库**：所有读取返回 `BLOCKED`，词条页 500 | 需在后台手动开启 Overages（约 $1 / 十亿行） |
| Turso 同上 | 行写入 | 2500 万 | 每月 1 日 | 同上封库 | 同上 |
| Vercel（Pro） | 函数调用 / 带宽 | 按档 | 每月 1 日 | 402 DEPLOYMENT_DISABLED（2026-11-23 实战过一次） | 自动计费 |

**待办**：Turso 后台设 50% / 80% 用量告警，并验证一次告警真的送达。

## 暴露面（匿名访问一次能带走什么 / 花多少）

| 路由 | 每次带走的记录数 | 缓存 | 每次数据库成本（估） |
|---|---|---|---|
| `/browse` 字母导航（旧 `/index` 308 到此） | 无词条，只有导航 | ISR 1h | 约 2,600 行 |
| `/browse/{字母}` ×4 语种 ×30 字母 | 一个字母的词条（≤300） | 构建期预渲染 + ISR 1d，发布即时刷新 | 运行时 0 行（构建期一次性约 31 万） |
| `/search` | 最多 30 条 | 无（读 searchParams，无法 ISR） | FTS，随命中数 |
| `/`、`/{locale}` | 4 个数字 + 8 张卡 | ISR 1h | 约 2,600 行（修复前约 18,000） |
| `/words/[slug]` | 1 个词条 | ISR 5min | 约 10 行 |
| `/words/[slug]/opengraph-image`（含 `/{locale}`） | 1 个词条（渲染成分享卡片图） | ISR 6h（2026-12-19 前：无缓存，每抓一次重渲染一次） | 约 10 行 |
| `/api/words`（带免费 key） | 每页 50 条，翻页上限 200 页 | no-store | 每页 ≤ 10,300 行（OFFSET） |

**规则**：任何一页能带走 ≥100 条记录的路由，必须 ISR 或有门；新公开页面加进来先测一次查询计划（`tests/lib/read-cost.test.ts`）。

## 数据库被封 / 故障处置

1. **识别**：查询报 `BLOCKED: SQL read operations are forbidden`；词条页 500；`vercel logs` 里见 LibsqlError BLOCKED。注意：**API 的 401/429 不进函数日志**，别用日志判断 API 流量（用 `vercel metrics`，见下）。
2. **解封**：Turso 后台 → Billing/Usage → 开启 Overages（或升级套餐）。超出部分约 $1/十亿行。
3. **重新部署**：解封后如期间有部署失败（`next build` 要读库，封库期间部署必失败），Vercel → Deployments → Redeploy 最新 master。
4. **验证**：词条页返回 200；`vercel metrics vercel.request.count --filter 'httpStatus >= 500' --since 1h` 归零；次日 Turso 用量曲线回落。
5. **事后**：用 `vercel metrics` 按 route 汇总找出烧钱路由 → 修复 → 补守卫测试 → 用事故前提交回放（`python ../webdev-harness/audit.py <事故前worktree>`）。

## 谁在访问我的站（每周一次）

```bash
vercel metrics vercel.request.count -p ai-neologism --scope <账号名> -e production \
  --since 7d --granularity 1d --limit 300 --group-by route --json
# 维度：botName / botCategory / asnName / clientIpCountry / httpStatus；过滤：--filter 'requestPath = /api*'
```

看三件事：机房 ASN 占比（>20% 考虑 Firewall 拦截）、贵页面的请求数、5xx 数量。爬虫策略：AI 爬虫已在 robots 和边缘双重关闭（2026-12-16 拍板）；数据机房抓取程序按 ASN / 已验证的来源 IP 精确封禁——**ASN 不等于身份**，先查 botName 再做反向 DNS（见护栏框架配方 22），别误伤真爬虫。

## 密钥

流程（现状与日期只记在本地护栏框架的 secrets-registry.json，不入库）：凡进过聊天/终端回显/agent 转录的凭证一律视为已暴露 → 登记簿记名字、位置、日期 → **72 小时内**在签发平台轮换 → 新值只进 Vercel 后台和本地被 gitignore 的文件，**绝不进聊天**。平台环境变量核对（只比名字、不看值）：`python ../webdev-harness/platform_env_check.py . --project <项目名>`——被字面量比较的开关变量（如 `TRUST_PROXY`）不设即静默失效，要么设上，要么让代码在启动时大声报错。

