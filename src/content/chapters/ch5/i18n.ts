// Chapter 5 text (observability). `en` must have exactly the keys of `zh` (type-checked).

export const zh = {
  'chapter.5.title': '第 5 章 · 可观测性',

  // ---- components
  'component.obs-app.name': '应用服务（可接入监控）',
  'component.obs-app.desc': '与普通应用服务器规格相同，但出厂没有监控：在检查面板打开“监控”后，才能看到它的利用率、排队和延迟。监控按秒计费。',
  'component.obs-db.name': '数据库（可接入监控）',
  'component.obs-db.desc': '与普通数据库规格相同，但出厂没有监控。打开“监控”才能看到它的实时指标。',
  'component.shard-pool.name': '分片集群 ×40',
  'component.shard-pool.desc': '索引按 40 个分片存放，每个查询必须访问全部分片，最慢的那个分片决定整体延迟。容量按“单个分片”计：每个分片都要承担全部查询。',
  'component.tracer.name': '链路追踪',
  'component.tracer.desc': '分布式追踪采集器（Dapper 式）：开启后，检查面板会显示每一跳的耗时（span），帮你定位慢在哪一段。无需连线。',
  'component.alertmgr.name': '告警管理器',
  'component.alertmgr.desc': '评估告警规则并呼叫值班工程师。值班人员的注意力有限：无效告警越多，对真正故障的响应越慢。无需连线。',
  'component.probe.name': '外部拨测',
  'component.probe.desc': '黑盒探针：站在用户一侧、从系统外部定期访问入口，看到的是用户真正得到的结果。检查越频繁越贵。无需连线。',
  'component.edge.name': 'TLS 边缘 / CDN',
  'component.edge.desc': '入口处的 TLS 终结与 CDN，由第三方托管，团队没有给它装监控。它出问题时，请求根本到不了内部系统。',

  // ---- config
  'config.telemetry.name': '监控',
  'config.telemetry.desc': '接入指标采集。打开后才能看到该节点的利用率、排队和延迟，并产生持续的维护费。波次中也可以临时打开。',
  'config.shardCount.name': '分片数',
  'config.shardCount.desc': '重新分片：分片越少，扇出越小，但每个分片存放的数据更多，单次处理更慢、容量更低。只能在备战阶段修改。',
  'config.shardCount.40': '40',
  'config.shardCount.40.desc': '40 个分片：并行度高，但每个请求都要等 40 个分片。',
  'config.shardCount.20': '20',
  'config.shardCount.20.desc': '20 个分片：扇出减半；每个分片处理时间翻倍，容量减半。',
  'config.shardCount.10': '10',
  'config.shardCount.10.desc': '10 个分片：扇出为 1/4；每个分片处理时间变为 4 倍，容量降为 1/4。',
  'config.hedgedRequests.name': '对冲请求',
  'config.hedgedRequests.desc': '请求等待超过 P95 时间后，向另一个副本再发一份，取先返回的。大约增加 5% 的负载，换取尾延迟大幅下降。',
  'config.alertRule.name': '告警规则',
  'config.alertRule.desc': '呼叫值班人员的条件。可以随时调整（比如静音噪声告警）。',
  'config.alertRule.none': '关闭',
  'config.alertRule.none.desc': '不产生任何告警。',
  'config.alertRule.cpu': 'CPU 阈值',
  'config.alertRule.cpu.desc': '任一实例利用率超过阈值就呼叫。基于“原因”的告警：只在负载高时响，看不到不增加 CPU 的故障。',
  'config.alertRule.burn': 'SLO 燃烧率',
  'config.alertRule.burn.desc': '内部 SLI 消耗错误预算的速度超过“可持续速度”的若干倍时才呼叫。基于“症状”的告警。',
  'config.alertRule.both': '两者都开',
  'config.alertRule.both.desc': 'CPU 阈值和 SLO 燃烧率同时生效。',
  'config.alertCpuPercent.name': 'CPU 阈值',
  'config.alertCpuPercent.desc': '利用率超过该值时 CPU 告警触发；回落到低于该值 10 个百分点后才会重新武装。',
  'config.alertBurnRate.name': '燃烧率阈值',
  'config.alertBurnRate.desc': '错误预算的消耗速度达到可持续速度的多少倍时触发。阈值太低，短暂抖动也会呼叫；太高，则发现得慢。',
  'config.probeIntervalSec.name': '拨测间隔',
  'config.probeIntervalSec.desc': '每隔多少秒检查一次。连续两次检查失败才呼叫。间隔越短发现越快，也越贵。',

  // ---- level 5-1
  'level.5-1.code': 'BLIND SPOT',
  'level.5-1.subtitle': '没有监控的系统：战争迷雾与黄金信号',
  'level.5-1.brief':
    '你接手了一套没有任何监控的线上系统：负载均衡、两台应用服务器和一个数据库。用户反馈“越来越慢”。你看不到任何节点的指标：每个节点要先接入监控（有持续成本）才有数据。',
  'level.5-1.hint':
    '没有指标就只能猜。给节点接入监控后，看饱和度指向谁：瓶颈在数据库，而不是最显眼的应用层。加应用服务器没用；升级数据库，或在它前面放缓存。监控要花钱，所以先装在最可疑的地方。',
  'level.5-1.wave1': '流量约 170–200 QPS。一切似乎正常。',
  'level.5-1.wave2': '流量增长到 245 QPS。用户开始感觉变慢。',
  'level.5-1.wave3': '流量继续增长，峰值 310 QPS。',

  // ---- level 5-2
  'level.5-2.code': 'TAIL AT SCALE',
  'level.5-2.subtitle': '扇出与尾延迟放大',
  'level.5-2.brief':
    '搜索服务把每个查询发给全部 40 个分片，所有分片都返回才算完成。每个分片只有约 0.3% 的请求会变慢（GC、压缩、后台任务）。所有节点的利用率都不高，P99 却超出了 SLO。',
  'level.5-2.hint':
    '单个分片很少变慢，但请求要等 40 个分片：至少一个变慢的概率是 1−0.997^40 ≈ 11%。加机器解决不了——没有节点饱和。开启链路追踪看每一跳的耗时；用对冲请求把尾部“绕过去”，或用结果缓存减少扇出的请求，或减少分片数。别忘了对冲会增加分片的负载。',
  'level.5-2.wave1': '流量不大，约 70–90 QPS。注意 P99，找出时间花在哪一跳。',
  'level.5-2.wave2': '流量翻倍，增长到 190 QPS。',
  'level.5-2.wave3': '晚高峰，流量冲到 230 QPS。',

  // ---- level 5-3
  'level.5-3.code': 'ALERT FATIGUE',
  'level.5-3.subtitle': '阈值告警与 SLO 燃烧率告警',
  'level.5-3.brief':
    '系统本身健康，但流量在 45% 到 75% 的利用率之间不断起伏。你靠告警发现问题：用告警管理器配置规则。值班工程师的注意力是有限的，而且今天不会只有一种故障。',
  'level.5-3.hint': '健康系统上的 CPU 阈值告警一直在响，值班人员很快就麻木了：真正的告警来时响应已经变慢。而且那次缺陷发布让一个实例快速返回错误，CPU 反而不高，CPU 告警根本看不到。按症状告警：用 SLO 燃烧率，只在错误预算消耗过快时呼叫。燃烧率阈值也要权衡：太高，发现得晚；太低，几秒内自愈的抖动也会呼叫，又回到告警疲劳。',
  'level.5-3.wave1': '流量在 270 到 450 QPS 之间起伏。',
  'level.5-3.wave2': '同样的起伏，持续时间更长。会有几次两秒左右、自行恢复的抖动。',
  'level.5-3.wave3': '晚高峰：流量继续起伏，抖动更多，故障不止一次。',

  // ---- level 5-4
  'level.5-4.code': 'BLACK BOX',
  'level.5-4.subtitle': '黑盒监控与错误预算',
  'level.5-4.brief':
    '所有内部仪表盘都是绿的，客服却说有用户打不开。顶部信号目前只显示内部视角。错误预算在流失，你需要找到用户看到的真相。',
  'level.5-4.hint':
    '白盒指标只能看到进入系统的请求；在入口被拒绝的请求（证书、DNS、CDN）从未出现在任何一个被监控的节点上，内部 SLI 的燃烧率告警也因此看不到。部署外部拨测：它站在用户的位置上看。内部告警负责更快发现缺陷发布，两者互补。',
  'level.5-4.wave1': '平稳流量约 200 QPS。',
  'level.5-4.wave2': '同样的流量。留意错误预算，而不只是仪表盘。',
  'level.5-4.wave3': '流量继续增长，发生不止一起事故。',

  // ---- causes, timeline, forecast
  'cause.slow-shard': '慢分片拖慢（慢于 SLO）',
  'action.slow-shard': '{node}：请求要等所有分片返回，只要有一个分片碰上 GC 或后台任务，整个请求就慢。这不是容量问题，加机器没有用。要么绕开慢分片（对冲请求），要么减少扇出（结果缓存、更少的分片）。',
  'cause.bad-deploy': '缺陷版本（快速失败）',
  'action.bad-deploy': '{node}：有缺陷的版本快速返回错误，CPU 反而不高，所以 CPU 告警发现不了。损失取决于从故障开始到值班人员收到告警的时间，应根据错误预算的消耗速度（燃烧率）告警。',
  'cause.edge-fault': '入口故障（证书 / DNS / CDN）',
  'action.edge-fault': '{node}：请求在入口就被拒绝，没有进入内部系统，内部监控一切正常。只有从外部模拟用户访问（黑盒拨测）才能发现。',
  'cause.blip': '短暂抖动',
  'action.blip': '{node}：持续几秒、会自行恢复的错误尖峰，不值得呼叫值班人员。燃烧率阈值过低时，这类抖动也会触发告警。',
  'timeline.tail-fanout': '{node}：扇出放大，{value}% 的请求至少等到一个慢分片',
  'timeline.fault-start': '{node}：故障开始（{cause}）',
  'timeline.fault-mitigated': '{node}：{cause}已修复，从呼叫到修复耗时 {value} 秒',
  'timeline.page-actionable': '{node}：值班人员收到有效呼叫（{cause}），预计 {value} 秒后开始修复',
  'timeline.alert-storm': '{node}：告警风暴，已累计 {value} 条无效告警',
  'forecast.bad-deploy': '第 {at} 秒起，一次发布会导致一个实例返回错误，持续 {dur} 秒',
  'forecast.edge-fault': '第 {at} 秒起，入口会拒绝一部分客户端，持续 {dur} 秒',
  'forecast.blip': '第 {at} 秒起，实例出现 {dur} 秒的错误抖动',

  // ---- presentation
  'node.shards': '{n} 个分片 · 每个 {cap} QPS',
  'inspect.span': 'Span：处理 {ms} ms + 排队 {q} ms',
  'inspect.fanoutTail': '扇出 ×{n}：每个分片 {p}% 慢；至少一个慢的概率 {pct}%',
  'inspect.oncall': '告警 {pages} 条（无效 {noise} 条）· 值班疲劳 {load}%',
  'cause.cpu': 'CPU 告警',
  'cause.burn': '燃烧率告警',
  'cause.probe': '拨测告警',
  'alert.cpu': 'CPU 告警：{node} 利用率 {value}%',
  'alert.burn': '燃烧率告警：错误预算消耗速度 {value}×',
  'alert.probe': '拨测告警：用户侧失败率 {value}%',
  'ui.alerts': '告警 / 值班',
  'ui.alerts.none': '暂无告警',
  'ui.unmonitored': '一个未接入监控的节点',
  'view.internal': '内部视角',
  'view.internal.desc': '顶部信号只统计进入系统内部、被内部指标看到的请求。入口被拒绝的请求在这里不可见。',
  'view.user': '用户视角（拨测）',
  'view.user.desc': '已部署外部拨测：顶部信号反映用户真正得到的结果。',

  // ---- cards
  'card.golden-signals.title': '黄金信号与白盒监控',
  'card.golden-signals.what': 'Google SRE 书把面向用户的系统最该监控的四个指标称为黄金信号：延迟（处理请求所需时间）、流量（系统承受的需求量）、错误（失败请求的比率）、饱和度（服务有多“满”）。基于系统内部暴露的指标做监控，叫白盒监控。',
  'card.golden-signals.why': '延迟和错误告诉你“用户在受苦”，饱和度告诉你“哪里先撑不住”。没有节点级的指标，只能凭印象猜瓶颈，常常会把钱花在最显眼而不是真正出问题的一层。',
  'card.golden-signals.fix': '给每一层都接入四个黄金信号，再按饱和度最高的节点定位瓶颈。监控本身有成本（采集、存储、维护），所以先覆盖请求路径上最关键的节点，再逐步补全。',
  'card.golden-signals.game': '5-1 BLIND SPOT：节点出厂没有监控，要接入后才显示指标，并按秒收费（真实成本结构更复杂）。战争迷雾只影响你“看到什么”：无论是否接入监控，模拟本身完全一样。',
  'card.golden-signals.interview': '“线上突然变慢，你先看哪些指标？怎么判断瓶颈在哪一层？”',

  'card.tail-at-scale.title': '尾延迟放大、对冲请求与链路追踪',
  'card.tail-at-scale.what': '一个请求要并行收集很多服务器的响应时，整体延迟取决于最慢的那一个。按概率推算：若每台服务器有 1% 的请求慢于 1 秒，并行收集 100 台的响应，约 1 − 0.99^100 ≈ 63% 的用户请求会慢于 1 秒。Dean 和 Barroso 的论文《The Tail at Scale》专门讨论了这种在大规模系统里被放大的尾延迟。',
  'card.tail-at-scale.why': '扇出越大，“至少有一个慢”的概率 1−(1−p)^N 越接近 1。这是概率问题，不是容量问题：每台服务器都很空闲，整体 P99 依然很差。排查这类问题需要链路追踪：Dapper 通过给少量通用 RPC 库埋点，用 span 记录每一跳的耗时。',
  'card.tail-at-scale.fix': '对冲请求（hedged requests）：先发一个请求，如果它超过某个高分位延迟（例如 P95）还没返回，再向另一个副本发第二个，取先返回的。只有最慢的一小部分请求会被重发，额外负载有限，尾延迟却能明显缩短，这是一种“容尾”（tail-tolerant）技术。其他手段：缓存减少真正扇出的请求，减少扇出。Dapper 论文报告，对高吞吐服务，低至 1/1024 的采样率仍有足够的追踪数据。',
  'card.tail-at-scale.game': '5-2 TAIL AT SCALE：游戏里把数字缩小了：40 个分片、每个分片 0.3% 变慢，约 11% 的请求受影响；对冲请求增加 5% 的分片负载，并假设两份请求的慢是独立的。游戏里的追踪不采样。',
  'card.tail-at-scale.interview': '“所有机器 CPU 都只有 30%，为什么搜索的 P99 还是很高？怎么降低？”',

  'card.slo-alerting.title': '告警疲劳与 SLO 燃烧率告警',
  'card.slo-alerting.what': 'SRE 书的原则：每一次告警呼叫（page）都应该是可行动的；呼叫太频繁，人们会犹豫、略过甚至忽略告警。症状（“什么坏了”）比原因（“为什么坏”）更适合触发呼叫。燃烧率（burn rate）是错误预算相对 SLO 的消耗速度。',
  'card.slo-alerting.why': '基于 CPU 之类原因的阈值告警在健康系统上也会频繁触发（低精确率），又看不到不改变 CPU 的故障（低召回率）。SRE Workbook 比较了多种告警方式，认为多窗口、多燃烧率的方式在精确率和召回率上最均衡。',
  'card.slo-alerting.fix': '用较高的 SLO 燃烧率触发告警呼叫，用较低的燃烧率开工单。Workbook 对 99.9% SLO 的推荐：1 小时窗口达到 14.4 倍燃烧率（消耗 2% 预算）呼叫；6 小时窗口 6 倍（5%）呼叫；3 天窗口 1 倍（10%）开工单；并配合窗口长度 1/12 的短窗口，让告警在问题结束后快速复位。',
  'card.slo-alerting.game': '5-3 ALERT FATIGUE：游戏用约 3 秒的窗口，并自创了“值班疲劳”模型：每条无效告警增加疲劳，疲劳越高真实故障的响应越慢。这是教学用的简化，不是 SRE 书里的数字。',
  'card.slo-alerting.interview': '“告警太多怎么办？你会为哪些指标设置告警呼叫？”',

  'card.black-box-monitoring.title': '黑盒监控（拨测）与盲区',
  'card.black-box-monitoring.what': 'SRE 书区分两类监控：黑盒监控测试用户能看到的外部行为；白盒监控基于系统内部暴露的指标。AWS CloudWatch Synthetics 的 canary 是按计划运行的脚本，走和客户相同的路径、执行相同的操作，即使没有客户流量也能持续验证体验。',
  'card.black-box-monitoring.why': '内部指标只覆盖进入系统的请求。入口层的问题（证书、DNS、CDN）会让用户进不来，而内部每个节点依然“健康”，由内部 SLI 计算的燃烧率也看不到。错误预算在消耗，仪表盘却是绿的，这正是盲区。',
  'card.black-box-monitoring.fix': '部署外部拨测，站在用户的位置上持续验证关键路径，并用它触发告警。黑盒擅长发现“用户正在受影响”，白盒擅长定位“为什么”，两者配合使用。',
  'card.black-box-monitoring.game': '5-4 BLACK BOX：入口故障会拒绝一部分客户端，内部信号看不到；拨测每隔设定的秒数检查一次，连续两次失败才呼叫（CloudWatch canary 最快每分钟一次，游戏时间被压缩了）。',
  'card.black-box-monitoring.interview': '“所有监控都是绿的，但用户投诉打不开，你怎么排查？为什么需要外部拨测？”',
};

