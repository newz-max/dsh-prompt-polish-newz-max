# Prompt polish (dsh-prompt-polish-newz-max)

Adds a **Polish prompt** button below the DSH composer. It rewrites the current draft with the model configured as DSH's default and puts the result back into the input box. The optimization template can be edited and saved from the template button next to it.

## Installation

**Plugin market**: DSH Desktop → Plugins → Discover → Add catalog source, point it at a catalog that indexes this package (for example `https://cdn.dsh.so/market/index.json`), then search for `dsh-prompt-polish-newz-max`.

**Command line**:

```bash
dsh plugin --profile desktop add dsh-prompt-polish-newz-max
```

The plugin is composed at startup; fully exit and restart DSH after installation — refreshing the page is not enough.

## Usage

1. Type a draft in the composer.
2. Click **Polish prompt** below the input box. The button shows progress, then the draft is replaced with the polished prompt.
3. Click the template button to edit the optimization template. Use `{{prompt}}` where the original draft should be inserted; saving applies it immediately.

## Notes

- The model is always DSH's configured default model (`agentDefaultModel.currentSelection()`).
- Clicking polish sends one additional request to that model and consumes tokens.
- The "Read conversation summary" setting is off by default; when enabled, the latest compaction checkpoint summary of the current conversation is added as background context, without sending the full conversation history.
- The "Read AGENTS.md" setting is on by default; when enabled, the workspace instructions (AGENTS.md) of the current workspace are added as background context.
- The template is stored in `$DSH_HOME/plugin-data/prompt-polish/settings.json`; built-in Chinese and English defaults are used when it does not exist.
- The Host half sends the request through `ctx.llm` with the default provider / model / reasoning effort.
- If the draft changes while a request is in flight, the result is not applied and a notice is shown.
