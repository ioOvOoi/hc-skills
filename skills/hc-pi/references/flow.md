# 批量任务与对照 Map

## jobs.json

```json
[
  {
    "name": "rev-auth",
    "profile": "reviewer",
    "cwd": "A:\\repo",
    "brief": "只读评审 auth 改动，输出问题清单。"
  },
  {
    "name": "impl-parser",
    "profile": "worker",
    "cwd": "A:\\worktree-parser",
    "brief": "按 spec.md 实现解析器，跑测试后写报告。",
    "model": "magpie/group/backend",
    "thinking": "high",
    "addExtensions": ["~/.pi/agent/extensions/extra-helper.ts"]
  },
  {
    "name": "probe-1",
    "profile": "minimal",
    "brief": "只回答：1+1 等于几。"
  }
]
```

- `name` 必填，作为 slug；pi 显示角色和任务缩写。
- `brief` 必填。
- `profile`（兼容 `preset`）可选，取 `hc-pi-profiles.json` 下的名字，或 `~/.pi/agent/agents/` 下的 `.md` 角色名。
- `fanout` 参数：`--max`（默认 `4`）、`--out`（输出目录）、`--keep`（完成后保留终端不自动 `hc kill`）。
- job 字段覆盖对照 map 同名字段：`agent`、`role`、`model`、`thinking`、`extensions`、`addExtensions`、`skills`、`addSkills`、`tools`、`excludeTools`、`mcp`、`contextFiles`、`approve`。
- `cwd` 缺省时继承当前目录。

## hc-pi-profiles.json 查找顺序

1. 环境变量 `HC_PI_PROFILES`
2. `<cwd>/.pi/hc-pi-profiles.json`
3. `~/.pi/agent/hc-pi-profiles.json`
4. skill 内置 `profiles.example.json`

## agents/*.md 查找顺序

1. 环境变量 `HC_PI_AGENTS_DIR/<name>.md`
2. `<cwd>/.pi/agents/<name>.md`
3. `~/.pi/agent/agents/<name>.md`

脚本自动剥离开头 YAML frontmatter，只把正文写入临时文件后通过 `--append-system-prompt` 注入。

## 依赖和输出

每个 job 可带 `dependsOn` 字符串数组，引用本批次的 name。允许前向引用。启动前拒绝空批次、重名、会话名冲突、未知依赖、循环和无效并发数。结果按输入顺序排列，task 是原任务名，terminal 是 hc 地址。报告按轮次分配唯一路径。默认每批创建独立临时目录，读取返回的 summary 路径。显式指定 --out 时请每批使用不同目录，避免覆盖汇总文件。投递被拒或任务阻塞时保留终端供检查。超过 1500 字符的任务说明写入输出目录，按敏感资料管理。

## result.json

```json
[
  { "name": "rev-auth", "profile": "reviewer", "ok": true, "stage": "done",
    "report": "C:\\reports\\t123-示例编号.md" },
  { "name": "impl-parser", "profile": "worker", "ok": false, "stage": "no-report",
    "report": "C:\\reports\\t124-示例编号.md", "detail": "屏幕最后 40 行" }
]
```

`stage`：

| 值 | 含义 | 下一步 |
|---|---|---|
| `invalid-jobs` | 预检失败 | 修复任务定义后重试 |
| `dependency` | 上游未交付 | 先检查 failed 数组中的任务 |
| `done` | 本轮报告非空 | 读文件，自己复核 |
| `no-report` | 回合结束但没写文件 | 读 `detail`，可 `hc send` 追问 |
| `blocked` | worker 等人（确认、登录） | 人接管 pane，或 `hc send`/`hc keys` 代答 |
| `error` | worker 报错 | 读 `detail`，必要时换 brief 重派 |
| `run-exit` | pi 启动或执行中非零退出 | 读 `detail` 前几行，常见原因是 `-e` 扩展加载失败 |
| `bad-path` | `--ext` / `--skill` 路径不存在 | 本进程在启动前拦下，按 `missing` 修正路径 |
| `timeout` | 超过 `--timeout` 秒 | `hc read` 看进度，决定续等或 kill |
| `ready-timeout` | pi 启动没就绪 | `hc read` 看是否卡在信任/登录提示 |

`ok` 只在 `stage: "done"` 时为 true，不代表质量合格。

`spawn` 在启动前校验所有 `-e` / `--skill` 路径；缺文件直接返回 `bad-path`，不会留下一个启动后立刻退出的终端。

## 并发与保活

`--max` 默认 4。每个 worker 一个真实终端；太多会挤爆 pane。名字带批次前缀（`w1-`、`w2-`）便于 `hc ls` 过滤。

worker 默认 `--outlive-parent`：父 pi 退出后仍在跑，结果照旧写到报告文件。需要跟随父会话一起结束的，在 job 或命令里加 `--die-with-parent`。

## 命名

- hc 不传别名，用返回地址控制。pi 标题示例为 `[Sub]Reviewer.auth`。
- `done` 和 `no-report` 默认检查终端状态再回收。`cleanup.removed` 才表示移除成功。`retained` 表示未回收。`quota` 表示最近错误明确指出额度耗尽。错误或阻塞保留现场，按 hc-orchestrate 的恢复指引处理。
- 标签：`role`、`parent`、`profile`。
