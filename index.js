/**
 * dsh-skillbox — host half.
 *
 * Owns the user-level local skills directory (<DSH_HOME>/skills or ~/.dsh/skills)
 * behind a small authenticated HTTP API that the client page (client.js) calls:
 *   GET  /api/skillbox/list
 *   POST /api/skillbox/create  { name, description, content }
 *   POST /api/skillbox/upload  { files: [{ path, data: base64 }] }
 *   POST /api/skillbox/delete  { name }
 *   POST /api/skillbox/open-dir  (opens the skills root in the OS file manager)
 */
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'

const ROUTE_PREFIX = '/api/skillbox'
const MAX_BODY_BYTES = 12 * 1024 * 1024
const MAX_FILES = 300
const MAX_FILE_BYTES = 2 * 1024 * 1024
const MAX_TOTAL_BYTES = 6 * 1024 * 1024
const MAX_SKILL_MD_BYTES = 512 * 1024
const MAX_DEPTH = 12
const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

function fail(status, message) {
  const error = new Error(message)
  error.status = status
  return error
}

export function dshHomeDir() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
}

export function skillsRoot() {
  return path.join(dshHomeDir(), 'skills')
}

export function trashRoot() {
  return path.join(dshHomeDir(), '.skillbox-trash')
}

export function parseFrontmatter(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '')
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source)
  if (!match) return { data: {}, body: source }
  const data = {}
  const lines = match[1].split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const pair = /^([A-Za-z0-9_-]+):[ \t]*(.*)$/.exec(lines[index])
    if (!pair) continue
    const key = pair[1]
    let value = pair[2].trim()
    if (/^[>|][+-]?$/.test(value)) {
      const folded = value.startsWith('>')
      const chunks = []
      while (index + 1 < lines.length && (/^[ \t]+/.test(lines[index + 1]) || lines[index + 1].trim() === '')) {
        index += 1
        chunks.push(lines[index].trim())
      }
      value = (folded ? chunks.join(' ') : chunks.join('\n')).trim()
    } else if (value.startsWith('"')) {
      try { value = JSON.parse(value) } catch { value = value.replace(/^"|"$/g, '') }
    } else if (value.startsWith("'")) {
      value = value.replace(/^'|'$/g, '').replace(/''/g, "'")
    }
    data[key] = value
  }
  return { data, body: source.slice(match[0].length) }
}

export function validateSkillName(name) {
  if (typeof name !== 'string' || !NAME_PATTERN.test(name) || name.length > 48) {
    throw fail(400, '技能名称只能使用小写字母、数字和连字符（kebab-case），长度不超过 48')
  }
  return name
}

async function pathExists(target) {
  try {
    await fsp.lstat(target)
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}

function safeRelPath(rawPath) {
  if (typeof rawPath !== 'string' || rawPath.trim() === '') throw fail(400, '文件路径为空')
  const normalized = rawPath.replace(/\\/g, '/')
  if (normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    throw fail(400, `不接受绝对路径：${rawPath}`)
  }
  const segments = normalized.split('/')
  if (segments.length > MAX_DEPTH) throw fail(400, `路径层级过深：${rawPath}`)
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..' || segment.includes('\0')) {
      throw fail(400, `路径不合法：${rawPath}`)
    }
    if (segment.startsWith('.')) throw fail(400, `不接受隐藏文件或目录：${rawPath}`)
  }
  return segments
}

async function readSkillSummary(dirName, root) {
  const skillDir = path.join(root, dirName)
  const file = path.join(skillDir, 'SKILL.md')
  let stat
  try { stat = await fsp.stat(file) } catch { return null }
  if (!stat.isFile()) return null
  let content
  try { content = await fsp.readFile(file, 'utf8') } catch { return null }
  const { data } = parseFrontmatter(content)
  return {
    id: dirName,
    name: typeof data.name === 'string' && data.name.trim() !== '' ? data.name.trim() : dirName,
    description: typeof data.description === 'string' ? data.description.trim() : '',
    dir: skillDir,
    path: file,
    content,
    size: Buffer.byteLength(content, 'utf8'),
  }
}

export async function listSkills() {
  const root = skillsRoot()
  let entries
  try {
    entries = await fsp.readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  const skills = []
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.') || entry.name === '.system') continue
    const summary = await readSkillSummary(entry.name, root)
    if (summary) skills.push(summary)
  }
  skills.sort((a, b) => a.name.localeCompare(b.name))
  return skills
}

