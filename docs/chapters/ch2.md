# 第 2 章 稳定性 · 开发说明

关卡（PLAN.md §5）：2-1 DEADLINE、2-2 RETRY STORM、2-3 CIRCUIT BREAKER、2-4 BULKHEAD、2-5 LOAD SHEDDING、2-6 FLASH SALE（Boss）。

本章主题：**依赖变慢或故障时，系统怎样不被拖垮**。这是 P99 最有特色的一章，延迟和级联故障必须一眼可见。

## 核心机制（建议设计，可调整但要说明理由）

1. **并发 / 线程池占用（Little's Law）** —— 本章的基础。
   调用方组件有 `workers`（并发上限，放 params 或 tier.params）。请求在等待下游返回期间一直占着 worker，所以有效吞吐 ≈ workers ÷ 每个请求占用的时间（自身服务时间 + 等待下游的时间）。下游变慢 → 调用方 worker 被占满 → 调用方自己也开始排队、超时 → 级联故障。
   实现提示：可以用“每节点最近完成请求的平均端到端停留时间”估算占用时间，通过 `capacity` 钩子降低有效容量；保持聚合、近似即可，但方向和量级要对。
2. **依赖变慢事件**：新事件（如 `dependency-slow`）让目标组件的 `serviceMs` 在一段时间内放大（`serviceMs` 钩子）。
3. **超时 / deadline（2-1）**：调用方配置对下游的超时（`config` number，ms）。超时后快速失败、释放 worker；deadline 传递：请求剩余时间随调用链递减，下游不再处理已注定超时的请求。直觉做法（不设超时 / 超时设得很长）应因 worker 耗尽而全站变慢。
4. **重试（2-2）**：调用方配置重试次数和重试预算开关；退避固定为指数退避 + 抖动（成熟客户端库的常见默认，不作为玩家选项）。用 `interceptBad` 接管失败请求，`sim.schedule` 在退避后重新发出（`meta.attempt` 递增）。重试放大流量要能在流量信号和链路粗细上看出来。直觉做法（重试 3 次、不开预算：以为有退避就够了）仍会造成重试风暴；限制重试次数 + 重试预算救回来。
5. **熔断器（2-3）**：配置开关；跟踪下游错误率，超过阈值进入 open 状态快速失败（新 cause，如 `circuit-open`），半开探测后恢复。可以配合“降级 fallback”：非核心依赖失败时返回降级结果（计为成功但收入更低，或计为轻量的 soft cause）。
6. **舱壁隔离（2-4）**：同一服务上不同流量类型（下单 vs 报表）共享 worker 池时，慢的报表把下单拖垮；配置按流量类型划分 worker 池后隔离。
7. **限流与降级（2-5）**：新组件“限流器”（或网关配置）：超过阈值的请求快速拒绝（新 cause `rate-limited`，失败但不占资源）；降级开关：关闭非核心 stage。直觉做法（全部放行）应导致全部超时；限流牺牲少量请求保住多数。
8. **秒杀（2-6 Boss）**：热点库存（单行 / 单 key 容量极低）、缓存击穿（热 key 过期瞬间大量请求打到数据库）、缓存雪崩（大量 key 同时过期）、缓存穿透（查询不存在的数据绕过缓存）。可以用事件 + 配置开关建模（互斥重建 / 请求合并、过期时间加随机、布隆过滤器或空值缓存），以及“流量漏斗”（前置排队 / 限流）。选 2~3 个讲清楚即可，不必全做。

## 新组件（建议）

依赖服务（如“推荐服务”“报表服务”“支付服务”，作为下游 stage 的提供者）、限流器 / API 网关。可以新建带 `workers` 参数的应用服务器变体，不要改基础 `server` 的数值。

## 注意

- 新 cause 举例：`deadline-exceeded`、`retry-exhausted`、`circuit-open`、`rate-limited`、`degraded`。每个都要有 `cause.*` 和 `action.*` 文案。
- 复盘里的主要问题要指向本关概念（例如 2-2 直觉方案的主要问题应体现重试放大，而不只是“超时”）。
- 知识卡来源建议：Google SRE 书第 21、22 章（Handling Overload、Addressing Cascading Failures）、AWS Builders' Library（Timeouts, retries, and backoff with jitter）、Martin Fowler 的 CircuitBreaker 文章、Michael Nygard《Release It!》中 Bulkhead / Circuit Breaker 的定义（引用书时只写能确认的内容）。
