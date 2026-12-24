// Builds the release JavaScript bundle for Android and iOS with Metro, without a native
// toolchain. Proves every import resolves (including @nine/shared outside the app folder)
// and that the code compiles for production. Run: npm run bundle:check
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = mkdtempSync(join(tmpdir(), 'nine-bundle-'));
try {
  for (const platform of ['android', 'ios']) {
    const file = join(out, `${platform}.bundle`);
    execFileSync(
      'npx',
      [
        'react-native',
        'bundle',
        '--platform',
        platform,
        '--dev',
        'false',
        '--minify',
        'true',
        '--entry-file',
        'index.js',
        '--bundle-output',
        file,
        '--assets-dest',
        join(out, platform),
        '--reset-cache',
      ],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );
    console.warn(`${platform}: ${(statSync(file).size / 1024).toFixed(0)} KB`);
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
