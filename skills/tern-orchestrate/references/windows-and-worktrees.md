# Windows 实测契约与 Worktree 隔离

多作者并行改代码、启用 `isolation: "worktree"` 或排查 Tern 委派异常时核对本页。所有结论均来自本机 `tern-orchestration@0.1.0` 源码实测。

## 1. Worktree 并行隔离规则

`tern-orchestration` 内置纯 TypeScript + `Bun.spawn("git")` 的工作树管理（`src/worktree.ts`），无需已卸载的 `.sh` 版 `tern-worktrees` 插件。

1. **何时启用**：同仓 ≥2 名作者并行写代码，且存在共享锁文件、构建产物、配置或相邻模块交叉风险时，必须隔离工作树；纯只读调查与验证员保持 `isolation: "current"`。
2. **基线只取已提交 `HEAD`**：`delegate_task({ ..., isolation: "worktree" })` 会执行 `git worktree add -b tern-orch-<worker_id> <临时目录>`，**不包含协调者主工作区尚未提交的脏改动**。若下游任务依赖你刚改完的文件，先提交基线再派发。
3. **作者必须在分支内提交**：`releaseWorktree` 会拒绝移除 `dirty` 或未合入基线的目录。所有跑在 `isolation: "worktree"` 下的作者，brief 中必须写明：**自测通过后在自身 `tern-orch-<worker_id>` 分支执行 `git commit`（遵循 `~/.pi/agent/GITRULE.md`），并在 `report_done` 汇报分支名与 commit SHA**。
4. **Windows 跨盘符陷阱（`%TEMP%` 在 `C:\` vs 仓库在 `A:\`）**：
   - 内置 `createWorktree` 将目录建在 `os.tmpdir()`（本机为 `C:\Users\Zhannan\AppData\Local\Temp\tern-orch-...`）。
   - 当 `A:\` 上的项目依赖父级目录 `node_modules` 向上查找、同盘相对路径、硬链接缓存或大体积编译产物时，跨盘符 `C:\` 临时目录会找不到上层依赖或拖慢磁盘 I/O。
   - **同盘替代方案**：由协调者在同盘相邻目录手动建树并显式传 `cwd`：
     ```powershell
     git -C "A:\Workspace\Repo" worktree add -b "tern/parser" "A:\Workspace\Repo.wt-parser" HEAD
     ```
     随后调用 `delegate_task({ agent: "pi", name: "parser", cwd: "A:\\Workspace\\Repo.wt-parser", isolation: "current", task: "..." })`。合入并核验干净后，执行 `git -C "A:\Workspace\Repo" worktree remove "A:\Workspace\Repo.wt-parser"` 及删除临时分支。

## 2. `tern-orchestration` 源码级注意事项（Windows）

- **省略 `agent` 会撞上 `codex` 硬编码回退（`src/broker.ts:904`）**：
  `delegateInner` 默认执行 `let agent = input.agent ?? 'codex'`。在本机未安装 `codex` 且模型名未在 `agent_catalog` 唯一命中时，省略 `agent` 直接抛 `Unavailable Tern ACP agent "codex"`。调用 `delegate_task` 永远显式传 `agent`。
- **`delegate_task` 与 `handoff_session` 不收 `mode` 参数（`src/mcp-server.ts:38,44`）**：
  两者的 JSON Schema 均设 `additionalProperties: false` 且不含 `mode`；worker 权限模式自动继承协调者窗格在 Tern UI 顶栏/底栏设定的 `paneMode`（或环境变量 `TERN_ORCH_WORKER_MODE`，缺省 `'ask'`）。若写 worker 频繁因权限阻塞，可先用 `answer_worker` 放行，或提示用户把当前 Tern 窗格切至 `auto` / `full-access`。`send_to_worker` 的 `mode` 仅控制投递时机（`queue` / `steer` / `steer_after_tool` / `interrupt`）。
- **Steering 方言差异（`src/provider-profiles.ts` & `src/steering-bridge.ts`）**：
  - `agy` 走原生 `'session-prompt'`，运行中调 `send_to_worker({ mode: "steer" })` 可当轮生效（以返回 `delivery: "steered"` 为准）。
  - `pi`、`opencode` 等自定义 Agent 的 `steering` 为 `'none'`，由 `steeringBridgeMiddleware` 在工具调用空闲边界发 `session/cancel` 桥接；纠偏它们时优先传 `mode: "steer_after_tool"`，等当前工具落盘后再切入。
- **`Tern\settings.json` 自定义项漂移**：
  `%APPDATA%\Tern\settings.json` 的 `agents.custom` 在 UI 保存时可能改变 `id` 大小写（如 `"Pi"` vs `"pi"`，`resolveAgent` 大小写不敏感均可解析）或冲掉手写的 `opencode` 条目。遇到 `opencode` 从 `list_agents` 消失时，检查 `%APPDATA%\Tern\settings.json` 的 `agents.custom`，不要盲猜命令坏了。
- **Windows Widget 渲染策略（`src/widget-nodes.ts:54`）**：
  `process.platform === 'win32'` 时 `inlineWeb` 默认关闭。调 `render_widget` 画看板或统计表时，优先传原生 `kind: "table" | "stats" | "chart" | "doc"` 与 `spec`，避免依赖内联 `html` WebView。
