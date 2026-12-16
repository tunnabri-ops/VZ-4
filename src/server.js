'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const vz = require('./vz4');

const INDEX = path.join(__dirname, '..', 'public', 'index.html');
const MAX_BODY = 1024 * 1024;

function send(res, code, type, body) {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}
function json(res, code, obj) { send(res, code, 'application/json', JSON.stringify(obj)); }

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new Error('body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createServer() {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    try {
      if (req.method === 'GET' && url.pathname === '/') {
        return send(res, 200, 'text/html; charset=utf-8', fs.readFileSync(INDEX, 'utf8'));
      }
      if (req.method === 'GET' && url.pathname === '/api/meta') {
        return json(res, 200, { types: vz.TYPES, themes: Object.keys(vz.THEMES), demo: vz.DEMO });
      }
      if (req.method === 'POST' && url.pathname.startsWith('/api/')) {
        const body = JSON.parse(await readBody(req) || '{}');
        if (url.pathname === '/api/render') return json(res, 200, { svg: vz.render(body) });
        if (url.pathname === '/api/validate') return json(res, 200, { problems: vz.validate(body) });
        if (url.pathname === '/api/recommend') {
          const data = typeof body.csv === 'string' ? vz.parseCsv(body.csv) : body.data;
          return json(res, 200, vz.recommend(data, body.hint));
        }
        if (url.pathname === '/api/dashboard') return json(res, 200, { html: vz.dashboard(body) });
        if (url.pathname === '/api/deck') return json(res, 200, { html: vz.deck(body) });
        return json(res, 404, { error: 'unknown endpoint' });
      }
      return json(res, 404, { error: 'not found' });
    } catch (e) {
      return json(res, 400, { error: e.message });
    }
  });
}

function start(port) {
  const server = createServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`VZ-4 studio: http://127.0.0.1:${port}  (Ctrl+C to stop)`);
  });
  return server;
}

module.exports = { createServer, start };