async function ensureRoot() {
  const root = skillsRoot()
  await fsp.mkdir(root, { recursive: true })
  return root
}

async function writeSkillTree(name, files) {
  const root = await ensureRoot()
  const target = path.join(root, name)
  if (await pathExists(target)) {
    throw fail(409, `同名技能已存在：${name}（请先删除它或换个名字）`)
  }
  const staging = path.join(root, `.skillbox-tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  try {
    await fsp.mkdir(staging, { recursive: true })
    const stagingResolved = path.resolve(staging)
    for (const file of files) {
      const destination = path.resolve(staging, ...file.relative.split('/'))
      if (destination !== stagingResolved && !destination.startsWith(stagingResolved + path.sep)) {
        throw fail(400, `文件路径越界：${file.relative}`)
      }
      await fsp.mkdir(path.dirname(destination), { recursive: true })
      await fsp.writeFile(destination, file.data)
    }
    await fsp.rename(staging, target)
  } catch (error) {
    await fsp.rm(staging, { recursive: true, force: true }).catch(() => {})
    if (error?.code === 'ENOTEMPTY' || error?.code === 'EEXIST') {
      throw fail(409, `同名技能已存在：${name}（请先删除它或换个名字）`)
    }
    throw error
  }
  const summary = await readSkillSummary(name, root)
  if (!summary) throw fail(500, '写入后读取技能失败')
  return summary
}

export async function createSkill(input = {}) {
  const name = validateSkillName(String(input.name ?? '').trim())
  const description = String(input.description ?? '').trim()
  if (description === '') throw fail(400, '请填写技能描述（description 是 DSH 发现技能时的必填项）')
  if (description.length > 500) throw fail(400, '描述不能超过 500 个字符')
  const content = String(input.content ?? '').replace(/\r\n/g, '\n').trim()
  if (Buffer.byteLength(content, 'utf8') > MAX_SKILL_MD_BYTES) {
    throw fail(400, '指令内容过长（上限 512KB）')
  }
  const markdown = `---\nname: ${JSON.stringify(name)}\ndescription: ${JSON.stringify(description)}\n---\n\n${content}\n`
  return writeSkillTree(name, [{ relative: 'SKILL.md', data: Buffer.from(markdown, 'utf8') }])
}

function kebabFromText(value) {
  return String(value)
    .toLowerCase()
    .replace(/\.(md|markdown)$/i, '')
    .replace(/(?:^|[\s._-]+)skill$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '')
}

function deriveSkillName(declared, fileSegments, rawText) {
  const clean = typeof declared === 'string' ? declared.trim() : ''
  if (clean !== '' && NAME_PATTERN.test(clean) && clean.length <= 48) return clean
  const slug = kebabFromText(fileSegments[fileSegments.length - 1] ?? '')
  if (slug !== '' && NAME_PATTERN.test(slug)) return slug
  const hash = createHash('sha1').update(String(rawText)).digest('hex').slice(0, 8)
  return `skill-${hash}`
}

function deriveDescription(declared, body, fallback) {
  const clean = typeof declared === 'string' ? declared.trim() : ''
  if (clean !== '') return clean.slice(0, 500)
  const line = String(body).split(/\r?\n/).map((item) => item.trim()).find((item) => item !== '' && !/^#+\s*$/.test(item))
  const text = (line ?? '').replace(/^#+\s*/, '').replace(/[*_`>]/g, '').trim()
  if (text !== '') return text.slice(0, 200)
  return `技能：${fallback}`.slice(0, 500)
}

function normalizeSkillMarkdown(rawText, name, description) {
  const source = String(rawText ?? '').replace(/^\uFEFF/, '')
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source)
  const extras = []
  let body = source
  if (match) {
    body = source.slice(match[0].length)
    const lines = match[1].split(/\r?\n/)
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index]
      if (/^(name|description)\s*:/.test(line)) {
        if (/^[^:]+:\s*[>|][+-]?\s*$/.test(line)) {
          while (index + 1 < lines.length && (/^[ \t]+/.test(lines[index + 1]) || lines[index + 1].trim() === '')) index += 1
        }
        continue
      }
      extras.push(line)
    }
  }
  const head = ['---', `name: ${JSON.stringify(name)}`, `description: ${JSON.stringify(description)}`]
  const extraText = extras.join('\n').trim()
  if (extraText !== '') head.push(extraText)
  head.push('---')
  return `${head.join('\n')}\n\n${String(body).replace(/\r\n/g, '\n').trim()}\n`
}

