/**
 * Host half of the prompt-polish bundle.
 *
 * The browser half calls the package-private HTTP channel registered here:
 *
 *   GET  /dsh-prompt-polish/settings?locale=zh
 *   POST /dsh-prompt-polish/settings  { template }
 *   POST /dsh-prompt-polish/optimize  { text, locale, sessionId }
 *
 * Optimization uses `agentDefaultModel.currentSelection()` and `ctx.llm`, so
 * it always follows the model configured in DSH. The editable template lives
 * in `$DSH_HOME/plugin-data/prompt-polish/settings.json`.
 */
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

/** HTTP channel owned by this bundle. */
export const ROUTE = '/dsh-prompt-polish'

/**
 * The channel can only mount once the Host WebServer is active. Declaring the
 * dependency makes Cordis hold this plugin's fiber until the service exists
 * (and reload it when the service is replaced) instead of reading it too early
 * and silently skipping the route registration.
 */
export const inject = ['webServer']

/** Built-in optimization templates; `{{prompt}}` marks the draft insertion point. */
export const DEFAULT_TEMPLATES = Object.freeze({
  zh: `你是一名专业的提示词优化助手。请把用户提供的原始提示词改写成一条更清晰、具体、可执行的高质量提示词。

优化要求：
1. 保留原始意图和全部关键信息，不要添加用户未提供的目标、事实或约束。
2. 补全必要的背景、输入、输出格式、执行步骤和验收标准，使提示词可以直接交给模型执行。
3. 删除含糊、重复、口语化的表达，使用明确、简洁、结构化的指令。
4. 如果原始提示词包含代码、数据或引用，请原样保留。
5. 只输出优化后的提示词正文，不要解释，不要使用代码块，也不要添加“优化后”等前缀。

原始提示词：
<<<
{{prompt}}
>>>`,
  en: `You are a professional prompt engineer. Rewrite the user's draft prompt into a clearer, more specific, and directly executable prompt.

Requirements:
1. Preserve the original intent and every key detail; do not invent goals, facts, or constraints the user did not provide.
2. Add the context, inputs, output format, execution steps, and acceptance criteria needed for the prompt to work as a complete instruction.
3. Remove vague, repetitive, and conversational wording; use concise, explicit, structured instructions.
4. Keep any code, data, or quotations exactly as provided.
5. Output only the optimized prompt. Do not explain, do not use a code block, and do not add a prefix such as "Optimized prompt:".

Original prompt:
<<<
{{prompt}}
>>>`,
})

const MAX_TEMPLATE_CHARS = 20_000
const MAX_PROMPT_CHARS = 100_000
const MAX_BODY_BYTES = 1_000_000
const LLM_TIMEOUT_MS = 180_000
const COMPLETE_FINISH_KINDS = new Set(['stop', 'end-turn', 'stop-sequence'])

/** One request-level failure with an HTTP status and stable code. */
class ChannelError extends Error {
  /**
   * @param {number} status - HTTP status.
   * @param {string} code - stable machine-readable code.
   * @param {string} message - user-facing message.
   */
  constructor(status, code, message) {
    super(message)
    this.name = 'ChannelError'
    this.status = status
    this.code = code
  }
}

/**
 * Return the plugin data directory, honouring DSH_HOME.
 * @returns {string} absolute directory path.
 */
function dataDirectory() {
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME
    : path.join(homedir(), '.dsh')
  return path.join(home, 'plugin-data', 'prompt-polish')
}

/**
 * Normalize an arbitrary locale tag to one of the built-in template locales.
 * @param {unknown} value - locale tag.
 * @returns {'zh' | 'en'} template locale.
 */
