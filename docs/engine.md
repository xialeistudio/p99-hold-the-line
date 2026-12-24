# 引擎与章节开发指南

给开发新章节的人（包括 AI 代理）看。先读 `CLAUDE.md` 和 `PLAN.md`（尤其 §1.3 差异化、§2 设计原则、§4.9 数量级、§5 关卡大纲）。

## 1. 目录约定

一个章节 = 一个自包含的文件夹，加上少量“注册行”。

```
src/content/chapters/chN/
  index.ts          ChapterDef：levels / references / cards / components / traffic / i18n
  i18n.ts           本章全部文案：export const zh = {...}; export const en: Record<keyof typeof zh, string>
  cards.ts          本章知识卡（CardDef：id + sources）
  components.ts     本章新增组件（id 全局唯一）
  traffic.ts        本章新增流量类型（id 全局唯一）
  levels/lN-M.ts    关卡（LevelDef）
  levels/lN-M.refs.ts  参考架构（ReferencePlan[]）
src/sim/mechanics/<name>.ts   本章新增机制（Mechanic）
src/render/icons-chN.ts       本章组件图标（Record<componentId, IconDraw>）
tests/chN.test.ts             本章机制的单元测试
```

注册行（每处只加一行，便于合并）：
- `src/content/chapters/index.ts`：`CHAPTERS` 数组加 `chapterN`
- `src/sim/mechanics/index.ts`：`MECHANICS` 数组末尾加本章机制
- `src/render/icons.ts`：`ICONS` 里 `...CHN_ICONS`

第 7~10 章的机制写进 `src/sim/mechanics/chN.ts` 的数组，不需要改上面的注册文件。

## 2. 模拟模型（必须理解）

- 固定步长 0.1 秒（`TICK_SEC`），确定性：只用 `sim.random()`，禁止 `Math.random` / `Date.now`。
- **请求聚合**：`Batch` 代表 `count` 个相同请求（可以是小数）。永远不要逐个模拟请求。
- 请求类型有 `stages`（如 `['compute', 'data']`），依次被提供该 stage 的组件完成；全部完成即 `complete`。
- **延迟模型**：`latencyMs`（确定部分：网络 + 服务时间 + 积压等待）+ `jitterMs`（指数分布尾部的均值，来自利用率 ρ：`serviceMs × queueFactor × ρ/(1−ρ)`）。完成时按指数尾部拆分为：成功、慢于 SLO（slow）、超时（timeout）。
- **错误预算**：`(1 − SLO 目标) × 本关计划总请求数`。所有坏请求（失败 + 慢）消耗预算，可按原因加权（`causeWeights`，用于“重复扣款”这类违反硬性要求的事故）。预算耗尽即失败；剩余预算决定星级。
- **“慢”的归因**：默认记为 `slow`（排队），复盘会建议留余量。慢的原因不是排队时，机制在批次上设 `slowCause`，或实现 `slowCauseOf(sim, nodeId, batch)` 事后判断，并在 `Mechanic.slowCauses` 登记（例：扇出的 `slow-shard`、热点分片的 `hot-shard-slow`），复盘就会给出对应的原因和改进项。
- 资金：成功请求收入，组件维护费按秒扣（仅波次中），资金 < 0 即破产。流量单价由各关共用；某一关钱太多、不构成取舍时，用 `LevelDef.incomeScale` 调整该关收入。标准：可行方案在最后一波前的现金买不下“剩余全部升级 + 每种可用组件各一个满级”（`tests/balance.ts` 会检查），同时波次中不会见底。
- 每跳链路 `HOP_TICKS = 3` tick 的动画时间（不计入延迟），链路延迟 `LINK_MS = 0.5 ms`（同机房）。

## 3. 机制插件（`src/sim/mechanic.ts`）

新行为写成 `Mechanic`，放在 `src/sim/mechanics/`。钩子都是可选的，按注册顺序调用。常用：

| 钩子 | 用途 |
|---|---|
| `onWaveStart / onWaveEnd` | 重置每波状态 |
| `onEvent(sim, ev)` | 处理波次事件（`eventKinds` 声明）；返回 true 表示已处理 |
| `preTick / postTick` | 每 tick 开始 / 结束 |
| `beforeServe(sim, node)` | 每节点每 tick，服务前（如自动扩容） |
| `capacity / queueLimit / upkeep / serviceMs` | 覆盖节点属性（第一个返回数字的生效） |
| `onArrive(sim, node, batch)` | 请求到达节点：返回 undefined 不变 / 新 batch 替换 / null 表示已消费 |
| `onServed(sim, node, batch, stageId)` | 节点处理完、路由前：返回数组可拆分 / 打标 / 丢弃 |
| `filterTargets / weights` | 路由时过滤下游、分配权重 |
| `onLink(sim, link, from, to, batch)` | 批次即将走上某条连线（已完成分流）：可加延迟、拆分、打标；返回空数组表示已消费（如断网） |
| `interceptBad(sim, nodeId, count, cause, batch)` | 请求即将计为坏请求：返回接管的数量（例如要重试的部分） |
| `onConfigure` | 校验配置变更、执行副作用 |
| `observed` | 返回 false 隐藏节点实时指标（战争迷雾） |
| `virtualLinks(sim)` | 不走玩家连线的调用（如第三方回调），画面上画成虚线箭头 |
| `linkInfo(sim, link)` | 连线上的文字和“断开”状态（如跨区 RTT） |
| `nodeInfo / inspect` | 节点下方标签、检查面板额外行（返回 i18n Label） |

