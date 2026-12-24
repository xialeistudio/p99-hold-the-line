# 第 9 章 全球化多活 · 设计说明

关卡（PLAN.md §5）：9-1 SPEED OF LIGHT、9-2 REPLICATION LAG、9-3 QUORUM、9-4 PARTITION、9-5 SPLIT BRAIN、9-6 CELL、9-7 STATIC STABILITY（Boss）。

> 状态：9-1 ~ 9-7 全部实现，数值已按模拟结果更新（剩余预算为种子 1，5 个种子胜负一致）。事实性内容的来源见 §7，未能核实的已标注“待核实”。

## 1. 主题与定位

**本章主题：距离和分区消除不了，只能选择由谁来付代价。** 地图第一次分成多个区域，跨区连线有真实的往返延迟（RTT）、按请求计的带宽费，并且会断。

七关是一条线：离用户近一点（9-1）→ 数据也得过去（9-2）→ 过去多少份才算写成功（9-3）→ 过不去的时候怎么办（9-4）→ 谁说了算（9-5）→ 干脆让数据不用过去（9-6）→ 整个区域没了还能不能撑住（9-7）。

| 相近的关卡 | 它教什么 | 本章怎么区分 |
|---|---|---|
| 6-1 READ REPLICA | 同机房副本，写后读走主库 | 9-2：走主库要 150 ms；延迟会突增，“固定时间窗口读主”失效，要按复制位点判断 |
| 6-X FAILOVER | 两个现成机房，配大 B 站 + 同步复制 + 切流 | 9-3 讲“等几个副本确认”；9-7 讲“故障时不依赖扩容”。6-X 的解法（两边都配满）在 9-7 仍能过关，但不是最省的 |
| 4-4 的 cell、8-4 SHUFFLE SHARDING | 控制变更或坏租户的影响面 | 9-6：按用户归属地划分、自带数据的单元，先解决延迟，再缩小故障影响面 |

本章默认玩家已会：负载均衡、自动扩容、限流与优先级、只读副本。

## 2. 区域模型（全章共用）

- 关卡用 `regions` 把网格划成几块，用 `rtt` 给出两两之间的往返延迟。**节点放在哪一块，就属于哪个区域。**
- 延迟在请求**经过跨区连线时一次性加上整个 RTT**（与现有 `LINK_MS` 的口径一致，不另算返程）。
- 三个会放大 RTT 的因素，都是数据：
  - **新建连接**：关卡参数 `newConnShare`（起点 0.3）比例的用户请求需要先握手，跨区时按 3 × RTT 计（TCP 1 + TLS 1.3 1 + 请求 1）。**连接在用户请求到达的第一个非全局节点终结**，之后的内部连线视为长连接，只算 1 × RTT；所以握手只影响“用户直接连到远端”的那一段。唯一例外是 `static-only` 的边缘节点：它不代理动态请求，动态请求经过它时仍算未终结。
  - **串行查询**：流量参数 `dbTrips`，应用到数据库的跨区连线按 `dbTrips × RTT` 计。
  - **提交等待**：写请求要等远端副本确认（9-3、9-7）。
- **带宽费**：每个跨区请求扣 `wanPrice`（起点 0.01，按 §4 的单价，约占一次请求收入的 8%~33%，静态资源最高）；每个写请求按跨区从库数量再扣一份复制流量。
- 全局节点（`params.global`，如 `geo-dns`）不属于任何区域，经过它不改变请求当前所在的区域。

### 数量级（PLAN.md §4.9）

| 场景 | 游戏 RTT | 参照 |
|---|---|---|
| 同区域 | 0.5 ms | §4.9 同机房 |
| 同城（9-3 的 A–B） | 2 ms | §4.9 同城 1~2 ms |
| 同一大洲的不同区域（9-3 的 A–C、9-5、9-7） | 40 ms | §4.9 国内跨区域 30~50 ms |
| 跨大洲（9-1、9-2、9-4） | 150 ms | §4.9 跨大洲 150 ms+ |
| 9-6：美–欧 / 美–亚 / 欧–亚 | 85 / 160 / 230 ms | Azure 公布的月度 P50：East US→West Europe 83、East US→Japan East 162、West Europe→Japan East 233 [S1] |

与数据库内存读（1 ms）相比，跨大洲一次往返约为 150 倍。这个比例不得为了平衡而压缩；要降低难度就放宽 SLO 延迟或减少海外流量。跨大洲的真实 RTT 随线路不同（美–欧约 85 ms，欧–亚约 230 ms），9-1、9-2、9-4 统一取 150 ms。

## 3. 关卡设计

每关的“失败”都写成玩家能在画面和复盘里看到的样子。参考架构统一包含 `do-nothing`（失败）。星级只看剩余错误预算，成本差异只体现在资金是否够用；“估算”是按给定流量手算的剩余预算，未经模拟。流量占比是全关平均，各波相同。

### 9-1 SPEED OF LIGHT · 海外用户

- **局面**：两个区域“本土”“海外”，RTT 150 ms。系统全在本土。海外流量从 20% 涨到 40% 以上，一半是静态资源，一半是动态 API（只读、无状态）。
- **SLO**：97% 的请求 < 300 ms。需求卡：⏱ 海外用户同样 P99 < 300 ms；🟡 静态资源可以是缓存的旧版本。
- **唯一新概念**：物理距离决定延迟下限，加机器无效，只能让响应离用户更近或减少往返次数。
- **直觉做法**：升级本土服务器。**看到的失败**：服务器利用率降到 30%，HUD 的 P99 纹丝不动；跨区连线标着“150 ms”，新建连接的请求要 3 × 150 + 20 ≈ 470 ms，全部记为 `cross-region`（跨区往返）。
- **第二个会失败的做法**：海外加边缘节点但只开静态缓存。静态资源好了，动态 API 的新连接仍要跨洋握手。
- **最佳实践**：边缘缓存静态内容；动态请求在边缘终结连接，边缘与源站之间复用长连接（3 个 RTT 变 1 个）。

| 可行架构 | 代价 | 实测剩余预算 |
|---|---|---|
| A. 边缘节点 `full-site` | 最便宜；动态请求仍有 1 个 RTT，海缆拥塞时超标 | 57%，二星 |
| B. 边缘节点 + 海外区域部署无状态 API | 多一套服务器和维护费；动态请求约 20 ms，不受拥塞影响；此时两种 `popMode` 都可行 | 100%，三星 |
| C. 不用边缘，海外用负载均衡 + 足量服务器承接全部流量 | 服务器要扛静态流量，造价和维护费最高，前两波现金最紧 | 99%，三星 |

