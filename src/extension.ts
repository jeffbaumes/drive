import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { DesktopIndex } from './desktop';
import { Item, parse, path as goalPath, toggleGo } from './model';
import { match, readSidecar, sidecarPath, Sidecar } from './sidecar';
import { GLYPH, LineView, Look, ago, view } from './view';

const LOOKS: Look[] = ['queued', 'working', 'question', 'review', 'blocked', 'done', 'failed', 'dropped', 'idle', 'edited'];

const RULER: Partial<Record<Look, string>> = {
  question: '#f59e0b',
  failed: '#ef4444',
  blocked: '#ef4444',
  edited: '#eab308',
};

const TEXT_COLOR: Partial<Record<Look, vscode.ThemeColor>> = {
  question: new vscode.ThemeColor('list.warningForeground'),
  failed: new vscode.ThemeColor('list.errorForeground'),
  blocked: new vscode.ThemeColor('list.errorForeground'),
  edited: new vscode.ThemeColor('list.warningForeground'),
};
const DIM = new vscode.ThemeColor('editorCodeLens.foreground');

interface DocState {
  items: Item[];
  views: LineView[];
  sidecar: Sidecar;
  sidecarMtime: number;
  orphans: number;
}

export function activate(context: vscode.ExtensionContext): void {
  const states = new Map<string, DocState>();
  const config = () => vscode.workspace.getConfiguration('drive');
  let desktop = new DesktopIndex(config().get<string>('claudeDesktopSessionsDir') || undefined);

  const gutter = new Map<Look, vscode.TextEditorDecorationType>();
  for (const look of LOOKS) {
    gutter.set(
      look,
      vscode.window.createTextEditorDecorationType({
        gutterIconPath: context.asAbsolutePath(path.join('media', `${look}.svg`)),
        gutterIconSize: 'contain',
        overviewRulerColor: RULER[look],
        overviewRulerLane: vscode.OverviewRulerLane.Right,
      }),
    );
  }
  const inline = vscode.window.createTextEditorDecorationType({});
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.command = 'drive.openSidecar';
  const lensChanged = new vscode.EventEmitter<void>();
  context.subscriptions.push(...gutter.values(), inline, status, lensChanged);

  const isDrive = (doc: vscode.TextDocument): boolean => {
    if (doc.uri.scheme !== 'file' || doc.languageId !== 'markdown') return false;
    const base = path.basename(doc.uri.fsPath);
    return (
      base.endsWith('.goals.md') ||
      (config().get<string[]>('fileNames') ?? []).includes(base) ||
      fs.existsSync(sidecarPath(doc.uri.fsPath))
    );
  };

  const compute = (doc: vscode.TextDocument): DocState => {
    const file = sidecarPath(doc.uri.fsPath);
    const prev = states.get(doc.uri.toString());
    let mtime = 0;
    try {
      mtime = fs.statSync(file).mtimeMs;
    } catch {
      // no sidecar yet
    }
    const sidecar = prev && prev.sidecarMtime === mtime ? prev.sidecar : readSidecar(file);
    const items = parse(doc.getText());
    const m = match(items, sidecar.entries);
    const state: DocState = { items, views: view(items, m, desktop), sidecar, sidecarMtime: mtime, orphans: m.orphans.length };
    states.set(doc.uri.toString(), state);
    return state;
  };

  const render = (editor: vscode.TextEditor): void => {
    const doc = editor.document;
    if (!isDrive(doc)) return;
    const state = compute(doc);
    const showInline = config().get<boolean>('inlineText', true);
    const byLook = new Map<Look, vscode.Range[]>();
    const after: vscode.DecorationOptions[] = [];
    for (const v of state.views) {
      const item = state.items[v.item];
      const end = doc.lineAt(item.line).range.end;
      if (v.look) {
        const list = byLook.get(v.look) ?? [];
        list.push(new vscode.Range(item.line, 0, item.line, 0));
        byLook.set(v.look, list);
      }
      if (showInline && v.inline) {
        after.push({
          range: new vscode.Range(end, end),
          renderOptions: {
            after: {
              contentText: `${v.look ? GLYPH[v.look] + ' ' : ''}${v.inline}`,
              color: (v.look && TEXT_COLOR[v.look]) || DIM,
              fontStyle: 'italic',
              margin: '0 0 0 2.5em',
            },
          },
        });
      }
    }
    for (const [look, deco] of gutter) editor.setDecorations(deco, byLook.get(look) ?? []);
    editor.setDecorations(inline, after);
    updateStatus(state);
  };

  const updateStatus = (state: DocState | undefined): void => {
    if (!state) {
      status.hide();
      return;
    }
    const counts = new Map<Look, number>();
    for (const v of state.views) if (v.look) counts.set(v.look, (counts.get(v.look) ?? 0) + 1);
    const order: Look[] = ['question', 'edited', 'failed', 'blocked', 'working', 'review', 'queued', 'done'];
    const parts = order.filter((l) => counts.get(l)).map((l) => `${GLYPH[l]} ${counts.get(l)} ${l}`);
    if (state.orphans) parts.push(`${state.orphans} deleted`);
    status.text = `$(rocket) ${parts.join('  ') || 'Drive'}`;
    status.tooltip = 'Drive: open the sidecar this file is annotated from';
    status.show();
  };

  const renderAll = (): void => {
    for (const editor of vscode.window.visibleTextEditors) render(editor);
    const active = vscode.window.activeTextEditor;
    const on = !!active && isDrive(active.document);
    void vscode.commands.executeCommand('setContext', 'drive.active', on);
    if (!on) status.hide();
    lensChanged.fire();
  };

  // Re-render as the person types, so annotations follow lines before saving.
  let timer: NodeJS.Timeout | undefined;
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (!isDrive(e.document)) return;
      clearTimeout(timer);
      timer = setTimeout(renderAll, 120);
    }),
    vscode.window.onDidChangeVisibleTextEditors(renderAll),
    vscode.window.onDidChangeActiveTextEditor(renderAll),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('drive')) {
        desktop = new DesktopIndex(config().get<string>('claudeDesktopSessionsDir') || undefined);
        renderAll();
      }
    }),
  );

  // The sidecar and the sessions change underneath us: poll both, cheaply.
  const poll = setInterval(() => {
    let dirty = false;
    for (const editor of vscode.window.visibleTextEditors) {
      const doc = editor.document;
      if (!isDrive(doc)) continue;
      const state = states.get(doc.uri.toString());
      let mtime = 0;
      try {
        mtime = fs.statSync(sidecarPath(doc.uri.fsPath)).mtimeMs;
      } catch {
        // none
      }
      if (!state || state.sidecarMtime !== mtime) dirty = true;
    }
    if (dirty) renderAll();
  }, 1000);
  const slowPoll = setInterval(renderAll, 15_000); // session summaries and "12m ago"
  context.subscriptions.push({ dispose: () => (clearInterval(poll), clearInterval(slowPoll)) });

  context.subscriptions.push(
    vscode.languages.registerHoverProvider({ language: 'markdown', scheme: 'file' }, {
      provideHover(doc, pos) {
        if (!isDrive(doc)) return;
        const state = states.get(doc.uri.toString()) ?? compute(doc);
        const v = state.views.find((x) => state.items[x.item].line === pos.line);
        if (!v || !v.look) return;
        return new vscode.Hover(hover(state, v));
      },
    }),
    vscode.languages.registerCodeLensProvider({ language: 'markdown', scheme: 'file' }, {
      onDidChangeCodeLenses: lensChanged.event,
      provideCodeLenses(doc) {
        if (!isDrive(doc)) return [];
        const state = states.get(doc.uri.toString()) ?? compute(doc);
        const lenses: vscode.CodeLens[] = [];
        for (const v of state.views) {
          if (v.look !== 'question') continue;
          const range = doc.lineAt(state.items[v.item].line).range;
          const id = v.binding?.entry.sessions?.at(-1);
          lenses.push(
            new vscode.CodeLens(range, {
              title: `$(comment-discussion) ${v.question ?? 'Waiting on you'}${id ? ' — answer in Claude' : ''}`,
              command: id ? 'drive.openSession' : '',
              arguments: id ? [id] : [],
            }),
          );
        }
        return lenses;
      },
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('drive.refresh', renderAll),
    vscode.commands.registerCommand('drive.openSession', async (id?: string) => {
      if (!id) {
        const editor = vscode.window.activeTextEditor;
        const state = editor && states.get(editor.document.uri.toString());
        const v = state?.views.find((x) => state.items[x.item].line === editor!.selection.active.line);
        id = v?.binding?.entry.sessions?.at(-1);
      }
      if (!id) {
        void vscode.window.showInformationMessage('Drive: no Claude session is linked to this line yet.');
        return;
      }
      const link = config().get<string>('sessionLink', 'claude://claude.ai/epitaxy/{id}').replace('{id}', id);
      await vscode.env.openExternal(vscode.Uri.parse(link));
    }),
    vscode.commands.registerCommand('drive.openSidecar', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || !isDrive(editor.document)) return;
      const file = sidecarPath(editor.document.uri.fsPath);
      if (!fs.existsSync(file)) {
        void vscode.window.showInformationMessage('Drive: no sidecar yet. The coordinator creates it the first time it records status.');
        return;
      }
      await vscode.window.showTextDocument(vscode.Uri.file(file), { viewColumn: vscode.ViewColumn.Beside, preview: true });
    }),
    vscode.commands.registerTextEditorCommand('drive.toggleGo', (editor, edit) => {
      const lines = new Set(editor.selections.flatMap((s) => range(s.start.line, s.end.line)));
      for (const n of lines) {
        const line = editor.document.lineAt(n);
        if (line.isEmptyOrWhitespace) continue;
        edit.replace(line.range, toggleGo(line.text));
      }
    }),
  );

  renderAll();
}

