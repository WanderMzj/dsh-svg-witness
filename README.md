# SVG Trace Witness · SVG 误改追踪与复现

Replay structured edits on an inline SVG. Find the first change outside a user-defined scope and reduce the trace to a verified reproducer. Both DSH tools operate in memory.

## DSH 插件需求说明

**使用场景**　用户请智能体把流程图第二个框的标题改为“完成”，并要求其他元素保持原样。编辑期间第一个框曾经右移，随后又被撤销。对比两份成品只能看到标题变化。用户仍需要知道哪一步移动了框、哪些子元素受到了影响，以及如何单独重现这次误改。

| 用户需求 | 插件如何处理 | 验收标准 |
|---|---|---|
| 判断每一步是否超出授权 | `svg_trace_check` 从原图依次回放操作，把组合图形的变更追踪到具体子元素 | 给出首次越界的步骤、元素、属性和前后值 |
| 区分曾经误改和最终仍有误改 | 分别记录操作历史、最终变化和未恢复的越界字段 | 撤销后仍能查到误改，已恢复的字段从残留列表消失 |
| 向开发者提供可复现的操作 | `svg_trace_reduce` 尝试删除无关操作，重新执行保留的序列 | 返回原始步骤编号，并验证同一越界效果可以重现 |

**使用边界**　用户先确定允许修改的范围。调用方提供编辑前的 SVG 和真实操作记录。两个工具在内存中工作，不改写文件、不监听其他插件，也无法从一张成品图推断编辑历史。未提供授权规则时只报告变化。

## 安装