- **波次**（QPS，本土 / 海外）：① 30 s，100 / 30；② 40 s，160 / 100；③ Boss 45 s，海外促销 260 / 160，第 20 s 起 `wan-jitter`（RTT ×2，5 s，“海缆拥塞”）。
- **数值**：起始资金 450，`incomeScale` 0.9，本土两台 200 QPS 服务器。预算约 980。`do-nothing` 与只升级服务器都在第 2 波失守，只开静态缓存在第 3 波失守，主要原因都是 `cross-region`。
- **新 cause**：`cross-region`（慢，非错误）。
- **知识卡 `speed-of-light`**：往返次数 × 距离；边缘终结与长连接复用。来源 [S1][S2][S3][S4]。游戏简化见 §6。

### 9-2 REPLICATION LAG · 第二个区域

- **局面**：接手一个刚开的海外区域：海外有负载均衡、应用和数据代理，数据库只在本土。RTT 150 ms。可建：从库。不提供服务器：应用搬回本土、与主库放在一起，所有请求只需一次往返，能绕过本关考点拿二星。
- **SLO**：98% < 400 ms；星级门槛 [0.5, 0.68]。需求卡：✅ 用户能看到自己刚提交的订单；🟡 商品浏览可以晚几秒。
- **流量**（全部来自海外）：浏览 70%（`dbTrips: 3`）、下单 13%（写，1 次往返）、确认页 10%（写后 0.2 s 读，1 次）、我的订单 7%（写后 2 s 读，`dbTrips: 3`，所以跨区读主库会慢于 SLO）。
- **唯一新概念**：跨区复制延迟既大又不稳定；“读己之写”不能靠固定时间窗口，要看从库是否已追到用户上次写入的位点。
- **失败一（do-nothing）**：应用搬到海外、数据没搬。浏览页 3 次串行查询 = 450 ms，比用户直连本土还慢，记为 `cross-region`。
- **失败二（直觉）**：海外加从库，所有读都读本地。延迟漂亮，复盘却是大片 `stale-read`：游戏里复制延迟约 0.375 s，0.2 s 后读约 59% 读不到。
- **仅勉强过关**：写后 1 s 内固定读主库（`window-pin`）。它是 6-1“读己之写”的时间窗口版：6-1 的实现按请求类型把这类读全部送主库，没有窗口；在这里照搬，“我的订单”每次都要跨洋 3 次。平时有效；第 3 波批量改价让延迟增加 3 s，写后 2 s 的“我的订单”已出窗口，约 55% 读到旧数据。
- **最佳实践**：会话令牌（`session-token`）：请求带上最后一次写入的位点，从库追上了就读本地，没追上才跨区读主库。

| 可行架构 | 代价 | 预期 |
|---|---|---|
| A. 从库最小规格 + `window-pin` | 最便宜；延迟突增时读到旧数据（权重 2） | 30%，一星 |
| B. 从库最小规格 + `session-token` | 突增期间约 55% 的“我的订单”跨洋读主库，正确但慢 | 61%，二星 |
| C. 从库升级 + `session-token` | 多一次升级；从库重放更快，突增持续时间缩短 | 73%，三星 |

- 数据代理的第四个选项 `leader`（全部读主库）保留为陷阱：正确，但浏览和“我的订单”全部慢于 SLO。
- **波次**（总 QPS）：① 40 s，200；② 40 s，250；③ Boss 45 s，300，第 15 s 起 `lag-spike`（+3 s；300 QPS 的从库持续 15 s，按容量反比缩短，450 QPS 时 10 s）。
- **数值**：起始资金 500，`incomeScale` 1.2；主库预置 450 QPS 规格，这样“全读主库”失败的原因是距离而不是过载。数据代理默认 `leader`（现状），所以“只加从库、不改读策略”也会失败。峰值时最小从库利用率约 75%~81%，不能再加流量。参考方案里会话令牌排在 `window-pin` 前面：两者在前两波效果相同，失守建议取靠前的一个。
- **新 cause**：无，复用 `stale-read` 和 `cross-region`。检查面板与从库标签实时显示复制延迟，延迟突增时变色。
- **知识卡 `cross-region-replication`**：来源 [S5][S6]（Aurora 全局数据库的跨区复制延迟“通常低于 1 秒”；Cosmos DB 会话一致性的 session token）。

### 9-3 QUORUM · 订单不能丢

- **局面**：三个区域 A、B、C：A–B 2 ms，A–C 40 ms。应用和主库在 A。玩家自己放从库，并在“复制组”面板选提交方式。主库故障后的提升在本关是自动的、固定 3 s，选数据最新的存活从库，宕机的主库本波不恢复（自动提升的风险留给 9-5）。代理 1 s 后把读改投存活副本。
- **SLO**：95% < 250 ms；星级门槛 [0.18, 0.42]。需求卡：✅ 已确认的订单不能丢（RPO = 0）；⏱ P99 < 250 ms；🟡 主库故障时允许几秒不能下单。
- **唯一新概念**：写入要等几个副本确认，决定“丢不丢、慢不慢、坏几台还能写”。

| `commitMode` | 等待 | 从库不可用时 | 主库宕机时 |
|---|---|---|---|
| `async`（默认） | 不等 | 不受影响 | 丢失复制延迟窗口内的写入 → `data-loss` |
| `semi-sync` | 最快的 1 个从库 | 等 1 s 后**退化为异步**，继续写 | 处于退化期则丢失退化后的全部写入 |
| `sync-all` | 最慢的从库（40 ms） | 任何一个不可用，写入全部卡住 → `commit-blocked` | 不丢 |
| `quorum` | 凑够多数派（含主库） | 多数派还在就不受影响；不够则拒绝写入 → `no-quorum` | 不丢 |

- **失败一（直觉）**：`async` + 两个从库。第 3 波主库宕机时从库还没追平，时间线写着“接任主库，缺少约 210 笔已确认的写入”，按 `data-loss` 失守。
- **失败二**：`semi-sync`。面板在从库故障后变成黄色“已退化为异步”，两次故障叠加时丢单。这是本关的点睛之处：平时测不出来。
- **失败三**：`sync-all`。第 2 波一个从库重启，下单全部卡住，损失约 800；第 3 波再次卡住时预算耗尽。
- **最佳实践**：多数派提交 + 奇数个副本，分布在不同故障域。

| 可行架构 | 代价 | 预期 |
|---|---|---|
| A. `quorum`，3 副本 | 两个从库同时不可用的 5 s 内拒绝写入；接任的从库只有 300 QPS，之后有排队 | 12%，一星 |
| B. A + Boss 前升级 B 区的从库 | 接任主库后不再排队，但 5 s 拒写仍在 | 21%，二星 |
| C. `quorum`，先 3 副本，Boss 前加到 5 | 多 2 个数据库的造价、维护费和复制流量；同样的故障不影响写入 | 48%，三星 |

