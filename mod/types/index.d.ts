/** One heading or list line of the goals file, as `drive view` reports it. */
export type Row = {
  line: number
  kind: 'heading' | 'item'
  /** How many headings and list items enclose it. */
  level: number
  text: string
  go: boolean
  /** Its sidecar entry, when it has one. */
  id?: string
  look?: string
  glyph?: string
  inline?: string
  question?: string
  sessions: { id: string; title?: string; archived?: boolean; needsAction?: string }[]
  path: string[]
}

/** The last `drive view`, or why it failed. */
export type Snapshot = {
  file?: string
  rows: Row[]
  at: number
  error?: string
}

declare module 'claude-code' {
  interface PluginState {
    drive: { snapshot: Shaped<Snapshot | null> }
  }
}
