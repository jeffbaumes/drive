import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Row, Snapshot } from '../types'

const PANE = 'drive'
const TITLE = 'Drive'
const EVERY_MS = 5000

const snapshot = atom({ plugin: 'drive', key: 'snapshot' } as const, null, {
  shape: 'snapshot-1',
})

// The `drive` CLI does the reading: the goals file, the sidecar and Claude
// Desktop's own session metadata. A login shell finds it and node on the
// person's PATH, which the app's own environment may not have.
async function refresh($: EngineInterface, cwd: string): Promise<void> {
  let next: Snapshot
  try {
    const { exitCode, stdout, stderr } = await $.process.run(['/bin/zsh', '-lc', 'drive view'], {
      cwd,
      timeoutMs: 15000,
    })
    const json = stdout.split('\n').reverse().find((l: string) => l.startsWith('{'))
    if (exitCode !== 0 || !json) {
      next = { rows: [], at: Date.now(), error: (stderr || stdout || `drive exited ${exitCode}`).trim().slice(0, 300) }
    } else {
      const v = JSON.parse(json)
      next = { file: v.file, rows: v.rows, at: Date.now() }
    }
  } catch (err) {
    next = { rows: [], at: Date.now(), error: String(err).slice(0, 300) }
  }
  await update($, snapshot, () => next)
}

/** What a Start press puts in the prompt box: the line and where it sits. */
export function startPrompt(row: Row): string {
  const under = row.path.length ? ` (under ${row.path.join(' › ')})` : ''
  return `Start the goals line "${row.text}"${under}, line ${row.line} of goals.md.`
}

function sessionUrl(id: string): string {
  return `claude://claude.ai/epitaxy/${id}`
}

let timer: Timer | undefined

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'drive',
      description: 'Show the goals file with live session status in a pane',
    })
    // Open by itself only in the Drive session: the folder that holds goals.md.
    const here = await $.fs.exists(`${e.cwd}/goals.md`).catch(() => false)
    if (here) {
      void $.ui.open({ id: PANE, title: TITLE })
      void refresh($, e.cwd)
      timer?.cancel()
      timer = $.clock.every(EVERY_MS, () => void refresh($, e.cwd))
    }
    return next(e)
  })

  on('command.run', { command: 'drive' }, async $ => {
    const cwd = await $.session.cwd()
    await $.ui.open({ id: PANE, title: TITLE })
    await refresh($, cwd)
    timer?.cancel()
    timer = $.clock.every(EVERY_MS, () => void refresh($, cwd))
    return { text: 'Drive pane opened.' }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const snap = await read($, snapshot)
    const cwd = await $.session.cwd()

    if (!snap) return <Text dimColor>Reading goals…</Text>
    if (snap.error) {
      return (
        <Box flexDirection="column">
          <Text color="red">drive view failed</Text>
          <Text dimColor>{snap.error}</Text>
          <Button key="retry" onPress={() => refresh($, cwd)}>
            Retry
          </Button>
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        {snap.rows.map(row => {
          const pad = '  '.repeat(Math.max(0, row.level - 1))
          if (row.kind === 'heading') {
            return (
              <Text bold wrap="truncate-end">
                {pad}
                {row.text}
                {row.inline ? <Text dimColor> {row.inline}</Text> : ''}
              </Text>
            )
          }
          const session = row.sessions.find(s => !s.archived) ?? row.sessions[0]
          const key = row.id ?? `line-${row.line}-${row.text}`
          if (!session) {
            return (
              <Button
                key={key}
                plain
                onPress={() => $.prompt.fill({ text: startPrompt(row) })}
              >
                {pad}
                {row.go ? '○' : '▶'} {row.text}
                <Text dimColor> · start</Text>
              </Button>
            )
          }
          return (
            <Button
              key={key}
              plain
              onPress={() => $.process.run(['open', sessionUrl(session.id)])}
            >
              {pad}
              {row.glyph ?? '·'} {row.text}
              {row.inline ? <Text dimColor> · {row.inline}</Text> : ''}
            </Button>
          )
        })}
      </Box>
    )
  })
}
