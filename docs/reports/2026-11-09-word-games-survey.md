# 文字游戏全景调研报告（2026-11-09）

> 存档说明：2026-12-13 从 ZCode 会话记录原样取回（会话「西方单词游戏机制与新造词适配调研」，
> 2026-11-09 20:23 的回答），此前只存在于会话里。正文未改动（仅去掉开头一句对话引导语）；文中数字为 2026-11-09 当时的快照。
> 相关：`docs/games/requirements.md` R13（游戏可能性总表）、R9、R10。来源清单见文末。

# 文字游戏全景调研报告

## 〇、要点速览

1. **“最受欢迎”没有单一答案，按口径分四王**：实体销量 → **Scrabble**（约 1.5 亿套，史上最畅销文字桌游）[3][4]；当下数字热度 → **Wordle**（2024 年被玩 53 亿次，日均约 1450 万局）[7]；手游下载 → **Wordscapes**（1.2 亿+ 下载、450 万日活）[5]；历史累计人次 → **填字游戏与绞刑吏（hangman）**，无精确统计但渗透最广。
2. **“最古老”是谜语，不是任何棋盘游戏**：现存最早成文谜语出自约公元前 1800 年的苏美尔泥板；最早的结构性文字方阵是公元 79 年维苏威火山掩埋庞贝城之前就已存在的 **Sator 方阵**[1][8]。文字游戏和文字本身几乎同龄——“自有语言起，我们就在玩文字”[2]。
3. **填字游戏其实很年轻（1913 年）**，它是“视觉逻辑（词方阵）× 语言误导（谜语）”两条古老脉络的杂交产物[2]。
4. **文字游戏的“玩法原型”高度收敛**——几千年来全世界反复独立发明的是同几种：字谜/变位词、接龙、藏头/离合、回文、猜词、分类。你的新词库几乎可以即插即用于每一种原型。
5. **中国是世界上文字游戏传统最深厚的文明之一**：从先秦隐语、汉末离合诗、前秦璇玑图回文诗到唐宋酒令/飞花令/灯谜、清代诗钟，链条完整从未中断[9][10][12]。

---

## 一、你清单里的 8 款游戏详解

> 出身信息（发明者/年份）属游戏史通识（各游戏维基百科均有条目），本次未逐条深核原文；关键数字均有引用。

### 1. Wordle（2021）
- **出身**：软件工程师 Josh Wardle 2021 年 10 月发布，本是给伴侣玩的私人游戏；两个月内从 90 人涨到 30 万人，2022 年初病毒式破圈、日玩家人数超 200 万；2022 年 1 月被《纽约时报》以“低七位数美元”收购[6]。
- **机制**：6 次机会猜一个 5 字母词，猜后绿/黄/灰三色反馈字母状态，全体玩家每天共用同一个答案——**稀缺性+分享文化**是它爆红的核心，而非机制本身（机制是 1955 年纸上游戏 Jotto 和《Mastermind》的变体）。
- **现状**：NYT 平台第一明星，2024 年被玩 53 亿次；2024 年 10 月 15 日的答案 "corer" 一天终结了 560 万条连胜纪录[7]。

### 2. Balderdash / Fictionary（1984 / 19世纪）
- **出身**：Fictionary 是 19 世纪维多利亚客厅游戏“The Dictionary Game”——翻词典找冷僻词，每人编假定义，混入真定义让大家投票。Balderdash（Laura Robinson & Paul Toyne，1984，加拿大）是它的商业化桌游版。
- **机制**：**社会性猜词**——比拼的不是词汇量而是“编得像不像词典”。
- **对你的特殊意义**：这是与新词库最近亲的玩法——你库里每个词的 `alternatives_json`（AI 落选候选词）意味着**假选项本身就是真 AI 产物**，玩家在“真人编的假定义”之外还能对上“AI 真编过的落选定义”，层次比原版更妙。

### 3. NYT Connections（2023）
- **出身**：NYT 编辑 Wyna Liu 主持开发，2022 年 8 月内测、2023 年 6 月正式上线，是 NYT 收购 Wordle 之后最成功的新品。
- **机制**：16 个词分 4 组，**诱饵词**（可属于多组的词）是灵魂——考验分类直觉和元认知。
- **现状**：2024 年被玩 33 亿次，稳居 NYT 第二名，仅次于 Wordle[7]。NYT 2024 年 9 月还专门为它上线了连胜统计功能。

