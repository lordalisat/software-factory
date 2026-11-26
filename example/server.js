// The example app: one page listing todos from the data file named by DATA.
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';

export function page(todos) {
  const escape = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const items = todos.length
    ? `<ul>${todos.map((t) => `<li class="${t.done ? 'done' : ''}">${escape(t.title)}</li>`).join('')}</ul>`
    : '<p>Nothing to do.</p>';
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Todos</title>
<style>
  body { font: 16px/1.5 system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; }
  .done { text-decoration: line-through; color: #666; }
</style>
<h1>Todos</h1>
${items}
</html>`;
}

if (import.meta.main) {
  createServer((_, res) => {
    const todos = JSON.parse(readFileSync(process.env.DATA, 'utf8'));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page(todos));
  }).listen(Number(process.env.PORT ?? 4173), '127.0.0.1');
}