function range(a: number, b: number): number[] {
  return Array.from({ length: b - a + 1 }, (_, i) => a + i);
}

function hover(state: DocState, v: LineView): vscode.MarkdownString {
  const md = new vscode.MarkdownString(undefined, true);
  md.isTrusted = { enabledCommands: ['drive.openSession'] };
  const e = v.binding?.entry;
  const chain = goalPath(state.items, v.item);
  md.appendMarkdown(`**${GLYPH[v.look!]} ${v.look}**`);
  if (chain.length) md.appendMarkdown(`  \n$(arrow-small-right) ${esc(chain.join(' › '))}`);
  if (v.look === 'queued') {
    md.appendMarkdown('\n\nMarked to go. The coordinator picks it up on its next sync.');
  }
  if (v.binding?.edited && e) {
    md.appendMarkdown(`\n\n**Changed since the coordinator last saw it.** It was:\n\n> ${esc(e.text)}`);
  }
  if (v.question) md.appendMarkdown(`\n\n**Asks:** ${esc(v.question)}`);
  if (e?.detail) md.appendMarkdown(`\n\n${esc(e.detail)}`);
  if (e) md.appendMarkdown(`\n\n_updated ${ago(Date.parse(e.updated))} ago · id \`${e.id}\`_`);

  if (e?.sessions?.length) {
    md.appendMarkdown('\n\n---\n\n**Sessions**\n');
    for (const id of e.sessions) {
      const s = v.sessions.find((x) => x.id === id);
      const args = encodeURIComponent(JSON.stringify([id]));
      const title = s?.title ?? id;
      md.appendMarkdown(`\n- [${esc(title)}](command:drive.openSession?${args})`);
      if (s?.lastActivityAt) md.appendMarkdown(` · ${ago(s.lastActivityAt)}`);
      if (s?.needsAction) md.appendMarkdown(` · **needs you:** ${esc(s.needsAction)}`);
      else if (s?.detail) md.appendMarkdown(` · ${esc(s.detail)}`);
    }
  }
  if (e?.links?.length) {
    md.appendMarkdown('\n\n**Links**\n');
    for (const l of e.links) md.appendMarkdown(`\n- [${esc(l.title ?? l.url)}](${l.url})${l.state ? ' · ' + esc(l.state) : ''}`);
  }
  if (e?.history?.length) {
    md.appendMarkdown('\n\n**History**\n');
    for (const h of e.history.slice(-5).reverse()) {
      md.appendMarkdown(`\n- ${ago(Date.parse(h.at))} ago${h.status ? ` · ${h.status}` : ''} · ${esc(h.note)}`);
    }
  }
  return md;
}

function esc(s: string): string {
  return s.replace(/[\\`*_{}\[\]()#+!|<>]/g, '\\$&');
}

export function deactivate(): void {}