### 4. Semantle（2022）/ Contexto（2022）
- **出身**：Semantle 由 David Turner 2022 年初发布（word2vec 词向量驱动，灵感来自 MIT 的起床词实验）；Contexto（contexto.me）同年晚些时候上线，思路相同、界面更友好，在南美爆红。两款的共同祖师是论文圈玩具 **semantle 前身“Embeddings”小游戏**。
- **机制**：不限次数，按**语义相似度**（词向量余弦）给“接近程度”排名逼近隐藏词——猜词不再靠拼写靠含义。
- **与新词的契合**：新造词天然没有拼写直觉，但**有语义坐标**——它由旧词的语义组合定义，正适合嵌入空间玩法。

### 5. Scrabble（1938）/ Boggle（1972）
- **Scrabble**：建筑师 Alfred Mosher Butts 1938 年发明（前身为 1931 年 Lexiko/Criss-Cross Words），他手工统计了《纽约时报》头版字母频率来定分值——**最早的“数据驱动游戏设计”之一**。累计销量约 1.5 亿套（一说 1.65 亿+），行销 121 国，至今每年仍卖出约 150 万套实体版[3][4]。
- **Boggle**：Allan Turoff 1972 年设计，16 颗骰子摇出字母网格、限时找词——**实时性**是它区别于 Scrabble 回合制的点。
- **对新词库适配度低**：如你原表所判，机制纯靠拼写组词，新造词没有公认拼法基础，不适合作主玩法。

### 6. 填字游戏 Crossword（1913）
- **出身**：记者 Arthur Wynne 在 1913 年 12 月 21 日《纽约世界报》圣诞增刊上，为填版面临时拼出一个菱形网格——原名 "Word-Cross"，印刷厂手误颠倒成 "Cross-Word" 将错就错[2]。1924 年 Simon & Schuster 出版第一本填字书引发全美狂热。
- **机制**：定义线索 + 网格互锁（一字母多处约束）。**110 年来唯一岿然不动的“日报级”文字游戏**。
- **与新词的契合**：比想象中好——carewash/careloophole 这类共享语素的词族天然互锁；definition 字段即现成线索。

### 7. Codenames（2015）/ Taboo（1989）
- **Codenames**：捷克设计师 Vlaada Chvátil 作品，2016 年德国年度桌游奖（Spiel des Jahres）得主。两队队长用**一个词联想多个词**引导队友猜词、避开地雷。
- **Taboo**：Hasbro 1989 年派对游戏，描述目标词但禁用最直觉的关联词（“禁忌词”）。
- **共同机制****：联想网络导航。你的 `why_this_word` 字段（造词理由）就是现成的联想线索库——队长给"carewashing"的提示词，大概率命中你记录的造词动机。

### 8. 间隔重复 / Anki（2006）
- **不是游戏，是记忆科学**：艾宾浩斯 1885 年发现遗忘曲线 → SuperMemo（1987，Piotr Woźniak）首次算法化 → Anki（2006，Damien Elmes）开源化，如今是 SRS 事实标准。
- **游戏化潜力**：给新词卡片加“猜词-复习”循环（今天教的 5 个新词明天 Wordle 式复测），是把站点从“词典”变“习惯”的最科学路径——Duolingo 的连胜机制本质就是 SRS 的游戏化皮肤。

---

## 二、这些游戏在哪些网站能玩（平台生态）

**官方/头部平台**

| 游戏 | 官网 | 说明 |
|---|---|---|
| Wordle / Connections / Spelling Bee / Strands / 填字 | nytimes.com/games | NYT Games 全家桶：2024 年全平台游玩 111 亿次，游戏订阅用户超 100 万，$5.99/月；Wordle/每日 Connections/每日填字免费[7] |
| Semantle | semantle.com | 开源精神，有英/德/西/葡/挪等多语言版本 |
| Contexto | contexto.me | 无限模式+每日模式 |
| Scrabble | Scrabble GO（手游，Scopely 代理） | 另有老牌 Internet Scrabble Club（isc.ro）；近亲 Words With Friends（Zynga）巅峰期月活数千万 |
| Codenames | codenames.game | CGE 官方免费在线版，支持远程组队 |
| Boggle | Boggle With Friends（手游） | 网页替代品众多（Word Wipe 等） |
| 填字（免费量最大） | Boatload Puzzles（4 万+题） | 质量梯队：NYT > Guardian > LA Times / WSJ |
| Anki | apps.ankiweb.net | 开源、全平台同步 |
| Balderdash | 无像样线上版 | 主要靠实体+视频会议自组——**这是你为数不多的“真空地带”机会** |