export const en: Record<keyof typeof zh, string> = {
  'chapter.5.title': 'Chapter 5 · Observability',

  // ---- components
  'component.obs-app.name': 'App service (instrumentable)',
  'component.obs-app.desc': 'Same specs as a regular app server, but shipped without monitoring: turn Telemetry on in the inspector to see its utilization, queue and latency. Telemetry is billed per second.',
  'component.obs-db.name': 'Database (instrumentable)',
  'component.obs-db.desc': 'Same specs as a regular database, shipped without monitoring. Turn Telemetry on to see its live metrics.',
  'component.shard-pool.name': 'Shard cluster ×40',
  'component.shard-pool.desc': 'The index is split into 40 shards and every query must visit all of them; the slowest shard sets the latency. Capacity is per shard: every shard carries the full query rate.',
  'component.tracer.name': 'Tracing',
  'component.tracer.desc': 'A distributed tracing collector (Dapper-style). Once placed, the inspector shows per-hop timing (spans) so you can see where time goes. No wiring needed.',
  'component.alertmgr.name': 'Alert manager',
  'component.alertmgr.desc': 'Evaluates alert rules and pages the on-call engineer. On-call attention is limited: the more useless pages, the slower the response to a real incident. No wiring needed.',
  'component.probe.name': 'External probe',
  'component.probe.desc': 'A black-box prober: it checks the entry point from outside, on the user\'s side, and sees what users actually get. Checking more often costs more. No wiring needed.',
  'component.edge.name': 'TLS edge / CDN',
  'component.edge.desc': 'TLS termination and CDN at the entry, run by a third party; the team has no monitoring on it. When it fails, requests never reach the internal system.',

  // ---- config
  'config.telemetry.name': 'Telemetry',
  'config.telemetry.desc': 'Enable metrics collection. Only then can you see this node\'s utilization, queue and latency, and it adds a running cost. Can also be switched on during a wave.',
  'config.shardCount.name': 'Shard count',
  'config.shardCount.desc': 'Re-shard: fewer shards means less fan-out, but each shard holds more data, so each is slower and has less capacity. Prep phase only.',
  'config.shardCount.40': '40',
  'config.shardCount.40.desc': '40 shards: high parallelism, but every request waits on 40 shards.',
  'config.shardCount.20': '20',
  'config.shardCount.20.desc': '20 shards: half the fan-out; each shard takes twice as long and has half the capacity.',
  'config.shardCount.10': '10',
  'config.shardCount.10.desc': '10 shards: a quarter of the fan-out; each shard takes 4× as long and has a quarter of the capacity.',
  'config.hedgedRequests.name': 'Hedged requests',
  'config.hedgedRequests.desc': 'If a request is still waiting after the P95 time, send a copy to another replica and take whichever returns first. Adds about 5% load in exchange for a much shorter tail.',
  'config.alertRule.name': 'Alert rule',
  'config.alertRule.desc': 'When to page the on-call engineer. Can be changed at any time (for example to silence a noisy alert).',
  'config.alertRule.none': 'Off',
  'config.alertRule.none.desc': 'No alerts at all.',
  'config.alertRule.cpu': 'CPU threshold',
  'config.alertRule.cpu.desc': 'Page when any instance\'s utilization crosses the threshold. A cause-based alert: it fires on load, and cannot see failures that do not raise CPU.',
  'config.alertRule.burn': 'SLO burn rate',
  'config.alertRule.burn.desc': 'Page only when the internal SLI burns the error budget several times faster than sustainable. A symptom-based alert.',
  'config.alertRule.both': 'Both',
  'config.alertRule.both.desc': 'CPU threshold and SLO burn rate are both active.',
  'config.alertCpuPercent.name': 'CPU threshold',
  'config.alertCpuPercent.desc': 'The CPU alert fires above this utilization and re-arms once utilization drops 10 points below it.',
  'config.alertBurnRate.name': 'Burn-rate threshold',
  'config.alertBurnRate.desc': 'Fires when the error budget burns this many times faster than sustainable. Too low and brief blips page someone; too high and detection is slow.',
  'config.probeIntervalSec.name': 'Probe interval',
  'config.probeIntervalSec.desc': 'Seconds between checks. Two consecutive failed checks page on-call. A shorter interval detects sooner and costs more.',

  // ---- level 5-1
  'level.5-1.code': 'BLIND SPOT',
  'level.5-1.subtitle': 'No monitoring: fog of war and the golden signals',
  'level.5-1.brief':
    'You inherit a live system with no monitoring at all: a load balancer, two app servers and a database. Users say it is "getting slower". You cannot see any node\'s metrics: each node must be instrumented first (at a running cost) before it shows data.',
  'level.5-1.hint':
    'Without metrics you are guessing. Once nodes are instrumented, see which one saturation points to: the bottleneck is the database, not the most visible tier, the app servers. More app servers will not help; upgrade the database or put a cache in front of it. Monitoring costs money, so instrument the most suspicious place first.',
  'level.5-1.wave1': 'Traffic around 170–200 QPS. Everything seems fine.',
  'level.5-1.wave2': 'Traffic grows to 245 QPS. Users start to feel it.',
  'level.5-1.wave3': 'Traffic keeps growing, peaking at 310 QPS.',

  // ---- level 5-2
  'level.5-2.code': 'TAIL AT SCALE',
  'level.5-2.subtitle': 'Fan-out and tail latency amplification',
  'level.5-2.brief':
    'The search service sends every query to all 40 shards and finishes when all have answered. Each shard is slow for only about 0.3% of requests (GC, compaction, background jobs). Utilization is low everywhere, yet P99 is over the SLO.',
  'level.5-2.hint':
    'One shard is rarely slow, but a request waits on 40 of them: the chance that at least one is slow is 1−0.997^40 ≈ 11%. More machines will not help: nothing is saturated. Turn on tracing to see per-hop timing; route around the tail with hedged requests, or cut the number of requests that fan out with a result cache, or reduce the shard count. Remember hedging adds load to the shards.',
  'level.5-2.wave1': 'Light traffic, about 70–90 QPS. Watch P99 and find the hop where the time goes.',
  'level.5-2.wave2': 'Traffic doubles to 190 QPS.',
  'level.5-2.wave3': 'Evening peak: traffic reaches 230 QPS.',

  // ---- level 5-3
  'level.5-3.code': 'ALERT FATIGUE',
  'level.5-3.subtitle': 'Threshold alerts vs SLO burn-rate alerts',
  'level.5-3.brief':
    'The system itself is healthy, but traffic keeps swinging between 45% and 75% utilization. You find out about problems through alerts: configure rules in the alert manager. The on-call engineer\'s attention is limited, and today will not bring just one kind of problem.',
  'level.5-3.hint': 'A CPU threshold alert keeps firing on a healthy system and on-call soon stops reacting: the real page is answered late. And the bad deploy makes one instance fail fast, so its CPU stays low and the CPU alert never sees it. Page on symptoms: use the SLO burn rate, which fires only when the error budget is burning too fast. The burn-rate threshold is a trade-off too: too high and you find out late; too low and blips that heal within seconds page as well, which brings alert fatigue back.',
  'level.5-3.wave1': 'Traffic swings between 270 and 450 QPS.',
  'level.5-3.wave2': 'The same swings, for longer, with a few blips of about two seconds that heal by themselves.',
  'level.5-3.wave3': 'Evening peak: the swings continue with more blips, and more than one thing goes wrong.',

  // ---- level 5-4
  'level.5-4.code': 'BLACK BOX',
  'level.5-4.subtitle': 'Black-box monitoring and the error budget',
  'level.5-4.brief':
    'Every internal dashboard is green, yet support says some users cannot get in. The signals at the top show the internal view only. The error budget is draining and you need to find the truth users see.',
  'level.5-4.hint':
    'White-box metrics only see requests that enter the system. Requests rejected at the entry (certificate, DNS, CDN) never appear on any monitored node, so the burn rate of the internal SLI cannot see them either. Deploy an external probe: it stands where users stand. The internal alert still finds a bad deploy faster; the two complement each other.',
  'level.5-4.wave1': 'Steady traffic around 200 QPS.',
  'level.5-4.wave2': 'The same traffic. Watch the error budget, not just the dashboards.',
  'level.5-4.wave3': 'Traffic keeps growing, and more than one incident hits.',

  // ---- causes, timeline, forecast
  'cause.slow-shard': 'waited for the slowest shard, over the SLO',
  'action.slow-shard': '{node}: a request waits for every shard, so a single shard hitting a GC pause or a background job makes the whole request slow. This is not a capacity problem, and more machines will not help. Route around the slow shard (hedged requests) or fan out less (result cache, fewer shards).',
  'cause.bad-deploy': 'Bad deploy (fails fast)',
  'action.bad-deploy': '{node}: the defective version returns errors quickly and CPU stays low, so a CPU alert never sees it. The damage depends on how soon on-call is paged: alert on how fast the error budget burns (burn rate).',
  'cause.edge-fault': 'Edge failure (certificate / DNS / CDN)',
  'action.edge-fault': '{node}: requests were rejected at the entry and never reached the internal systems, so internal monitoring looks healthy. Only a check from outside, acting like a user (black-box probe), can see it.',
  'cause.blip': 'Brief blip',
  'action.blip': '{node}: a few seconds of errors. Not worth a page: raise the burn-rate threshold so useless pages do not eat on-call attention.',
  'timeline.tail-fanout': '{node}: fan-out amplification, {value}% of requests wait on at least one slow shard',
  'timeline.fault-start': '{node}: incident starts ({cause})',
  'timeline.fault-mitigated': '{node}: {cause} fixed, {value} s from page to fix',
  'timeline.page-actionable': '{node}: on-call received a valid page ({cause}), fix expected in {value} s',
  'timeline.alert-storm': '{node}: alert storm, {value} useless pages so far',
  'forecast.bad-deploy': 'From second {at}, a deploy makes one instance return errors for {dur} s',
  'forecast.edge-fault': 'From second {at}, the entry rejects some clients for {dur} s',
  'forecast.blip': 'From second {at}, an instance shows a {dur} s error blip',

  // ---- presentation
  'node.shards': '{n} shards · {cap} QPS each',
  'inspect.span': 'Span: service {ms} ms + queue {q} ms',
  'inspect.fanoutTail': 'Fan-out ×{n}: each shard slow {p}%; chance at least one is slow {pct}%',
  'inspect.oncall': 'Pages {pages} ({noise} useless) · on-call fatigue {load}%',
  'cause.cpu': 'CPU alert',
  'cause.burn': 'burn-rate alert',
  'cause.probe': 'probe alert',
  'alert.cpu': 'CPU alert: {node} at {value}%',
  'alert.burn': 'Burn-rate alert: error budget burning at {value}×',
  'alert.probe': 'Probe alert: {value}% of user checks failing',
  'ui.alerts': 'Alerts / on-call',
  'ui.alerts.none': 'No pages yet',
  'ui.unmonitored': 'a node without telemetry',
  'view.internal': 'Internal view',
  'view.internal.desc': 'The top signals count only requests that entered the system and were seen by internal metrics. Requests rejected at the entry are invisible here.',
  'view.user': 'User view (probe)',
  'view.user.desc': 'An external probe is deployed: the top signals reflect what users actually get.',

  // ---- cards
  'card.golden-signals.title': 'Golden signals and white-box monitoring',
  'card.golden-signals.what': 'The Google SRE book names four golden signals to monitor for a user-facing system: latency (the time it takes to service a request), traffic (how much demand is placed on the system), errors (the rate of requests that fail) and saturation (how "full" the service is). Monitoring based on metrics exposed by the system\'s internals is white-box monitoring.',
  'card.golden-signals.why': 'Latency and errors tell you users are suffering; saturation tells you where it gives out first. Without per-node metrics you guess at the bottleneck, and often spend money on the most visible tier instead of the one that is failing.',
  'card.golden-signals.fix': 'Instrument every tier with the four golden signals and locate the bottleneck from the most saturated node. Monitoring has a cost (collection, storage, upkeep), so cover the critical nodes on the request path first and fill in the rest later.',
  'card.golden-signals.game': '5-1 BLIND SPOT: nodes ship without monitoring and show metrics only after you enable it, billed per second (real cost structures are more complex). Fog of war changes only what you see: the simulation is identical with or without telemetry.',
  'card.golden-signals.interview': '"Latency suddenly degrades in production. Which metrics do you look at first, and how do you tell which tier is the bottleneck?"',

  'card.tail-at-scale.title': 'Tail amplification, hedged requests and tracing',
  'card.tail-at-scale.what': 'When a request must collect responses from many servers in parallel, the overall latency is set by the slowest one. By probability: if each server is slower than one second for 1% of requests and a request gathers responses from 100 servers, about 1 − 0.99^100 ≈ 63% of user requests are slower than one second. Dean and Barroso\'s paper "The Tail at Scale" is devoted to this tail amplification in large systems.',
  'card.tail-at-scale.why': 'The larger the fan-out N, the closer the probability 1−(1−p)^N that at least one is slow gets to 1. This is a probability problem, not a capacity problem: every server can be idle and the overall P99 is still bad. Finding it takes distributed tracing: Dapper records per-hop timing as spans by instrumenting a small set of common RPC libraries.',
  'card.tail-at-scale.fix': 'Hedged requests: send one request, and if it is still outstanding past a high percentile (e.g. P95), send a second to another replica and use whichever answers first. Only the slowest few requests are re-sent, so the extra load is limited while the tail shrinks substantially: a "tail-tolerant" technique. Other levers: caching so fewer requests fan out, and reducing the fan-out. The Dapper paper reports that for high-throughput services a sampling rate as low as 1/1024 still yields enough trace data.',
  'card.tail-at-scale.game': '5-2 TAIL AT SCALE: the numbers are scaled down: 40 shards, each slow 0.3% of the time, so about 11% of requests are affected. Hedging adds 5% load on the shards and assumes the two copies are slow independently. Tracing in the game is not sampled.',
  'card.tail-at-scale.interview': '"Every machine is at 30% CPU, so why is search P99 still high, and how do you bring it down?"',

  'card.slo-alerting.title': 'Alert fatigue and SLO burn-rate alerts',
  'card.slo-alerting.what': 'The SRE book\'s rule: every page should be actionable; when pages are too frequent, people second-guess, skim or even ignore them. Symptoms ("what\'s broken") make better pages than causes ("why"). Burn rate is how fast, relative to the SLO, a service consumes its error budget.',
  'card.slo-alerting.why': 'Threshold alerts on causes such as CPU also fire on a healthy system (low precision) and cannot see failures that do not move CPU (low recall). The SRE Workbook compares several alerting approaches and finds multiwindow, multi-burn-rate alerts the best balance of precision and recall.',
  'card.slo-alerting.fix': 'Page on SLO burn rate and file tickets on slower burn. The Workbook\'s recommendation for a 99.9% SLO: page at a 14.4× burn rate over 1 hour (2% of budget), page at 6× over 6 hours (5%), ticket at 1× over 3 days (10%), each paired with a short window one twelfth as long so the alert resets quickly once the problem ends.',
  'card.slo-alerting.game': '5-3 ALERT FATIGUE: the game uses a window of about 3 s and an invented "on-call fatigue" model: each useless page adds fatigue, and more fatigue slows the response to a real incident. That is a teaching simplification, not a figure from the SRE book.',
  'card.slo-alerting.interview': '"We get too many alerts. What do you do, and which signals deserve a page?"',

  'card.black-box-monitoring.title': 'Black-box monitoring (probing) and blind spots',
  'card.black-box-monitoring.what': 'The SRE book distinguishes black-box monitoring, which tests externally visible behavior as a user would see it, from white-box monitoring, based on metrics exposed by the system\'s internals. AWS CloudWatch Synthetics canaries are scripts that run on a schedule, follow the same routes and perform the same actions as a customer, and keep verifying the experience even without customer traffic.',
  'card.black-box-monitoring.why': 'Internal metrics only cover requests that enter the system. A problem at the entry (certificate, DNS, CDN) keeps users out while every internal node stays "healthy", and a burn rate computed from the internal SLI cannot see it either. The error budget drains while the dashboards stay green: that is the blind spot.',
  'card.black-box-monitoring.fix': 'Deploy an external probe that keeps verifying the critical paths from where users stand, and let it page. Black-box finds "users are affected"; white-box finds "why". Use both.',
  'card.black-box-monitoring.game': '5-4 BLACK BOX: an entry failure rejects some clients and internal signals cannot see it; the probe checks every configured number of seconds and pages after two consecutive failures (a CloudWatch canary can run as often as once per minute; game time is compressed).',
  'card.black-box-monitoring.interview': '"Every dashboard is green but users say they cannot get in. How do you investigate, and why do you need external probes?"',
};
