# P99: Hold the Line

[English](README.md) · **简体中文**

一个分波次的系统架构塔防游戏：用有限预算搭架构，扛住流量洪峰、攻击和故障，同时弄懂真实系统是怎么撑住的。

**在浏览器里直接玩：<https://p99.ddhigh.com>**（免费，无需注册）

![搭建架构，开业洪峰把 P99 推过 SLO，错误预算耗尽，复盘给出改法](docs/images/gameplay.gif)

- **延迟是主要敌人**：游戏会模拟排队，远在丢请求之前，P99 就已经变坏。
- **错误预算就是血条**：失败的请求和太慢的请求都会消耗它。
- **每波都有事故复盘**：时间线、错误来源和改进项。
- **知识卡**：讲清每关背后的真实概念，并附出处。

共 10 章 54 关：单机到集群、稳定性、异步化、变更管理、可观测性、海量数据、数据处理、安全与多租户、全球化多活、AI 推理服务。支持简体中文和英文。

## 本地运行

需要较新的 Node.js 和 [pnpm](https://pnpm.io)。

```sh
pnpm install
pnpm dev        # 启动游戏
pnpm test       # 模拟测试和平衡回归
pnpm build      # 生产构建，输出到 dist/
```

## 参与贡献

欢迎提 issue 和 PR，也欢迎贡献新关卡。建议先看：

- [docs/engine.md](docs/engine.md)：引擎和内容约定
- [PLAN.md](PLAN.md)：设计原则和关卡大纲

知识卡里的技术结论需要附一手来源。提 PR 前请先运行 `pnpm typecheck` 和 `pnpm test`。贡献内容按 MIT 授权。

## 同类项目

[Server Survival](https://github.com/pshenok/server-survival) 是同类型的开源 3D 游戏，侧重实时生存和容量。P99 是独立的项目，代码、美术和关卡都是自己做的，侧重延迟：请求太慢也算失败。

## 许可证

[MIT](LICENSE)
