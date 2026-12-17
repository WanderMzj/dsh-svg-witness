# SVG Trace Witness

SVG Trace Witness 是一个 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）插件。它逐步回放 SVG 编辑记录，找出第一次超出允许范围的修改，并提取能复现该问题的操作。

[安装](#安装) · [演示](#dsh-插件演示) · [工具参考](docs/reference.md) · [报告问题](#报告问题)

## DSH 插件需求说明

假设你只让智能体改一个标题。编辑期间，另一个框被移动过，随后又移回原位。对比修改前后的两张图，只能看到标题变了。要查清误移发生在哪一步，需要回放编辑记录。

| 想知道什么 | 使用哪个工具 |
| --- | --- |
| 哪一步改动了哪些元素？撤销后还有哪些变化？ | `svg_trace_check` 列出每一步的属性变化，标出首次越界操作和最终仍未恢复的字段。 |
| 如何把问题交给别人复现？ | `svg_trace_reduce` 尝试去掉无关操作，再从原图回放，验证能否重现同一次越界修改。 |

调用时提供编辑前的 SVG 和操作记录。插件在内存中回放，不读写原文件，也不会自动记录其他工具的操作。

## 安装

以下命令适用于 DSH Web，已在 DSH `0.3.0-rc.3` 和 Node.js `24.22.3` 上验证。

下载 [dsh-svg-witness-0.2.1.tgz](https://github.com/WanderMzj/dsh-svg-witness/releases/download/v0.2.1/dsh-svg-witness-0.2.1.tgz)，在下载目录执行安装命令，然后启动或重启 DSH Web。

```sh
dsh plugin --profile web add ./dsh-svg-witness-0.2.1.tgz
dsh web
```

要卸载插件，运行 `dsh plugin --profile web remove dsh-svg-witness`，然后重启 DSH Web。

## DSH 插件演示

### 检查一次标题修改

[示例输入](examples/undo.json) 包含两个流程框和四步操作。`allow` 只允许修改第二个框的标题（`n2.label`）。将示例的完整 JSON 和下面这段请求一起发给 DSH Web 中的智能体。

> 请用 `svg_trace_check` 检查这组编辑记录，再用相同的输入调用 `svg_trace_reduce`。哪一步超出了 `allow` 指定的范围？撤销后还剩哪些变化？请给出复现步骤。

| 步骤 | 操作 | 第一个框的横坐标（矩形、文字） | 第二个框的标题 | 结果 |
| --- | --- | --- | --- | --- |
| 初始 | 载入原图 | 120、140 | 处理数据 | — |
| 1 | 修改标题 | 120、140 | 处理中 | 允许 |
| 2 | 再次修改标题 | 120、140 | 完成 | 允许 |
| **3** | **第一个框右移 10** | **130、150** | 完成 | **首次越界** |
| 4 | 撤销移动 | 120、140 | 完成 | 已恢复 |

**第 3 步同时移动了矩形和文字。** `n1-rect.x` 和 `n1-label.x` 都发生了变化，但只算一次越界操作。第 4 步恢复了两个坐标，因此 `remainingViolations` 为空，`finalChanges` 只包含标题修改。

### 复现误移

只保留原第 3 步就能复现问题。下面是 `svg_trace_reduce` 的[输出节选](examples/undo.result.json)。

```json
{
  "originalLength": 4,
  "originalSteps": [3],
  "reduced": [{ "op": "move", "id": "n1", "dx": 10, "dy": 0 }],
  "verified": true
}
```

将示例输入中的 `operations` 替换为上面的 `reduced` 数组，保持 `svg` 和 `allow` 不变，再调用 `svg_trace_check`。现在只有一步操作，两个横坐标都会增加 10。由于没有执行撤销，`remainingViolations` 中会列出这两个字段。

### 在终端验证示例

安装插件后，下载并解压[同一版本的源码](https://github.com/WanderMzj/dsh-svg-witness/archive/refs/tags/v0.2.1.zip)。在包含 `test/` 的仓库根目录运行以下命令，无需配置模型。

```sh
dsh web --patch ./test/host.patch.yml --host 127.0.0.1 --port 0 --no-open
```

测试脚本通过 DSH 调用两个工具，将结果与[示例输出](examples/undo.result.json)逐项比较，再回放缩减后的操作。终端显示 `SVG_WITNESS_OK` 后，按 Ctrl+C 退出。

## 输入与输出

两个工具共用三个参数。步骤从 1 开始计数，元素 ID 区分大小写。

| 参数 | 类型 | 用途 |
| --- | --- | --- |
| `svg` | 字符串 | 编辑前的 SVG 源码。每个图形和分组都要有唯一 ID。 |
| `operations` | 数组 | 按执行顺序排列的操作，最多 64 步。 |
| `allow` | 数组，可选 | 用户允许修改的元素和属性。省略时只记录变化，传入 `[]` 时禁止所有变化。 |

[工具参考](docs/reference.md) 列出了支持的 SVG 元素、11 种操作、授权规则、返回字段和输入限制。

## 从源码构建

在仓库根目录执行以下命令。

```sh
npm ci
npm run typecheck
npm test
npm pack
```

`npm test` 先编译 TypeScript，再运行测试。`npm pack` 生成可供 DSH 安装的 `.tgz` 文件。

## 工作原理

DSH 调用工具时，插件先用 `saxes` 解析 SVG。每次编辑都会生成一份图形快照，撤销和重做在这些快照之间切换。检查工具比较相邻快照来定位每一步的变化，再将最终状态与原图比较，判断哪些变化仍然存在。

缩减工具保留首次越界的步骤，尝试删去其他操作。只有回放后仍能重现相同的越界字段和前后值，它才会接受这次删减。

## 报告问题

提交 [Issue](https://github.com/WanderMzj/dsh-svg-witness/issues) 时，请附上 DSH 和 Node.js 版本、可公开的示例输入、预期结果和实际输出。
