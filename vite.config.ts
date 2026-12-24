import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import preact from '@preact/preset-vite';

/** Dev only: the game POSTs its session log here; it lands in playlogs/<id>.json for `pnpm replay`. */
function playlogSink(): Plugin {
  return {
    name: 'p99-playlog-sink',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__playlog', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        let body = '';
        req.on('data', (c: Buffer) => (body += c.toString('utf8')));
        req.on('end', () => {
          try {
            const log = JSON.parse(body) as { id?: unknown };
            const id = typeof log.id === 'string' ? log.id.replace(/[^\w.-]/g, '_') : 'unknown';
            const dir = join(server.config.root, 'playlogs');
            mkdirSync(dir, { recursive: true });
            writeFileSync(join(dir, `${id}.json`), JSON.stringify(log, null, 1));
            res.statusCode = 204;
          } catch {
            res.statusCode = 400;
          }
          res.end();
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [preact(), playlogSink()],
  build: { target: 'es2022', sourcemap: true },
});
