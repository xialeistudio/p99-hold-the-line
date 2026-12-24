# P99: Hold the Line

**English** · [简体中文](#简体中文)

A wave-based tower defense game about system architecture. Build an architecture under a budget, survive traffic surges, attacks and failures, and learn how real systems stay up.

- **Latency is the enemy.** Queues are simulated: P99 climbs long before requests are dropped.
- **The error budget is your health bar.** Failed requests and slow ones both burn it.
- **Every wave ends in a postmortem**, with a timeline, causes and action items.
- **Knowledge cards** explain the real concept behind each level, with sources.

54 levels in 10 chapters: clusters, stability, async processing, change management, observability, data at scale, stream processing, security and multi-tenancy, global multi-region, and AI inference. In English and Simplified Chinese.

The web version will be at https://p99.ddhigh.com (coming soon). Until then, run it locally.

## Run it locally

Needs a recent Node.js and [pnpm](https://pnpm.io).

```sh
pnpm install
pnpm dev        # start the game
pnpm test       # sim tests and balance regression
pnpm build      # production build in dist/
```

## Contributing

Issues and pull requests are welcome, including new levels. Start with:

- [docs/engine.md](docs/engine.md): engine and content conventions (Chinese)
- [PLAN.md](PLAN.md): design principles and level outline (Chinese)

Technical claims in knowledge cards need a primary source. Run `pnpm typecheck` and `pnpm test` before opening a pull request. Contributions are licensed under MIT.

## License

[MIT](LICENSE)

---

## 简体中文

一个分波次的系统架构塔防游戏：用有限预算搭架构，扛住流量洪峰、攻击和故障，同时学到真实的系统架构经验。

- **延迟是主要敌人**：排队是真实模拟的，远在丢请求之前，P99 就已经变坏。
- **错误预算就是血条**：失败的请求和太慢的请求都会消耗它。
- **每波都有事故复盘**：时间线、错误来源和改进项。
- **知识卡**：讲清每关背后的真实概念，并附出处。

共 10 章 54 关：单机到集群、稳定性、异步化、变更管理、可观测性、海量数据、数据处理、安全与多租户、全球化多活、AI 推理服务。支持简体中文和英文。

网页版即将上线：https://p99.ddhigh.com 。在那之前可以按上面的命令在本地运行。

欢迎提 issue 和 PR，也欢迎贡献新关卡。请先看 [docs/engine.md](docs/engine.md) 和 [PLAN.md](PLAN.md)；知识卡里的技术结论需要附一手来源。贡献内容按 [MIT](LICENSE) 授权。
