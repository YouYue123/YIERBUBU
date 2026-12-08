# YIERBUBU × Claude 工作状态联动计划（草案）

> 目标：Claude（Claude 桌面版的 Code 标签页 / 终端里的 Claude Code）在干活时，桌宠显示「忙碌」动画；任务结束时播放一次「通知」动画；Claude 等待用户批准时显示「需要你」提示。全部用纯 Canvas 2D 矢量绘制，不引入 WebP 或常驻离屏 canvas（遵守 `memory-optimization-plan.md` 的约定）。

## 一、数据从哪来：Claude Code Hooks

- Claude 桌面版的 Code 会话（`~/Library/Application Support/Claude/claude-code-sessions`）和终端版 Claude Code 都会读取 `~/.claude/settings.json` 里的 hooks。
- **限制**：Claude 桌面版普通聊天（Chat 标签页）没有 hook，也没有公开的状态 API，所以**只能感知 Code 会话**。不打算通过抓取窗口或私有 IPC 的方式去读聊天状态，这种做法容易失效。
- 用户现有的 hooks（iTerm2 `it2 handle-agent-hook`）保持不动，只是**在后面追加**我们自己的 hook。

| Hook 事件 | 桌宠状态 |
| --- | --- |
| `UserPromptSubmit` | 该会话 → `busy` |
| `PreToolUse` / `PostToolUse` | `busy` 心跳（刷新超时） |
| `PermissionRequest`、`Notification` | 该会话 → `attention`（等你批准/回复） |
| `Stop`、`SubagentStop`（仅主会话 Stop 算完成） | `busy` → `done`，触发一次通知动画 |
| `StopFailure` | `done`，但通知动画带「出错」变体 |
| `SessionEnd` | 移除该会话 |

- 首选 `"type": "http"` 类型的 hook，直接 POST 到本机，不依赖 shell（macOS/Windows 都能用）；如果当前 Claude Code 版本不支持，就回退成 `curl -s --max-time 1 -X POST --data-binary @- http://127.0.0.1:<port>/claude`（Windows 10+ 自带 `curl.exe`）。
- hook 必须**不阻塞、永不失败**：超时 1s，桌宠没开时静默忽略。

## 二、后端（Rust，`src-tauri/src/claude_bridge.rs` 新文件）

1. **本地监听**：后台线程里跑 `std::net::TcpListener`，只绑定 `127.0.0.1:47621`（端口被占用时依次尝试后续几个，实际端口写入 app 数据目录下的 `claude-bridge.json`）。只解析最小 HTTP 请求：`POST /claude`，body ≤ 64 KB，只读取 `hook_event_name`、`session_id`、`cwd`，其余字段（含 prompt/工具参数）一律丢弃、不落盘。需要时再引入 `tiny_http` 这个依赖。
2. **安全**：只绑定回环地址；请求需带 `X-Yierbubu-Token`（安装 hook 时随机生成并写入 settings.json），防止其他本地网页通过 fetch 伪造事件；拒绝带 `Origin` 头的浏览器请求。
3. **会话状态机**：`HashMap<session_id, {state, last_event_at}>`。汇总规则：只要有会话处于 attention，整体就是 `attention`；否则有任何会话 busy 就是 `busy`；都没有则是 `idle`。busy 会话 10 分钟没有任何事件视为过期（防止 Claude 崩溃后一直卡在忙碌）。
4. **推送前端**：状态变化时 `emit("claude-status", { state, busyCount, cwdName })`，完成时额外发 `emit("claude-done", { ok, cwdName })`。
5. **托盘/右键菜单**：新增「连接 Claude」开关项 + 当前状态文字（例如「Claude：2 个任务进行中」）。
6. **Hook 安装/卸载**：设置页加一个按钮，把上面的 hooks 合并写入 `~/.claude/settings.json`。写入前先备份到 `settings.json.yierbubu-bak`，用唯一标记识别我们自己的条目，卸载时只删除这些条目。**修改全局配置前会先征得你的确认。**

## 三、前端动画（`src/claudeStatus.ts` 新文件 + `src/main.ts` 接入）

先复用已有元素，不够的部分新画：

- **忙碌 `busy`**
  - 复用：现有的打字爪子动作，自动循环轻敲键盘（相当于「在帮 Claude 干活」），持续很久时复用现有的冒汗效果（`sweatMotion`）。
  - 新画：头顶右上方一个小思考气泡，里面三颗点依次弹跳；有多个会话时气泡角落显示数字角标。
  - 忙碌期间**暂停随机待机动作**；手动从菜单触发的待机照常播放，气泡叠加在上面显示。
- **完成 `done`（通知）**
  - 新画：气泡「啵」地弹出（缩放回弹），换成对勾 + 「好啦！」手写字（沿用摸鱼字的白边与双帧抖动风格），旁边配一个摇晃的小铃铛；角色同时抬头/眨眼（可复用吹口哨的音符作为点缀）。
  - 持续约 6 秒后淡出；或者一直保留到你点一下桌宠/敲一下键盘（这一点见第五节的待确认问题）。
  - 出错变体：气泡里显示「呜…」和一个小叉。
- **需要你 `attention`**：气泡里显示「？」并轻轻左右摆动，一直显示到状态改变。
- 只在有动画时才跑 `requestAnimationFrame`，回到 idle 后完全停帧，与现有调度逻辑（`scheduleMotion`）合并；`prefers-reduced-motion` 下改为静态气泡。
- 浏览器预览模式（非 Tauri）：在设置页加调试下拉框，模拟 busy / done / attention 三种状态，方便验收。

## 四、步骤与验收

1. 实现 `claude_bridge.rs` 的监听器 + 状态机，用 `curl` 手动发事件验证状态推送。
2. 实现 `claudeStatus.ts` 的矢量气泡/铃铛/对勾，在浏览器预览中用调试开关逐帧检查（两个角色 × 暗底/亮底）。
3. 在 `main.ts` 中接入：忙碌时暂停自动待机、自动敲键盘，并处理与已有动画叠加的情况。
4. 实现 hook 安装器，并在设置页、托盘菜单中加入开关。
5. 端到端验证：在 Claude 桌面版 Code 标签页和终端里各跑一个真实任务，观察 busy → done，以及权限请求时的 attention。
6. `npx tsc --noEmit`、`cargo check`；macOS 实机测试，Windows 侧确认 `curl.exe` 回退方案可用。

## 五、待确认

1. 忙碌时角色**自动敲键盘**，还是只显示气泡、角色保持原样？
2. 完成通知**自动消失（约 6 秒）**，还是**一直保留到你点一下**？
3. 是否同时发一条系统通知（macOS 通知中心）？默认不发。
4. 点击完成气泡时是否切换到 Claude 桌面版窗口？