一开始就建 5 个副本负担不起维护费，所以没有这个方案。

- **波次**（读 / 写 QPS）：① 40 s，100 / 60；② 40 s，120 / 80，`replica-outage`（RTT 最小的 1 个从库，10 s）；③ Boss 50 s，130 / 100：第 10~15 s RTT 最小的两个从库不可用，第 18 s `leader-crash`。
- **追数据**：从库恢复后，要补上停机期间**已提交**的写入，用时按 5 s 追 5 s 计，追平前不参与确认（`semi-sync` 仍处于退化期）。3 副本 `quorum` 在停机期间没有提交任何写入，恢复后立即可用。
- **顺序是刻意的**：第 18 s 时从库已恢复但没追上，所以 `semi-sync` 会丢（约 210 笔），3 副本 `quorum` 不丢。5 副本也不丢，但新主上任后还要等落后的从库追平约 1.5 s 才凑得够多数（约 150 笔 `no-quorum`）。`semi-sync` + 4 或 5 副本在这个剧本下也不丢（第三个从库一直在确认，没有退化），4 副本约 55%、三星。属合理结果，不写进参考方案。
- **数值**：起始资金 900，`incomeScale` 1.6，主库预置 450 QPS 规格。预算约 1295；主库宕机本身（3 s 写入 + 1 s 读）约损失 510，任何方案都省不掉，所以星级门槛较低。
- **容量**：主库宕机后读写会集中到一个从库，峰值 230 QPS，300 QPS 的规格够用但会有排队；加流量前先核对这一点。
- **新 cause**：`commit-blocked`、`no-quorum`，慢因 `commit-wait`；复用 `data-loss`（权重 80）。
- **知识卡 `quorum-commit`**：来源 [S7][S8][S9][S10]。必须写明：MySQL 半同步默认等 1 个从库，超时（默认 10 s）后退回异步；偶数副本不会多容忍故障（4 副本多数派是 3，仍只能坏 1 个）。

### 9-4 PARTITION · 43 秒断网

- **局面**：本土（主库）与海外（从库）RTT 150 ms，两边都有应用。跨区链路会断。**没有机器宕机**，两边各自都健康。
- **SLO**：95% < 400 ms；星级门槛 [0.5, 0.75]。需求卡：✅ 库存不能超卖；🟡 购物车可以事后合并；🟡 断网时订单可以稍后确认。
- **唯一新概念**：分区期间，每一类操作都得在“拒绝”和“接受、事后收拾”之间选一个（CAP）。这是按操作选的，不是给整个系统选一次。
- **配置**（海外的数据代理，两个字段）：`partitionCart` 和 `partitionCheckout`，各可选 `reject` / `accept` / `pending`。`pending` 需要连接一个待处理队列组件。
- **失败一（默认全部 `reject`）**：断网后海外的加购和下单全部报错 `partition-reject`；商品浏览仍正常（读本地）。画面：跨区连线变红断开，海外代理持续掉红点。
- **失败二（直觉：全部 `accept`）**：断网期间一片绿，**恢复的瞬间**爆出 `write-conflict`：两边卖了同一件库存，合并不了。复盘时间线把“断网开始 / 恢复 / 冲突数”排在一起。
- **最佳实践**：可合并的操作（购物车）照常接受并合并；有全局不变量的操作（扣库存）拒绝，或记为“待确认”并在恢复后处理。

| 可行架构 | 代价 | 预期 |
|---|---|---|
| A. 购物车 `accept`，下单 `reject` | 不加组件；海外 43 s 不能下单 | 61%，二星 |
| B. 购物车 `accept`，下单 `pending` | 队列的造价和维护费；约 10% 待确认订单恢复后因缺货取消（`late-cancel`） | 90%，三星 |
| C. 两者都 `pending` | 队列更大；用户看不到自己刚加的购物车，记为 `cart-deferred` | 71%，二星 |

- **波次**（总 QPS，海外约 1/3，两地占比相同：浏览约 53%、加购约 31%、下单约 16%）：① 40 s，250；② 40 s，300，第 15 s 起断网 5 s（先认识它）；③ Boss 70 s，380，第 10 s 起断网 43 s。
- **经济**：初始 60，收入系数 1.3；开局买不起队列，第 1 波之后才行。
- **实测**：全拒绝在 Boss 波失守（`partition-reject`）；全接受在 Boss 波恢复的瞬间失守（`write-conflict` 约 87 笔 × 40）。冲突率和缺货率是关卡参数 `conflictShare` / `soldOutShare`，都是 0.1。
- **新 cause**：`partition-reject`、`write-conflict`（权重 40）、`late-cancel`（权重 2.5）、`cart-deferred`（权重 0.25，不算错误）。不复用第 2 章的 `degraded`：它的权重只有 0.03，C 会变成零代价。
- **知识卡 `cap-partition`**：来源 [S11][S12][S13]，真实案例 [S14]（GitHub 2018-10-21）。案例只能写原文确认的内容：
  - 更换故障的 100G 光设备的例行维护，使美国东海岸网络枢纽与东海岸主数据中心断连，**43 秒后恢复**，但服务降级持续 **24 小时 11 分钟**。
  - 断网期间，Orchestrator（基于 Raft）在西海岸数据中心和东海岸公有云的节点形成多数派，把主库切到了西海岸。东海岸有几秒写入尚未复制过去，两边都有对方没有的写入，无法安全切回。
  - GitHub 选择数据完整性优先于恢复时间；最终没有丢失用户数据，但部分写入需要人工核对。最繁忙的集群之一在该窗口有 954 笔未复制到西海岸的写入。
  - **不要写成“GitHub 发生了脑裂”或“丢了数据”**，原文没有这么说。游戏只借用“43 秒”这个时长，机制并非重现该事故；卡片要说明。

### 9-5 SPLIT BRAIN · 两个主库

- **局面**：A（主库）、B（从库）、C（只有应用）两两 40 ms，三地用户各占 1/3。预置“故障切换控制器”，**上一任已开启自动切换**（`auto-timeout`）。
- **SLO**：95% < 700 ms（抖动时 RTT 240 ms，跨区写入加提交等待和排队约 580~600 ms，SLO 再紧就会把考点变成延迟）；星级门槛 [0.38, 0.5]。需求卡：✅ 任何时刻只有一个主库能写；⏱ 主库故障后尽快恢复。
- **唯一新概念**：联系不上主库不等于主库死了。自动切换要安全，需要多数派投票 + 租约：旧主在租约到期时自己停写，新主之后才上任。

