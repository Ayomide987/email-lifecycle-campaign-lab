'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { FLOWS, DELIVERABILITY_CHECKLIST, getFlow, render } = require('./flows');
const { simulate, createSubscriber } = require('./engine');

const PUBLIC = path.join(__dirname, '..', 'public');
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/health') return sendJson(res, 200, { ok: true, synthetic: true });
  if (url.pathname === '/api/flows') {
    return sendJson(res, 200, {
      synthetic: true,
      brand: 'Zuri Home Living (fictional)',
      flows: FLOWS.map((f) => ({
        id: f.id, name: f.name, trigger: f.trigger, purpose: f.purpose,
        exitOn: f.exitOn,
        steps: f.steps.map((s) => ({
          id: s.id, delayHours: s.delayHours, subjects: s.subjects,
          branch: s.branch || null, next: s.next ?? null,
        })),
      })),
      deliverabilityChecklist: DELIVERABILITY_CHECKLIST,
    });
  }
  if (url.pathname === '/api/preview') {
    const flow = getFlow(url.searchParams.get('flow') || '');
    const step = flow && flow.steps.find((s) => s.id === url.searchParams.get('step'));
    if (!step) return sendJson(res, 404, { error: 'unknown flow/step' });
    const sub = createSubscriber({});
    return sendJson(res, 200, {
      synthetic: true,
      subjects: step.subjects.map((s) => render(s, sub)),
      preheader: render(step.preheader, sub),
      text: render(step.text, sub),
      html: render(step.html, sub),
    });
  }
  if (url.pathname === '/api/simulate') {
    const count = Math.min(5000, Math.max(10, Number(url.searchParams.get('count')) || 600));
    const seed = Number(url.searchParams.get('seed')) || 42;
    return sendJson(res, 200, simulate({ count, seed }));
  }
  const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const full = path.join(PUBLIC, file);
  if (!full.startsWith(PUBLIC) || !fs.existsSync(full)) {
    res.writeHead(404); return res.end('Not found');
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(full)] || 'text/plain' });
  return res.end(fs.readFileSync(full));
});

if (require.main === module) {
  const port = process.env.PORT || 4182;
  server.listen(port, '127.0.0.1', () => {
    console.log(`Email Lifecycle Campaign Lab (synthetic) at http://127.0.0.1:${port}`);
  });
}
module.exports = server;