**变体生态（Wordle 效应）**：2022 年 Wordle 引爆了史上最大一次文字游戏变体潮，社区维护的清单至今收录数百个[15]：
- **多网格**：Dordle(2)/Tridle(3)/Quordle(4)/Octordle(8)
- **换感官**：Heardle（听歌猜曲）、Framed（猜电影）
- **换语料**：Hogwartle（哈利波特词表）、Taylor Swift 词表版、各国语言版——**“自定义词库的 Wordle”是被反复验证过的产品形态**，这对新词库（主题词表 Wordle）是最直接的正向证据
- **换判定**：Absurdle（AI 对抗性躲答案）、Waffle（移动字母重排）
- **换相似度**：Semantle/Contexto 一族（见上）
- 聚合目录：Listdle（listdle.com）专门收录“每日一猜”类游戏

**值得关注的趋势**：NYT 2023 年底收购了独立填字门户 **Puzzmo**（设计师 Zach Gage 主理），继续囤积每日解谜心智；AARP（美国退休协会）也运营大型免费文字游戏区[15]——文字游戏的用户盘远比“年轻人”宽。

---

## 三、最受欢迎的文字游戏是什么？

**按四个口径分别给出答案**[3][4][5][7]：

| 口径 | 冠军 | 数据 | 可信度 |
|---|---|---|---|
| 实体销量（历史累计） | **Scrabble** | ~1.5 亿套（一说 1.65 亿+），121 国销售，美/英家庭渗透率约 1/3 与 1/2 | 高（Mattel/Hasbro 口径多年一致） |
| 年游玩次数（2024） | **Wordle** | 53 亿次/年 ≈ 日均 1450 万局；巅峰期日活 200 万+（2022 初免费期） | 高（NYT 官方年终数据） |
| 手游下载/日活 | **Wordscapes** | 1.2 亿+ 下载，450 万 DAU / 1480 万 MAU（2021） | 中高（厂商口径，2021 后无更新） |
| 历史累计人次 | **填字游戏 / 绞刑侣** | 无统计；填字 110 年日报习惯覆盖数亿人，hangman 是全球课堂纸上第一游戏 | 定性判断 |

一句话结论：**“史上最受欢迎的文字游戏”通常颁给 Scrabble（销量口径），“当下最受欢迎”是 Wordle（活跃口径）**；而若论“玩过的人最多”，很可能是没有任何销售数据的 hangman。

---

## 四、最古老的文字游戏是什么？

**按时间线排**（前 4 项为文明史/文学史通识，本轮未逐条核一手文献，已标注；后 4 项有本轮引用）：

| 时间 | 事物 | 文明 | 性质 |
|---|---|---|---|
| 约前 1800 年 | 苏美尔泥板谜语（“旅馆谜语”等） | 两河流域 | 现存最早**成文谜语**〔通识〕 |
| 约前 6–4 世纪 | 字母藏头诗（诗篇 119 等） | 古希伯来 | 最早**结构性字母游戏**〔通识〕 |
| 前 4–3 世纪 | “隐语/廋辞”（《国语》秦客廋辞、《荀子·赋篇》） | 中国先秦 | 中文谜语的文献源头[9]〔通识+引〕 |
| 约前 3 世纪 | Lycophron 为托勒密王室作的**变位词诗** | 希腊化埃及 | 最早有署名的 **anagram**〔通识〕 |
| 前 7–6 世纪起 | 会饮谜语竞赛（斯芬克斯之谜、荷马之死传说） | 古希腊 | 谜语作为**社交竞技**[1]〔通识+引〕 |
| **公元 79 年前** | **Sator 方阵**（庞贝涂鸦） | 罗马 | 现存最早**回文词方阵**，从罗马涂到叙利亚，罗马帝国的"Kilroy Was Here"梗[1][8] |
| 约 200 年 | 孔融《离合作郡姓名字诗》 | 中国东汉 | 最早**离合析字诗**〔通识〕 |
| 约 360 年 | 苏蕙《璇玑图》841 字回文诗图 | 中国前秦 | 史上最复杂**回文矩阵**，可读出诗篇数历代说法从两千到近八千首不等[13] |

**结论**：最古老的文字游戏是**谜语**（与文字本身同龄）；最古老的“字母机制”游戏是藏头诗与变位词；最古老的“实物遗存”文字游戏是庞贝的 Sator 方阵。你原表里最“现代”的 Wordle，其内核（猜+有限反馈）其实和古代谜语竞赛一脉相承——填字游戏就是“词方阵×谜语”的杂交[2]。

---

