// Launches VS Code with this extension and runs suite.ts in it.
// Usage: npm run itest  (set VSCODE_PATH to use an installed VS Code binary)
import * as path from 'path';
import { runTests } from '@vscode/test-electron';

async function main(): Promise<void> {
  const root = path.resolve(__dirname, '../..');
  await runTests({
    vscodeExecutablePath: process.env.VSCODE_PATH || undefined,
    extensionDevelopmentPath: root,
    extensionTestsPath: path.join(__dirname, 'index'),
    extensionTestsEnv: process.env.DRIVE_SCREENSHOT ? { DRIVE_SCREENSHOT: '1' } : {},
    launchArgs: [path.join(root, 'examples'), '--disable-extensions', '--skip-welcome', '--skip-release-notes'],
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