| `failoverMode` | 行为 |
|---|---|
| `auto-timeout`（默认） | B 超过 `leaseSec` 收不到心跳就自己上任，不问别人 |
| `manual` | 约 15 s 后人工处理：确认主库真宕机才切换；主库只是被隔离时不切换，等网络恢复。安全但慢 |
| `lease-majority` | 需要多数派投票；旧主续不上租约就停写。只有 2 个投票者时，任何一边都凑不够多数 |

提交方式由关卡固定，不给玩家选：前两种用 9-3 的 `semi-sync`（所以主库宕机不丢单，但被隔离的旧主会退化为异步、继续接受写入），`lease-majority` 用 `quorum`。

- **失败一（直觉，也是 do-nothing）**：保留 `auto-timeout`。第 3 波主库真宕机时表现完美，让玩家以为找到了答案；Boss 波 A 被网络隔离但还活着，A、B 同时接受写入，画面上**两个节点同时带主库标记**。恢复时旧主的写入作废，记为 `split-brain`（权重 20）。
- **失败二**：开了 `lease-majority` 却只有两个投票者。第 3 波主库宕机后 B 一票选不出新主，整波都不能下单（`no-quorum`），预算耗尽。
- **踩坑（能过关，但只有一星）**：有三个投票者却把 `leaseSec` 设为 1。第 2 波网络抖动就触发误切换，反复选主（时间线 `leader-change`），抖动期间写入基本不可用。
- **最佳实践**：三个故障域各放一个投票者；租约明显长于抖动时的 RTT。

| 可行架构 | 代价 | 预期 |
|---|---|---|
| A. `manual` | 不花钱；主库宕机约 15 s 不能写，隔离期间 B、C 的用户一直不能写 | 15%，一星 |
| B. C 区放见证节点，租约 5 s | 便宜；切换约 6 s | 47%，二星 |
| C. 见证节点，租约调到约 3 s | 切换更快，抖动下仍安全 | 56%，三星 |
| D. C 区放完整从库代替见证 | 更贵；C 区读走本地，还能接任主库 | 同 B / C，取决于租约（没有单独的参考方案） |

- **误切换规则（确定性）**：`leaseSec × 1000 < 10 × 当前 RTT` 时，抖动会触发一次选主。10 倍借用 etcd 对**选举超时**的建议 [S15]，不是租约的通用规定，卡片要说明。抖动 ×6 时 RTT 为 240 ms，门槛是 2.4 s。
- **波次**（总 QPS，写约 1/4，读用 `geo-view`）：① 40 s，300；② 40 s，350，`wan-jitter` ×6，20 s；③ 380，60 s，第 15 s `leader-crash`，本波不恢复（两个投票者在这一波就凑不够预算，失守点与考点一致）；④ Boss 60 s，450，第 15 s 起 `leader-isolation` 把主库所在的区与其他区隔开 20 s（按当时的主库选区，前面切换过也有效）（A 本地用户仍能访问 A）。
- **实测**：`auto-timeout` 在 Boss 波作废约 770 笔 × 20（旧主在整个隔离期间接受的写入，包括新主上任前的），失守；两个投票者第 3 波因 `no-quorum` 失守；1 s 租约剩 29%，一星。初始资金 130，收入系数 1.05。主库被隔离后，A 本地用户在租约到期后也不能写，这部分任何安全方案都省不掉。
- **容量**：第 3 波宕机后 380 QPS 全部落到 B，A、B 都预置 450 QPS 的规格。
- **新 cause**：`split-brain`、`lease-expired`（旧主租约到期，等待选主）；复用 `no-quorum`、`node-down`。
- **知识卡 `split-brain`**：来源 [S10][S15][S16][S17]。要讲清楚租约依赖时钟误差有界；隔离令牌（fencing token）让存储端拒绝旧主迟到的写入，与租约互补。交叉引用 9-4 的 GitHub 案例：它的多数派按配置正常工作，问题出在应用承受不了主库跨区。

### 9-6 CELL · 就近处理

- **局面**：美、欧、亚三地用户各占 1/3，业务全在美国的一套整站里（`geo-monolith`，900 QPS，等同一个超大单元）。每个区域已有单元路由器。约 2% 的用户正在别的大洲出差。
- **SLO**：92% < 150 ms；星级门槛 [0.45, 0.62]。需求卡：⏱ 各洲用户都要快；✅ 同一用户的订单和余额只有一份。
- **唯一新概念**：单元（cell）是自带应用和数据的完整一份系统；按用户归属地路由，写入不出单元，也限制了故障影响面。
- **失败一（do-nothing）**：亚洲用户 160 + 25 = 185 ms，全部 `cross-region`。
- **失败二（直觉）**：每个区域建单元，路由保持默认的 `nearest`（按用户当前位置）。延迟很好，但出差用户被送到没有他数据的单元，记为 `wrong-cell`（权重 10）。
- **最佳实践**：路由器按**归属**（`home`）查表转发，路由层尽量薄；出差用户慢一点但正确。归属区域没有单元时，映射到最近的有单元的区域。

| 可行架构 | 代价 | 预期 |
|---|---|---|
| A. 沿用美国整站，亚洲加 1 个单元，欧洲归到美国（85 ms） | 最便宜；最忙的单元故障影响约 2/3 用户 | 8%，一星 |
| B. 沿用美国整站，欧、亚各加 1 个大单元 | 影响约 1/3 | 52%，二星 |
| C. 三个区域各 2 个小单元，拆除整站 | 固定开销更高；影响约 1/6 | 66%，三星 |

- **单元规格**：小 150 QPS（200 / 维护 2.5），升级到 300 QPS（+160 / 维护 4.5），再到 600 QPS（+450 / 维护 8.5）。同一区域有多个单元时，按归属用户均分，不按容量重新平衡。两个小单元比一个大单元贵，这就是缩小影响面的价格。
- **波次**（总 QPS）：① 40 s，300；② 40 s，15 s 内从 350 涨到 450；③ Boss 60 s，15 s 内从 500 涨到 600，第 20 s 起现有事件 `node-down` 打掉最忙的单元 8 s。路由器**不得**把请求改投别的单元，因为数据不在那里。
- **经济**：初始 600，收入系数 0.82。
- **实测**：`do-nothing` 第 2 波失守（`cross-region`）；`nearest` 第 2 波失守（`wrong-cell`，2% × 10 = 每个请求 0.2，预算只有 0.08）。
- **新 cause**：`wrong-cell`。
- **知识卡 `cell-architecture`**：来源 [S18][S19]，原文用“10 个单元则每个承载 10% 客户”说明影响面。“单元化”在国内公司的具体做法**待核实**，未核实前不写入卡片。

### 9-7 STATIC STABILITY · Boss：机房宕机

