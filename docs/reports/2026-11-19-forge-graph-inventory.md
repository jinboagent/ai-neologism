# R12 构词图盘点 — en（2026-11-19）

来源：`ai-neologism.db`（只读），脚本 `scripts/forge_graph_inventory.py`。
解析口径复用 demo 的 gen_data.py（why_this_word 中的 X + Y 模式，扩展支持链式），
**近似口径**——生产抽取脚本需与 engine.ts 语素语义对齐。

## 总量
- en 全部行：1578；状态分布：{'published': 1552, 'in_review': 15, 'declined': 11}
- published：1552
- 无 why_this_word：2（0.1%）
- why 有但解析不出元素：149
- 只解析出 1 个元素（无法双元素拼装）：78
- 解析出 ≥2 元素：1323（85.2%）

## 可玩池（判分口径）
- **精确重建（concat == word，直接可入谜题池）：1083（69.8%）**
- 融合疑似（首尾字母同、长度差 ≤2，§1.10 接缝候选）：28
- 重建失败（暂不入池）：212
- 精确池中每个元素都有 ≥2 家族成员（可借干扰件）：353
- 精确池中每个元素都有 ≥3 家族成员（借件更从容）：137

## 语素家族 Top 30（元素盘供给）

| 语素 | 覆盖词数 |
|---|---|
| dream | 26 |
| friend | 24 |
| night | 14 |
| sleep | 13 |
| craft | 11 |
| debt | 11 |
| fog | 11 |
| queue | 11 |
| cousin | 10 |
| desk | 10 |
| kin | 10 |
| nap | 10 |
| archive | 9 |
| day | 9 |
| dread | 9 |
| drift | 9 |
| duty | 9 |
| grief | 9 |
| line | 9 |
| list | 9 |
| bag | 8 |
| clock | 8 |
| fluent | 8 |
| reunion | 8 |
| alarm | 7 |
| bin | 7 |
| fence | 7 |
| fossil | 7 |
| ghost | 7 |
| heirloom | 7 |

## 样例

- exact（前 15）：microlegacy, scrollgrief, quietcut, trustlag, humanpremium, whisperlist, cynicism dividend, diagnosis creep, friendship desert, careloophole, symptomscrolling, heatexile, slanglarceny, consentslide, anxiety arbitrage
- fusion（前 15）：friendflation, titleflation, benchesilence, concourseflation, lullabinge, nofussdelay, signoffache, thankyoudebt, waivervigil, eldemoji, dropallfriend, pauseresumefriend, plusonelender, plusonechain, replyallcascade
- fail（前 15）：betertainment, dashfog, datelineskirt, depthchartdream, fencelinekin, flagfirstaid, forumnightwatch, kisscamdread, lexipanic, medsediment, rigtownrot, riseandrust, rollcallflinch, smallstatesermon, stilllifefruit
- single（前 15）：graywashing, pingdread, carewash, climatesplaining, announcocracy, anonblade, billsomnia, bookingship, braidmolt, breakingcreep, bubbleflicker, burncarousel, cadenceguilt, careeralgia, conduitcrat

## 备注
- 精确池即 R12 谜题池的直接上游；fusion 池需按 §1.10 逐条人工确认接缝形态后可回池。
- JSON 版（words.morphemes + families）已随报告写出，供抽取脚本直接消费。