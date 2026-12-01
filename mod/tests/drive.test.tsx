import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'drive',
  component: 'Pane',
  requestId: 'drive',
  props: {
    title: 'Drive',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const VIEW = {
  file: '/g/goals.md',
  sidecar: '/g/.goals.md.drive.json',
  rows: [
    { line: 1, kind: 'heading', level: 0, text: 'Goals', go: false, inline: '0/2 done · 1 working · 1 queued', sessions: [], path: [] },
    {
      line: 3, kind: 'item', level: 1, text: 'fix the toolbar', go: false, id: 'abc', look: 'working', glyph: '◐',
      inline: 'working · 5m · PR #12 open', sessions: [{ id: 'local_1', title: 'toolbar' }], path: ['Goals'],
    },
    { line: 4, kind: 'item', level: 1, text: 'add a version flag', go: true, look: 'queued', glyph: '○', inline: 'queued', sessions: [], path: ['Goals'] },
  ],
}

test('the Drive session shows each line, opens linked sessions and fills a start prompt', async ($, on) => {
  const ran: string[][] = []
  const filled: string[] = []
  on('command.register', () => ({ value: { command: 'drive' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('fs.exists', (_, e) => ({ value: e.path === '/g/goals.md' }))
  on('session.cwd', () => ({ value: '/g' }))
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    const stdout = e.argv[0] === '/bin/zsh' ? 'login noise\n' + JSON.stringify(VIEW) + '\n' : ''
    return { value: { exitCode: 0, stdout, stderr: '' } }
  })
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/g', surface: 'desktop', isInteractive: true })

  for (const surface of ['desktop', 'terminal'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /Goals/ }))?.text).toContain('1 queued')
    expect((await ui.find({ key: 'abc' }))?.text).toContain('PR #12 open')

    await ui.press({ key: 'abc' })
    expect(ran.at(-1)).toEqual(['open', 'claude://claude.ai/epitaxy/local_1'])

    await ui.press({ key: 'line-4-add a version flag' })
    expect(filled.at(-1)).toBe('Start the goals line "add a version flag" (under Goals), line 4 of goals.md.')
    await ui.unmount()
  }
})

test('a failing drive view shows the error and a retry', async ($, on) => {
  on('command.register', () => ({ value: { command: 'drive' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('fs.exists', () => ({ value: true }))
  on('session.cwd', () => ({ value: '/g' }))
  on('process.run', () => ({ value: { exitCode: 127, stdout: '', stderr: 'zsh: command not found: drive' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/g', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /command not found/ }))?.text).toContain('drive')
  expect(await ui.find({ key: 'retry' })).toBeDefined()
  await ui.unmount()
})
