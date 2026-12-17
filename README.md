# SVG Trace Witness · SVG 误改追踪与复现

Replay structured edits on an inline SVG. Find the first change outside a user-defined scope and reduce the trace to a verified reproducer. Both DSH tools operate in memory.

给定修改前的 SVG、操作记录和用户允许的变更，找出首次误改并生成能重现它的短序列。适合检查“只改标题”这类局部任务。需要提供真实操作记录，工具不会监听其他插件、读取工作区文件或从成品猜测编辑历史。

## 安装与试用

已验证 DSH 0.3.0-rc.3 和 Node.js 24.22.3。下载 [v0.1.2 预构建安装包](https://github.com/WanderMzj/dsh-svg-witness/releases/download/v0.1.2/dsh-svg-witness-0.1.2.tgz)，在包所在目录执行以下命令。GitHub 自动生成的 Source code 压缩包用于开发，安装请选用带有编译产物的 tgz 附件。

~~~sh
dsh plugin --profile web add ./dsh-svg-witness-0.1.2.tgz
dsh web
~~~

重启该 profile 后，把 [examples/undo.json](examples/undo.json) 的内容与这条请求一起发给智能体。

> 用 svg_trace_check 检查这组记录，再用完全相同的输入调用 svg_trace_reduce。指出首次越界步骤、受影响的元素和最终是否恢复。不要扩大 allow。

预期第 3 步将 n1-rect.x 从 120 移到 130，n1-label.x 从 140 移到 150。第 4 步撤销，最终仅保留 n2 的标题变更。复现时只需原第 3 步。卸载命令为 `dsh plugin --profile web remove dsh-svg-witness`。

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
- 基线采用受控 SVG 子集，拒绝 DTD、外部引用、重复或缺失 ID、非支持元素等。无效指令会使整次调用报错。每次使用独立的编辑器和历史，不落盘。
- 上限为 64 KiB SVG、128 个解析节点、24 层、256 个 UTF-16 单元的 ID、64 步、128 条规则、128 KiB 请求、256 KiB 结果。缩减搜索最多 96 次或约 1.5 秒，按步骤检查时间。初次检查与最终复验单独执行。

## 从仓库构建

在本仓库根目录执行。首次构建需要访问 npm 和 GitHub。SVG 解析、命令和历史功能来自 [SVG Editor Lab 的固定提交](https://github.com/WSYits/svg-editor-lab/tree/19b0032d59375d9fa571ac07400604c87ac729e2)。npm ci 按锁文件获取该开发依赖。构建脚本将源码放入忽略的 engine 目录，TypeScript 将插件及其引用的模块编译到 lib。使用预构建包无需另行克隆编辑器。

~~~sh
git clone https://github.com/WanderMzj/dsh-svg-witness.git
cd dsh-svg-witness
npm ci
npm run typecheck
npm test
npm pack
~~~

安装生成的 tgz 后，可在仓库根目录运行宿主探针。探针通过 ctx.tools.execute 进入 DSH 的输入、执行、输出校验和渲染流程，验证示例、负零、新建分组与长文本缩减后复验，不发送模型请求。看到 SVG_WITNESS_OK 且没有激活失败后退出即可。正常使用不加载探针。

~~~sh
dsh web --patch ./test/host.patch.yml --host 127.0.0.1 --port 0 --no-open
~~~