- **局面**：同一大洲三个区域，两两 40 ms。预置东区完整一套、西区缩小的一套，南区空着。玩家决定用几个区域、各配多大、数据怎么提交。
- **SLO**：96% < 400 ms；星级门槛 [0.4, 0.58]。需求卡：✅ 已确认的订单不丢（RPO = 0）；⏱ 区域故障后 10 s 内恢复（RTO）；🟡 故障期间浏览可以降级，下单优先。
- **唯一新概念**：静态稳定。故障时系统靠**已经在运行的容量**撑住，而不是靠那一刻去启动新机器；故障往往连带影响启动机器的控制面。
- **直觉做法**：三个区域，自动扩容设小最小值，“宕了一个，另外两个会自动扩”。
- **看到的失败**：平时每区 4 台、70% 利用率，又省又稳。Boss 波东区整体宕机，剩余区域冲到 105%，扩容组反复显示“启动失败：控制面不可用”（时间线 `launch-blocked`），排队越来越深，P99 冲破 SLO，全部请求变慢。
- **失败二**：容量足够但提交方式仍是默认的 `async`：扛住了流量，丢了订单（`data-loss`）。
- **最佳实践**：预置冗余，使任一区域消失后其余区域仍低于安全利用率。三个区域时只需多备 50%（平时只用到安全水平的约 66%），两个区域要多备 100%。

| 可行架构 | 代价（计算容量，以 75% 利用率下刚好够用的 12 台为 1） | 预期 |
|---|---|---|
| A. 三区多活，每区最少 6 台，`quorum` | 18 台 = 1.5 倍；三个数据库副本，都升到 700 QPS | 61%，三星 |
| B. 两区多活，每区最少 12 台，第三区只放见证节点 | 24 台 = 2 倍；每区两个数据库副本（共 5 票）；故障瞬间影响 1/2 用户 | 29%，一星 |
| C. 三区，每区 4 台，加限流器优先保下单 | 最便宜；故障期间约 160 QPS 浏览被限流，利用率约 85% | 49%，二星 |

- **数据库也要静态稳定**：东区宕机后，新主库要承担 210 QPS 写入和一半浏览（315 QPS），450 QPS 的规格会立即过载。所以 9-7 用多一档的 `geo-db-l`，参考方案要包含升级从库。B 只剩一个区域，全部 840 QPS 由该区两个副本分担。
- **波次**（峰值 QPS，每波前 20 s 从一半涨到峰值，下单占 1/4，`noise` 0.05）：① 40 s，560；② 40 s，700，`replica-outage`（1 个，8 s）；③ 40 s，840，第 28 s 起 `wan-jitter` ×2，6 s；④ Boss 70 s，840，第 25 s 起 `region-outage`（30 s，不指定区域：打掉本波处理请求最多的区域，正常布局下是主库所在的东区；控制面 45 s 不可用）。不点名是为了堵住“宕机前把东区搬空”的捷径（搬空后按 74% 拿三星）。第 2 波不用现有的 `node-down`：它打掉“最忙的工作节点”，这里很可能是主库，会提前触发选主。
- **峰值取 840 的原因**：每区 280 QPS，扩容组恰好停在 4 台。若取 900，每区正好 300，流量噪声随时会多拉起一台，直觉做法的结果就不稳定。
- **参数**：初始 1800；`promoteSec` 3（选主 3 s）。
- **实测**：`do-nothing` 第 2 波因东区数据库过载失守；纯自动扩容 Boss 波失守（`launch-blocked`）；`async` 丢约 67 笔 × 80，Boss 波失守（`data-loss`）。
- **新 cause**：`launch-blocked`（慢因，权重 1；需要扩容但控制面不可用时，排队归到它头上）。新时间线 `launch-blocked`、`region-down`、`region-up`。
- **知识卡 `static-stability`**：来源 [S20][S21][S22][S23]，与 6-X 的 `multi-dc-failover` 互补，不重复四种容灾策略。真实案例 [S23]（AWS us-east-1，2025-10-19~20）只写：DynamoDB 的 DNS 管理系统存在竞态缺陷，触发了端点解析失败；**事件前已运行的 EC2 实例保持健康，而新实例启动失败**，EC2 的 API 和新实例启动在 10 月 20 日下午 1:50（PDT）恢复正常；整个事件在下午 2:20 结束。它不是“整个区域宕机”，卡片不得这样写。另外，[S20] 强调的不是“届时一定启动不了新实例”，而是恢复路径不该依赖控制面。

## 4. 新组件与流量

现有组件直接复用：`lb`、`server`、`limiter`、`node-down` 事件。`cell`（第 4 章）和 `edge`（第 5 章）的 id 已被占用，本章统一用 `geo-` 前缀。

| 组件 id | 用在 | 作用 | 起点数值 |
|---|---|---|---|
| `geo-users` | 全章 | 某区域的用户入口（source），放在用户所在区域 | maxOut 1 |
| `geo-dns` | 9-7 | 全局流量调度，把用户送到最近的健康区域；`healthCheckSec` 3。`params.global` | 造价 0，维护 1，1 ms |
| `geo-pop` | 9-1 | 边缘节点。`popMode`：`static-only` / `full-site`。命中率 0.95 | 120，维护 1.5，5000 QPS，1 ms，maxOut 2（源站入口 + 本区入口；动态请求优先走本区） |
| `geo-proxy` | 9-2 | 就近读从库、写主库。`geoReads`：`local` / `window-pin` / `session-token` / `leader` | 120，维护 1.5，2000 QPS，1 ms，maxOut 8；同区多个副本按容量分摊读 |
| `geo-proxy-basic` | 9-3、9-5、9-7 | 同上，无配置项，行为等于 `session-token` | 同上 |
| `geo-proxy-cap` | 9-4 | 同上，配置为 `partitionCart` / `partitionCheckout` | 同上 |
| `geo-db` | 9-2~9-5（9-7 用 `geo-db-l`） | 数据库副本。主从由复制组决定，不是组件属性 | 同 `dc-db`：300 / 450 QPS，250 / +350，维护 3 / 4.5，5 ms，`maxOut` 4（要能连从库）。9-7 用同参数加第三档的 `geo-db-l`（700 QPS，+450，维护 7） |
| `geo-group` | 9-3、9-7 | 复制组面板，不接流量。`commitMode` | 预置，造价 0 |
| `geo-group-ha` | 9-5 | 故障切换控制器，不接流量。`failoverMode`（默认 `auto-timeout`）、`leaseSec`（1~10，步长 0.5，默认 5） | 预置，造价 0 |
| `geo-witness` | 9-5、9-7 | 投票但不存完整数据、不能读、不能当主库 | 80，维护 0.5 |
| `geo-pending` | 9-4 | 待处理写入队列 | 120，维护 1.5，400 QPS，2 ms |
| `geo-cell-router` | 9-6 | 单元路由。`cellRouting`：`nearest` / `home` | 预置，3000 QPS，1 ms |
| `geo-cell` | 9-6 | 自带应用和数据的单元，提供 stage `cell` | 见 9-6，25 ms，`queueFactor` 0.3 |
| `geo-monolith` | 9-6 | 美国预置整站，不可建造，提供 stage `cell` | 900 QPS，维护 12，25 ms |
| `geo-asg` | 9-7 | 自动扩容组，`targetUtil` 0.75（基础 `asg` 是 0.5，三区时自带余量，直觉做法不会失败） | 单实例 100 QPS / 维护 1，最多 14 台；`minInstances` 1~14（同名配置共享文案） |

