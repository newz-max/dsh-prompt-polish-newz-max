import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'
import { apply, inject } from '../index.js'

function requestOf(method, url, body) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')])
  req.method = method
  req.url = url
  req.headers = { 'content-type': 'application/json' }
  return req
}

function responseOf() {
  const res = new EventEmitter()
  res.headersSent = false
  res.writableEnded = false
  res.status = undefined
  res.headers = undefined
  res.body = ''
  res.writeHead = (status, headers) => {
    res.status = status
    res.headers = headers
    res.headersSent = true
  }
  res.end = data => {
    if (data !== undefined) res.body += data.toString()
    res.writableEnded = true
  }
  return res
}

async function setup() {
  const previous = process.env.DSH_HOME
  const root = await mkdtemp(path.join(tmpdir(), 'prompt-polish-host-'))
  process.env.DSH_HOME = root
  let route
  let llmOptions
  let summaryMessages = []
  let workingDirectory
  const ctx = {
    get(name) {
      if (name === 'webServer') {
        return {
          register(value) {
            route = value
            return () => {}
          },
        }
      }
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'fake-provider', model: 'fake-model', reasoningEffort: 'max' }) }
      }
      if (name === 'llm') {
        return {
          stream(options) {
            llmOptions = options
            return (async function* chunks() {
              yield { type: 'block-start', index: 0, blockType: 'text' }
              yield { type: 'text-delta', index: 0, text: '优化后的' }
              yield { type: 'text-delta', index: 0, text: '提示词' }
              yield { type: 'finish', reason: { kind: 'stop' } }
            })()
          },
        }
      }
      if (name === 'sessions') {
        return {
          get(id) {
            if (id !== 'session-1') return undefined
            return { deriveMessages: () => summaryMessages }
          },
        }
      }
      if (name === 'workingDirectory') {
        return { get: () => workingDirectory }
      }
      return undefined
    },
    effect(callback) {
      const disposer = callback()
      return disposer
    },
  }
  apply(ctx)
  assert.notEqual(route, undefined)
  return {
    route,
    llmOptions: () => llmOptions,
    setSummaryMessages(messages) { summaryMessages = messages },
    setWorkingDirectory(directory) { workingDirectory = directory },
    async call(method, url, body) {
      const res = responseOf()
      await route.handler(requestOf(method, url, body), res)
      return { status: res.status, json: res.body === '' ? undefined : JSON.parse(res.body) }
    },
    async cleanup() {
      if (previous === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = previous
    },
  }
}

test('host entry declares its webServer dependency so the channel mounts after the carrier', () => {
  assert.deepEqual(inject, ['webServer'])
})

test('GET settings returns the localized default template and default model', async () => {
  const harness = await setup()
  try {
    const response = await harness.call('GET', '/dsh-prompt-polish/settings?locale=zh')
    assert.equal(response.status, 200)
    assert.equal(response.json.ok, true)
    assert.match(response.json.template, /\{\{prompt\}\}/)
    assert.equal(response.json.customized, false)
    assert.equal(response.json.readSummary, false)
    assert.equal(response.json.readAgents, true)
    assert.deepEqual(response.json.model, { provider: 'fake-provider', model: 'fake-model' })
  } finally {
    await harness.cleanup()
  }
})

