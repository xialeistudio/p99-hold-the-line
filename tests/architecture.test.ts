import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// Enforces CLAUDE.md architecture rules 1 and 2 for src/sim.
const SIM_DIR = join(__dirname, '..', 'src', 'sim');
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });
}
const files = walk(SIM_DIR).map((p) => relative(SIM_DIR, p));

describe('src/sim purity', () => {
  for (const f of files) {
    const src = readFileSync(join(SIM_DIR, f), 'utf8');
    it(`${f} has no rendering/UI/browser imports`, () => {
      expect(src).not.toMatch(/from ['"](\.\.\/)+(render|ui|app|content|i18n)|from ['"](pixi\.js|preact)/);
      expect(src).not.toMatch(/\b(window|document|localStorage|requestAnimationFrame|performance)\./);
    });
    it(`${f} has no nondeterministic calls`, () => {
      expect(src).not.toMatch(/Math\.random\s*\(/);
      expect(src).not.toMatch(/Date\.now\s*\(/);
    });
  }
});