async function uniqueSkillName(base) {
  const root = await ensureRoot()
  let candidate = base
  let counter = 2
  while (await pathExists(path.join(root, candidate))) {
    const suffix = `-${counter++}`
    candidate = base.slice(0, 48 - suffix.length).replace(/-+$/g, '') + suffix
  }
  return candidate
}

export async function importSkill(input = {}) {
  const rawFiles = Array.isArray(input.files) ? input.files : []
  if (rawFiles.length === 0) throw fail(400, '没有收到文件')
  if (rawFiles.length > MAX_FILES) throw fail(400, `一次最多上传 ${MAX_FILES} 个文件`)
  const files = new Map()
  let total = 0
  for (const raw of rawFiles) {
    if (raw === null || typeof raw !== 'object') throw fail(400, '上传文件格式不正确')
    const relative = safeRelPath(raw.path).join('/')
    if (files.has(relative)) throw fail(400, `上传内容里有重复路径：${relative}`)
    if (typeof raw.data !== 'string') throw fail(400, `文件 ${relative} 缺少内容`)
    const buffer = Buffer.from(raw.data, 'base64')
    if (buffer.byteLength > MAX_FILE_BYTES) throw fail(400, `文件 ${relative} 超过 2MB 上限`)
    total += buffer.byteLength
    if (total > MAX_TOTAL_BYTES) throw fail(400, '上传总量超过 6MB 上限')
    files.set(relative, buffer)
  }

  let skillPath = null
  for (const relative of files.keys()) {
    const parts = relative.split('/')
    if (parts[parts.length - 1] === 'SKILL.md') {
      if (skillPath === null || parts.length < skillPath.split('/').length) skillPath = relative
    }
  }
  if (skillPath !== null) {
    // Folder bundle with a SKILL.md: import the whole skill directory.
    const skillDirParts = skillPath.split('/').slice(0, -1)
    const raw = files.get(skillPath).toString('utf8')
    const { data, body } = parseFrontmatter(raw)
    const folderName = skillDirParts.length > 0 ? skillDirParts[skillDirParts.length - 1] : String(input.name ?? '')
    const name = deriveSkillName(data.name, skillDirParts.length > 0 ? skillDirParts : ['SKILL.md'], raw)
    if (name === '' || !NAME_PATTERN.test(name)) throw fail(400, '无法从文件夹名推导合法的技能名称')
    const description = deriveDescription(data.description, body, folderName || 'SKILL.md')
    const markdown = normalizeSkillMarkdown(raw, name, description)
    const prefix = skillDirParts.join('/')
    const picked = []
    for (const [relative, dataBuffer] of files) {
      if (prefix === '') {
        picked.push({ relative, data: dataBuffer })
        continue
      }
      if (relative.startsWith(prefix + '/')) {
        picked.push({ relative: relative.slice(prefix.length + 1), data: dataBuffer })
      }
    }
    const index = picked.findIndex((file) => file.relative === 'SKILL.md')
    if (index < 0) throw fail(500, '找不到 SKILL.md 的内容')
    picked[index] = { relative: 'SKILL.md', data: Buffer.from(markdown, 'utf8') }
    const skill = await writeSkillTree(name, picked)
    return { skill, skills: [skill] }
  }

  // No SKILL.md: accept any .md file, each becomes its own skill. Missing or
  // non-kebab names are derived from the file name (or a short content hash),
  // and a missing description is taken from the first body line.
  const markdownFiles = [...files.entries()].filter(([relative]) => /\.(md|markdown)$/i.test(relative))
  if (markdownFiles.length === 0) {
    throw fail(400, '上传内容里没有找到 SKILL.md 或其他 .md 文件')
  }
  const skills = []
  const errors = []
  for (const [relative, buffer] of markdownFiles) {
    try {
      const raw = buffer.toString('utf8')
      const { data, body } = parseFrontmatter(raw)
      const derived = deriveSkillName(data.name, relative.split('/'), raw)
      const name = await uniqueSkillName(derived)
      const description = deriveDescription(data.description, body, path.basename(relative))
      const markdown = normalizeSkillMarkdown(raw, name, description)
      const skill = await writeSkillTree(name, [{ relative: 'SKILL.md', data: Buffer.from(markdown, 'utf8') }])
      skills.push(skill)
    } catch (error) {
      errors.push({ path: relative, error: error?.message ?? String(error) })
    }
  }
  if (skills.length === 0) {
    throw fail(400, errors[0]?.error ? `${errors[0].path}：${errors[0].error}` : '没有导入任何技能')
  }
  return { skills, skill: skills[0], errors }
}