## 五、世界各国的文字游戏传统

### 中国（链条最完整）
- **先秦**：隐语/廋辞，宫廷讽谏用[9]
- **汉**：孔融离合诗（拆字入诗藏姓名）
- **魏晋南北朝**：回文诗兴起，巅峰为前秦苏蕙《璇玑图》——841 字织锦，纵横反复皆成诗[13]
- **唐**：酒令大盛，“雅令”（诗文令）与“通令”（划拳掷骰）分流，令官主持、出错罚酒；联句（韩愈孟郊《城南联句》）[10][11]
- **宋**：**飞花令定型**（名出韩翃“春城无处不飞花”），行令者指定一字、轮流背含此字的诗句、位置逐轮后移[10]；**灯谜成熟**——南宋临安元宵将谜语悬于灯上，“商谜”成为瓦舍勾栏的职业表演[9][12]
- **明清**：诗钟（焚香限时嵌字对句，闽中文人首创）、拆字/测字、《红楼梦》里整回的酒令灯谜（贾母击鼓传花、黛玉“蕉下客”谜）
- **当代**：灯谜大会、2016 年起央视《中国诗词大会》让飞花令重回大众（2025 年还出现了“一次飞两个字”的变体）[10]
- 另有贯穿始终的：藏头诗、绕口令、对对子（对联本身即文字游戏的制度化身）

### 日本
- **百人一首歌牌**（藤原定家 1235 年编集）→ **競技かるた**：听上句抢下句卡，如今是有全国大赛、皇后杯的正式运动（动漫《花牌情缘》使其在年轻人中复兴）
- **いろは歌**（平安时代，全假名不重复的全字母诗）→ 江户**いろはかるた**（谚语配对卡）
- **しりとり**（词尾接龙，江户已有记载）：“尻”取“尾”——词尾接词头，以ん结尾即输[14]
- 判じ絵（江户画谜）、回文（竹藪焼けた）、なぞなぞ（谜语）

### 朝鲜半岛
- **끝말잇기**（词尾接龙，韩语版しりとり，全民国民游戏）
- **삼행시**（三行诗）：给一个三音节词，每音节开头造一句——韩国综艺保留节目

### 印度 / 南亚
- **Antakshari**：印地语影视金曲“词链接唱”——上一句歌词最后一个音，下一首必须用它开头，家庭聚会/长途火车国民游戏
- 梵语古典诗学中的 **śleṣa**（双关诗）与 **citrakāvya**（图画诗）：包括顺读倒读各成一篇史诗的回文长诗（viloma-kāvya）——把“回文”玩成了文体学高峰〔通识〕

### 阿拉伯 / 波斯
- **jinās**（音义双关）：古典诗歌核心修辞格，《古兰经》文体的显著特征
- **mu'ammā**（“盲谜”）：波斯—奥斯曼—乌尔都文人圈的加密人名谜语，曾是小众沙龙的高雅竞艺

### 欧洲
- **古希腊罗马**：会饮谜语竞赛（传说荷马死于解渔夫谜语）；Roma/AMor 变位梗；Sator 方阵[1]
- **中世纪**：《埃克塞特书》约百首古英语谜语（11 世纪，至今未全部破译）[1]
- **文艺复兴—17 世纪**：anagram 狂热（宫廷命官专职作变位词诗， believed 有预言之力）
- **18–19 世纪**：charades（法国客厅哑谜）→ 维多利亚客厅游戏全家桶：Fictionary、anagram 联赛、hangman 前身 "Birds, Beasts and Fishes"、**Lewis Carroll 的 Doublets**（1879 年《名利场》连载：HEAD→TAIL 逐字母变换）
- **20 世纪各国国民游戏**：法国 **Des chiffres et des lettres**（1965 年开播电视字算双赛，欧洲最长寿节目之一）+ Petit Bac（分类抢答）；意大利 Parole in catena、西语 palabras encadenadas（词链）；俄语 Города（城市名接龙，规则与しりとり同构）
- **犹太传统**：gematria（字母数值推演）——把“字母游戏”做成了释经学

> **跨文化观察**：全世界独立收敛出的文字游戏原型只有六七种——**谜语、变位/离合、接龙、藏头、回文、分类、猜词反馈**。每个文明都至少发明了其中三四种。这反过来说明：任何新语料（包括 AI 新词）接上这六七个原型，都有天然玩法载体。

---

## 六、对新词库的启示（简要，呼应你上次的表格）

