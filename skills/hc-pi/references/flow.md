# 批量任务与结果

## jobs.json

```json
[
  {
    "name": "review-auth",
    "brief": "只读评审 A:\\repo 的 auth 改动。输出问题清单，写报告。",
    "cwd": "A:\\repo",
    "model": "provider/model-id",
    "thinking": "high"
  },
  {
    "name": "impl-parser",
    "brief": "按 A:\\spec.md 实现解析器。先跑测试再报告。",
    "cwd": "A:\\worktree-parser"
  }
]
```

- `name` 必填且唯一。
- `brief` 必填。长 brief 可先写文件再读入（脚本当前只接受内联；需要文件时逐个 `ask --file`）。
- `cwd`、`model`、`thinking` 可选。

## result.json

```json
[
  {
    "name": "review-auth",
    "ok": true,
    "stage": "done",
    "report": "C:\\reports\\review-auth.md"
  },
  {
    "name": "impl-parser",
    "ok": false,
    "stage": "no-report",
    "report": "C:\\reports\\impl-parser.md",
    "detail": "屏幕最后 40 行"
  }
]
```

`stage`：

| 值 | 含义 | 下一步 |
|---|---|---|
| `done` | 报告文件存在 | 读文件，自己复核 |
| `no-report` | 回合结束但没写文件 | 读 `detail`，可 `hc send` 追问 |
| `blocked` | worker 等人（确认、登录） | 人接管 pane，或 `hc keys`/`hc send` 代答 |
| `error` | worker 报错 | 读 `detail`，必要时换 brief 重派 |
| `timeout` | 超过 `--timeout` 秒 | `hc read` 看进度，决定续等或 kill |
| `ready-timeout` | pi 启动没就绪 | `hc read` 看是否卡在信任/登录提示 |

`ok` 只在 `stage: "done"` 时为 true。不要把它当质量结论。

## 并发

`--max` 默认 4。每个 worker 一个真实终端；太多会挤爆 pane。名字带批次前缀（`w1-`、`w2-`）便于 `hc ls` 过滤。
