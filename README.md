# 提示词优化（dsh-prompt-polish-newz-max）

在 DSH 输入框下方增加「优化提示词」按钮。点击后把当前草稿交给 DSH 中配置的默认模型改写，结果直接回填到输入框；优化提示词所用的模板可以在旁边的模板按钮中编辑并持久保存。

## 安装

**插件市场**：DSH Desktop →「插件 → 发现 → 添加索引源」，填入收录本包的目录源（如 `https://cdn.dsh.so/market/index.json`），搜索 `dsh-prompt-polish-newz-max` 安装。

**命令行**：

```bash
dsh plugin --profile desktop add dsh-prompt-polish-newz-max
```

插件在启动时组合，安装后需**完整退出 DSH 再启动**，刷新页面不生效。

## 使用

1. 在输入框中输入草稿。
2. 点击输入框下方的 **优化提示词**。按钮显示进度，完成后草稿被替换为优化后的提示词。
3. 点击旁边的模板按钮，可编辑优化模板。使用 `{{prompt}}` 表示原始提示词插入的位置；保存后立即生效。

## 说明

- 模型固定使用 DSH 当前配置的默认模型（`agentDefaultModel.currentSelection()`），不额外选择模型。
- 点击优化会向该模型额外发起一次请求，产生相应的 token 消耗。
- 「读取会话摘要」设置默认关闭；开启后，优化请求会附带当前会话最新的压缩摘要（compaction checkpoint）作为背景参考，不会发送完整会话历史。
- 「读取 AGENTS.md」设置默认开启；开启后，优化请求会附带当前工作区的 AGENTS.md 工作区指令作为背景参考。
- 模板保存在 `$DSH_HOME/plugin-data/prompt-polish/settings.json`；不存在时使用内置中英文默认模板。
- 优化请求由本插件的 Host 半通过 `ctx.llm` 发出，使用当前默认模型的 provider / model / reasoningEffort。
- 若等待期间草稿被修改，结果不会覆盖新草稿，并会提示草稿已改变。