export function resolveLocale(value) {
  return typeof value === 'string' && value.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

/**
 * Read the template for one locale, falling back to the built-in default.
 * @param {{ template?: string } | null | undefined} settings - stored settings.
 * @param {'zh' | 'en'} locale - template locale.
 * @returns {string} template text.
 */
export function templateFor(settings, locale) {
  const custom = settings === null || settings === undefined ? undefined : settings.template
  if (typeof custom === 'string' && custom.trim() !== '') return custom
  return DEFAULT_TEMPLATES[resolveLocale(locale)]
}

/**
 * Render the editable template around one draft prompt.
 * When the placeholder is absent the draft is appended as a final block.
 * @param {string} template - template text.
 * @param {string} prompt - original draft.
 * @returns {string} model input.
 */
export function renderTemplate(template, prompt) {
  if (template.includes('{{prompt}}')) return template.split('{{prompt}}').join(prompt)
  return `${template.trimEnd()}\n\n${prompt}`
}

/**
 * Remove surrounding whitespace and a whole-text Markdown fence if the model
 * ignored the instruction not to use one.
 * @param {string} text - raw model output.
 * @returns {string} display-ready prompt text.
 */
export function cleanOutput(text) {
  let output = text.trim()
  const fence = output.match(/^```[^\n]*\n([\s\S]*?)\n```$/)
  if (fence !== null) output = fence[1].trim()
  return output
}

/** Maximum number of summary characters accepted as optimization context. */
export const MAX_SUMMARY_CHARS = 20_000

const COMPACTED_SUMMARY_OPEN = '<compacted-summary>'
const COMPACTED_SUMMARY_CLOSE = '</compacted-summary>'

/**
 * Extract the readable summary text from one derived compaction checkpoint message.
 * @param {unknown} message - one message from `session.deriveMessages()`.
 * @returns {string | undefined} summary text, or undefined for other messages.
 */
export function summaryTextFromMessage(message) {
  if (message === null || typeof message !== 'object') return undefined
  const source = message.source
  if (source === null || typeof source !== 'object' || source.kind !== 'compact-checkpoint') return undefined
  if (!Array.isArray(message.content)) return undefined
  let text = ''
  for (const block of message.content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      text += block.text
    }
  }
  const open = text.indexOf(COMPACTED_SUMMARY_OPEN)
  const close = text.lastIndexOf(COMPACTED_SUMMARY_CLOSE)
  if (open !== -1 && close > open) {
    text = text.slice(open + COMPACTED_SUMMARY_OPEN.length, close)
  }
  text = text.trim()
  if (text === '') return undefined
  if (text.length > MAX_SUMMARY_CHARS) text = `${text.slice(0, MAX_SUMMARY_CHARS)}…`
  return text
}

/**
 * Read only the latest compaction summary of a Session, never its complete message context.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {unknown} sessionId - Session id supplied by the optimize request.
 * @returns {string | undefined} latest summary text when the Session has one.
 */
export function latestCompactionSummary(ctx, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return undefined
  if (ctx === undefined || ctx === null || typeof ctx.get !== 'function') return undefined
  try {
    const sessions = ctx.get('sessions')
    if (sessions === undefined || sessions === null || typeof sessions.get !== 'function') return undefined
    const session = sessions.get(sessionId)
    if (session === undefined || session === null || typeof session.deriveMessages !== 'function') return undefined
    const messages = session.deriveMessages()
    if (!Array.isArray(messages)) return undefined
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const text = summaryTextFromMessage(messages[index])
      if (text !== undefined) return text
    }
  } catch (error) {
    console.warn('prompt-polish: could not read the session summary:', error instanceof Error ? error.message : String(error))
  }
  return undefined
}

/** Maximum number of workspace instruction characters accepted as optimization context. */
export const MAX_WORKSPACE_INSTRUCTIONS_CHARS = 60_000

/** Instruction file names loaded from a workspace, in DSH's broad-to-specific order. */
const WORKSPACE_INSTRUCTION_FILE_NAMES = ['AGENTS.md', 'CLAUDE.md', 'AGENTS.local.md', 'CLAUDE.local.md']
const MAX_WORKSPACE_INSTRUCTION_FILE_BYTES = 1_000_000