test('POST settings persists a custom template and GET returns it', async () => {
  const harness = await setup()
  try {
    const saved = await harness.call('POST', '/dsh-prompt-polish/settings', {
      template: '自定义模板：{{prompt}}',
      locale: 'zh',
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.json.template, '自定义模板：{{prompt}}')
    assert.equal(saved.json.customized, true)
    assert.equal(saved.json.readSummary, false)
    const read = await harness.call('GET', '/dsh-prompt-polish/settings?locale=zh')
    assert.equal(read.json.template, '自定义模板：{{prompt}}')
    assert.equal(read.json.customized, true)
  } finally {
    await harness.cleanup()
  }
})

test('POST settings persists the readSummary switch and GET returns it', async () => {
  const harness = await setup()
  try {
    const saved = await harness.call('POST', '/dsh-prompt-polish/settings', {
      template: '自定义模板：{{prompt}}',
      readSummary: true,
      locale: 'zh',
    })
    assert.equal(saved.status, 200)
    assert.equal(saved.json.readSummary, true)
    const read = await harness.call('GET', '/dsh-prompt-polish/settings?locale=zh')
    assert.equal(read.json.readSummary, true)
  } finally {
    await harness.cleanup()
  }
})

test('POST settings persists the readAgents switch and GET returns it', async () => {
  const harness = await setup()
  try {
    const saved = await harness.call('POST', '/dsh-prompt-polish/settings', { readAgents: false, locale: 'zh' })
    assert.equal(saved.status, 200)
    assert.equal(saved.json.readAgents, false)
    const read = await harness.call('GET', '/dsh-prompt-polish/settings?locale=zh')
    assert.equal(read.json.readAgents, false)
    await harness.call('POST', '/dsh-prompt-polish/settings', { readAgents: true, locale: 'zh' })
    assert.equal((await harness.call('GET', '/dsh-prompt-polish/settings?locale=zh')).json.readAgents, true)
  } finally {
    await harness.cleanup()
  }
})

test('POST optimize uses the default selection and returns streamed text', async () => {
  const harness = await setup()
  try {
    const response = await harness.call('POST', '/dsh-prompt-polish/optimize', {
      text: '写一份周报',
      locale: 'zh',
      sessionId: 'session-1',
    })
    assert.equal(response.status, 200)
    assert.equal(response.json.text, '优化后的提示词')
    assert.deepEqual(response.json.model, { provider: 'fake-provider', model: 'fake-model' })
    assert.equal(harness.llmOptions().provider, 'fake-provider')
    assert.equal(harness.llmOptions().model, 'fake-model')
    assert.equal(harness.llmOptions().reasoningEffort, 'max')
    assert.equal(harness.llmOptions().sessionId, 'session-1')
    assert.match(harness.llmOptions().messages[0].content[0].text, /写一份周报/)
  } finally {
    await harness.cleanup()
  }
})

test('POST optimize adds the latest compaction summary only when readSummary is enabled', async () => {
  const harness = await setup()
  try {
    harness.setSummaryMessages([
      { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '普通用户消息' }] },
      {
        role: 'user',
        source: { kind: 'compact-checkpoint' },
        content: [
          { type: 'text', text: 'checkpoint preamble\n\n<compacted-summary>' },
          { type: 'text', text: '这是当前会话的压缩摘要' },
          { type: 'text', text: '</compacted-summary>' },
        ],
      },
    ])
    await harness.call('POST', '/dsh-prompt-polish/optimize', { text: '写周报', locale: 'zh', sessionId: 'session-1' })
    assert.doesNotMatch(harness.llmOptions().messages[0].content[0].text, /这是当前会话的压缩摘要/)
    await harness.call('POST', '/dsh-prompt-polish/settings', { readSummary: true, locale: 'zh' })
    await harness.call('POST', '/dsh-prompt-polish/optimize', { text: '写周报', locale: 'zh', sessionId: 'session-1' })
    const input = harness.llmOptions().messages[0].content[0].text
    assert.match(input, /<conversation-summary>\n这是当前会话的压缩摘要\n<\/conversation-summary>/)
    assert.match(input, /写周报/)
    assert.doesNotMatch(input, /普通用户消息/)
  } finally {
    await harness.cleanup()
  }
})

test('POST optimize adds agent-instructions messages when readAgents is enabled', async () => {
  const harness = await setup()
  try {
    harness.setSummaryMessages([
      {
        role: 'user',
        source: { kind: 'agent-instructions', form: 'instructions', changes: [] },
        content: [{ type: 'text', text: 'Instructions from: AGENTS.md\n\n工作区规则' }],
      },
    ])
    await harness.call('POST', '/dsh-prompt-polish/optimize', { text: '写周报', locale: 'zh', sessionId: 'session-1' })
    let input = harness.llmOptions().messages[0].content[0].text
    assert.match(input, /<workspace-instructions>\nInstructions from: AGENTS\.md\n\n工作区规则\n<\/workspace-instructions>/)
    assert.match(input, /写周报/)

    await harness.call('POST', '/dsh-prompt-polish/settings', { readAgents: false, locale: 'zh' })
    await harness.call('POST', '/dsh-prompt-polish/optimize', { text: '写周报', locale: 'zh', sessionId: 'session-1' })
    input = harness.llmOptions().messages[0].content[0].text
    assert.doesNotMatch(input, /工作区规则/)
  } finally {
    await harness.cleanup()
  }
})

test('POST optimize reads AGENTS.md from the session working directory when no loaded message exists', async () => {
  const harness = await setup()
  try {
    const root = await mkdtemp(path.join(tmpdir(), 'prompt-polish-workspace-'))
    await mkdir(path.join(root, '.git'))
    await writeFile(path.join(root, 'AGENTS.md'), '从工作区读取的规则')
    harness.setWorkingDirectory(root)
    await harness.call('POST', '/dsh-prompt-polish/optimize', { text: '写周报', locale: 'zh', sessionId: 'session-1' })
    const input = harness.llmOptions().messages[0].content[0].text
    assert.match(input, /从工作区读取的规则/)
    assert.match(input, /Instructions from: AGENTS\.md/)
  } finally {
    await harness.cleanup()
  }
})

test('POST optimize rejects an empty draft', async () => {
  const harness = await setup()
  try {
    const response = await harness.call('POST', '/dsh-prompt-polish/optimize', { text: '   ' })
    assert.equal(response.status, 400)
    assert.equal(response.json.ok, false)
    assert.equal(response.json.error.code, 'empty-prompt')
  } finally {
    await harness.cleanup()
  }
})
