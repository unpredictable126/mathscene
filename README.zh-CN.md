# MathScene

**AI 写场景，代码算数学。**

任何 AI 都能生成的**可验证交互式数学可视化**——零幻觉、免 API 密钥、运行时零外部依赖，双击单个 HTML 文件即可离线打开。

[在线演示](https://unpredictable126.github.io/mathscene/) · [演练场](https://unpredictable126.github.io/mathscene/playground.html) · [English](README.md)

![MathScene Demo](docs/assets/demo.gif)

---

## 为什么不直接让 ChatGPT 画？

| 对比项 | AI 现场手写 HTML / Canvas | **MathScene** |
|---|---|---|
| **数学准确性** | 大模型手算坐标与导数，容易画错或图文打架 | 确定性表达式解析器、符号求导与数值分析 |
| **可复现性** | 每次提问样式与结果都不同 | 严格 `mathscene: 1` JSON 格式，带路径级纠错提示 |
| **离线单文件** | 常依赖外部 CDN（Tailwind/KaTeX/Three.js） | 纯 SVG + 内联 JS/CSS，导出单文件离线可用 |
| **不挑 AI** | 绑定单一聊天窗口 | 任意 AI（ChatGPT、Claude、Codex、Gemini）都能生成 |
| **教学闭环** | 只有零散代码 | 内置分步引导、参数动画、“为什么？”推导与自检小题 |

---

## 快速开始

### 1. 在线演练场（零配置）
1. 打开 [MathScene 演练场](https://unpredictable126.github.io/mathscene/playground.html)。
2. 点击 **复制 AI 提示词**，发给 ChatGPT / Claude / Gemini 并附上你的数学主题。
3. 将返回的 JSON 粘贴回演练场，即可实时校验、预览、分享链接或**导出独立离线 HTML**。

### 2. Agent Skill（Claude Code、Codex、Gemini CLI、Antigravity）
将 `skills/mathscene/` 复制到对应 Agent 的 skills 目录（例如 `~/.claude/skills/mathscene/` 或 `~/.codex/skills/mathscene/`），然后直接提问：
> *"用 mathscene 做一个交互演示，解释为什么 x³ 在 0 处导数为 0 却没有极值。"*

### 3. 命令行（CLI）
```bash
node cli/validate.mjs examples/stationary-points.json
node cli/render.mjs examples/stationary-points.json -o out.html
```

---

## 8 个交互示例

| 主题 | 组件类型 | 预览 | 体验 |
|---|---|---|---|
| **驻点与极值** | `tangent` | <img src="docs/assets/thumbs/stationary-points.png" width="220" alt="驻点与极值"> | [在线体验](https://unpredictable126.github.io/mathscene/scene.html#ex=stationary-points&lang=zh) · [JSON](examples/stationary-points.json) |
| **连续与可导** | `secant` | <img src="docs/assets/thumbs/differentiability.png" width="220" alt="连续与可导"> | [在线体验](https://unpredictable126.github.io/mathscene/scene.html#ex=differentiability&lang=zh) · [JSON](examples/differentiability.json) |
| **黎曼和与定积分** | `riemann` | <img src="docs/assets/thumbs/riemann-sum.png" width="220" alt="黎曼和"> | [在线体验](https://unpredictable126.github.io/mathscene/scene.html#ex=riemann-sum&lang=zh) · [JSON](examples/riemann-sum.json) |
| **泰勒展开逐项逼近** | `taylor` | <img src="docs/assets/thumbs/taylor-sine.png" width="220" alt="泰勒展开"> | [在线体验](https://unpredictable126.github.io/mathscene/scene.html#ex=taylor-sine&lang=zh) · [JSON](examples/taylor-sine.json) |
| **单位圆与三角函数** | `unitCircle` | <img src="docs/assets/thumbs/unit-circle.png" width="220" alt="单位圆"> | [在线体验](https://unpredictable126.github.io/mathscene/scene.html#ex=unit-circle&lang=zh) · [JSON](examples/unit-circle.json) |
| **ε-δ 极限定义** | `epsilonDelta` | <img src="docs/assets/thumbs/epsilon-delta.png" width="220" alt="ε-δ 极限"> | [在线体验](https://unpredictable126.github.io/mathscene/scene.html#ex=epsilon-delta&lang=zh) · [JSON](examples/epsilon-delta.json) |
| **二维线性变换** | `linearMap` | <img src="docs/assets/thumbs/linear-map.png" width="220" alt="二维线性变换"> | [在线体验](https://unpredictable126.github.io/mathscene/scene.html#ex=linear-map&lang=zh) · [JSON](examples/linear-map.json) |
| **中心极限定理** | `clt` | <img src="docs/assets/thumbs/central-limit.png" width="220" alt="中心极限定理"> | [在线体验](https://unpredictable126.github.io/mathscene/scene.html#ex=central-limit&lang=zh) · [JSON](examples/central-limit.json) |

---

## 场景 JSON 示例

```json
{
  "mathscene": 1,
  "title": { "en": "Stationary Points & Extrema", "zh": "驻点与极值" },
  "params": {
    "a": { "min": -1, "max": 1, "step": 0.01, "value": -0.7, "label": "x", "animate": true }
  },
  "component": {
    "type": "tangent",
    "fn": ["x^2", "x^3"],
    "at": "a"
  }
}
```

## 参与贡献

欢迎提交新组件或新数学示例！请参阅 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 开源协议

[MIT](LICENSE) © MathScene contributors