/**
 * Extract the text from one derived agent-instructions message.
 * @param {unknown} message - one message from `session.deriveMessages()`.
 * @returns {string | undefined} instruction text, or undefined for other messages.
 */
export function workspaceInstructionsTextFromMessage(message) {
  if (message === null || typeof message !== 'object') return undefined
  const source = message.source
  if (source === null || typeof source !== 'object' || source.kind !== 'agent-instructions') return undefined
  if (!Array.isArray(message.content)) return undefined
  let text = ''
  for (const block of message.content) {
    if (block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      text += block.text
    }
  }
  text = text.trim()
  return text === '' ? undefined : text
}

/**
 * Read every workspace-instruction message from a Session's derived history.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {unknown} sessionId - Session id supplied by the optimize request.
 * @returns {string | undefined} combined instruction text when the Session has any.
 */
export function sessionWorkspaceInstructions(ctx, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return undefined
  if (ctx === undefined || ctx === null || typeof ctx.get !== 'function') return undefined
  try {
    const sessions = ctx.get('sessions')
    if (sessions === undefined || sessions === null || typeof sessions.get !== 'function') return undefined
    const session = sessions.get(sessionId)
    if (session === undefined || session === null || typeof session.deriveMessages !== 'function') return undefined
    const messages = session.deriveMessages()
    if (!Array.isArray(messages)) return undefined
    const parts = []
    for (const message of messages) {
      const text = workspaceInstructionsTextFromMessage(message)
      if (text !== undefined) parts.push(text)
    }
    if (parts.length === 0) return undefined
    const text = parts.join('\n\n')
    return text.length > MAX_WORKSPACE_INSTRUCTIONS_CHARS
      ? `${text.slice(0, MAX_WORKSPACE_INSTRUCTIONS_CHARS)}…`
      : text
  } catch (error) {
    console.warn('prompt-polish: could not read workspace instructions:', error instanceof Error ? error.message : String(error))
  }
  return undefined
}

/**
 * Find the workspace root the way DSH's agent-instructions loader does: the
 * nearest ancestor directory containing a `.git` marker, or the cwd itself.
 * @param {string} start - absolute directory path.
 * @returns {Promise<string>} absolute project root.
 */
async function findWorkspaceRoot(start) {
  let current = path.resolve(start)
  for (;;) {
    try {
      await stat(path.join(current, '.git'))
      return current
    } catch {
      const parent = path.dirname(current)
      if (parent === current) return path.resolve(start)
      current = parent
    }
  }
}

/**
 * Read the conventional AGENTS.md-compatible instruction files for one directory.
 * @param {string} cwd - Session working directory.
 * @returns {Promise<string | undefined>} combined instruction text when any file exists.
 */
export async function readWorkspaceInstructionsFromDirectory(cwd) {
  if (typeof cwd !== 'string' || cwd.trim() === '') return undefined
  try {
    const start = path.resolve(cwd)
    const root = await findWorkspaceRoot(start)
    const directories = []
    let current = start
    for (;;) {
      directories.push(current)
      if (current === root) break
      const parent = path.dirname(current)
      if (parent === current) break
      current = parent
    }
    directories.reverse()
    const seen = new Set()
    const parts = []
    for (const directory of directories) {
      for (const name of WORKSPACE_INSTRUCTION_FILE_NAMES) {
        const file = path.join(directory, name)
        let content
        try {
          const info = await stat(file)
          if (!info.isFile() || info.size > MAX_WORKSPACE_INSTRUCTION_FILE_BYTES) continue
          content = await readFile(file, 'utf8')
        } catch {
          continue
        }
        const trimmed = content.trim()
        if (trimmed === '' || seen.has(trimmed)) continue
        seen.add(trimmed)
        const display = path.relative(root, file).split(path.sep).join('/')
        parts.push(`Instructions from: ${display}\n\n${content}`)
      }
    }
    const text = parts.join('\n\n').trim()
    if (text === '') return undefined
    return text.length > MAX_WORKSPACE_INSTRUCTIONS_CHARS
      ? `${text.slice(0, MAX_WORKSPACE_INSTRUCTIONS_CHARS)}…`
      : text
  } catch (error) {
    console.warn('prompt-polish: could not read AGENTS.md:', error instanceof Error ? error.message : String(error))
  }
  return undefined
}