核心自带的可选能力（没用到时结果与以前逐位相同）：

- **区域**：`LevelDef.regions`（网格矩形）+ `rtt`。`sim.regionOf(node)` 返回节点所在区域，`params.global` 的组件不属于任何区域；`sim.rttMs(a, b)` 查往返延迟。节点不能跨区移动。核心不会自动加跨区延迟，由机制在 `onLink` 里处理。失守建议会按“组件 + 区域”区分节点。
- **恶意流量**：流量 `params.hostile: true`。照常占用连线、队列和容量，但不计入预算、总数、好坏请求和收入，`onComplete` 仍会调用。造成的损失由机制调用**不带 batch** 的 `sim.bad()` 上报。
- **配额**：`LevelDef.quota`，限制某组件的数量，预置节点计入。
- **不可下线的预置节点**：`prebuilt` 里写 `fixed: true`，用于设置面板、唯一一份数据的数据库等，拆掉就会绕过考点的节点。
- **延迟含义**：`LevelDef.latencyLabelKey`，P99 不是请求延迟时换标签（需要 `<key>`、`<key>.desc`、`<key>.slo`、`<key>.sloValue` 四条文案）。
- **实时容量**：组件 `params.liveCapacity: true` 时，检查面板显示 `sim.capacity(node)`。

Sim 提供的工具：`sim.random()`、`sim.schedule(nodeId, batch, delaySec)`（延迟送达：重试、延时任务、异步消费）、`sim.route()`、`sim.arrive()`、`sim.complete()`、`sim.bad(nodeId, count, cause, batch?)`、`sim.good(count)`、`sim.earn(amount)`、`sim.spend(amount)`（按用量付费，计入维护费）、`sim.timeline(kind, node, cause?, value?)`、`sim.capacity(node)`、`sim.busiestWorker()`。

状态存放：节点运行时状态放 `node.ext[机制id]`，关卡级状态放 `sim.state.ext[机制id]`，必须是可序列化的纯数据。批次标签放 `batch.meta`（**不可变**：要改就换一个新对象，因为拆分批次时对象是共享的）。

保留标签：`meta.background = true` 表示“用户已经得到响应之后的后台工作”（例如消息队列的消费），完成时不再计为用户请求；它的失败要由机制自己用专门的 cause 上报。

机制自己的组件参数放 `ComponentDef.params` / `ComponentTier.params`，流量参数放 `TrafficTypeDef.params`，关卡参数放 `LevelDef.params`。尽量用这些数据开关机制，不要在机制里硬编码组件 id。

## 4. 玩家配置

组件在 `config: ConfigField[]` 里声明可配置项（`select` / `number` / `toggle`），检查面板自动生成控件。`live: true` 表示波次中也能改（紧急操作，如回滚、调整金丝雀比例）。值在 `node.config[key]`。文案键：`config.<key>.name`、`config.<key>.desc`，select 选项 `config.<key>.<option>` 和 `config.<key>.<option>.desc`。同名 key 全局共享文案，所以新 key 要起得具体（如 `retryBackoff` 而不是 `mode`）。

## 5. 文案（i18n）

- 所有玩家可见文字都走 i18n，中英文都要有。章节文案写在本章 `i18n.ts`，`en` 的类型强制与 `zh` 键一致。
- 机制引入的字符串都要有文案：`cause.<c>` + `action.<c>`（复盘里的改进项，带 `{node}`）、`timeline.<k>`（带 `{node} {cause} {value}`）、`forecast.<eventKind>`（带 `{at} {dur}` 和事件 params）。
- 风格：专业、简洁的工程语言，用业界真实术语，数字带单位（“200 ms”“150 QPS”）。关卡代号用英文大写术语（PLAN.md §5 已给出），副标题一句话。参照第 1 章的文案。
- 文案键不能与核心或其他章节冲突（测试会检查）。章节专属的键用章节前缀，如 `level.2-1.*`、`card.retry-storm.*`。

## 6. 关卡设计要求（每关）