从库的连法：从主库向从库连线（与 6-3 的 CDC 连法相同），代理也要连到每个可能成为主库的节点。连线方向只表示同属一个复制组，切换主库后不用重连。当前延迟或“已退化”由 `linkInfo`（E4）标在这条线上；现有 `virtualLinks` 的标签不能带参数，显示不了延迟。`geo-db` 不得声明 `role` / `cdcSink` / `rwSplit` / `dcDb` 参数，否则第 6 章的机制会同时生效。

| 流量 id | stages | 关键参数 | 单价 |
|---|---|---|---|
| `geo-static` / `geo-api` | compute | `edgeCacheable` 1 / 0 | 0.03 / 0.06 |
| `geo-browse` | compute, data | `op: read, dbTrips: 3`；9-7 另需 `low: true` | 0.06 |
| `geo-view` | compute, data | `op: read, dbTrips: 1`，用于 9-3、9-5 | 0.06 |
| `geo-order` / `geo-checkout` | compute, data | `op: write`；后者 `invariant: 1` | 0.12 |
| `geo-cart` | compute, data | `op: write, mergeable: 1` | 0.05 |
| `geo-confirm` / `geo-my-orders` | compute, data | `op: read, fresh: 1, freshAfterSec: 0.2 / 2, dbTrips: 1 / 3` | 0.06 |
| `geo-cell-order` | cell | `op: write`，2% 异地用户由关卡参数给出 | 0.10 |

`timeoutMs` 统一 2000，让跨区请求表现为“慢”而不是“超时”。`low` 只能是流量类型的静态参数，若影响其他关卡则为 9-7 单独建一个浏览类型。

## 5. 引擎改动

6-X 的机制依赖节点 id 前缀（`a-` / `b-`），玩家新建的节点是 `n1`、`n2`，前缀方案不能推广，所以需要真正的区域概念。`failover.ts` 保持不动，6-X 结果不得改变；只复用它的 `data-loss` cause。

### 核心改动（先合并，单独一个提交）

| # | 改动 | 说明 |
|---|---|---|
| E1 | `LevelDef.regions?`（id、nameKey、矩形）与 `rtt?`；`sim.regionOf(node)` | 目前“位置不影响模拟”。有区域的关卡里，`move` 禁止跨区域，返回新错误 `region-fixed`；准备期要换区可拆除重建（只有本期花的钱会退）。`CommandError` 加一项，并补中英文 `error.region-fixed` |
| E2 | 新钩子 `onLink?(sim, link, from, to, batch): Batch[] \| undefined`，在 `route()` 把批次放上连线前调用 | 返回数组可拆分、加延迟、改 `meta`；返回空数组表示已被消费（如断网）。现有钩子做不到：`onArrive` 不知道请求从哪条线来，`onServed` 时还没选定下游。没有机制实现它时行为与现在逐位一致。多个机制实现时按注册顺序依次处理上一个的输出 |
| E3 | `sim.spend(amount)`，计入 `stats.upkeep` | 带宽费。用负的 `earn()` 会被 `incomeScale` 缩放并污染收入。准备期的收支预测（`App.tsx` 用 `upkeepPerSec`）不含这笔钱，有区域的关卡要注明“不含跨区流量费”，否则玩家会意外破产 |

### 界面与渲染

| # | 改动 |
|---|---|
| E4 | 渲染区域底色和名称；跨区连线显示 RTT；断开时变红并画断口。数据来自新的只读钩子 `linkInfo?(sim, link): { label?: Label; broken?: boolean } \| undefined`（`mechanic.ts` + `sim.ts` 汇总 + `renderer.ts` 绘制） |
| E5 | 主库 / 从库 / 见证标记用现有 `nodeInfo` 即可，9-5 的“双主”要足够醒目，建议加一个角标 |

### 机制

| # | 改动 | 类型 |
|---|---|---|
| E6 | `regions.ts`：RTT、握手、`dbTrips`、带宽费；事件 `wan-jitter`、`region-partition`、`region-outage`；`geo-dns` 就近调度 | 新机制，全章共用 |
| E7 | `georep.ts`：复制组（主库、从库、投票者、复制延迟）、代理路由、提交等待、选主与租约、分区策略；事件 `lag-spike`、`replica-outage`、`leader-crash` | 新机制，9-2~9-5、9-7 共用 |
| E8 | `geopop.ts`（9-1）、`geocell.ts`（9-6） | 新机制，用现有钩子 |
| E9 | `autoscale.ts`：控制面不可用时不启动新实例，记 `launch-blocked` | 共享机制的小改动；标志放 `sim.state.ext`，默认无影响 |
| E10 | `advisor.ts`：候选节点按“组件 + 区域”去重，放置时留在参考节点的区域 | 核心改动，不小。现在按组件去重并就近找空格，会把建议放错区域；另外 `beside` 会照抄参考节点的全部上游连线，`gapTo` 只按组件计数，说不出“南区缺一套”。最低要求是前两项加区域过滤，并在 `GapPart` 和 `src/app/advice.ts` 文案里带上区域名 |

### 实现要点