/**
 * Read the workspace instructions for a Session: first the loaded
 * `agent-instructions` messages, then (for a Session that has not reached a
 * model step yet) the conventional files in its working directory.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {unknown} sessionId - Session id supplied by the optimize request.
 * @returns {Promise<string | undefined>} workspace instruction text.
 */
export async function workspaceInstructionsForSession(ctx, sessionId) {
  const fromSession = sessionWorkspaceInstructions(ctx, sessionId)
  if (fromSession !== undefined) return fromSession
  if (typeof sessionId !== 'string' || sessionId === '' || ctx === undefined || ctx === null || typeof ctx.get !== 'function') return undefined
  try {
    const sessions = ctx.get('sessions')
    const session = sessions !== undefined && sessions !== null && typeof sessions.get === 'function'
      ? sessions.get(sessionId)
      : undefined
    let cwd
    const workingDirectory = ctx.get('workingDirectory')
    if (workingDirectory !== undefined && workingDirectory !== null && typeof workingDirectory.get === 'function' && session !== undefined) {
      cwd = workingDirectory.get(session)
    }
    if (typeof cwd !== 'string' || cwd === '') {
      cwd = session !== undefined && session !== null && session.header !== undefined && session.header !== null
        ? session.header.cwd
        : undefined
    }
    if (typeof cwd === 'string' && cwd !== '') return await readWorkspaceInstructionsFromDirectory(cwd)
  } catch (error) {
    console.warn('prompt-polish: could not read the session working directory:', error instanceof Error ? error.message : String(error))
  }
  return undefined
}

/**
 * Normalize one stored settings object to the settings shape used by the channel.
 * @param {unknown} value - parsed settings file value.
 * @returns {{ template?: string, readSummary: boolean, readAgents: boolean }} normalized settings.
 */
export function normalizeSettings(value) {
  const source = value !== null && typeof value === 'object' ? value : {}
  return {
    template: typeof source.template === 'string' && source.template.trim() !== '' ? source.template : undefined,
    readSummary: source.readSummary === true,
    readAgents: source.readAgents === undefined ? true : source.readAgents === true,
  }
}

/**
 * Create the lazy settings store for one plugin data directory.
 * @returns {{ dir: string, file: string, load: () => Promise<{ template?: string, readSummary: boolean, readAgents: boolean }>, save: (template: string | null, readSummary?: boolean, readAgents?: boolean) => Promise<void> }} store.
 */
export function createSettingsStore() {
  const dir = dataDirectory()
  const file = path.join(dir, 'settings.json')
  let loaded
  let loading
  const load = async () => {
    if (loaded !== undefined) return loaded
    if (loading === undefined) {
      loading = (async () => {
        try {
          const text = await readFile(file, 'utf8')
          const parsed = JSON.parse(text)
          loaded = normalizeSettings(parsed)
        } catch (error) {
          if (error !== null && typeof error === 'object' && error.code !== 'ENOENT') {
            console.warn('prompt-polish: could not read settings; using defaults:', error instanceof Error ? error.message : String(error))
          }
          loaded = normalizeSettings(undefined)
        }
        return loaded
      })()
    }
    return loading
  }
  const save = async (template, readSummary = false, readAgents = true) => {
    await mkdir(dir, { recursive: true })
    const value = typeof template === 'string' && template.trim() !== '' ? template : null
    const flag = readSummary === true
    const readAgentsFlag = readAgents === true
    await writeFile(file, `${JSON.stringify({ template: value, readSummary: flag, readAgents: readAgentsFlag }, null, 2)}\n`, 'utf8')
    loaded = { template: value === null ? undefined : value, readSummary: flag, readAgents: readAgentsFlag }
    loading = undefined
  }
  return { dir, file, load, save }
}

