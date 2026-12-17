/**
 * Prompt polish — browser half.
 *
 * Registers the button below the composer (dock) and the button used by the
 * empty "hero" composer. The button only reads and writes the existing draft
 * through the standard `useInput` / `inputActions` seats. Template editing and
 * model calls use the package-private HTTP channel owned by this bundle's Host
 * half, which in turn uses DSH's configured default model.
 */
window.__ModuleLoader__.load({
  id: 'dsh-prompt-polish-newz-max',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement

    const API_BASE = '/dsh-prompt-polish'
    const NS = 'promptPolish'

    const EN = {
      optimize: 'Polish prompt',
      optimizing: 'Polishing…',
      cancelOptimize: 'Cancel polish',
      optimizeHint: 'Rewrite the current draft with the default DSH model',
      emptyHint: 'Type a prompt first',
      chipsHint: 'The draft contains references or commands; polish is unavailable',
      template: 'Prompt template',
      templateHint: 'Use {{prompt}} where the original draft should be inserted.',
      missingPlaceholder: 'No {{prompt}} placeholder: the draft will be appended at the end.',
      readSummary: 'Read conversation summary',
      readSummaryHint: 'Off by default. When on, adds the latest compacted summary of this conversation as background context for the model.',
      readAgents: 'Read AGENTS.md',
      readAgentsHint: 'On by default. When on, adds the workspace instructions (AGENTS.md) of this workspace as background context for the model.',
      templatePlaceholder: 'Optimization template…',
      save: 'Save',
      saving: 'Saving…',
      retry: 'Retry',
      cancel: 'Cancel',
      close: 'Close',
      reset: 'Use default template',
      saved: 'Saved',
      chars: '{count} characters',
      model: 'Model: {model}',
      loadFailed: 'Could not load the template',
      saveFailed: 'Could not save the template',
      changed: 'The draft changed while polishing; the result was not applied.',
      failed: 'Prompt polish failed',
    }

    const ZH = {
      optimize: '优化提示词',
      optimizing: '正在优化…',
      cancelOptimize: '取消优化',
      optimizeHint: '使用 DSH 默认模型改写当前草稿',
      emptyHint: '请先输入提示词',
      chipsHint: '草稿包含引用或命令，暂不支持优化',
      template: '提示词模板',
      templateHint: '使用 {{prompt}} 表示原始提示词插入的位置。',
      missingPlaceholder: '模板中没有 {{prompt}}，优化时会自动把原始提示词附在末尾。',
      readSummary: '读取会话摘要',
      readSummaryHint: '默认关闭。开启后，会把当前会话最新的压缩摘要作为背景上下文提供给模型。',
      readAgents: '读取 AGENTS.md',
      readAgentsHint: '默认开启。开启后，会把当前工作区的 AGENTS.md 工作区指令作为背景上下文提供给模型。',
      templatePlaceholder: '优化提示词所用的模板…',
      save: '保存',
      saving: '保存中…',
      retry: '重试',
      cancel: '取消',
      close: '关闭',
      reset: '使用默认模板',
      saved: '已保存',
      chars: '{count} 个字符',
      model: '使用模型：{model}',
      loadFailed: '读取模板失败',
      saveFailed: '保存模板失败',
      changed: '优化期间草稿已改变，本次结果未覆盖新草稿。',
      failed: '提示词优化失败',
    }

    const STYLE = `
.pp-bar{display:flex;align-items:center;justify-content:center;gap:8px;padding-top:2px;font-size:12px;line-height:20px;color:var(--dsw-alias-label-secondary,var(--dsw-alias-label-primary));min-width:0;}
.pp-bar.pp-hero{display:none;order:1;padding-top:0;}
[data-phase='hero'] .pp-bar.pp-hero,[data-content-phase='hero'] .pp-bar.pp-hero{display:flex;}
.pp-btn{display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;border:none;background:transparent;color:var(--dsw-alias-label-secondary,var(--dsw-alias-label-primary));border-radius:var(--dsw-radius-sm,6px);padding:1px 8px;font:inherit;line-height:inherit;white-space:nowrap;cursor:pointer;}
.pp-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-primary);}
.pp-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;}
.pp-btn:disabled{opacity:.55;cursor:default;}
.pp-btn svg{width:14px;height:14px;flex:none;}
.pp-icon-btn{padding:1px 6px;}
.pp-error{max-width:min(420px,45vw);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px;}
.pp-spin{animation:pp-spin .9s linear infinite;}
@keyframes pp-spin{to{transform:rotate(360deg);}}
.pp-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(0,0,0,.38);}
.pp-modal{box-sizing:border-box;display:flex;flex-direction:column;gap:12px;width:min(720px,100%);max-height:min(86vh,760px);padding:20px;background:var(--dsw-alias-bg-overlay,var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg,14px);box-shadow:0 24px 64px rgba(0,0,0,.32);}
.pp-modal-head{display:flex;align-items:flex-start;gap:12px;}
.pp-modal-titles{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1;}
.pp-modal-title{font-size:15px;font-weight:600;line-height:22px;}
.pp-modal-sub{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,var(--dsw-alias-label-primary));}
.pp-close{flex:none;width:26px;height:26px;border:none;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary,var(--dsw-alias-label-primary));font-size:18px;line-height:26px;cursor:pointer;padding:0;}
.pp-close:hover{background:var(--dsw-alias-interactive-bg-hover,var(--dsw-alias-bg-layer-2));color:var(--dsw-alias-label-primary);}
.pp-textarea{box-sizing:border-box;flex:1;min-height:280px;max-height:52vh;resize:vertical;width:100%;padding:12px;border:1px solid var(--dsw-alias-border-l2,var(--dsw-alias-border-l1));border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:13px/1.65 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;outline:none;}
.pp-textarea:focus{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 2px var(--dsw-alias-brand-primary);}
.pp-modal-meta{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,var(--dsw-alias-label-primary));}
.pp-check{display:flex;align-items:flex-start;gap:8px;font-size:13px;line-height:18px;cursor:pointer;}
.pp-check input{width:14px;height:14px;margin:3px 0 0;flex:none;accent-color:var(--dsw-alias-brand-primary);}
.pp-check-text{display:flex;flex-direction:column;gap:2px;min-width:0;}
.pp-check-sub{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,var(--dsw-alias-label-primary));}
.pp-modal-note{font-size:12px;line-height:18px;color:var(--dsw-alias-state-warn-primary);}
.pp-modal-error{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary);}
.pp-modal-saved{font-size:12px;line-height:18px;color:var(--dsw-alias-state-success-primary);}
.pp-modal-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;}
.pp-secondary{border:1px solid var(--dsw-alias-border-l1);padding:5px 12px;font-size:13px;}
.pp-primary{background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);padding:5px 14px;font-size:13px;}
.pp-primary:hover:not(:disabled){background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);filter:brightness(1.05);}
@media (max-width:560px){.pp-overlay{padding:12px;}.pp-modal{padding:16px;max-height:90vh;}.pp-textarea{min-height:220px;}.pp-modal-actions{justify-content:stretch;}.pp-modal-actions .pp-btn{flex:1;justify-content:center;}}
`

    let settingsRequest
    let settingsLocale

    /**
     * Request JSON from the package channel and normalize failures.
     * @param {string} path - channel path.
     * @param {RequestInit} [options] - fetch options.
     * @returns {Promise<any>} parsed success payload.
     */
    async function requestJson(path, options) {
      const init = options === undefined ? {} : options
      let response
      try {
        response = await fetch(API_BASE + path, {
          cache: 'no-store',
          ...init,
          headers: {
            ...(init.method === undefined ? {} : { 'content-type': 'application/json' }),
            ...(init.headers === undefined ? {} : init.headers),
          },
        })
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') throw error
        throw new Error('无法连接提示词优化服务')
      }
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = undefined
      }
      if (!response.ok) {
        const message = payload !== null && payload !== undefined && payload.error !== undefined && typeof payload.error.message === 'string'
          ? payload.error.message
          : `HTTP ${response.status}`
        throw new Error(message)
      }
      if (payload === null || payload === undefined || payload.ok === false) {
        const message = payload !== null && payload !== undefined && payload.error !== undefined && typeof payload.error.message === 'string'
          ? payload.error.message
          : '请求失败'
        throw new Error(message)
      }
      return payload
    }

    /**
     * Load settings once per locale; components in both composer slots share
     * the same request instead of issuing one each.
     * @param {'zh' | 'en'} locale - template locale.
     * @returns {Promise<any>} settings payload.
     */
    function loadSettings(locale) {
      if (settingsRequest === undefined || settingsLocale !== locale) {
        settingsLocale = locale
        const request = requestJson(`/settings?locale=${encodeURIComponent(locale)}`)
        settingsRequest = request
        request.catch(() => {
          if (settingsRequest === request) {
            settingsRequest = undefined
            settingsLocale = undefined
          }
        })
      }
      return settingsRequest
    }

    /** Catch a slot-render failure and show a visible fallback instead of a blank entry. */
    class ErrorBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error, info) {
        console.error('prompt-polish: slot render failed:', error, info)
      }

      render() {
        if (this.state.error !== null) {
          return h('span', { className: 'pp-error', role: 'alert' }, `提示词优化按钮加载失败：${String(this.state.error)}`)
        }
        return this.props.children
      }
    }

    /** Drop the shared settings cache after a save. */
    function invalidateSettings() {
      settingsRequest = undefined
      settingsLocale = undefined
    }

    /** Four-point sparkle icon. */
    function SparkleIcon() {
      return h('svg', { viewBox: '0 0 16 16', 'aria-hidden': true },
        h('path', {
          d: 'M8 1.4l1.35 3.95L13.4 6.7l-4.05 1.35L8 12 6.65 8.05 2.6 6.7l4.05-1.35L8 1.4Z',
          fill: 'currentColor',
        }),
        h('path', {
          d: 'M12.7 9.9l.7 1.9 1.9.7-1.9.7-.7 1.9-.7-1.9-1.9-.7 1.9-.7.7-1.9Z',
          fill: 'currentColor',
          opacity: '0.72',
        }))
    }

    /** Sliders glyph opening the template editor. */
    function SlidersIcon() {
      return h('svg', { viewBox: '0 0 16 16', 'aria-hidden': true },
        h('path', {
          d: 'M2.2 5h2.1M8.4 5h5.4M2.2 11h4.3M10.2 11h3.6',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: '1.3',
          strokeLinecap: 'round',
        }),
        h('circle', { cx: '6.4', cy: '5', r: '1.7', fill: 'none', stroke: 'currentColor', strokeWidth: '1.3' }),
        h('circle', { cx: '8.2', cy: '11', r: '1.7', fill: 'none', stroke: 'currentColor', strokeWidth: '1.3' }))
    }

    /** Indeterminate progress ring. */
    function Spinner() {
      return h('svg', { className: 'pp-spin', viewBox: '0 0 16 16', 'aria-hidden': true },
        h('circle', {
          cx: 8,
          cy: 8,
          r: 6,
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeDasharray: '26 12',
          strokeLinecap: 'round',
        }))
    }

    /**
     * Resolve the active locale without assuming the locale service shape in
     * the component; the slot injects the service, and the document language
     * is the fallback.
     * @param {any} locale - injected locale service.
     * @returns {'zh' | 'en'} template locale.
     */
    function localeOf(locale) {
      let active
      try {
        if (locale !== undefined && locale !== null && typeof locale.getLocale === 'function') {
          active = locale.getLocale().active
        }
      } catch {
        active = undefined
      }
      if (typeof active !== 'string') {
        active = typeof document !== 'undefined' ? document.documentElement.lang : 'en'
      }
      return typeof active === 'string' && active.toLowerCase().startsWith('zh') ? 'zh' : 'en'
    }

    /**
     * The button row and template dialog.
     * @param {any} props - slot props plus injected locale and display mode.
     */
    function PromptPolish(props) {
      const t = typeof props.t === 'function' ? props.t : key => key
      const mode = props.mode === 'hero' ? 'hero' : 'dock'
      const useInput = props.useInput
      const inputActions = props.inputActions
      const input = useInput(state => state)
      const draft = input === undefined || input === null ? '' : input.draft
      const phase = input === undefined || input === null ? 'plain' : input.phase
      const localeTag = localeOf(props.locale)
      const draftRef = React.useRef(draft)
      draftRef.current = draft
      const [status, setStatus] = React.useState('idle')
      const [error, setError] = React.useState(null)
      const [settingsOpen, setSettingsOpen] = React.useState(false)
      const [templateDraft, setTemplateDraft] = React.useState('')
      const [defaultTemplate, setDefaultTemplate] = React.useState('')
      const [readSummary, setReadSummary] = React.useState(false)
      const [readAgents, setReadAgents] = React.useState(true)
      const [settingsError, setSettingsError] = React.useState(null)
      const [settingsErrorKind, setSettingsErrorKind] = React.useState(null)
      const [saving, setSaving] = React.useState(false)
      const [saved, setSaved] = React.useState(false)
      const [model, setModel] = React.useState(null)
      const abortRef = React.useRef(null)
      const textareaRef = React.useRef(null)
      const settingsButtonRef = React.useRef(null)
      const modalRef = React.useRef(null)
      const rootRef = React.useRef(null)

      const focusTemplateButton = () => {
        const button = settingsButtonRef.current
        if (button !== null) setTimeout(() => { button.focus() }, 0)
      }

      /** Whether the surrounding composer seat contains an atomic quote node. */
      const composerHasQuote = () => {
        const root = rootRef.current
        if (root === null) return false
        const seat = root.closest('[data-composer-seat]')
        return seat !== null && seat.querySelector('[data-composer-quote]') !== null
      }

      React.useEffect(() => {
        let cancelled = false
        loadSettings(localeTag).then(
          value => {
            if (cancelled) return
            setModel(value.model ?? null)
          },
          () => {},
        )
        return () => { cancelled = true }
      }, [localeTag])

      React.useEffect(() => () => {
        if (abortRef.current !== null) abortRef.current.abort()
      }, [])

      React.useEffect(() => {
        if (!settingsOpen) return undefined
        let cancelled = false
        setSettingsError(null)
        setSettingsErrorKind(null)
        setSaved(false)
        loadSettings(localeTag).then(
          value => {
            if (cancelled) return
            setTemplateDraft(value.template ?? '')
            setDefaultTemplate(value.defaultTemplate ?? '')
            setReadSummary(value.readSummary === true)
            setReadAgents(value.readAgents !== false)
            setModel(value.model ?? null)
          },
          reason => {
            if (!cancelled) {
              setSettingsError(reason instanceof Error ? reason.message : t('loadFailed'))
              setSettingsErrorKind('load')
            }
          },
        )
        const focusTimer = setTimeout(() => { textareaRef.current?.focus() }, 0)
        const onKeyDown = event => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            setSettingsOpen(false)
            focusTemplateButton()
            return
          }
          if (event.key !== 'Tab') return
          const dialog = modalRef.current
          if (dialog === null) return
          const focusables = [...dialog.querySelectorAll('button, textarea, input, select, [href], [tabindex]:not([tabindex="-1"])')]
            .filter(element => element instanceof HTMLElement && !element.hasAttribute('disabled'))
          if (focusables.length === 0) return
          const first = focusables[0]
          const last = focusables[focusables.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          cancelled = true
          clearTimeout(focusTimer)
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [settingsOpen, localeTag])

      const busy = status === 'loading'
      const empty = draft.trim() === ''
      const hasReferences = input !== undefined && input !== null
        && Array.isArray(input.occurrences) && input.occurrences.length > 0
      const hasQuoteNode = composerHasQuote()
      const hasQuote = hasQuoteNode || /(^|\n)[ \t]*>/.test(draft)
      const hasStructuredContent = hasReferences || hasQuote
      const title = busy
        ? t('optimizing')
        : hasStructuredContent
          ? t('chipsHint')
          : empty
            ? t('emptyHint')
            : model !== null && model.model !== undefined
              ? `${t('optimizeHint')}（${model.provider}/${model.model}）`
              : t('optimizeHint')

      const onOptimize = React.useCallback(() => {
        const originalDraft = draftRef.current
        const text = originalDraft.trim()
        const state = input
        const hasRefs = state !== undefined && state !== null && Array.isArray(state.occurrences) && state.occurrences.length > 0
        const quotePresent = composerHasQuote() || /(^|\n)[ \t]*>/.test(originalDraft)
        if (text === '' || busy || hasRefs || quotePresent || phase !== 'plain') return
        setError(null)
        setStatus('loading')
        const controller = new AbortController()
        abortRef.current = controller
        requestJson('/optimize', {
          method: 'POST',
          body: JSON.stringify({ text, locale: localeTag, sessionId: props.sessionId }),
          signal: controller.signal,
        }).then(
          value => {
            if (controller.signal.aborted) return
            if (draftRef.current !== originalDraft) {
              setStatus('idle')
              setError(t('changed'))
              return
            }
            if (inputActions !== undefined && inputActions !== null && typeof inputActions.setDraft === 'function') {
              inputActions.setDraft(value.text)
            }
            if (value.model !== undefined) setModel(value.model)
            setStatus('idle')
          },
          reason => {
            if (controller.signal.aborted) return
            setStatus('idle')
            setError(reason instanceof Error && reason.message !== '' ? reason.message : t('failed'))
          },
        ).finally(() => {
          if (abortRef.current === controller) abortRef.current = null
        })
      }, [busy, phase, input, localeTag, props.sessionId, inputActions, t])

      const onCancel = React.useCallback(() => {
        const controller = abortRef.current
        if (controller !== null) controller.abort()
        abortRef.current = null
        setStatus('idle')
        setError(null)
      }, [])

      const onSave = React.useCallback(() => {
        setSaving(true)
        setSettingsError(null)
        setSettingsErrorKind(null)
        setSaved(false)
        requestJson('/settings', {
          method: 'POST',
          body: JSON.stringify({ template: templateDraft, readSummary, readAgents, locale: localeTag }),
        }).then(
          value => {
            invalidateSettings()
            setTemplateDraft(value.template ?? '')
            setDefaultTemplate(value.defaultTemplate ?? '')
            setReadSummary(value.readSummary === true)
            setReadAgents(value.readAgents !== false)
            setSaved(true)
          },
          reason => {
            setSettingsError(reason instanceof Error && reason.message !== '' ? reason.message : t('saveFailed'))
            setSettingsErrorKind('save')
          },
        ).finally(() => { setSaving(false) })
      }, [templateDraft, readSummary, readAgents, localeTag, t])

      const onReset = React.useCallback(() => {
        setTemplateDraft(defaultTemplate)
        setSettingsError(null)
        setSettingsErrorKind(null)
        setSaved(false)
      }, [defaultTemplate])

      const onRetrySettings = React.useCallback(() => {
        invalidateSettings()
        setSettingsError(null)
        setSettingsErrorKind(null)
        loadSettings(localeTag).then(
          value => {
            setTemplateDraft(value.template ?? '')
            setDefaultTemplate(value.defaultTemplate ?? '')
            setReadSummary(value.readSummary === true)
            setReadAgents(value.readAgents !== false)
            setModel(value.model ?? null)
          },
          reason => {
            setSettingsError(reason instanceof Error ? reason.message : t('loadFailed'))
            setSettingsErrorKind('load')
          },
        )
      }, [localeTag, t])

      const onClose = React.useCallback(() => {
        setSettingsOpen(false)
        focusTemplateButton()
      }, [])

      const modal = h('div', {
        ref: modalRef,
        className: 'pp-modal',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': t('template'),
        onMouseDown: event => event.stopPropagation(),
      },
      h('div', { className: 'pp-modal-head' },
        h('div', { className: 'pp-modal-titles' },
          h('div', { className: 'pp-modal-title' }, t('template')),
          h('div', { className: 'pp-modal-sub' }, t('templateHint'))),
        h('button', {
          type: 'button',
          className: 'pp-close',
          onClick: onClose,
          'aria-label': t('close'),
          title: t('close'),
        }, '×')),
      h('textarea', {
        ref: textareaRef,
        className: 'pp-textarea',
        value: templateDraft,
        onChange: event => {
          setTemplateDraft(event.target.value)
          setSaved(false)
        },
        spellCheck: false,
        placeholder: t('templatePlaceholder'),
        'aria-label': t('template'),
      }),
      h('div', { className: 'pp-modal-meta' },
        h('span', null, t('chars', { count: templateDraft.length })),
        model !== null && model.model !== undefined
          ? h('span', null, t('model', { model: `${model.provider}/${model.model}` }))
          : null),
      h('label', { className: 'pp-check' },
        h('input', {
          type: 'checkbox',
          checked: readSummary,
          onChange: event => {
            setReadSummary(event.target.checked)
            setSaved(false)
          },
        }),
        h('span', { className: 'pp-check-text' },
          h('span', null, t('readSummary')),
          h('span', { className: 'pp-check-sub' }, t('readSummaryHint')))),
      h('label', { className: 'pp-check' },
        h('input', {
          type: 'checkbox',
          checked: readAgents,
          onChange: event => {
            setReadAgents(event.target.checked)
            setSaved(false)
          },
        }),
        h('span', { className: 'pp-check-text' },
          h('span', null, t('readAgents')),
          h('span', { className: 'pp-check-sub' }, t('readAgentsHint')))),
      templateDraft !== '' && !templateDraft.includes('{{prompt}}')
        ? h('div', { className: 'pp-modal-note' }, t('missingPlaceholder'))
        : null,
      settingsError !== null ? h('div', { className: 'pp-modal-error', role: 'alert' }, settingsError) : null,
      saved ? h('div', { className: 'pp-modal-saved', role: 'status' }, t('saved')) : null,
      h('div', { className: 'pp-modal-actions' },
        settingsErrorKind === 'load' ? h('button', { type: 'button', className: 'pp-btn pp-secondary', onClick: onRetrySettings, disabled: saving }, t('retry')) : null,
        h('button', { type: 'button', className: 'pp-btn pp-secondary', onClick: onReset, disabled: saving }, t('reset')),
        h('button', { type: 'button', className: 'pp-btn pp-secondary', onClick: onClose, disabled: saving }, t('cancel')),
        h('button', {
          type: 'button',
          className: 'pp-btn pp-primary',
          onClick: onSave,
          disabled: saving || templateDraft.trim() === '',
        }, saving ? t('saving') : t('save'))))

      const dialog = settingsOpen
        ? ReactDOM.createPortal(
          h('div', {
            className: 'pp-overlay',
            onMouseDown: event => {
              if (event.target === event.currentTarget) onClose()
            },
          }, modal),
          document.body,
        )
        : null

      return h(React.Fragment, null,
        h('style', null, STYLE),
        h('div', { ref: rootRef, className: `pp-bar${mode === 'hero' ? ' pp-hero' : ''}`, 'data-prompt-polish': mode },
          h('button', {
            type: 'button',
            className: 'pp-btn',
            onClick: busy ? onCancel : onOptimize,
            disabled: busy ? false : (empty || hasStructuredContent || phase !== 'plain'),
            title: busy ? t('cancelOptimize') : title,
            'aria-label': busy ? t('cancelOptimize') : t('optimize'),
            'aria-busy': busy,
          },
          busy ? h(Spinner) : h(SparkleIcon),
          h('span', null, busy ? t('optimizing') : t('optimize'))),
          h('button', {
            type: 'button',
            className: 'pp-btn pp-icon-btn',
            ref: settingsButtonRef,
            onClick: () => setSettingsOpen(true),
            title: t('template'),
            'aria-label': t('template'),
          }, h(SlidersIcon)),
          error !== null ? h('span', { className: 'pp-error', role: 'alert', title: error }, error) : null),
        dialog,
      )
    }

    /** Composer-dock entry (active conversations). */
    function PromptPolishDock(props) {
      return h(ErrorBoundary, null, h(PromptPolish, { ...props, mode: 'dock' }))
    }

    /** Hero-composer entry; CSS reorders it below the input card and hides it outside the hero phase. */
    function PromptPolishHero(props) {
      return h(ErrorBoundary, null, h(PromptPolish, { ...props, mode: 'hero' }))
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, 'en', EN), 'prompt-polish: en locale')
        ctx.effect(() => ctx.locale.register(NS, 'zh', ZH), 'prompt-polish: zh locale')
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'prompt-polish',
          order: 10,
          locale: NS,
          inject: () => ({ locale: ctx.locale }),
        }, PromptPolishDock))
        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'prompt-polish-hero',
          order: 30,
          locale: NS,
          inject: () => ({ locale: ctx.locale }),
        }, PromptPolishHero))
      },
    }
  },
})