照 `.claude/skills/design-level/SKILL.md` 走，硬性要求：
1. **直觉做法先失败**，真实最佳实践把它救回来；一关只引入一个新概念。
2. **参考架构**（`*.refs.ts`）：`do-nothing`（必须失败）、至少一个 `intuitive: ...`（必须失败，且复盘的主要问题指向本关概念）、至少两个 `viable: ...`（必须通过，最好星级 / 成本不同）。全部在 5 个种子下稳定。
3. 用 `pnpm sim <levelId> --verbose` 调平衡；`pnpm test` 会把参考架构当回归测试跑。
4. 简报（`briefKey`）只描述局面，不剧透答案；提示（`hintKey`）只在失败后显示。
5. 可以用 `prebuilt` / `prelinks` 让玩家接手一套现成系统。只在关卡的考点是“改造已有系统”（改配置、补一块、历史包袱、看不见自己的系统）时预置；考点是“架构怎么搭”的关卡（如章末 Boss 1-5、章节开篇 3-1）只预置不可建造的组件（如数据库），其余让玩家自己搭，初始资金按省下的组件成本补上。简报会自动列出“开局架构”。
6. 需要业务约束时用 `requirements`（✅ hard / ⏱ latency / 🟡 soft），对应的违规用加权 cause 体现。
7. 每关至少一张知识卡。

## 7. 知识卡（准确性第一）

照 `.claude/skills/knowledge-card/SKILL.md`。字段：title / what / why / fix / game / interview，中英文各一份，`sources` 至少一个**一手资料**（官方文档、原始论文、官方事故复盘、Google SRE 书等）。每个关于真实系统、产品、事故的说法都要能在来源里找到；找不到就不写，**绝不编造**数字、日期、引语。`game` 字段要和关卡实际表现一致（包括游戏里的简化，如“游戏里预热 5 秒，真实通常是分钟级”）。

## 8. 质量门槛（交付前必须全部通过）

```sh
npx -y pnpm@12.30.1 install      # worktree 里第一次运行需要
npx -y pnpm@12.30.1 typecheck
npx -y pnpm@12.30.1 test         # 包括第 1 章平衡回归：不得改变第 1 章任何结果
npx -y pnpm@12.30.1 sim <你的关卡>
```

- `tests/balance-chN.test.ts` 检查每个参考架构在 5 个种子下的胜负，以及每关至少有一个参考架构稳定拿到三星（共用逻辑在 `tests/balance.ts`；每章一个文件以便并行）。
- `pnpm playtest [关卡...] [--sec N] [--jobs N]` 从可行参考架构出发随机搜索，报告每关能达到的最高星级。调整数值后运行。
- `tests/content.test.ts` 检查文案完整性、键冲突、每关有参考架构和知识卡、事件类型有机制处理。
- `tests/architecture.test.ts` 检查 `src/sim` 的纯净性和确定性。
- 不要修改第 1 章的内容或基础组件的数值；需要不同数值时新建组件。

## 9. 修改核心代码的规则

优先用钩子和 params 实现。确实需要改 `src/sim/sim.ts`、`src/sim/types.ts`、`src/ui/*`、`src/render/renderer.ts` 时：改动要小、通用（不为某一关写特例）、向后兼容，并在交付报告里逐条列出改了什么、为什么。其他章节在并行开发，核心文件的大改会造成合并冲突。

## 星级门槛

`LevelDef.stars: [两星, 三星]` 是剩余错误预算的比例，省略时为 `[0.5, 0.75]`。关卡里有无法避免的损失（例如故障注入期间的降级响应）时，按最佳参考架构的剩余预算设置，三星门槛至少留 2 个百分点的余量。

## 失守建议

除了单步改动，建议还会：成组补上缺少的部分（参考方案里有、玩家完全没有、且彼此相连的组件，最多两种，如流任务 + 结果存储）；拿掉所有可行方案都不用的中间组件。只有失败参考方案才做的升级不会被推荐，所以“直觉：升级 X”要写成失败参考方案。

`src/sim/advisor.ts` 的 `advise()` 从失守那一波开始前的状态出发，逐个尝试改动并重放整波，取能守住的最少改动。可尝试的改动限定在本关可行参考架构用过的组件、连线和配置范围内，所以**参考架构同时也是建议的来源**：新关卡的可行方案要写成希望玩家学会的做法。没有接入监控的节点不会出现在推演改法里。推演在 Web Worker 中运行（`src/app/advisor.worker.ts`），文案在 `src/app/advice.ts`。

通关但不满三星时，`gapToThreeStars()` 用同一份参考架构回答“差在哪”：取消耗预算最多的那一波，把玩家在该波开始前的架构与能拿三星、且最接近的参考架构作比较，通关页列出缺少的部分。所以每关至少要有一个三星参考架构；可行方案之间要有取舍并体现在星级上，`tests/balance.ts` 会检查每关可行方案的星级不全相同。参考方案里不要带与得分无关的配置差异，否则会被当成建议显示给玩家。

## 消费者崩溃（queue 机制）

`consumer-crash` 期间，积压留在队列里（或由其余消费者分担），用户请求不受影响；只有保留容量写满时新请求才会被拒绝（`backlog-full`）。`params.ackWindowSec` 是崩溃前“已处理未确认”的窗口，会被重新投递；设为 0 表示重复投递无害。`processing-lag` 的工作最终完成了，每条按 0.25 个失败请求计入预算。

## 快捷键

按钮用 `data-key` 声明自己的按键（`App.tsx` 的 `Btn`），`src/app/keys.ts` 统一处理：按键等于点击对应按钮，有对话框时只响应最上层的对话框。新增按钮不需要改 `keys.ts`。
