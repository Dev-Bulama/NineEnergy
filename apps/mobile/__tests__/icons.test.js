import fs from 'node:fs';
import path from 'node:path';
import * as icons from '../src/components/icons';

/** Every icon a screen imports must exist: a missing one is undefined and crashes the screen. */
test('every imported icon is exported by components/icons', () => {
  const missing = [];
  const walk = (dir) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (/\.js$/.test(f.name)) {
        const src = fs.readFileSync(p, 'utf8');
        for (const m of src.matchAll(
          /import\s*\{([^}]+)\}\s*from\s*'[./]+(?:components\/)?icons'/g,
        ))
          for (const name of m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]))
            if (name && !icons[name]) missing.push(`${path.relative('src', p)}: ${name}`);
      }
    }
  };
  walk(path.join(__dirname, '../src'));
  expect(missing).toEqual([]);
});
