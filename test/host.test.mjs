import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'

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
  assert.equal(uploaded.name, 'other-skill')
  assert.equal(await fsp.readFile(path.join(tempHome, 'skills', 'other-skill', 'references', 'guide.md'), 'utf8'), 'guide body')

  // flat SKILL.md upload
  const flat = await host.importSkill({
    files: [{ path: 'SKILL.md', data: b64('---\nname: single-skill\ndescription: Flat upload\n---\n\nbody') }],
  })
  assert.equal(flat.name, 'single-skill')

  // upload refuses traversal
  await assert.rejects(host.importSkill({
    files: [{ path: '../evil/SKILL.md', data: b64('---\nname: evil\ndescription: x\n---\n') }],
  }), (error) => error.status === 400)

  // upload refuses missing SKILL.md
  await assert.rejects(host.importSkill({ files: [{ path: 'x/readme.md', data: b64('hi') }] }), (error) => error.status === 400)

  // list
  const skills = await host.listSkills()
  assert.deepEqual(skills.map((skill) => skill.name).sort(), ['demo-skill', 'other-skill', 'single-skill'])
  assert.ok(skills.every((skill) => skill.description.length > 0))

  // read
  assert.equal((await host.readSkill({ name: 'other-skill' })).name, 'other-skill')

  // delete moves to trash
  const removed = await host.deleteSkill({ name: 'demo-skill' })
  assert.equal(removed.ok, true)
  assert.ok(removed.movedTo.startsWith(host.trashRoot()))
  assert.deepEqual((await host.listSkills()).map((skill) => skill.name).sort(), ['other-skill', 'single-skill'])
  await assert.rejects(fsp.stat(path.join(tempHome, 'skills', 'demo-skill')), (error) => error.code === 'ENOENT')
  await assert.rejects(host.deleteSkill({ name: 'no-such-skill' }), (error) => error.status === 404)

  console.log('host tests passed')
} finally {
  await fsp.rm(tempHome, { recursive: true, force: true }).catch(() => {})
}
