# P99: Hold the Line

**English** · [简体中文](README.zh-CN.md)

A wave-based tower defense game about system architecture. Build an architecture under a budget, survive traffic surges, attacks and failures, and learn how real systems stay up.

**Play it in your browser: https://p99.ddhigh.com** (free, no sign-up)

![Building an architecture, a launch surge pushes P99 past the SLO, the error budget runs out, and the postmortem suggests a fix](docs/images/gameplay.gif)

- **Latency is the enemy.** Queues are simulated: P99 climbs long before requests are dropped.
- **The error budget is your health bar.** Failed requests and slow ones both burn it.
- **Every wave ends in a postmortem**, with a timeline, causes and action items.
- **Knowledge cards** explain the real concept behind each level, with sources.

54 levels in 10 chapters: clusters, stability, async processing, change management, observability, data at scale, stream processing, security and multi-tenancy, global multi-region, and AI inference. In English and Simplified Chinese.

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

## Related projects

[Server Survival](https://github.com/pshenok/server-survival) is an open source 3D game in the same genre, built around real-time survival and capacity. P99 is a separate project with its own code, art and levels, and focuses on latency: requests that arrive too late count as failures.

## License

[MIT](LICENSE)
