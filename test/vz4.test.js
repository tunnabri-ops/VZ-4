'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const vz = require('../src/vz4');
const mcp = require('../src/mcp');
const { createServer } = require('../src/server');

const SAMPLE = [
  { label: 'Alpha', value: 42 }, { label: 'Beta', value: 27 },
  { label: 'Gamma', value: 18 }, { label: 'Delta', value: 13 },
];

test('every chart type renders a standalone svg', () => {
  const specs = {
    bar: { data: SAMPLE }, hbar: { data: SAMPLE },
    line: { data: SAMPLE }, area: { data: SAMPLE },
    donut: { data: SAMPLE }, funnel: { data: SAMPLE },
    waffle: { data: SAMPLE }, treemap: { data: SAMPLE },
    sparkline: { data: SAMPLE }, timeline: { data: SAMPLE },
    gauge: { value: 72, label: 'Health' },
    kpi: { label: 'Revenue', value: 48200, delta: 12.4 },
    heatmap: { data: [[1, 2], [3, 4]] },
    scatter: { data: [{ x: 1, y: 2, label: 'a' }, { x: 3, y: 5 }] },
  };
  assert.deepStrictEqual(Object.keys(specs).sort(), [...vz.TYPES].sort());
  for (const [type, extra] of Object.entries(specs)) {
    const svg = vz.render({ type, title: `${type} demo`, ...extra });
    assert.ok(svg.startsWith('<svg'), type);
    assert.ok(svg.includes('<title>'), type + ' has accessible title');
    assert.ok(!svg.includes('NaN'), type + ' has no NaN');
    assert.ok(!svg.includes('undefined'), type + ' has no undefined');
  }
});

test('labels are escaped, never injected as markup', () => {
  const svg = vz.render({ type: 'bar', title: '<script>x</script>', data: [{ label: '<b>A</b>', value: 1 }] });
  assert.ok(!svg.includes('<script>'));
  assert.ok(svg.includes('&lt;script&gt;'));
});

test('bar chart handles negative values', () => {
  const svg = vz.render({ type: 'bar', data: [{ label: 'Up', value: 10 }, { label: 'Down', value: -6 }] });
  assert.ok(svg.includes('-6'));
  assert.ok(!svg.includes('NaN'));
});

test('donut shows percentages that sum to ~100', () => {
  const svg = vz.render({ type: 'donut', data: SAMPLE });
  const pcts = [...svg.matchAll(/(\d+\.\d)%/g)].map((m) => Number(m[1]));
  assert.strictEqual(pcts.length, 4);
  assert.ok(Math.abs(pcts.reduce((a, b) => a + b, 0) - 100) < 0.2);
});

test('waffle cells always sum to exactly 100', () => {
  const svg = vz.render({ type: 'waffle', data: [
    { label: 'A', value: 1 }, { label: 'B', value: 1 }, { label: 'C', value: 1 }] });
  const pcts = [...svg.matchAll(/>(\d+)%</g)].map((m) => Number(m[1]));
  assert.strictEqual(pcts.reduce((a, b) => a + b, 0), 100);
});

test('gauge clamps out-of-range values', () => {
  const svg = vz.render({ type: 'gauge', value: 250, max: 100, label: 'Load' });
  assert.ok(svg.includes('>100<'));
});

test('funnel reports conversion against the first stage', () => {
  const svg = vz.render({ type: 'funnel', data: [
    { label: 'Visit', value: 1000 }, { label: 'Buy', value: 250 }] });
  assert.ok(svg.includes('25.0% of first'));
});

test('line supports multiple series with a legend', () => {
  const svg = vz.render({ type: 'line', series: [
    { name: 'This year', data: [1, 3, 5] }, { name: 'Last year', data: [1, 2, 3] }] });
  assert.ok(svg.includes('This year') && svg.includes('Last year'));
  assert.strictEqual((svg.match(/<polyline/g) || []).length, 2);
});

test('scatter draws a trend line only when x varies', () => {
  const varied = vz.render({ type: 'scatter', data: [{ x: 1, y: 1 }, { x: 2, y: 3 }, { x: 3, y: 5 }] });
  assert.ok(varied.includes('stroke-dasharray'));
  const flat = vz.render({ type: 'scatter', data: [{ x: 2, y: 1 }, { x: 2, y: 3 }] });
  assert.ok(!flat.includes('stroke-dasharray'));
});

test('heatmap validates ragged rows', () => {
  assert.ok(vz.validate({ type: 'heatmap', data: [[1, 2], [3]] }).length > 0);
  assert.deepStrictEqual(vz.validate({ type: 'heatmap', data: [[1, 2], [3, 4]] }), []);
});