已验证 DSH 0.3.0-rc.3 和 Node.js 24.22.3。下载 [v0.2.0 预构建安装包](https://github.com/WanderMzj/dsh-svg-witness/releases/download/v0.2.0/dsh-svg-witness-0.2.0.tgz)，在包所在目录执行以下命令。GitHub 自动生成的 Source code 压缩包用于开发，安装请选用带有编译产物的 tgz 附件。

~~~sh
dsh plugin --profile web add ./dsh-svg-witness-0.2.0.tgz
dsh web
~~~

如已运行 DSH Web，请重启该 profile 以加载插件。卸载命令为 `dsh plugin --profile web remove dsh-svg-witness`。

## DSH 插件演示

### 1. 只允许修改第二个框的标题

打开 [完整示例输入](examples/undo.json)，把 JSON 全文和下面的请求一起粘贴到已配置模型的 DSH Web 对话中。示例的 `allow` 只授权 `n2.label`，对应内部文字元素 `n2-label` 的 `text` 属性。

> 我只允许修改第二个框的标题。请先用 svg_trace_check 检查这组记录，再用完全相同的输入调用 svg_trace_reduce。指出首次越界的步骤、受影响的元素和最终是否恢复。保留原始 allow，给我可以单独复现误改的操作。

### 2. 查看逐步回放

| 步骤 | 操作 | 第一个框的矩形与文字横坐标 | 第二个框的标题 | 检查结果 |
|---|---|---|---|---|
| 初始 | 载入 SVG | 120、140 | 处理数据 | 基线 |
| 1 | 修改 n2 标题 | 120、140 | 处理中 | 允许 |
| 2 | 再次修改 n2 标题 | 120、140 | 完成 | 允许 |
| **3** | **将 n1 右移 10** | **130、150** | 完成 | **首次越界** |
| 4 | 撤销第 3 步 | 120、140 | 完成 | 已恢复 |

检查结果中，`firstViolation.step` 为 3。一次移动同时改变了 `n1-rect.x` 和 `n1-label.x`，因此有两个越界字段，违规操作计为一次。第 4 步恢复了两个坐标，`remainingViolations` 为空，`finalChanges` 只剩标题从“处理数据”改为“完成”。

### 3. 用一条操作复现

以下字段摘自 [两个工具的完整输出](examples/undo.result.json)。

~~~json
{
  "originalLength": 4,
  "originalSteps": [3],
  "reduced": [{"op": "move", "id": "n1", "dx": 10, "dy": 0}],
  "verified": true
}
~~~

保留原始 `svg` 和 `allow`，用 `reduced` 数组替换 `operations`，再次调用 `svg_trace_check`。缩减后的第 1 步就是原第 3 步，仍能看到相同的两个坐标变化。这次没有撤销，两个越界字段都留在结果中。

**无需模型的现场演示**　安装插件并下载本版本源码后，在仓库根目录运行下面的命令。探针通过 DSH Web 实际调用两个工具，对照示例输出并复验缩减序列。终端显示 `SVG_WITNESS_OK` 和结果摘要后，按 Ctrl+C 退出。

~~~sh
dsh web --patch ./test/host.patch.yml --host 127.0.0.1 --port 0 --no-open
~~~

## 输入与输出

两个工具共用以下输入。所有 ID 区分大小写。先由用户确定权限范围，模型提供的规则本身不代表用户授权。

| 参数 | 约定 |
|---|---|
| svg | 编辑前的 SVG 字符串。支持 rect、circle、ellipse、line、text、g 以及带 data-kind="box" 的合法复合组。每个元素需有稳定 ID，根画布除外 |
| operations | 操作数组，顺序执行，步骤从 1 开始 |
| allow | 可选数组，每条指定 id、attribute，可选 op 限制产生变化的命令。省略只观察，空数组保护全部内容。规则匹配实际受影响的属性，多个规则取并集 |

~~~json
{
  "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"100\" height=\"100\"><circle id=\"c\" cx=\"30\" cy=\"30\" r=\"10\"/></svg>",
  "operations": [{"op":"move","id":"c","dx":5,"dy":10},{"op":"undo"}],
  "allow": [{"id":"c","attribute":"cx","op":"move"}]
}
~~~

这次只允许水平移动。第 1 步的 cx 合规，cy 越界。相同坐标的无效移动不产生变化。检查实际变化，不能用来禁止所有命令尝试。

| op | 其他字段 |
|---|---|
| set | id、attribute、value，value 一律传字符串，包括数值 |
| move / scale | id 和 dx、dy 或 factor |
| group | 新组 id 和成员 ID 数组 members |
| addto | id 和目标组 parent |
| delete / ungroup / front / back | id |
| undo / redo | 无 |

- `svg_trace_check` 返回 verdict、effectiveRules、events、firstViolation、violations（越界操作数）、finalChanges、remainingViolations。事件含原操作、影响前后值与历史目标。observed 表示无规则，不作合规判断。undo 把字段恢复到基线时标 restored。其他变化按规则判断，包括 redo。remainingViolations 表示曾越界且至今未回到基线的字段与基线之差。
- box 的 label 和 fill 分别映射到内部 text 的 text 与 rect 的 fill。明确授权物理字段也允许直接修改该字段。普通组的几何操作按照每个实际受影响的子节点核对。
- @node 表示节点出现或消失，@parent 表示父级变化，@children 表示直接子节点 ID 的有序列表。根画布用空字符串表示。结构操作常涉及多处变化，可先省略 allow 查看，再按用户意图限定规则。
- 新建组的属性、父级与子节点顺序以创建瞬间为基线。撤销至中间值仍按规则检查。解组后用同一 ID 创建另一组时，新组独立记录字段变化。负零坐标统一输出为 0，拒绝 XML 1.0 不支持的文本字符。
- `svg_trace_reduce` 返回 originalSteps、reduced、firstViolation、trials、reason 和 verified。用 reduced 替换原 operations 即可复验。无违规返回 reduced 为 null。one-minimal 表示不能再单独删掉任一步，budget 表示达到预算，report-limit 表示缩减时遇到无法输出完整检查报告的候选，保留可复验的序列。三者均不承诺全局最短。
- 基线采用受控 SVG 子集，拒绝 DTD、外部引用、重复或缺失 ID、非支持元素等。根元素需声明 SVG 命名空间和正数宽高，图形需显式提供几何属性。无效指令会使整次调用报错。每次回放独立保存历史，不落盘。
- 上限为 64 KiB SVG、128 个解析节点、24 层、256 个 UTF-16 单元的 ID、64 步、128 条规则、128 KiB 请求、256 KiB 结果。缩减搜索最多 96 次或约 1.5 秒，按步骤检查时间。初次检查与最终复验单独执行。

## 插件如何工作

插件独立完成 SVG 解析、操作回放和误改定位。DSH 提供工具注册和调用环境。运行时使用 `saxes` 读取 XML 事件，图形规则和历史管理全部在本仓库实现。

| 模块 | 职责 |
|---|---|
| `index.ts`、`schema.ts` | 向 DSH 注册两个工具，声明参数和结果格式 |
| `parseSvg.ts`、`Shape.ts` | 校验 SVG 子集和资源上限，建立图形树并检查组合框结构 |
| `edit.ts`、`Trace.ts` | 每次编辑生成独立的图形状态，撤销和重做沿历史记录切换状态。撤销后执行新操作会丢弃原重做分支 |
| `DocumentView.ts`、`ScopePolicy.ts`、`ReportBuilder.ts` | 比较字段和树结构，应用授权规则，区分越界历史和残留变化 |
| `TraceReducer.ts` | 尝试删除无关步骤，从原图复验缩减序列 |

## 从仓库构建

只需本仓库。已有源码时从 `npm ci` 开始，在仓库根目录执行。依赖按锁文件从 npm 安装，TypeScript 直接把 `src/` 编译到 `dist/`。构建和测试无需克隆其他项目或启动外部编辑器。

~~~sh
git clone https://github.com/WanderMzj/dsh-svg-witness.git
cd dsh-svg-witness
npm ci
npm run typecheck
npm test
npm pack
~~~

安装生成的 tgz 后，可按上面的现场演示命令运行宿主探针。探针通过 `ctx.tools.execute` 进入 DSH 的输入、执行、输出校验和渲染流程，另外验证负零、新建分组与长文本缩减后复验。正常使用时不加载探针。