/**
 * Write the activation status file used for local diagnostics.
 * @param {{ dir: string }} store - settings store.
 * @param {string[]} steps - completed activation steps.
 * @returns {Promise<void>} completion.
 */
async function writeStatus(store, steps) {
  try {
    await mkdir(store.dir, { recursive: true })
    await writeFile(path.join(store.dir, 'status.json'), `${JSON.stringify({
      at: new Date().toISOString(),
      channel: ROUTE,
      settingsFile: store.file,
      steps,
    }, null, 2)}\n`, 'utf8')
  } catch (error) {
    console.warn('prompt-polish: could not write status file:', error instanceof Error ? error.message : String(error))
  }
}

/**
 * Read and parse a JSON request body with a hard byte bound.
 * @param {import('node:http').IncomingMessage} req - request.
 * @param {number} limit - maximum bytes.
 * @returns {Promise<Record<string, unknown>>} parsed object.
 */
function readJsonBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    req.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > limit) {
        fail(new ChannelError(413, 'body-too-large', '请求内容过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim()
        const value = text === '' ? {} : JSON.parse(text)
        if (value === null || typeof value !== 'object' || Array.isArray(value)) {
          reject(new ChannelError(400, 'invalid-body', '请求内容必须是 JSON 对象'))
          return
        }
        resolve(value)
      } catch {
        reject(new ChannelError(400, 'invalid-json', '请求内容不是合法 JSON'))
      }
    })
    req.on('error', (error) => fail(error))
    req.on('aborted', () => fail(new ChannelError(499, 'request-aborted', '请求已取消')))
  })
}

/**
 * Send one JSON response unless headers are already committed.
 * @param {import('node:http').ServerResponse} res - response.
 * @param {number} status - HTTP status.
 * @param {Record<string, unknown>} body - JSON payload.
 */
function sendJson(res, status, body) {
  if (res.headersSent) {
    res.end()
    return
  }
  const data = Buffer.from(JSON.stringify(body), 'utf8')
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(data.length),
    'cache-control': 'no-store',
  })
  res.end(data)
}

/**
 * Resolve DSH's configured default model.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @returns {{ provider: string, model: string, reasoningEffort?: string } | undefined} selection.
 */
function currentModelSelection(ctx) {
  const defaults = ctx.get('agentDefaultModel')
  if (defaults === undefined || defaults === null || typeof defaults.currentSelection !== 'function') return undefined
  return defaults.currentSelection()
}

/**
 * Send one model request and return the text blocks.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {{ provider: string, model: string, reasoningEffort?: string }} selection - model route.
 * @param {string} template - optimization template.
 * @param {string} prompt - original draft.
 * @param {string | undefined} summary - latest compaction summary, when reading summaries is enabled.
 * @param {string | undefined} workspaceInstructions - workspace instructions (AGENTS.md), when reading them is enabled.
 * @param {string} sessionId - owning Session id, when available.
 * @param {AbortSignal} signal - request cancellation.
 * @returns {Promise<string>} optimized prompt text.
 */