test('validate catches bad specs with readable problems', () => {
  assert.ok(vz.validate({ type: 'pie', data: SAMPLE }).some((p) => p.includes('type')));
  assert.ok(vz.validate({ type: 'donut', data: [{ label: 'A', value: -1 }] }).length > 0);
  assert.ok(vz.validate({ type: 'bar', theme: 'neon', data: SAMPLE }).some((p) => p.includes('theme')));
  assert.ok(vz.validate({ type: 'kpi' }).length > 0);
  assert.throws(() => vz.render({ type: 'bar', data: [] }), /non-empty/);
});

test('parseCsv handles headers, quotes and thousands separators', () => {
  const pts = vz.parseCsv('label,value\n"New York","1,240"\nDhaka,860\n');
  assert.deepStrictEqual(pts, [
    { label: 'New York', value: 1240 }, { label: 'Dhaka', value: 860 }]);
  assert.throws(() => vz.parseCsv('only-one-column'), /label,value/);
});

test('fmt compacts large numbers', () => {
  assert.strictEqual(vz.fmt(48200), '48.2K');
  assert.strictEqual(vz.fmt(1200000), '1.2M');
  assert.strictEqual(vz.fmt(999), '999');
  assert.strictEqual(vz.fmt(48200, { compact: false }), '48,200');
});

test('recommend picks by data shape', () => {
  assert.strictEqual(vz.recommend([[1, 2], [3, 4]]).type, 'heatmap');
  assert.strictEqual(vz.recommend([{ x: 1, y: 2 }]).type, 'scatter');
  assert.strictEqual(vz.recommend([{ label: 'Jan', value: 1 }, { label: 'Feb', value: 2 }, { label: 'Mar', value: 3 }]).type, 'line');
  assert.strictEqual(vz.recommend([{ label: 'Only', value: 5 }]).type, 'kpi');
  assert.strictEqual(vz.recommend(SAMPLE, 'share').type, 'donut');
  assert.strictEqual(vz.recommend(SAMPLE, 'conversion').type, 'funnel');
  const many = Array.from({ length: 14 }, (_, i) => ({ label: 'C' + i, value: i + 1 }));
  assert.strictEqual(vz.recommend(many).type, 'hbar');
});

test('dashboard is a standalone page with data tables', () => {
  const html = vz.dashboard(vz.DEMO);
  assert.ok(html.startsWith('<!DOCTYPE html>'));
  assert.strictEqual((html.match(/<section class="card">/g) || []).length, vz.DEMO.charts.length);
  assert.ok(html.includes('<table>'));
  assert.ok(!/(src|href)="https?:/.test(html), 'no external requests');
});

test('deck has one slide per entry and keyboard navigation', () => {
  const html = vz.deck({ title: 'Q4 review', slides: [
    { title: 'Growth', chart: { type: 'bar', data: SAMPLE }, note: 'Steady.' },
    { title: 'Share', chart: { type: 'donut', data: SAMPLE } }] });
  assert.strictEqual((html.match(/class="slide"/g) || []).length, 2);
  assert.ok(html.includes('ArrowRight'));
});

test('themes change the palette and background', () => {
  const light = vz.render({ type: 'bar', data: SAMPLE });
  const dark = vz.render({ type: 'bar', theme: 'dark', data: SAMPLE });
  assert.ok(light.includes(vz.THEMES.light.bg));
  assert.ok(dark.includes(vz.THEMES.dark.bg));
  assert.notStrictEqual(light, dark);
});

test('custom colours and sizes are honoured', () => {
  const svg = vz.render({ type: 'bar', width: 800, height: 500,
    data: [{ label: 'A', value: 5, color: '#123456' }] });
  assert.ok(svg.includes('viewBox="0 0 800 500"'));
  assert.ok(svg.includes('#123456'));
});

test('mcp tools list and call round-trip', () => {
  const list = mcp.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.strictEqual(list.result.tools.length, 5);
  const call = mcp.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call',
    params: { name: 'vz4_render', arguments: { spec: { type: 'bar', data: SAMPLE } } } });
  assert.ok(call.result.content[0].text.startsWith('<svg'));
  const bad = mcp.handle({ jsonrpc: '2.0', id: 3, method: 'tools/call',
    params: { name: 'vz4_render', arguments: { spec: { type: 'nope' } } } });
  assert.strictEqual(bad.result.isError, true);
});

test('http api renders and reports errors as json', async () => {
  const server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const post = (path, body) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method: 'POST',
      headers: { 'Content-Type': 'application/json' } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(data) }));
    });
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
  try {
    const ok = await post('/api/render', { type: 'donut', data: SAMPLE });
    assert.strictEqual(ok.status, 200);
    assert.ok(ok.body.svg.startsWith('<svg'));
    const bad = await post('/api/render', { type: 'donut', data: [] });
    assert.strictEqual(bad.status, 400);
    assert.ok(bad.body.error);
    const rec = await post('/api/recommend', { csv: 'a,1\nb,2\n' });
    assert.strictEqual(rec.status, 200);
    assert.ok(rec.body.type);
  } finally {
    server.close();
  }
});
