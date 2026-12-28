window.__ModuleLoader__.load({
  id: 'dsh-skillbox',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useRef } = React

    const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

    // DS Bot (Bot mode) hides the DSH panel list with its own !important
    // stylesheet. While its team sidebar is mounted (.bt-side), keep only our
    // "技能" entry and the More menu visible, so the entry stays in the left
    // sidebar across mode switches; pinning/unpinning stays manual via More.
    const MODELESS_CSS = `
      body:has(.bt-side) nav[class*="_panelList"] { display: flex !important; flex-direction: column; }
      body:has(.bt-side) nav[class*="_panelList"] > :not(:has(button[aria-label="技能"])):not(:has(button[aria-haspopup="menu"])) { display: none !important; }
    `

    const CSS = `
      .sbx-page { height: 100%; overflow: auto; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
      .sbx-inner { display: flex; flex-direction: column; gap: 14px; max-width: 880px; margin: 0 auto; padding: 28px 32px 56px; box-sizing: border-box; font-size: 13px; line-height: 1.55; }
      .sbx-head { display: flex; flex-direction: column; gap: 6px; }
      .sbx-head-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
      .sbx-title { display: flex; align-items: center; gap: 10px; margin: 0; }
      .sbx-title h1 { margin: 0; font-size: 20px; font-weight: 650; line-height: 1.3; }
      .sbx-title-icon { display: inline-flex; color: var(--dsw-alias-brand-primary); }
      .sbx-lead { margin: 0; color: var(--dsw-alias-label-secondary); }
      .sbx-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
      .sbx-btn { font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 6px 12px; line-height: 1.4; }
      .sbx-btn:hover { border-color: var(--dsw-alias-border-l2); }
      .sbx-btn:focus-visible, .sbx-input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
      .sbx-btn:disabled { opacity: .55; cursor: default; }
      .sbx-primary { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); font-weight: 600; }
      .sbx-small { padding: 3px 10px; font-size: 12px; }
      .sbx-danger { color: var(--dsw-alias-state-error-primary); }
      .sbx-msg { padding: 8px 12px; border-radius: 8px; border: 1px solid transparent; background: var(--dsw-alias-bg-layer-2); }
      .sbx-error { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
      .sbx-ok { border-color: var(--dsw-alias-state-success-primary); color: var(--dsw-alias-state-success-primary); }
      .sbx-busy { color: var(--dsw-alias-label-secondary); }
      .sbx-card { display: flex; flex-direction: column; gap: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 10px; padding: 12px 14px; }
      .sbx-card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
      .sbx-card-title { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; min-width: 0; }
      .sbx-card-title strong { font-size: 14px; word-break: break-word; }
      .sbx-card-actions { display: flex; gap: 6px; flex: none; }
      .sbx-tag { font-size: 11px; padding: 1px 7px; border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); }
      .sbx-desc { margin: 0; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; word-break: break-word; }
      .sbx-path { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
      .sbx-pre { margin: 2px 0 0; padding: 10px 12px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; white-space: pre-wrap; word-break: break-word; max-height: 360px; overflow: auto; }
      .sbx-empty { padding: 18px 14px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 10px; color: var(--dsw-alias-label-secondary); text-align: center; }
      .sbx-form { gap: 10px; }
      .sbx-field { display: flex; flex-direction: column; gap: 4px; }
      .sbx-field > span { font-size: 12px; color: var(--dsw-alias-label-secondary); }
      .sbx-input { font: inherit; width: 100%; box-sizing: border-box; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); padding: 7px 10px; }
      .sbx-textarea { resize: vertical; min-height: 120px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.5; }
      .sbx-form-foot { display: flex; gap: 8px; }
      .sbx-list { display: flex; flex-direction: column; gap: 10px; }
    `

    function api(path, options) {
      const init = Object.assign({ credentials: 'same-origin' }, options || {})
      return fetch('/api/skillbox' + path, init).then(async (response) => {
        let data = null
        try { data = await response.json() } catch (error) { data = null }
        if (!response.ok || (data && typeof data === 'object' && data.error)) {
          throw new Error((data && data.error) || ('请求失败（HTTP ' + response.status + '）'))
        }
        return data
      })
    }

    function toBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(reader.error || new Error('读取文件失败：' + file.name))
        reader.onload = () => {
          const bytes = new Uint8Array(reader.result)
          let binary = ''
          const chunk = 0x8000
          for (let index = 0; index < bytes.length; index += chunk) {
            binary += String.fromCharCode.apply(null, bytes.subarray(index, index + chunk))
          }
          resolve(btoa(binary))
        }
        reader.readAsArrayBuffer(file)
      })
    }

    async function filesToPayload(fileList) {
      const files = Array.from(fileList || [])
      const payload = []
      for (const file of files) {
        payload.push({
          path: file.webkitRelativePath || file.name,
          data: await toBase64(file),
        })
      }
      return payload
    }

    function FishIcon({ size = 16 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 20 20', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': true,
      },
        h('circle', { cx: 10, cy: 10, r: 8.4, strokeWidth: 1.3 }),
        h('path', { d: 'M2.4 10c2-3.1 5-4.4 7.9-4.4 2.6 0 4.8 1.4 6.2 3.4l1.9-1.7v5.4L16.5 11c-1.4 2-3.6 3.4-6.2 3.4C7.4 14.4 4.4 13.1 2.4 10Z' }),
        h('circle', { cx: 6.5, cy: 9.2, r: 1, fill: 'currentColor', stroke: 'none' }))
    }

    function SkillboxPage({ onClose }) {
      const [skills, setSkills] = useState([])
      const [root, setRoot] = useState('')
      const [loading, setLoading] = useState(true)
      const [busy, setBusy] = useState(false)
      const [opening, setOpening] = useState(false)
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const [expanded, setExpanded] = useState('')
      const [creating, setCreating] = useState(false)
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [content, setContent] = useState('')
      const folderRef = useRef(null)
      const fileRef = useRef(null)
      const openingRef = useRef(false)

      const reload = useCallback(async () => {
        setLoading(true)
        setError('')
        try {
          const data = await api('/list')
          setSkills(Array.isArray(data && data.skills) ? data.skills : [])
          setRoot(data && typeof data.root === 'string' ? data.root : '')
        } catch (failure) {
          setError((failure && failure.message) || String(failure))
        } finally {
          setLoading(false)
        }
      }, [])

      useEffect(() => { reload() }, [reload])

      const create = async () => {
        const skillName = name.trim()
        if (!NAME_PATTERN.test(skillName)) {
          setError('技能名称只能用小写字母、数字和连字符（例如 my-skill）')
          return
        }
        if (description.trim() === '') {
          setError('请填写技能描述')
          return
        }
        setBusy(true)
        setError('')
        setNotice('')
        try {
          const data = await api('/create', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: skillName, description: description.trim(), content }),
          })
          setNotice('已创建技能「' + data.skill.name + '」')
          setName('')
          setDescription('')
          setContent('')
          setCreating(false)
          await reload()
        } catch (failure) {
          setError((failure && failure.message) || String(failure))
        } finally {
          setBusy(false)
        }
      }

      const upload = async (list) => {
        if (!list || list.length === 0) return
        setBusy(true)
        setError('')
        setNotice('')
        try {
          const files = await filesToPayload(list)
          const data = await api('/upload', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ files }),
          })
          const imported = Array.isArray(data.skills) ? data.skills : (data.skill ? [data.skill] : [])
          setNotice(imported.length === 1
            ? '已导入技能「' + imported[0].name + '」'
            : '已导入 ' + imported.length + ' 个技能：' + imported.map((item) => item.name).join('、'))
          if (Array.isArray(data.errors) && data.errors.length > 0) {
            setError(data.errors.length + ' 个文件没导入：' + data.errors.map((item) => item.error).join('；'))
          }
          await reload()
        } catch (failure) {
          setError((failure && failure.message) || String(failure))
        } finally {
          setBusy(false)
        }
      }

      const remove = async (skill) => {
        const confirmed = window.confirm('删除技能「' + skill.name + '」？\n\n它会从 ' + (root || '技能目录') + ' 移除，并移到回收站目录（.skillbox-trash），之后可以手动恢复。')
        if (!confirmed) return
        setBusy(true)
        setError('')
        setNotice('')
        try {
          await api('/delete', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: skill.id }),
          })
          setNotice('已删除技能「' + skill.name + '」，已移到回收站。')
          if (expanded === skill.id) setExpanded('')
          await reload()
        } catch (failure) {
          setError((failure && failure.message) || String(failure))
        } finally {
          setBusy(false)
        }
      }

      const pickFolder = () => { if (folderRef.current) folderRef.current.click() }
      const pickFiles = () => { if (fileRef.current) fileRef.current.click() }
      const openDir = async () => {
        if (openingRef.current) return
        openingRef.current = true
        setOpening(true)
        setError('')
        setNotice('')
        try {
          const data = await api('/open-dir', { method: 'POST' })
          setNotice('已请求在文件管理器中打开：' + ((data && data.path) || root || '技能目录'))
        } catch (failure) {
          setError((failure && failure.message) || String(failure))
        } finally {
          openingRef.current = false
          setOpening(false)
        }
      }
      const onPicked = (event) => {
        const list = Array.from(event.target.files || [])
        event.target.value = ''
        upload(list)
      }

      const form = creating
        ? h('div', { className: 'sbx-card sbx-form' },
            h('label', { className: 'sbx-field' },
              h('span', null, '名称（kebab-case，例如 my-skill）'),
              h('input', { className: 'sbx-input', type: 'text', value: name, placeholder: 'my-skill', spellCheck: false, onChange: (event) => setName(event.target.value) })),
            h('label', { className: 'sbx-field' },
              h('span', null, '描述（必填，DSH 发现技能时使用）'),
              h('input', { className: 'sbx-input', type: 'text', value: description, placeholder: '一句话说明这个技能做什么', onChange: (event) => setDescription(event.target.value) })),
            h('label', { className: 'sbx-field' },
              h('span', null, '指令（SKILL.md 正文）'),
              h('textarea', { className: 'sbx-input sbx-textarea', rows: 10, value: content, placeholder: '写下这个技能的说明、步骤和边界…', onChange: (event) => setContent(event.target.value) })),
            h('div', { className: 'sbx-form-foot' },
              h('button', { type: 'button', className: 'sbx-btn sbx-primary', disabled: busy, onClick: create }, busy ? '保存中…' : '保存技能'),
              h('button', { type: 'button', className: 'sbx-btn', disabled: busy, onClick: () => { setCreating(false); setError('') } }, '取消')))
        : null

      const list = loading
        ? h('div', { className: 'sbx-empty' }, '加载中…')
        : skills.length === 0
          ? h('div', { className: 'sbx-empty' }, '还没有本地 skill。点「新建技能」或「上传 SKILL.md」开始吧。')
          : skills.map((skill) => h('div', { key: skill.id, className: 'sbx-card' },
              h('div', { className: 'sbx-card-head' },
                h('div', { className: 'sbx-card-title' },
                  h('strong', null, skill.name),
                  skill.name !== skill.id ? h('span', { className: 'sbx-tag' }, skill.id) : null),
                h('div', { className: 'sbx-card-actions' },
                  h('button', { type: 'button', className: 'sbx-btn sbx-small', onClick: () => setExpanded(expanded === skill.id ? '' : skill.id) }, expanded === skill.id ? '收起' : '查看'),
                  h('button', { type: 'button', className: 'sbx-btn sbx-small sbx-danger', disabled: busy, onClick: () => remove(skill) }, '删除'))),
              skill.description ? h('p', { className: 'sbx-desc' }, skill.description) : null,
              h('div', { className: 'sbx-path' }, skill.path),
              expanded === skill.id ? h('pre', { className: 'sbx-pre' }, skill.content) : null))

      return h('div', { className: 'sbx-page' },
        h('style', null, CSS),
        h('div', { className: 'sbx-inner' },
          h('header', { className: 'sbx-head' },
            h('div', { className: 'sbx-head-row' },
              h('div', { className: 'sbx-title' },
                h('span', { className: 'sbx-title-icon' }, h(FishIcon, { size: 22 })),
                h('h1', null, '技能')),
              typeof onClose === 'function'
                ? h('button', { type: 'button', className: 'sbx-btn sbx-small', title: '关闭技能页（左侧栏入口保留）', onClick: onClose }, '关闭')
                : null),
            h('p', { className: 'sbx-lead' }, '管理本地 skill，保存在 ' + (root || '~/.dsh/skills') + '。新建或上传后 DSH 会自动发现，之后的新会话即可使用。')),
          h('div', { className: 'sbx-actions' },
            h('button', { type: 'button', className: 'sbx-btn sbx-primary', disabled: busy, onClick: () => { setCreating(!creating); setError(''); setNotice('') } }, creating ? '收起表单' : '新建技能'),
            h('button', { type: 'button', className: 'sbx-btn', disabled: busy, onClick: pickFolder }, '上传文件夹'),
            h('button', { type: 'button', className: 'sbx-btn', disabled: busy, onClick: pickFiles }, '上传 .md 文件'),
            h('button', { type: 'button', className: 'sbx-btn', disabled: opening, title: root ? '在文件管理器中打开 ' + root : '在文件管理器中打开技能目录', onClick: openDir }, opening ? '打开中…' : '打开技能目录'),
            h('button', { type: 'button', className: 'sbx-btn', disabled: loading || busy, onClick: reload }, '刷新'),
            h('input', { ref: folderRef, type: 'file', multiple: true, webkitdirectory: '', directory: '', hidden: true, onChange: onPicked }),
            h('input', { ref: fileRef, type: 'file', multiple: true, hidden: true, onChange: onPicked })),
          error ? h('div', { className: 'sbx-msg sbx-error', role: 'alert' }, error) : null,
          notice ? h('div', { className: 'sbx-msg sbx-ok', role: 'status' }, notice) : null,
          busy ? h('div', { className: 'sbx-busy', role: 'status' }, '处理中…') : null,
          form,
          h('div', { className: 'sbx-list' }, list)))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.dshPlugin = 'dsh-skillbox'
          style.textContent = MODELESS_CSS
          document.head.appendChild(style)
          return () => style.remove()
        }, 'dsh-skillbox: keep sidebar entry in DS Bot mode')
        const layout = typeof ctx.get === 'function' ? ctx.get('layout') : ctx.layout
        function SkillboxMain() {
          return h(SkillboxPage, {
            onClose: () => {
              try { (layout ?? ctx.layout)?.selectPanel?.(null) } catch (error) { /* layout may be gone */ }
            },
          })
        }
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: 'skillbox',
        }, SkillboxMain))
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: 'skillbox',
          order: 30,
          label: '技能',
        }, function SkillboxIcon(props) { return h(FishIcon, { size: (props && props.size) || 16 }) }))
      },
    }
  },
})
