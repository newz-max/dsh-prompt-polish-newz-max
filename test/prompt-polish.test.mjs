import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  DEFAULT_TEMPLATES,
  cleanOutput,
  createSettingsStore,
  latestCompactionSummary,
  normalizeSettings,
  readWorkspaceInstructionsFromDirectory,
  renderTemplate,
  resolveLocale,
  sessionWorkspaceInstructions,
  summaryTextFromMessage,
  templateFor,
  workspaceInstructionsTextFromMessage,
} from '../index.js'

test('resolveLocale recognizes Chinese tags and falls back to English', () => {
  assert.equal(resolveLocale('zh-CN'), 'zh')
  assert.equal(resolveLocale('zh'), 'zh')
  assert.equal(resolveLocale('en-US'), 'en')
  assert.equal(resolveLocale(undefined), 'en')
})

test('templateFor prefers a saved template and otherwise uses the locale default', () => {
  assert.equal(templateFor(undefined, 'zh'), DEFAULT_TEMPLATES.zh)
  assert.equal(templateFor({}, 'en'), DEFAULT_TEMPLATES.en)
  assert.equal(templateFor({ template: 'custom {{prompt}}' }, 'en'), 'custom {{prompt}}')
  assert.equal(templateFor({ template: '   ' }, 'en'), DEFAULT_TEMPLATES.en)
})

test('renderTemplate replaces every placeholder and appends when missing', () => {
  assert.equal(renderTemplate('A {{prompt}} B {{prompt}}', 'x'), 'A x B x')
  assert.equal(renderTemplate('Do it.', 'raw prompt'), 'Do it.\n\nraw prompt')
})

test('cleanOutput trims whitespace and unwraps one code fence', () => {
  assert.equal(cleanOutput('  hello  '), 'hello')
  assert.equal(cleanOutput('```\nhello\n```'), 'hello')
  assert.equal(cleanOutput('```text\nhello\n```'), 'hello')
  assert.equal(cleanOutput('a ``` b'), 'a ``` b')
})

test('summaryTextFromMessage reads only a compaction checkpoint summary', () => {
  assert.equal(summaryTextFromMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: '普通消息' }] }), undefined)
  assert.equal(
    summaryTextFromMessage({
      role: 'user',
      source: { kind: 'compact-checkpoint' },
      content: [
        { type: 'text', text: 'This is an automatically generated checkpoint\n\n<compacted-summary>' },
        { type: 'text', text: ' 旧摘要内容 ' },
        { type: 'text', text: '</compacted-summary>' },
      ],
    }),
    '旧摘要内容',
  )
})

test('latestCompactionSummary returns the last checkpoint summary from a session', () => {
  const message = text => ({ source: { kind: 'compact-checkpoint' }, content: [{ type: 'text', text }] })
  const ctx = {
    get(name) {
      if (name !== 'sessions') return undefined
      return {
        get: id => id === 'session-1'
          ? { deriveMessages: () => [message('<compacted-summary>旧</compacted-summary>'), message('<compacted-summary>新</compacted-summary>')] }
          : undefined,
      }
    },
  }
  assert.equal(latestCompactionSummary(ctx, 'session-1'), '新')
  assert.equal(latestCompactionSummary(ctx, 'missing'), undefined)
  assert.equal(latestCompactionSummary(undefined, 'session-1'), undefined)
})

test('workspaceInstructionsTextFromMessage reads only agent-instructions messages', () => {
  assert.equal(workspaceInstructionsTextFromMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: '普通消息' }] }), undefined)
  assert.equal(
    workspaceInstructionsTextFromMessage({
      role: 'user',
      source: { kind: 'agent-instructions', form: 'instructions', changes: [] },
      content: [
        { type: 'text', text: '<system-reminder>\n' },
        { type: 'text', text: 'Instructions from: AGENTS.md\n\n工作区规则\n</system-reminder>' },
      ],
    }),
    '<system-reminder>\nInstructions from: AGENTS.md\n\n工作区规则\n</system-reminder>',
  )
})

test('sessionWorkspaceInstructions joins all agent-instructions messages in order', () => {
  const message = text => ({ source: { kind: 'agent-instructions' }, content: [{ type: 'text', text }] })
  const ctx = {
    get(name) {
      if (name !== 'sessions') return undefined
      return {
        get: id => id === 'session-1'
          ? { deriveMessages: () => [message('第一条指令'), { source: { kind: 'user' }, content: [] }, message('第二条指令')] }
          : undefined,
      }
    },
  }
  assert.equal(sessionWorkspaceInstructions(ctx, 'session-1'), '第一条指令\n\n第二条指令')
  assert.equal(sessionWorkspaceInstructions(ctx, 'missing'), undefined)
  assert.equal(sessionWorkspaceInstructions(undefined, 'session-1'), undefined)
})

test('readWorkspaceInstructionsFromDirectory reads AGENTS.md from root to cwd', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'prompt-polish-instructions-'))
  await mkdir(path.join(root, '.git'))
  await writeFile(path.join(root, 'AGENTS.md'), '根目录指令')
  const nested = path.join(root, 'packages', 'app')
  await mkdir(nested, { recursive: true })
  await writeFile(path.join(nested, 'AGENTS.md'), '子目录指令')

  const text = await readWorkspaceInstructionsFromDirectory(nested)
  assert.match(text, /Instructions from: AGENTS\.md\n\n根目录指令/)
  assert.match(text, /Instructions from: packages\/app\/AGENTS\.md\n\n子目录指令/)
  assert.ok(text.indexOf('根目录指令') < text.indexOf('子目录指令'))
  const empty = await mkdtemp(path.join(tmpdir(), 'prompt-polish-no-instructions-'))
  assert.equal(await readWorkspaceInstructionsFromDirectory(empty), undefined)
})

test('normalizeSettings defaults readAgents on and preserves an explicit off', () => {
  assert.equal(normalizeSettings(undefined).readAgents, true)
  assert.equal(normalizeSettings({}).readAgents, true)
  assert.equal(normalizeSettings({ readAgents: false }).readAgents, false)
  assert.equal(normalizeSettings({ readAgents: true }).readAgents, true)
})

test('settings store persists the editable template under DSH_HOME', async () => {
  const previous = process.env.DSH_HOME
  const root = await mkdtemp(path.join(tmpdir(), 'prompt-polish-'))
  process.env.DSH_HOME = root
  try {
    const store = createSettingsStore()
    assert.equal(store.dir, path.join(root, 'plugin-data', 'prompt-polish'))
    assert.deepEqual(await store.load(), { template: undefined, readSummary: false, readAgents: true })
    await store.save('custom {{prompt}}', true, false)
    assert.deepEqual(await store.load(), { template: 'custom {{prompt}}', readSummary: true, readAgents: false })
    const text = await readFile(store.file, 'utf8')
    assert.match(text, /custom \{\{prompt\}\}/)
    assert.match(text, /"readSummary": true/)
    assert.match(text, /"readAgents": false/)
    await store.save('')
    assert.deepEqual(await store.load(), { template: undefined, readSummary: false, readAgents: true })
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})
