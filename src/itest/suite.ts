// Runs inside a VS Code extension host (see run.ts).
import { strict as assert } from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';

export async function run(): Promise<void> {
  const file = path.resolve(__dirname, '../../examples/goals.md');
  const doc = await vscode.workspace.openTextDocument(file);
  await vscode.window.showTextDocument(doc);
  const ext = vscode.extensions.getExtension('jeffbaumes.drive');
  assert.ok(ext, 'extension present');
  await ext!.activate();
  await new Promise((r) => setTimeout(r, 500));

  const hoverText = async (line: number) => {
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      doc.uri,
      new vscode.Position(line, 3),
    );
    return hovers
      .flatMap((h) => h.contents)
      .map((c) => (typeof c === 'string' ? c : 'value' in c ? c.value : ''))
      .join('\n');
  };

  const working = await hoverText(3);
  assert.match(working, /working/);
  assert.match(working, /local\\_00000000-0000-4000-8000-000000000001|drive\.openSession/);

  const edited = await hoverText(6);
  assert.match(edited, /Changed since the coordinator last saw it/);

  const lenses = await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', doc.uri);
  const titles = lenses.map((l) => l.command?.title ?? '');
  assert.ok(titles.some((t) => t.includes('Checkout or Payment Element')), `question lens, got ${JSON.stringify(titles)}`);

  const commands = await vscode.commands.getCommands(true);
  for (const c of ['drive.toggleGo', 'drive.openSidecar', 'drive.refresh', 'drive.openSession']) {
    assert.ok(commands.includes(c), c);
  }
  console.log('drive integration: ok');

  // `npm run screenshot` holds the window open so a script can capture it.
  if (process.env.DRIVE_SCREENSHOT) {
    const editor = vscode.window.activeTextEditor!;
    editor.selection = new vscode.Selection(16, 0, 16, 0);
    await new Promise((r) => setTimeout(r, 1500));
    await vscode.commands.executeCommand('workbench.action.closeSidebar');
    await vscode.commands.executeCommand('notifications.hideToasts');
    await vscode.commands.executeCommand('notifications.clearAll');
    console.log('drive screenshot: plain');
    await new Promise((r) => setTimeout(r, 7000));
    editor.selection = new vscode.Selection(3, 6, 3, 6);
    await vscode.commands.executeCommand('editor.action.showHover');
    console.log('drive screenshot: hover');
    await new Promise((r) => setTimeout(r, 7000));
  }
}
