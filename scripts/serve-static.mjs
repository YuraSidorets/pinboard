// Minimal static server for release checks: serves a directory both at "/"
// and at a repository-style subpath, like GitHub Pages would.
// Usage: node scripts/serve-static.mjs <dir> <port> <subpath>
import { createReadStream, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const [dir = 'dist', portArg = '5182', subpathArg = '/pinboard/'] = process.argv.slice(2);
const root = resolve(dir);
const subpath = subpathArg.endsWith('/') ? subpathArg : `${subpathArg}/`;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.map': 'application/json',
};

createServer((req, res) => {
  let path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  if (path.startsWith(subpath)) path = `/${path.slice(subpath.length)}`;
  else if (path === subpath.slice(0, -1)) path = '/';
  if (path.endsWith('/')) path += 'index.html';
  const file = normalize(join(root, path));
  if (!file.startsWith(root + sep)) {
    res.writeHead(403).end();
    return;
  }
  try {
    if (!statSync(file).isFile()) throw new Error('not a file');
  } catch {
    res.writeHead(404).end('Not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
}).listen(Number(portArg), '127.0.0.1', () => {
  console.log(`Serving ${root} at http://127.0.0.1:${portArg}/ and http://127.0.0.1:${portArg}${subpath}`);
});