- **延迟归因**：`onLink` 加跨区延迟时，若本次加的总量（含 3 倍握手或 `dbTrips` 倍）大于 `batch.hotMs`，就把 `hot` 设为连线起点、`hotMs` 设为该总量、`slowCause` 设为 `cross-region`。之后若有更严重的排队，`serve()` 会自动改回排队归因。
- **提交等待不要用 `serviceMs` 实现**（6-X 是这么做的）：`serviceMs` 会乘进排队抖动，40 ms 的等待会凭空放大尾延迟，也会拖慢读请求。在 `onServed` 里只给写批次加 `latencyMs`，并用与上一条相同的规则设 `hot` / `hotMs` / `slowCause: 'commit-wait'`。
- **批次标签**：`meta.at`（当前区域）、`meta.home`（用户归属）、`meta.conn`（需要握手，到达第一个非全局节点时清除）。注意不可变。入口节点发出的批次还没有 `meta.at`，此时用 `regionOf(入口)`。9-6 的 2% 异地用户由路由器在 `onServed` 拆分并写入 `meta.home`。
- **待处理队列**：`geo-pending` 不提供 stage，批次到达后由 `georep.ts` 在 `onServed` 把 `stage` 设到末尾，核心照常按“已受理”计延迟和收入；数量记入 `sim.state.ext`，恢复时结算 `late-cancel`。
- **主库宕机**：选主逻辑看 `node.down`，不看事件名，`leader-crash`、`region-outage` 走同一条路径；节点恢复由现有 `outage` 处理，旧主以从库身份重新加入。
- **分区拒绝**：代理在 `filterTargets` 里按策略选本地从库或待处理队列；选择拒绝时仍返回主库连线，由 `onLink` 统一上报 `partition-reject`。
- **冲突在恢复时结算**：分区结束的 tick 上报 `write-conflict` / `late-cancel` / `split-brain`。波次必须比分区结束晚至少 5 s，否则不会结算；机制在 `onWaveEnd` 里不能补报（此时胜负已定）。
- **从库的复制延迟**：参照 `replicaLagSec()`：基础 0.3 s + RTT/2 + 积压时间 + 突增。陈旧概率沿用 `exp(-freshAfterSec / lag)`。
- **复用同名 cause**：`stale-read`、`data-loss` 的文案和权重已由第 6 章注册，本章不要重复声明；文案若提到“启用读主库”，需改成对两章都成立的说法。
- **测试**：区域归属与跨区移动、四种提交方式在各故障组合下的结果、两个投票者时无法选主、任一 tick 在 `lease-majority` 下至多一个可写主库、没有 `regions` 的关卡结果不变。

### 需要补文案的新字符串

- cause：`cross-region`、`commit-wait`（慢因）；`commit-blocked`、`no-quorum`、`partition-reject`、`write-conflict`、`late-cancel`、`cart-deferred`、`split-brain`、`wrong-cell`。
- timeline：`region-down`、`region-up`、`partition-start`、`partition-heal`、`replication-degraded`、`leader-change`、`launch-blocked`。
- forecast：`wan-jitter`、`region-partition`、`region-outage`、`lag-spike`、`replica-outage`、`leader-crash`。

### 建议的实现顺序

E1~E3 → E6 + 9-1（验证区域模型和界面）→ 9-2 → 9-3 → 9-5 → 9-4 → 9-6 → 9-7。

## 5.1 已实现部分的接口

文件：`regions.ts`（距离、事件）、`geopop.ts`（9-1）、`geogroup.ts`（复制组状态：投票者、提交、选主、租约）、`georep.ts`（代理路由与界面文字）、`geopartition.ts`（9-4 的分区策略与结算）、`geocell.ts`（9-6），都登记在 `mechanics/ch9.ts`。顺序 `geopop → geocell → georep → geopartition → regions`：`linkInfo` 取第一个答案，`georep` 标注复制连线，断开的连线留给 `regions`。

**regions.ts（E6 全部完成，含单元测试）**
- 关卡参数 `newConnShare`、`wanPrice`。事件 `wan-jitter`（`params.factor`）、`region-partition` 和 `region-outage`（`params.region` 为区域 id）。`region-partition` 把该区域与其他所有区域隔开；`region-outage` 让该区域所有非入口、非面板节点宕机。
- 导出 `rttNow(sim, a, b)`（含抖动）、`isCut(sim, a, b)`、`addDelay(batch, node, ms, cause)`（§5“延迟归因”的规则）、`payTransfer`、`retag`（不可变地改 `meta`）。
- 走上断开连线的请求默认记 `partition-reject`；`geopartition.ts` 在代理上先把可接受的请求改走本地从库或待处理队列，恢复的那一刻结算。
- `geo-dns` 靠 `params: { global: true, nearest: 1 }` 和 `healthCheckSec: 3` 就近调度。`meta.at` 只在经过全局节点时才写，其余时候用 `regionOf(节点)`。
- 预报文案 `forecast.region-partition` / `forecast.region-outage` 没有写区域名（事件参数是 id，不会翻译），需要时在波次介绍里写。

- `region-outage` 的参数 `controlPlaneSec` 会调用 `autoscale.ts` 的 `blockLaunches`：期间不启动新实例，已在运行的不受影响。没有调用它的关卡结果不变。

**geogroup.ts / georep.ts**
- 每关只有一个复制组：`params.geo` 为 `'db'` 的节点按连线（不分方向）连通。`leaderOf` 默认取第一个，切换后跨波保留。`'proxy'` 是代理，`'group'` 是面板（`commitMode`，没有面板时取关卡参数 `commitMode`，再默认 `async`）。
- `commitWait(sim)` 返回等待毫秒数或拒绝原因。追数据用 `followers[id].missing`（缺少的已提交写入数）表示，为 0 才能确认写入。断网时从库同样计入缺失（`connected` 同时看宕机与 `isCut`）。
- 没有 `geo-group-ha` 的关卡：`elect()` 只处理主库宕机，`promoteSec` 后提升缺失最少的从库，并列时取离旧主最近的，再并列取容量最大的；`quorum` 要求存活者过半。
- 有 `geo-group-ha` 的关卡由 `superviseLeader()` 决定：`auto-timeout` / `manual`（关卡参数 `manualSec`）/ `lease-majority`。`auto-timeout` 换掉一个还活着的主库时，旧主记在 `rival`，恢复联系时它接受过的写入作废。
- `members()` 只含数据库，`voters()` 另含见证节点。见证节点计入投票和确认，不会被代理读取，也不会被提升。
- 事件 `leader-isolation` 隔离当时主库所在的区域。时间线 `second-leader`、`writes-discarded`、`writes-merged`、`orders-settled`。
- `stale-read`、`data-loss` 的改进建议文案（第 6 章 i18n）已改成对两章都成立的说法。
- `Game.nodeLabel` 在有区域的关卡会带上区域名，并能把区域 id 翻译成区域名，所以时间线的 `node` 可以直接传区域 id。

- `leader-crash` 表示主库所在区域的存储故障：同区的其他副本和见证节点一起宕机，所以把副本都堆在主库旁边没有用。
- `region-outage` 不带 `region` 时，打掉本波处理请求最多的区域。
- 用户绕过单元路由器直连单元，按 `nearest` 处理：异地用户记 `wrong-cell`。
- 预置节点可以标 `fixed: true`，玩家不能下线（9-2~9-5 的初始主库、9-3/9-5/9-7 的面板）。9-2 必须如此：否则拆掉本土主库、在海外新建一个，就跳过了整关（99% 三星）。

**已知界面问题**：同一方向有多条跨区连线时，连线文字会重叠（9-3 五个副本、9-6 每区两个单元、9-7 三区时都可见）。

## 6. 知识卡必须承认的简化