async function generateOptimizedPrompt(ctx, selection, template, prompt, summary, workspaceInstructions, sessionId, signal) {
  const llm = ctx.get('llm')
  if (llm === undefined || llm === null || typeof llm.stream !== 'function') {
    throw new ChannelError(503, 'llm-unavailable', '当前环境没有可用的模型服务')
  }
  const templateInput = renderTemplate(template, prompt)
  const context = []
  if (workspaceInstructions !== undefined) {
    context.push(`Workspace instructions for this workspace (background context only; use them as guidance when applicable):\n<workspace-instructions>\n${workspaceInstructions}\n</workspace-instructions>`)
  }
  if (summary !== undefined) {
    context.push(`Conversation summary from an earlier compacted part of this session (background context only, may be incomplete):\n<conversation-summary>\n${summary}\n</conversation-summary>`)
  }
  context.push(templateInput)
  const input = context.join('\n\n')
  const messages = [{
    role: 'user',
    content: [{ type: 'text', text: input }],
  }]
  let output = ''
  let finishKind = 'none'
  let finishDetail = ''
  try {
    const stream = llm.stream({
      provider: selection.provider,
      model: selection.model,
      ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
      toolChoice: 'none',
      messages,
      ...(typeof sessionId === 'string' && sessionId !== '' ? { sessionId } : {}),
      signal,
    })
    for await (const chunk of stream) {
      if (chunk === null || typeof chunk !== 'object') continue
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
        output += chunk.text
      } else if (chunk.type === 'finish') {
        const reason = chunk.reason
        if (reason !== null && typeof reason === 'object' && reason.kind === 'error') {
          throw new Error(reason.failure?.message ?? '模型请求失败')
        }
        if (reason !== null && typeof reason === 'object' && reason.kind === 'aborted') {
          throw new Error('模型请求已取消')
        }
        const rawKind = typeof reason === 'string'
          ? reason
          : reason !== null && typeof reason === 'object' && typeof reason.kind === 'string'
            ? reason.kind
            : ''
        finishKind = rawKind.toLowerCase().replace(/_/g, '-') || 'unknown'
        finishDetail = finishKind
      }
    }
  } catch (error) {
    if (error instanceof ChannelError) throw error
    const message = error instanceof Error ? error.message : String(error)
    throw new ChannelError(502, 'llm-failed', `模型调用失败：${message}`)
  }
  const cleaned = cleanOutput(output)
  if (!COMPLETE_FINISH_KINDS.has(finishKind) && finishKind !== 'none') {
    throw new ChannelError(502, 'llm-incomplete', `模型未完整返回（${finishDetail}），已丢弃部分结果`)
  }
  if (cleaned === '') throw new ChannelError(502, 'empty-result', '模型没有返回优化结果')
  return cleaned
}

/**
 * Handle one request on the package channel.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 * @param {ReturnType<typeof createSettingsStore>} store - settings store.
 * @param {import('node:http').IncomingMessage} req - request.
 * @param {import('node:http').ServerResponse} res - response.
 * @returns {Promise<void>} completion.
 */
