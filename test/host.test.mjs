import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { Readable } from 'node:stream'

const tempHome = path.join(os.tmpdir(), `dsh-skillbox-test-${process.pid}-${Date.now()}`)
process.env.DSH_HOME = tempHome

const host = await import('../index.js')
const b64 = (text) => Buffer.from(text, 'utf8').toString('base64')

try {
  await fsp.mkdir(tempHome, { recursive: true })

  // empty list on a missing root
  assert.deepEqual(await host.listSkills(), [])

  // create
  const created = await host.createSkill({ name: 'demo-skill', description: 'Demo skill for tests', content: '# Demo\nDo the thing.' })
  assert.equal(created.name, 'demo-skill')
  assert.equal(created.description, 'Demo skill for tests')
  assert.equal(host.skillsRoot(), path.join(tempHome, 'skills'))
  const createdMarkdown = await fsp.readFile(path.join(tempHome, 'skills', 'demo-skill', 'SKILL.md'), 'utf8')
  assert.match(createdMarkdown, /name: "demo-skill"/)
  assert.match(createdMarkdown, /description: "Demo skill for tests"/)

  // duplicate create is refused
  await assert.rejects(host.createSkill({ name: 'demo-skill', description: 'again', content: '' }), (error) => error.status === 409)

  // invalid names
  for (const bad of ['Demo', 'demo_skill', '-demo', 'demo-', '../evil', '']) {
    await assert.rejects(host.createSkill({ name: bad, description: 'x', content: '' }), (error) => error.status === 400)
  }

  // upload a skill folder with a resource
  const uploaded = await host.importSkill({
    files: [
      { path: 'folder-name/SKILL.md', data: b64('---\nname: other-skill\ndescription: Uploaded test skill\n---\n\n# Other\nreferences/guide.md') },
      { path: 'folder-name/references/guide.md', data: b64('guide body') },
    ],
  })
  assert.equal(uploaded.skill.name, 'other-skill')
  assert.equal(await fsp.readFile(path.join(tempHome, 'skills', 'other-skill', 'references', 'guide.md'), 'utf8'), 'guide body')

  // flat SKILL.md upload
  const flat = await host.importSkill({
    files: [{ path: 'SKILL.md', data: b64('---\nname: single-skill\ndescription: Flat upload\n---\n\nbody') }],
  })
  assert.equal(flat.skill.name, 'single-skill')

  // upload refuses traversal
  await assert.rejects(host.importSkill({
    files: [{ path: '../evil/SKILL.md', data: b64('---\nname: evil\ndescription: x\n---\n') }],
  }), (error) => error.status === 400)

  // arbitrary .md files import as individual skills; names and descriptions are normalized
  const arbitrary = await host.importSkill({
    files: [
      { path: '阿里国际站标题 Skill.md', data: b64('---\nname: 阿里国际站标题\ndescription: 阿里国际站标题技能\n---\n\n# 标题写法\n第一行正文') },
      { path: 'My Product Skill.md', data: b64('# My Product\nWrite product pages.') },
      { path: 'seo-helper.md', data: b64('---\nname: seo-helper\ndescription: SEO helper\n---\n\nbody') },
    ],
  })
  assert.equal(arbitrary.skills.length, 3)
  const hashNamed = arbitrary.skills.find((skill) => /^skill-[0-9a-f]{8}$/.test(skill.name))
  assert.ok(hashNamed)
  assert.equal(hashNamed.description, '阿里国际站标题技能')
  const product = arbitrary.skills.find((skill) => skill.name === 'my-product')
  assert.ok(product)
  assert.ok(product.description.length > 0)
  assert.ok(arbitrary.skills.some((skill) => skill.name === 'seo-helper'))

  // upload refuses content with no markdown at all
  await assert.rejects(host.importSkill({ files: [{ path: 'x/readme.txt', data: b64('hi') }] }), (error) => error.status === 400)

  // list
  const expectedNames = ['demo-skill', 'other-skill', 'single-skill', ...arbitrary.skills.map((skill) => skill.name)].sort()
  const skills = await host.listSkills()
  assert.deepEqual(skills.map((skill) => skill.name).sort(), expectedNames)
  assert.ok(skills.every((skill) => skill.description.length > 0))

  // read
  assert.equal((await host.readSkill({ name: 'other-skill' })).name, 'other-skill')

  // delete moves to trash
  const removed = await host.deleteSkill({ name: 'demo-skill' })
  assert.equal(removed.ok, true)
  assert.ok(removed.movedTo.startsWith(host.trashRoot()))
  assert.deepEqual((await host.listSkills()).map((skill) => skill.name).sort(), expectedNames.filter((name) => name !== 'demo-skill'))
  await assert.rejects(fsp.stat(path.join(tempHome, 'skills', 'demo-skill')), (error) => error.code === 'ENOENT')
  await assert.rejects(host.deleteSkill({ name: 'no-such-skill' }), (error) => error.status === 404)

  // HTTP route returns the multi-skill shape the client expects
  const call = (method, url, body) => new Promise((resolve, reject) => {
    const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')])
    req.method = method
    req.url = url
    const res = {
      headersSent: false,
      writableEnded: false,
      writeHead(status) { this.status = status },
      end(data) {
        this.writableEnded = true
        resolve({ status: this.status, body: JSON.parse(String(data)) })
      },
    }
    host.handleRequest(req, res).catch(reject)
  })
  const viaHttp = await call('POST', '/api/skillbox/upload', {
    files: [{ path: 'HTTP 测试 Skill.md', data: b64('---\ndescription: http upload\n---\n\nbody') }],
  })
  assert.equal(viaHttp.status, 200)
  assert.ok(Array.isArray(viaHttp.body.skills))
  assert.equal(viaHttp.body.skills.length, 1)
  assert.equal(viaHttp.body.skills[0].name, 'http')

  // open-dir calls the injected opener with the skills root
  const opened = []
  const openResult = await host.openSkillsDir(async (dir) => { opened.push(dir) })
  assert.equal(openResult.ok, true)
  assert.equal(openResult.path, host.skillsRoot())
  assert.deepEqual(opened, [host.skillsRoot()])
  await assert.rejects(
    host.openSkillsDir(async () => { const error = new Error('missing'); error.code = 'ENOENT'; throw error }),
    (error) => error.status === 501,
  )

  console.log('host tests passed')
} finally {
  await fsp.rm(tempHome, { recursive: true, force: true }).catch(() => {})
}
