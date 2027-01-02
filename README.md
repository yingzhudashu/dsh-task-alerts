# 桌面任务提醒

在 DeepSeek Harness 窗口不在前台时，用系统通知和应用内合成的提示音提醒你：任务已经结束、任务失败，或者有操作在等你批准、等你回答、等你审阅计划；同时在 Windows 任务栏按钮上显示需要处理的会话数量角标。

仓库地址：<https://github.com/yingzhudashu/dsh-task-alerts>

## 安装

- 需要 DeepSeek Harness Desktop `0.4.0-rc.2` 或兼容版本（`engines.dsh` 为 `^0.4.0-rc.2`）。
- 克隆或下载本仓库后，在 DSH 的 **插件 → 添加插件** 中选择本仓库根目录，作为本地插件安装并启用。
- 安装成功后，在 **设置 → 通用设置 → 通知** 中应出现 **桌面任务提醒**。

## 使用

1. 保持本插件启用，并把 DSH 窗口切到后台，或关闭窗口让它继续在系统托盘中运行。
2. 任务结束、失败，或出现等待审批、等待回答、计划待审阅时，右下角会弹出系统通知并播放提示音。
3. 有等待你处理的事项时，任务栏上的 DSH 图标会显示橙色数字角标；全部处理完后角标自动消失。
4. 点击提醒会回到 DSH 并打开对应会话。
5. 要立即验证，打开 **设置 → 通用设置 → 通知 → 桌面任务提醒**，点击**发送测试提醒**。
   成功提示说明系统通知已创建；如果提示音被浏览器阻止，设置行会单独说明，并提示先在窗口内点击一次。

DSH 桌面版会自动允许通知权限。在普通浏览器中使用时，请先通过测试按钮或浏览器提示允许通知，并保持页面打开。

## 行为

- 只有 DSH 页面不可见或窗口失去焦点时才会自动提醒；窗口在前台时不弹通知、不响铃。
- 任务完成提醒会等待约 0.35 秒确认最终状态，再发送；这段时间内如果任务重新启动，就不会发送。
- 同一个待处理请求只提醒一次；新请求替换旧请求时会再次提醒。
- 正常结束使用上行四音琶音（音量逐音增强），失败使用下行三音，待处理请求和测试使用上行三音脉冲；每个音带高八度泛音和短促上滑音，音量有明显起伏。
- 任务栏角标数字是“需要处理的会话数”：有等待批准、等待回答、等待审阅，或任务结束/失败后尚未查看的会话，同一会话只计一次；超过 99 显示 `99+`。只统计侧边栏可见的会话，已归档、子代理、旁支、空白会话不会计入，也不会让角标卡住。
- 任务栏角标通过 Windows 原生任务栏接口绘制，不需要额外安装软件；DSH 使用系统自带的 Windows PowerShell 运行角标辅助进程。
- 如果浏览器阻止了提示音，系统通知会改用默认提示音。
- 测试按钮会分别反馈“通知已发送”和“提示音是否被阻止”；若声音被阻止，先在窗口内点击一次启用声音后重试。
- 通知和声音都由本机合成，不需要联网，也不调用模型。

## 限制

- DSH 必须保持运行。桌面版可以留在托盘；彻底退出应用后无法提醒。
- 系统通知是否出现、是否播放系统声音，仍受 Windows 通知设置、勿扰/专注助手、系统音量和 DeepSeek Harness 的通知权限影响。
- 任务栏数字角标仅支持 Windows 桌面版；如果任务栏按钮被合并、隐藏，或窗口完全退出，角标可能看不到。
- 应用内原有的未读圆点和待处理标记仍然保留；本插件不修改会话历史或阅读状态。
- 目前提供中文和英文提醒文案，其他界面语言会显示英文。
- 停用或卸载本插件会立即停止监测、关闭已显示的插件通知并释放音频资源。
- 角标辅助进程的日志在 `%TEMP%\dsh-task-alerts-badge.log`，排查角标问题时可以查看。

## 开发与测试

- 客户端代码：[client.js](client.js)；包清单与显示资源在仓库根目录。
- 宿主端任务栏角标桥接：[index.js](index.js) 和 [taskbar-badge.ps1](taskbar-badge.ps1)。
- 运行测试：`node tests/client.test.cjs`（使用 Node.js 内置模块，无需安装依赖）。
- 修改客户端代码后，在 DSH 中重新加载该插件即可生效。

## English

When the DeepSeek Harness window is not in the foreground, this plugin shows a system notification and plays a locally synthesized chime when a task finishes or fails, or when an approval, an answer, or a plan review is waiting for you. It also shows a numeric badge on the Windows taskbar button for the number of sessions needing attention. Click a notification to return to DSH and open its session.

Repository: <https://github.com/yingzhudashu/dsh-task-alerts>

Install by cloning this repository and adding its root directory as a local plugin from **Plugins → Add plugin** in DeepSeek Harness Desktop `0.4.0-rc.2` or a compatible version. Run `node tests/client.test.cjs` for the test suite.

Use **Settings → General → Notifications → Desktop task alerts → Send test alert** to verify notifications and sound. Automatic alerts only fire while the page is hidden or the window is unfocused, and DSH must remain running (it can stay in the system tray). The taskbar badge counts unique visible sessions with a pending approval/question/plan review or an unread completion, shows `99+` above 99, and clears when everything is handled; archived, subagent, side, blank, and unknown rows are ignored so hidden sessions cannot keep the badge stuck. It is Windows-only and uses the built-in Windows PowerShell helper; its log is at `%TEMP%\dsh-task-alerts-badge.log`. The plugin reads local session state only; system notification and sound settings still apply.

The test row reports separately when the notification was sent but the browser blocked the chime; click once inside the window to enable sound and try again.
