import { describe, expect, test } from 'bun:test'
import { existsSync, lstatSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Database } from 'bun:sqlite'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ternPluginSrc = join(
  process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'),
  'Tern',
  'plugins',
  'tern-orchestration',
  'src',
)

function parseFrontmatter(md) {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/)
  if (!m) return null
  const fields = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z0-9_-]+):\s*(.+)$/)
    if (kv) fields[kv[1]] = kv[2].trim()
  }
  return { fields, body: m[2] }
}

describe('tern branch orchestration skills', () => {
  const skillFiles = [
    ['tern-orchestrate', join(repoRoot, 'skills', 'tern-orchestrate', 'SKILL.md')],
    ['tern-swarm', join(repoRoot, 'skills', 'tern-swarm', 'SKILL.md')],
  ]

  test('frontmatter and markdown links resolve cleanly', () => {
    for (const [expectedName, file] of skillFiles) {
      expect(existsSync(file)).toBe(true)
      const parsed = parseFrontmatter(readFileSync(file, 'utf8'))
      expect(parsed).not.toBeNull()
      expect(parsed.fields.name).toBe(expectedName)
      expect(parsed.fields.description.length).toBeGreaterThan(20)

      const linkRe = /\[[^\]]+\]\((?!https?:\/\/)([^)#]+)\)/g
      for (const match of parsed.body.matchAll(linkRe)) {
        const target = resolve(dirname(file), match[1])
        expect(existsSync(target)).toBe(true)
        expect(statSync(target).size).toBeGreaterThan(100)
      }
    }
  })

  test('referenced MCP tools, schema constraints, and modes match tern-orchestration/src', async () => {
    const mcpMod = await import(join(ternPluginSrc, 'mcp-server.ts'))
    const coordTools = new Set(mcpMod.toolsFor('coordinator').map(t => t.name))
    const workerTools = new Set(mcpMod.toolsFor('worker').map(t => t.name))
    const allTools = new Set([...coordTools, ...workerTools])

    for (const tool of [
      'list_agents',
      'delegate_task',
      'send_to_worker',
      'read_worker',
      'answer_worker',
      'stop_worker',
      'handoff_session',
      'read_handoff',
      'message_session',
      'render_widget',
      'report_done',
      'ask_coordinator',
      'report_progress',
    ]) {
      expect(allTools.has(tool)).toBe(true)
    }

    // Verify our documented schema constraints match mcp-server.ts verbatim
    expect(mcpMod.schemas.delegate_task.additionalProperties).toBe(false)
    expect(mcpMod.schemas.delegate_task.properties.mode).toBeUndefined()
    expect(mcpMod.schemas.delegate_task.properties.isolation.enum).toEqual(['current', 'worktree'])

    expect(mcpMod.schemas.handoff_session.additionalProperties).toBe(false)
    expect(mcpMod.schemas.handoff_session.properties.mode).toBeUndefined()
    expect(mcpMod.schemas.handoff_session.properties.placement.enum).toEqual(['tab', 'split'])

    expect(mcpMod.schemas.send_to_worker.properties.mode.enum).toEqual([
      'queue',
      'steer',
      'steer_after_tool',
      'interrupt',
    ])
    expect(mcpMod.schemas.read_worker.properties.view.enum).toEqual(['summary', 'transcript', 'tools'])
  })

  test('documented agy model IDs match live agent_catalog in orch.sqlite', () => {
    const dbPath = join(
      process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'),
      'Tern',
      'plugin-data',
      'tern-orchestration',
      'orch.sqlite',
    )
    expect(existsSync(dbPath)).toBe(true)
    const db = new Database(dbPath, { readonly: true })
    const row = db.query("SELECT models, efforts FROM agent_catalog WHERE agentId = 'agy'").get()
    db.close()

    expect(row).toBeTruthy()
    const modelIds = new Set(JSON.parse(row.models).map(m => m.id))
    const efforts = new Set(JSON.parse(row.efforts))

    for (const id of [
      'gemini-4-neon',
      'gemini-4-carbon',
      'gemini-helium',
      'gemini-4-hydrogen',
      'claude-opus-5-5',
      'claude-sonnet-5-5',
    ]) {
      expect(modelIds.has(id)).toBe(true)
    }
    for (const e of ['low', 'medium', 'high', 'xhigh']) {
      expect(efforts.has(e)).toBe(true)
    }
  })

  test('native tern-orchestration and tern-visuals skills are untouched', () => {
    const agentsSkills = join(homedir(), '.agents', 'skills')
    const visualsFile = join(agentsSkills, 'tern-visuals', 'SKILL.md')
    const orchFile = join(agentsSkills, 'tern-orchestration', 'SKILL.md')
    expect(existsSync(visualsFile)).toBe(true)
    expect(existsSync(orchFile)).toBe(true)
    expect(readFileSync(visualsFile, 'utf8')).toContain('managed-by: tern-orchestration')
  })

  test('Magpie library source and synced agent skill entries resolve without broken symlinks', () => {
    const magpieSkills = join(homedir(), '.config', 'magpie', 'library', 'skills')
    const piSkills = join(homedir(), '.pi', 'agent', 'skills')
    const claudeSkills = join(homedir(), '.claude', 'skills')
    const opencodeSkills = join(homedir(), '.config', 'opencode', 'skills')
    const agySkills = join(homedir(), '.gemini', 'config', 'skills')

    for (const name of ['tern-orchestrate', 'tern-swarm']) {
      for (const root of [magpieSkills, piSkills, claudeSkills, opencodeSkills, agySkills]) {
        const skillMd = join(root, name, 'SKILL.md')
        expect(existsSync(skillMd)).toBe(true)
        const st = lstatSync(join(root, name))
        expect(st.isDirectory() || st.isSymbolicLink()).toBe(true)
        expect(readFileSync(skillMd, 'utf8')).toContain(`name: ${name}`)
      }
    }
  })
})