async function handleRequest(ctx, store, req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const endpoint = url.pathname.startsWith(ROUTE) ? url.pathname.slice(ROUTE.length) || '/' : '/'
  try {
    if (req.method === 'GET' && endpoint === '/settings') {
      const settings = await store.load()
      const locale = resolveLocale(url.searchParams.get('locale'))
      const selection = currentModelSelection(ctx)
      sendJson(res, 200, {
        ok: true,
        template: templateFor(settings, locale),
        defaultTemplate: templateFor(undefined, locale),
        customized: settings.template !== undefined,
        readSummary: settings.readSummary === true,
        readAgents: settings.readAgents === true,
        model: selection === undefined ? null : { provider: selection.provider, model: selection.model },
      })
      return
    }
    if (req.method === 'POST' && endpoint === '/settings') {
      const body = await readJsonBody(req, MAX_BODY_BYTES)
      const current = await store.load()
      const template = body.template === undefined ? (current.template ?? '') : body.template
      if (typeof template !== 'string') throw new ChannelError(400, 'invalid-template', '模板必须是字符串')
      if (template.length > MAX_TEMPLATE_CHARS) throw new ChannelError(413, 'template-too-long', `模板不能超过 ${MAX_TEMPLATE_CHARS} 个字符`)
      let readSummary = current.readSummary
      if (body.readSummary !== undefined) {
        if (typeof body.readSummary !== 'boolean') throw new ChannelError(400, 'invalid-read-summary', '读取摘要设置必须是布尔值')
        readSummary = body.readSummary
      }
      let readAgents = current.readAgents
      if (body.readAgents !== undefined) {
        if (typeof body.readAgents !== 'boolean') throw new ChannelError(400, 'invalid-read-agents', '读取 AGENTS.md 设置必须是布尔值')
        readAgents = body.readAgents
      }
      await store.save(template.trim() === '' ? null : template, readSummary, readAgents)
      const locale = resolveLocale(body.locale)
      sendJson(res, 200, {
        ok: true,
        template: templateFor({ template: template.trim() === '' ? undefined : template }, locale),
        defaultTemplate: templateFor(undefined, locale),
        customized: template.trim() !== '',
        readSummary,
        readAgents,
      })
      return
    }
    if (req.method === 'POST' && endpoint === '/optimize') {
      const body = await readJsonBody(req, MAX_BODY_BYTES)
      const prompt = typeof body.text === 'string' ? body.text.trim() : ''
      if (prompt === '') throw new ChannelError(400, 'empty-prompt', '请先输入要优化的提示词')
      if (prompt.length > MAX_PROMPT_CHARS) throw new ChannelError(413, 'prompt-too-long', `提示词不能超过 ${MAX_PROMPT_CHARS} 个字符`)
      const locale = resolveLocale(body.locale)
      const settings = await store.load()
      const summary = settings.readSummary === true ? latestCompactionSummary(ctx, body.sessionId) : undefined
      const workspaceInstructions = settings.readAgents === true ? await workspaceInstructionsForSession(ctx, body.sessionId) : undefined
      const selection = currentModelSelection(ctx)
      if (selection === undefined) throw new ChannelError(503, 'no-default-model', 'DSH 尚未配置默认模型')
      const controller = new AbortController()
      const onAborted = () => controller.abort(new Error('request aborted'))
      const onClose = () => controller.abort(new Error('response closed'))
      req.once('aborted', onAborted)
      res.once('close', onClose)
      const timeout = setTimeout(() => controller.abort(new Error('model request timed out')), LLM_TIMEOUT_MS)
      try {
        const text = await generateOptimizedPrompt(ctx, selection, templateFor(settings, locale), prompt, summary, workspaceInstructions, body.sessionId, controller.signal)
        sendJson(res, 200, {
          ok: true,
          text,
          model: { provider: selection.provider, model: selection.model },
        })
      } finally {
        clearTimeout(timeout)
        req.off('aborted', onAborted)
        res.off('close', onClose)
      }
      return
    }
    if (req.method === 'GET' && endpoint === '/health') {
      const selection = currentModelSelection(ctx)
      sendJson(res, 200, {
        ok: true,
        channel: ROUTE,
        settingsFile: store.file,
        model: selection === undefined ? null : { provider: selection.provider, model: selection.model },
      })
      return
    }
    throw new ChannelError(404, 'not-found', `未知接口：${req.method ?? 'GET'} ${url.pathname}`)
  } catch (error) {
    const status = error instanceof ChannelError ? error.status : 500
    const code = error instanceof ChannelError ? error.code : 'internal-error'
    const message = error instanceof Error ? error.message : String(error)
    if (status === 500) console.error('prompt-polish: request failed:', error)
    sendJson(res, status, { ok: false, error: { code, message } })
  }
}

/**
 * Register the package HTTP channel on the Host web server.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
export function apply(ctx) {
  const store = createSettingsStore()
  const webServer = ctx.get('webServer')
  if (webServer === undefined || webServer === null || typeof webServer.register !== 'function') {
    console.warn('prompt-polish: webServer is unavailable; the prompt polish button will not work')
    return
  }
  ctx.effect(() => webServer.register({
    kind: 'prefix',
    path: ROUTE,
    auth: 'required',
    handler: (req, res) => handleRequest(ctx, store, req, res),
  }), 'prompt-polish: package channel')
  void writeStatus(store, [`已注册 RPC 通道 ${ROUTE}`])
}