- **9-1**：新建连接占比固定 30%；忽略用户到最近接入点的“最后一公里”、丢包、带宽和 0-RTT。
- **9-2**：复制延迟用指数分布近似；会话令牌的传递被视为零成本。
- **9-3**：半同步 1 s 就退化，凑不够多数时立即拒绝而不是等待，MySQL 默认是 10 s；从库追数据的速度是固定值；故障顺序是编排好的；提升固定 3 s；准备期新建的从库立即有全量数据。
- **9-4**：冲突率、缺货取消率是固定值（起点都是 10%）；购物车合并视为无损，而 Dynamo 论文指出已删除的商品可能重新出现。
- **9-5**：不模拟日志复制细节；误切换用固定规则判定；没有模拟时钟漂移和进程暂停。
- **9-6**：单元合成一个节点；没有模拟用户迁移、跨单元查询和全局数据。
- **9-7**：故障和恢复是秒级，真实事故常是小时级；DNS 缓存被简化成 3 s 健康检查；控制面与区域同时故障是关卡设定，并非必然。

## 7. 来源（均已打开原文核对）

- [S1] [Azure 区域间往返延迟统计](https://learn.microsoft.com/en-us/azure/networking/azure-network-latency)：数据截至 2026-07-30 的 30 天 P50，会更新，写卡时复查。
- [S2] [RFC 8446 TLS 1.3](https://www.rfc-editor.org/rfc/rfc8446)：图 1，完整握手后客户端随即可发应用数据（1-RTT）。
- [S3] [RFC 9293 TCP](https://www.rfc-editor.org/rfc/rfc9293)：三次握手。
- [S4] [CloudFront 自定义源的请求行为](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/RequestAndResponseBehaviorCustomOrigin.html)：尽量与源站保持连接一段时间，省去重建 TCP 和 TLS 握手的时间。[AWS 博客：动态整站加速](https://aws.amazon.com/blogs/networking-and-content-delivery/dynamic-whole-site-delivery-with-amazon-cloudfront/)：边缘缩短与用户建立连接的时间。
- [S5] [Aurora Global Database](https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-global-database.html)：跨区复制延迟通常低于 1 秒。
- [S6] [Cosmos DB 一致性级别](https://learn.microsoft.com/en-us/azure/cosmos-db/consistency-levels)：会话一致性保证读己之写，会话令牌作为最低版本。
- [S7] [MySQL 8.4 半同步复制](https://dev.mysql.com/doc/refman/8.4/en/replication-semisync.html) 与 [源端选项](https://dev.mysql.com/doc/refman/8.4/en/replication-options-source.html)：默认等 1 个从库；超时默认 10000 ms，之后退回异步。
- [S8] [PostgreSQL 复制配置](https://www.postgresql.org/docs/current/runtime-config-replication.html)：`FIRST n` 与基于法定数的 `ANY n`。
- [S9] [Spanner 复制](https://docs.cloud.google.com/spanner/docs/replication)：多数派投票副本同意才提交；见证副本参与投票，不存完整数据、不能读、不能当主。
- [S10] [Raft 论文](https://raft.github.io/raft.pdf)：多数派提交、每个任期至多一个 leader；§8 指出用心跳实现租约依赖有界的时钟偏差。
- [S11] [Gilbert & Lynch，Brewer 猜想的证明](https://www.comp.nus.edu.sg/~gilbert/pubs/BrewersConjecture-SigAct.pdf)
- [S12] [Brewer，CAP Twelve Years Later](https://www.infoq.com/articles/cap-twelve-years-later-how-the-rules-have-changed/)：“三选二”有误导性；C 与 A 可以按操作选择；检测分区、进入分区模式、恢复三步。
- [S13] [Dynamo 论文](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf)：购物车总能写入、事后合并，已删除的商品可能重新出现。
- [S14] [GitHub 2018-10-21 事故分析](https://github.blog/2018-10-30-oct21-post-incident-analysis/)
- [S15] [etcd 调优](https://etcd.io/docs/v3.5/tuning/)：选举超时至少为往返时间的 10 倍。
- [S16] [Chubby 论文](https://static.googleusercontent.com/media/research.google.com/en//archive/chubby-osdi06.pdf)：master 租约未到期时不可能有其他 master；近期两次选举用时 6 s 和 4 s，也见过 30 s。
- [S17] [Kleppmann，How to do distributed locking](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html)：进程暂停与隔离令牌。
- [S18] [AWS：什么是基于单元的架构](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/what-is-a-cell-based-architecture.html)：单元、最薄的路由层、控制面。
- [S19] [AWS：为什么使用](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/why-to-use-a-cell-based-architecture.html) 与 [单元路由](https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/cell-routing.html)
- [S20] [Amazon Builders' Library：Static stability using Availability Zones](https://aws.amazon.com/builders-library/static-stability-using-availability-zones/)（现跳转到 builder.aws.com）：三个可用区时多备 50%，各跑在压测水平的 66%。原文讲的是可用区，游戏推广到区域，卡片要说明。
- [S21] [AWS 故障隔离边界白皮书：静态稳定性](https://docs.aws.amazon.com/whitepapers/latest/aws-fault-isolation-boundaries/static-stability.html)
- [S22] [AWS 容灾白皮书：RTO / RPO](https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/business-continuity-plan-bcp.html) 与 [容灾选项](https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/disaster-recovery-options-in-the-cloud.html)：故障切换只应使用数据面操作。
- [S23] [AWS 2025-10 us-east-1 事件总结](https://aws.amazon.com/message/101925/)

**待核实**：跨区流量的真实单价（AWS 定价页为动态加载，未能读到，所以 `wanPrice` 只是游戏值，卡片不给价格）；国内“单元化”的公开一手资料。

## 8. 风险

1. **核心文件冲突**：第 7、8、10 章也可能改 `sim.ts` / `types.ts`。E1~E3 应先合并。
2. **`georep.ts` 过大**：它支撑五关。复制组状态用一个纯函数模块表达，路由、提交、选主分开写，先做单元测试再接关卡。
3. **9-3 / 9-5 太抽象**：玩家必须看见主库标记、投票者数量和“已退化”状态。面板应直接显示“投票者 2，多数派需要 2，可容忍故障 0”。
4. **地图拥挤**：9-7 有三个区域，估计 15~18 个节点，网格约需 14 × 9。先在小屏幕确认可读性；放不下就预置更多、减少可建项。
5. **星级差距**：9-2 的 B / C、9-5 的 B / C、9-7 的 A / B 离三星门槛只有几个百分点，最可能需要重调。9-6 的 A 只剩 8%，是有意留下的险胜。
6. **教偏**：9-4 不能让人觉得“用 AP 就行”，9-7 不能让人觉得“自动扩容没用”（它适合日常波动，不适合作为容灾的前提）。提示和卡片都要写到。