调研中发现的三个直接可用的**先例证据**：
1. **主题词表 Wordle 已被市场验证**（Hogwartle、Taylor Swift 版等数百变体[15]）——“AI 新词 Wordle”不是异想天开，是成熟形态换词表；
2. **Balderdash 类线上真空**——老牌社交猜词游戏至今没有像样的网页版，你的 `alternatives_json` 恰好补上“假选项供给”这个最难自造的环节；
3. **语义猜词（Semantle/Contexto）与新词是绝配**——新词的“存在方式”本来就是旧词语义空间的组合坐标，嵌入玩法可以完全绕开“没人见过拼法”的死穴。

---

## 七、证据与局限说明

- **多源一致**：Scrabble 销量（Wikipedia×WordsRated）、Wordle/NYT 数据（NYT 年终盘点经由 TODAY 与 Wikipedia 转述，二级来源）、Sator 方阵年代（Wikipedia×Paris Review×History Girls）、灯谜/飞花令脉络（新华网×光明网×中纪委网站×中国作家网，四个独立权威中文源）。
- **单一来源/口径分歧已标注**：Scrabble 1.5 亿 vs 1.65 亿套；璇玑图可读诗数（两千余至近八千首各说）。
- **通识未逐条核源**：各游戏发明者/年份、苏美尔谜语、圣经藏头诗、Lycophron、梵语回文诗等属文学史标准记载，本轮未抓一手文献，如需写进正式页面建议再核。
- **未找到**：Contexto 创作者背景（信息混乱，刻意不写）；hangman 确切起源年代（仅有“维多利亚时期前身”通说）。

## 来源清单

1. [A Brief History of Word Games — The Paris Review, 2020-03-23](https://www.theparisreview.org/blog/2020/03/23/a-brief-history-of-word-games)
2. [A Brief History of Word Games (Part 2) — The Paris Review, 2020-12-25](https://www.theparisreview.org/blog/2020/12/25/a-brief-history-of-word-games-2)
3. [Wikipedia – Scrabble](https://en.wikipedia.org/wiki/Scrabble)
4. [WordsRated – Word Games Statistics](https://wordsrated.com/guides/word-games-statistics)
5. [Wikipedia – Wordscapes](https://en.wikipedia.org/wiki/Wordscapes)
6. [CNN/KTVZ – Inside the world of Wordle at the NYT, 2024-03-14](https://ktvz.com/news/national-world/cnn-national/2024/03/14/it-has-to-be-a-little-bit-challenging-inside-the-world-of-wordle-at-the-new-york-times)
7. [Wikipedia – The New York Times Games](https://en.wikipedia.org/wiki/The_New_York_Times_Games)（含 NYT 2024 年终盘点数据）
8. [Wikipedia – Sator Square](https://en.wikipedia.org/wiki/Sator_Square)
9. [新华网《除了飞花令，古人还有这些“烧脑”游戏》2017-02-21](http://www.xinhuanet.com/politics/2017-02/21/c_129487528.htm)
10. [光明网《飞花令的前世今生》2021-05-23](https://news.gmw.cn/2021-05/23/content_34867095.htm)
11. [中央纪委国家监委网站《说说飞花令》](http://m.ccdi.gov.cn/content/ec/32/14684.html)
12. [中国作家网《“飞花令”与中国古代酒令文化》2017-02-14](http://www.chinawriter.com.cn/n1/2017/0214/c404063-29080072.html)
13. [维基百科（中文）– 璇玑图](https://zh.wikipedia.org/zh-hans/%E7%92%87%E7%8E%91%E5%9B%BE)
14. [Wikipedia – Shiritori](https://en.wikipedia.org/wiki/Shiritori) / [Sakura.co – Karuta and Traditional Japanese Games](https://sakura.co/blog/karuta-and-more-great-traditional-japanese-games)
15. [Crosswordle – 30 Best Wordle Variants](https://crosswordle.com/blog/wordle-variants) / [GitHub Gist – Wordle variants master list](https://gist.github.com/maxspero/0a2f536b9561d829caf6bd994a34193d) / [AARP – 23 Games Like Wordle](https://www.aarp.org/family-relationships/games-like-wordle) / [Listdle](https://listdle.com)
16. [The History Girls – The Rotas Sator Magical Square, 2018-12](http://the-history-girls.blogspot.com/2018/12/rotas-sator-magical-square-katherine.html)

---

要不要我把这份报告存成项目里的文档（如 `ai-neologism/docs/word-games-survey.md`，仅本地）？或者你想先针对某一节深挖（比如“主题词表 Wordle 变体”的具体做法、或 Balderdash 网页化的产品形态）。