export async function readSkill(input = {}) {
  const name = validateSkillName(String(input.name ?? '').trim())
  const summary = await readSkillSummary(name, skillsRoot())
  if (!summary) throw fail(404, `技能不存在：${name}`)
  return summary
}

export async function deleteSkill(input = {}) {
  const name = validateSkillName(String(input.name ?? '').trim())
  const root = skillsRoot()
  const target = path.join(root, name)
  let stat
  try {
    stat = await fsp.lstat(target)
  } catch (error) {
    if (error?.code === 'ENOENT') throw fail(404, `技能不存在：${name}`)
    throw error
  }
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw fail(400, '只能删除目录形式的本地技能')
  if (!(await pathExists(path.join(target, 'SKILL.md')))) throw fail(400, '该目录里没有 SKILL.md，不像是一个技能目录')
  const trash = trashRoot()
  await fsp.mkdir(trash, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  let destination = path.join(trash, `${name}-${stamp}`)
  let counter = 1
  while (await pathExists(destination)) destination = path.join(trash, `${name}-${stamp}-${counter++}`)
  await fsp.rename(target, destination)
  return { ok: true, name, movedTo: destination }
}

function spawnOpener(command, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { detached: true, stdio: 'ignore' })
    child.once('error', reject)
    child.once('spawn', () => {
      child.unref()
      resolve()
    })
  })
}

/**
 * Open the user-level skills root in the OS file manager.
 * `openFolder` is an optional injectable opener used by tests.
 */
export async function openSkillsDir(openFolder) {
  const root = await ensureRoot()
  const open = typeof openFolder === 'function'
    ? openFolder
    : (dir) => {
        if (process.platform === 'win32') return spawnOpener('explorer.exe', [dir])
        if (process.platform === 'darwin') return spawnOpener('open', [dir])
        return spawnOpener('xdg-open', [dir])
      }
  try {
    await open(root)
  } catch (error) {
    if (error?.code === 'ENOENT') throw fail(501, '当前环境没有可用的文件管理器，无法打开技能目录')
    throw error
  }
  return { ok: true, path: root }
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw fail(413, '请求体过大')
    chunks.push(chunk)
  }
  if (size === 0) return {}
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return parsed !== null && typeof parsed === 'object' ? parsed : {}
  } catch {
    throw fail(400, '请求体不是合法 JSON')
  }
}

function sendJson(res, status, payload) {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

export async function handleRequest(req, res) {
  try {
    const url = new URL(req.url ?? '/', 'http://skillbox.invalid')
    const sub = url.pathname.slice(ROUTE_PREFIX.length).replace(/^\/+/, '').replace(/\/+$/, '')
    const method = String(req.method ?? 'GET').toUpperCase()
    if (sub === 'list' && method === 'GET') {
      return sendJson(res, 200, { root: skillsRoot(), skills: await listSkills() })
    }
    if (method === 'POST') {
      const body = await readJsonBody(req)
      if (sub === 'create') return sendJson(res, 200, { skill: await createSkill(body) })
      if (sub === 'upload') return sendJson(res, 200, await importSkill(body))
      if (sub === 'delete') return sendJson(res, 200, await deleteSkill(body))
      if (sub === 'open-dir') return sendJson(res, 200, await openSkillsDir())
    }
    return sendJson(res, 404, { error: 'Not found' })
  } catch (error) {
    const status = Number.isInteger(error?.status) ? error.status : 500
    if (status >= 500) console.error('[dsh-skillbox]', error)
    sendJson(res, status, { error: status >= 500 ? '服务器内部错误' : (error?.message ?? String(error)) })
  }
}

export function apply(ctx) {
  ctx.inject(['webServer'], (sub) => {
    const webServer = sub.webServer ?? sub.get?.('webServer')
    if (typeof webServer?.register !== 'function') return
    sub.effect(() => webServer.register({
      kind: 'prefix',
      path: ROUTE_PREFIX,
      handler: handleRequest,
    }), 'dsh-skillbox: skill routes')
  })
}
