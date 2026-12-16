'use strict';
/**
 * VZ-4 core: data in, publication-ready SVG infographics out.
 * Pure functions, zero dependencies, runs in Node and the browser.
 * Every renderer returns a standalone <svg> string with <title>/<desc>
 * for screen readers; dashboards and decks are standalone HTML strings.
 */

const THEMES = {
  light: {
    name: 'light', bg: '#ffffff', ink: '#17202b', muted: '#5b6b7c', grid: '#e3e9f0',
    palette: ['#2563eb', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'],
  },
  dark: {
    name: 'dark', bg: '#0f1622', ink: '#eef3f9', muted: '#93a5ba', grid: '#243248',
    palette: ['#60a5fa', '#fbbf24', '#34d399', '#f87171', '#a78bfa', '#22d3ee', '#f472b6', '#a3e635'],
  },
  mono: {
    name: 'mono', bg: '#fafafa', ink: '#111111', muted: '#666666', grid: '#dddddd',
    palette: ['#111111', '#444444', '#777777', '#aaaaaa', '#222222', '#555555', '#888888', '#bbbbbb'],
  },
  sunset: {
    name: 'sunset', bg: '#fff8f1', ink: '#3a2415', muted: '#8a6a52', grid: '#f3e0cd',
    palette: ['#ea580c', '#db2777', '#9333ea', '#0891b2', '#65a30d', '#d97706', '#dc2626', '#0d9488'],
  },
};

const TYPES = [
  'bar', 'hbar', 'line', 'area', 'donut', 'gauge', 'funnel',
  'waffle', 'heatmap', 'sparkline', 'kpi', 'timeline', 'scatter', 'treemap',
];

function theme(name) {
  const t = THEMES[name || 'light'];
  if (!t) throw new Error(`unknown theme "${name}" (have: ${Object.keys(THEMES).join(', ')})`);
  return t;
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function fmt(n, opts = {}) {
  if (!Number.isFinite(n)) return '–';
  const abs = Math.abs(n);
  if (opts.compact !== false && abs >= 10000) {
    const units = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
    for (const [v, u] of units) {
      if (abs >= v) {
        const x = n / v;
        return (Math.abs(x) >= 100 ? x.toFixed(0) : x.toFixed(1).replace(/\.0$/, '')) + u;
      }
    }
  }
  if (Number.isInteger(n)) return n.toLocaleString('en-US');
  return String(Math.round(n * 100) / 100);
}

function num(v, what) {
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[,\s%]/g, ''));
  if (!Number.isFinite(n)) throw new Error(`${what} is not a number: ${JSON.stringify(v)}`);
  return n;
}

/** Normalise input into [{label, value, color?}] (or keep extra fields). */
function points(data) {
  if (!Array.isArray(data) || data.length === 0) throw new Error('data must be a non-empty array');
  return data.map((d, i) => {
    if (typeof d === 'number') return { label: String(i + 1), value: d };
    if (d && typeof d === 'object') {
      const label = d.label != null ? String(d.label) : (d.name != null ? String(d.name) : String(i + 1));
      const value = num(d.value != null ? d.value : d.y, `data[${i}].value`);
      return { ...d, label, value };
    }
    throw new Error(`data[${i}] must be a number or {label, value}`);
  });
}

/** Parse CSV text ("label,value" rows, header optional) into points. */
function parseCsv(text) {
  const rows = String(text).trim().split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
  if (!rows.length) throw new Error('empty CSV');
  const split = (row) => {
    const cells = [];
    let cur = '', quoted = false;
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (quoted) {
        if (ch === '"' && row[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') quoted = false;
        else cur += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === ',') { cells.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    cells.push(cur.trim());
    return cells;
  };
  let start = 0;
  const head = split(rows[0]);
  if (head.length >= 2 && Number.isNaN(Number(head[1].replace(/[,\s%]/g, '')))) start = 1;
  const out = [];
  for (let i = start; i < rows.length; i++) {
    const cells = split(rows[i]);
    if (cells.length < 2) throw new Error(`CSV row ${i + 1} needs label,value`);
    out.push({ label: cells[0], value: num(cells[1], `CSV row ${i + 1}`) });
  }
  if (!out.length) throw new Error('CSV has no data rows');
  return out;
}

function validate(spec) {
  const problems = [];
  if (!spec || typeof spec !== 'object') return ['spec must be an object'];
  if (!TYPES.includes(spec.type)) problems.push(`type must be one of: ${TYPES.join(', ')}`);
  try { theme(spec.theme); } catch (e) { problems.push(e.message); }
  if (spec.type === 'kpi') {
    if (spec.value == null) problems.push('kpi needs a value');
  } else if (spec.type === 'gauge') {
    if (spec.value == null) problems.push('gauge needs a value');
    if (spec.max != null && spec.min != null && num(spec.max, 'max') <= num(spec.min, 'min')) {
      problems.push('gauge max must be greater than min');
    }
  } else if (spec.type === 'scatter') {
    if (!Array.isArray(spec.data) || !spec.data.length) problems.push('scatter needs data: [{x, y}]');
    else spec.data.forEach((d, i) => {
      if (!d || !Number.isFinite(Number(d.x)) || !Number.isFinite(Number(d.y))) {
        problems.push(`scatter data[${i}] needs numeric x and y`);
      }
    });
  } else if (spec.type === 'heatmap') {
    if (!Array.isArray(spec.data) || !spec.data.length || !Array.isArray(spec.data[0])) {
      problems.push('heatmap needs data as a 2D array of numbers');
    } else {
      const w = spec.data[0].length;
      spec.data.forEach((row, i) => {
        if (!Array.isArray(row) || row.length !== w) problems.push(`heatmap row ${i} has a different length`);
        else row.forEach((c, j) => { if (!Number.isFinite(Number(c))) problems.push(`heatmap[${i}][${j}] is not a number`); });
      });
    }
  } else if (['line', 'area'].includes(spec.type) && Array.isArray(spec.series)) {
    if (!spec.series.length) problems.push('series must not be empty');
    spec.series.forEach((s, i) => {
      try { points(s && s.data); } catch (e) { problems.push(`series[${i}]: ${e.message}`); }
    });
  } else if (TYPES.includes(spec.type)) {
    try {
      const pts = points(spec.data);
      if (['donut', 'funnel', 'waffle', 'treemap'].includes(spec.type) && pts.some((p) => p.value < 0)) {
        problems.push(`${spec.type} cannot show negative values`);
      }
      if (spec.type === 'donut' && pts.reduce((a, p) => a + p.value, 0) <= 0) problems.push('donut values must sum above zero');
    } catch (e) { problems.push(e.message); }
  }
  for (const k of ['width', 'height']) {
    if (spec[k] != null && (!Number.isFinite(Number(spec[k])) || Number(spec[k]) < 80)) {
      problems.push(`${k} must be a number >= 80`);
    }
  }
  return problems;
}

function svgOpen(spec, t, w, h, desc) {
  const title = spec.title || `${spec.type} chart`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif">`
    + `<title>${esc(title)}</title><desc>${esc(desc || title)}</desc>`
    + `<rect width="${w}" height="${h}" rx="12" fill="${t.bg}"/>`;
}

function header(spec, t, w) {
  let y = 30;
  let out = '';
  if (spec.title) { out += `<text x="24" y="${y}" font-size="17" font-weight="700" fill="${t.ink}">${esc(spec.title)}</text>`; y += 20; }
  if (spec.subtitle) { out += `<text x="24" y="${y}" font-size="12" fill="${t.muted}">${esc(spec.subtitle)}</text>`; y += 8; }
  return { svg: out, top: spec.title || spec.subtitle ? y + 14 : 24 };
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

function color(t, i, p) { return (p && p.color) || t.palette[i % t.palette.length]; }

/* ------------------------------ renderers ------------------------------ */

function renderBar(spec, t, horizontal) {
  const pts = points(spec.data);
  const w = spec.width || 640, h = spec.height || 400;
  const head = header(spec, t, w);
  const max = niceMax(Math.max(...pts.map((p) => p.value), 0));
  const min = Math.min(0, ...pts.map((p) => p.value));
  let body = head.svg;
  if (!horizontal) {
    const left = 56, right = w - 20, bottom = h - 44, top = head.top;
    const zeroY = bottom - ((0 - min) / (max - min)) * (bottom - top);
    for (let i = 0; i <= 4; i++) {
      const v = min + ((max - min) * i) / 4;
      const y = bottom - ((v - min) / (max - min)) * (bottom - top);
      body += `<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="${t.grid}"/>`
        + `<text x="${left - 8}" y="${y + 4}" font-size="11" text-anchor="end" fill="${t.muted}">${esc(fmt(v))}</text>`;
    }
    const slot = (right - left) / pts.length;
    const bw = Math.min(56, slot * 0.62);
    pts.forEach((p, i) => {
      const cx = left + slot * i + slot / 2;
      const y = bottom - ((p.value - min) / (max - min)) * (bottom - top);
      const yTop = Math.min(y, zeroY), bh = Math.max(2, Math.abs(zeroY - y));
      body += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${yTop.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${color(t, i, p)}"/>`
        + `<text x="${cx}" y="${(p.value >= 0 ? yTop - 6 : yTop + bh + 16).toFixed(1)}" font-size="12" font-weight="600" text-anchor="middle" fill="${t.ink}">${esc(fmt(p.value))}</text>`
        + `<text x="${cx}" y="${bottom + 20}" font-size="11.5" text-anchor="middle" fill="${t.muted}">${esc(trunc(p.label, 14))}</text>`;
    });
  } else {
    const left = 130, right = w - 64, top = head.top, bottom = h - 24;
    const slot = (bottom - top) / pts.length;
    const bh = Math.min(30, slot * 0.58);
    pts.forEach((p, i) => {
      const cy = top + slot * i + slot / 2;
      const bw = Math.max(2, ((p.value - min) / (max - min)) * (right - left));
      body += `<text x="${left - 10}" y="${cy + 4}" font-size="12" text-anchor="end" fill="${t.ink}">${esc(trunc(p.label, 18))}</text>`
        + `<rect x="${left}" y="${(cy - bh / 2).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${color(t, i, p)}"/>`
        + `<text x="${(left + bw + 8).toFixed(1)}" y="${cy + 4}" font-size="12" font-weight="600" fill="${t.ink}">${esc(fmt(p.value))}</text>`;
    });
  }
  return svgOpen(spec, t, w, h, describe(pts)) + body + '</svg>';
}

function trunc(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function describe(pts) { return pts.map((p) => `${p.label}: ${fmt(p.value, { compact: false })}`).join(', '); }

function renderLine(spec, t, area) {
  const series = Array.isArray(spec.series) && spec.series.length
    ? spec.series.map((s, i) => ({ name: s.name || `Series ${i + 1}`, pts: points(s.data), color: s.color }))
    : [{ name: spec.title || 'Value', pts: points(spec.data) }];
  const w = spec.width || 640, h = spec.height || 400;
  const head = header(spec, t, w);
  const all = series.flatMap((s) => s.pts.map((p) => p.value));
  const max = niceMax(Math.max(...all)), min = Math.min(0, ...all);
  const left = 56, right = w - 20, bottom = h - 44, top = head.top;
  const n = Math.max(...series.map((s) => s.pts.length));
  const X = (i) => left + (n === 1 ? (right - left) / 2 : (i / (n - 1)) * (right - left));
  const Y = (v) => bottom - ((v - min) / (max - min)) * (bottom - top);
  let body = head.svg;
  for (let i = 0; i <= 4; i++) {
    const v = min + ((max - min) * i) / 4, y = Y(v);
    body += `<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" stroke="${t.grid}"/>`
      + `<text x="${left - 8}" y="${y + 4}" font-size="11" text-anchor="end" fill="${t.muted}">${esc(fmt(v))}</text>`;
  }
  series.forEach((s, si) => {
    const c = s.color || t.palette[si % t.palette.length];
    const line = s.pts.map((p, i) => `${X(i).toFixed(1)},${Y(p.value).toFixed(1)}`).join(' ');
    if (area) body += `<polygon points="${left},${Y(Math.max(min, 0))} ${line} ${X(s.pts.length - 1).toFixed(1)},${Y(Math.max(min, 0))}" fill="${c}" opacity="0.16"/>`;
    body += `<polyline points="${line}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    s.pts.forEach((p, i) => { body += `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.value).toFixed(1)}" r="3.2" fill="${c}"/>`; });
    if (series.length > 1) {
      body += `<circle cx="${left + si * 130}" cy="${h - 14}" r="5" fill="${c}"/>`
        + `<text x="${left + si * 130 + 10}" y="${h - 10}" font-size="11.5" fill="${t.muted}">${esc(trunc(s.name, 16))}</text>`;
    }
  });
  const labels = series[0].pts;
  const step = Math.ceil(labels.length / 8);
  labels.forEach((p, i) => {
    if (i % step === 0 || i === labels.length - 1) {
      body += `<text x="${X(i).toFixed(1)}" y="${bottom + 20}" font-size="11.5" text-anchor="middle" fill="${t.muted}">${esc(trunc(p.label, 10))}</text>`;
    }
  });
  return svgOpen(spec, t, w, h, series.map((s) => `${s.name} — ${describe(s.pts)}`).join('; ')) + body + '</svg>';
}

function polar(cx, cy, r, deg) {
  const a = ((deg - 90) * Math.PI) / 180;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

function renderDonut(spec, t) {
  const pts = points(spec.data).filter((p) => p.value > 0);
  const total = pts.reduce((a, p) => a + p.value, 0);
  const w = spec.width || 640, h = spec.height || 400;
  const head = header(spec, t, w);
  const cx = 210, cy = head.top + (h - head.top - 16) / 2;
  const R = Math.min(130, (h - head.top - 40) / 2), r = R * 0.62;
  let body = head.svg, angle = 0;
  pts.forEach((p, i) => {
    const sweep = (p.value / total) * 360;
    const a0 = angle, a1 = angle + sweep;
    angle = a1;
    if (pts.length === 1) {
      body += `<circle cx="${cx}" cy="${cy}" r="${(R + r) / 2}" fill="none" stroke="${color(t, i, p)}" stroke-width="${R - r}"/>`;
    } else {
      const [x0, y0] = polar(cx, cy, R, a0), [x1, y1] = polar(cx, cy, R, a1);
      const [x2, y2] = polar(cx, cy, r, a1), [x3, y3] = polar(cx, cy, r, a0);
      const large = sweep > 180 ? 1 : 0;
      body += `<path d="M${x0.toFixed(1)},${y0.toFixed(1)} A${R},${R} 0 ${large} 1 ${x1.toFixed(1)},${y1.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)} A${r},${r} 0 ${large} 0 ${x3.toFixed(1)},${y3.toFixed(1)} Z" fill="${color(t, i, p)}" stroke="${t.bg}" stroke-width="2"/>`;
    }
    const ly = head.top + 22 + i * 30;
    body += `<rect x="400" y="${ly - 11}" width="13" height="13" rx="3" fill="${color(t, i, p)}"/>`
      + `<text x="422" y="${ly}" font-size="13" fill="${t.ink}">${esc(trunc(p.label, 22))}</text>`
      + `<text x="${w - 24}" y="${ly}" font-size="13" font-weight="600" text-anchor="end" fill="${t.ink}">${((p.value / total) * 100).toFixed(1)}%</text>`;
  });
  body += `<text x="${cx}" y="${cy - 2}" font-size="24" font-weight="800" text-anchor="middle" fill="${t.ink}">${esc(fmt(total))}</text>`
    + `<text x="${cx}" y="${cy + 20}" font-size="11.5" text-anchor="middle" fill="${t.muted}">${esc(spec.centerLabel || 'total')}</text>`;
  return svgOpen(spec, t, w, h, describe(pts)) + body + '</svg>';
}

function renderGauge(spec, t) {
  const min = spec.min != null ? num(spec.min, 'min') : 0;
  const max = spec.max != null ? num(spec.max, 'max') : 100;
  const value = Math.min(max, Math.max(min, num(spec.value, 'value')));
  const frac = (value - min) / (max - min);
  const w = spec.width || 480, h = spec.height || 320;
  const head = header(spec, t, w);
  const cx = w / 2, cy = h - 70, R = Math.min(w / 2 - 60, h - head.top - 90);
  const arc = (f0, f1, stroke, width) => {
    const [x0, y0] = polar(cx, cy, R, -90 + f0 * 180);
    const [x1, y1] = polar(cx, cy, R, -90 + f1 * 180);
    return `<path d="M${x0.toFixed(1)},${y0.toFixed(1)} A${R},${R} 0 ${f1 - f0 > 0.5 ? 1 : 0} 1 ${x1.toFixed(1)},${y1.toFixed(1)}" fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round"/>`;
  };
  const c = frac < 0.4 ? t.palette[3] : frac < 0.75 ? t.palette[1] : t.palette[2];
  let body = head.svg + arc(0, 1, t.grid, 26) + (frac > 0 ? arc(0, frac, spec.color || c, 26) : '');
  body += `<text x="${cx}" y="${cy - 18}" font-size="40" font-weight="800" text-anchor="middle" fill="${t.ink}">${esc(fmt(value, { compact: false }))}${esc(spec.unit || '')}</text>`
    + `<text x="${cx}" y="${cy + 8}" font-size="12.5" text-anchor="middle" fill="${t.muted}">${esc(spec.label || '')}</text>`
    + `<text x="${cx - R}" y="${cy + 28}" font-size="11.5" text-anchor="middle" fill="${t.muted}">${esc(fmt(min))}</text>`
    + `<text x="${cx + R}" y="${cy + 28}" font-size="11.5" text-anchor="middle" fill="${t.muted}">${esc(fmt(max))}</text>`;
  return svgOpen(spec, t, w, h, `${spec.label || 'value'}: ${value} of ${max}`) + body + '</svg>';
}

function renderFunnel(spec, t) {
  const pts = points(spec.data);
  const w = spec.width || 640, h = spec.height || 400;
  const head = header(spec, t, w);
  const max = Math.max(...pts.map((p) => p.value), 1);
  const top = head.top, slot = (h - top - 20) / pts.length, bh = Math.min(52, slot - 10);
  const cx = w / 2 - 70, maxW = 380;
  let body = head.svg;
  pts.forEach((p, i) => {
    const bw = Math.max(36, (p.value / max) * maxW);
    const y = top + slot * i + (slot - bh) / 2;
    const conv = i === 0 ? '100%' : `${((p.value / pts[0].value) * 100).toFixed(1)}% of first`;
    body += `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" rx="6" fill="${color(t, i, p)}"/>`
      + `<text x="${cx}" y="${(y + bh / 2 + 5).toFixed(1)}" font-size="14" font-weight="700" text-anchor="middle" fill="#ffffff">${esc(fmt(p.value))}</text>`
      + `<text x="${cx + maxW / 2 + 18}" y="${(y + bh / 2 - 2).toFixed(1)}" font-size="13" font-weight="600" fill="${t.ink}">${esc(trunc(p.label, 20))}</text>`
      + `<text x="${cx + maxW / 2 + 18}" y="${(y + bh / 2 + 16).toFixed(1)}" font-size="11.5" fill="${t.muted}">${conv}</text>`;
  });
  return svgOpen(spec, t, w, h, describe(pts)) + body + '</svg>';
}

function renderWaffle(spec, t) {
  const pts = points(spec.data).filter((p) => p.value > 0);
  const total = pts.reduce((a, p) => a + p.value, 0);
  const w = spec.width || 640, h = spec.height || 400;
  const head = header(spec, t, w);
  // Largest-remainder allocation so cells always sum to exactly 100.
  const raw = pts.map((p) => (p.value / total) * 100);
  const cells = raw.map(Math.floor);
  let left = 100 - cells.reduce((a, c) => a + c, 0);
  raw.map((r, i) => [r - cells[i], i]).sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => { if (left > 0) { cells[i]++; left--; } });
  const size = 26, gap = 5, x0 = 40, y0 = head.top + 6;
  let body = head.svg, idx = 0;
  pts.forEach((p, pi) => {
    for (let k = 0; k < cells[pi]; k++, idx++) {
      const col = idx % 10, row = Math.floor(idx / 10);
      body += `<rect x="${x0 + col * (size + gap)}" y="${y0 + row * (size + gap)}" width="${size}" height="${size}" rx="5" fill="${color(t, pi, p)}"/>`;
    }
    const ly = head.top + 24 + pi * 30;
    body += `<rect x="400" y="${ly - 11}" width="13" height="13" rx="3" fill="${color(t, pi, p)}"/>`
      + `<text x="422" y="${ly}" font-size="13" fill="${t.ink}">${esc(trunc(p.label, 20))}</text>`
      + `<text x="${w - 24}" y="${ly}" font-size="13" font-weight="600" text-anchor="end" fill="${t.ink}">${cells[pi]}%</text>`;
  });
  return svgOpen(spec, t, w, h, describe(pts)) + body + '</svg>';
}

function renderHeatmap(spec, t) {
  const rows = spec.data.map((r) => r.map((c) => num(c, 'heatmap cell')));
  const rowLabels = spec.rowLabels || rows.map((_, i) => `R${i + 1}`);
  const colLabels = spec.colLabels || rows[0].map((_, i) => `C${i + 1}`);
  const w = spec.width || 640, h = spec.height || 400;
  const head = header(spec, t, w);
  const flat = rows.flat(), max = Math.max(...flat), min = Math.min(...flat);
  const left = 110, top = head.top + 24;
  const cw = (w - left - 24) / rows[0].length, ch = (h - top - 20) / rows.length;
  const base = spec.color || t.palette[0];
  let body = head.svg;
  colLabels.forEach((c, j) => {
    body += `<text x="${(left + cw * j + cw / 2).toFixed(1)}" y="${top - 8}" font-size="11.5" text-anchor="middle" fill="${t.muted}">${esc(trunc(c, 10))}</text>`;
  });
  rows.forEach((row, i) => {
    body += `<text x="${left - 10}" y="${(top + ch * i + ch / 2 + 4).toFixed(1)}" font-size="12" text-anchor="end" fill="${t.ink}">${esc(trunc(rowLabels[i], 14))}</text>`;
    row.forEach((v, j) => {
      const f = max === min ? 0.5 : (v - min) / (max - min);
      body += `<rect x="${(left + cw * j + 2).toFixed(1)}" y="${(top + ch * i + 2).toFixed(1)}" width="${(cw - 4).toFixed(1)}" height="${(ch - 4).toFixed(1)}" rx="5" fill="${base}" opacity="${(0.12 + f * 0.88).toFixed(2)}"/>`
        + (cw > 44 && ch > 24 ? `<text x="${(left + cw * j + cw / 2).toFixed(1)}" y="${(top + ch * i + ch / 2 + 4).toFixed(1)}" font-size="11.5" font-weight="600" text-anchor="middle" fill="${f > 0.55 ? '#ffffff' : t.ink}">${esc(fmt(v))}</text>` : '');
    });
  });
  return svgOpen(spec, t, w, h, `heatmap ${rows.length}x${rows[0].length}, min ${min}, max ${max}`) + body + '</svg>';
}

function renderSparkline(spec, t) {
  const pts = points(spec.data);
  const w = spec.width || 320, h = spec.height || 110;
  const max = Math.max(...pts.map((p) => p.value)), min = Math.min(...pts.map((p) => p.value));
  const X = (i) => 14 + (pts.length === 1 ? (w - 28) / 2 : (i / (pts.length - 1)) * (w - 28));
  const Y = (v) => h - 26 - ((v - min) / (max - min || 1)) * (h - 58);
  const line = pts.map((p, i) => `${X(i).toFixed(1)},${Y(p.value).toFixed(1)}`).join(' ');
  const c = spec.color || t.palette[0];
  const last = pts[pts.length - 1], first = pts[0];
  const delta = first.value === 0 ? 0 : ((last.value - first.value) / Math.abs(first.value)) * 100;
  let body = `<text x="14" y="24" font-size="12.5" fill="${t.muted}">${esc(spec.title || last.label)}</text>`
    + `<text x="${w - 14}" y="24" font-size="15" font-weight="800" text-anchor="end" fill="${t.ink}">${esc(fmt(last.value))}</text>`
    + `<polygon points="14,${h - 14} ${line} ${(w - 14)},${h - 14}" fill="${c}" opacity="0.14"/>`
    + `<polyline points="${line}" fill="none" stroke="${c}" stroke-width="2.2" stroke-linejoin="round"/>`
    + `<circle cx="${X(pts.length - 1).toFixed(1)}" cy="${Y(last.value).toFixed(1)}" r="3.4" fill="${c}"/>`
    + `<text x="14" y="${h - 2}" font-size="10.5" fill="${delta >= 0 ? t.palette[2] : t.palette[3]}">${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta).toFixed(1)}%</text>`;
  return svgOpen(spec, t, w, h, describe(pts)) + body + '</svg>';
}

function renderKpi(spec, t) {
  const w = spec.width || 320, h = spec.height || 170;
  const value = num(spec.value, 'value');
  let body = `<text x="24" y="42" font-size="13" font-weight="600" fill="${t.muted}">${esc((spec.label || spec.title || 'Metric').toUpperCase())}</text>`
    + `<text x="24" y="96" font-size="42" font-weight="800" fill="${t.ink}">${esc(spec.prefix || '')}${esc(fmt(value, { compact: false }))}${esc(spec.unit || '')}</text>`;
  if (spec.delta != null) {
    const d = num(spec.delta, 'delta');
    const good = spec.invert ? d < 0 : d >= 0;
    body += `<rect x="24" y="112" width="86" height="24" rx="12" fill="${good ? t.palette[2] : t.palette[3]}" opacity="0.16"/>`
      + `<text x="67" y="128" font-size="12.5" font-weight="700" text-anchor="middle" fill="${good ? t.palette[2] : t.palette[3]}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d)}%</text>`
      + (spec.deltaLabel ? `<text x="120" y="128" font-size="12" fill="${t.muted}">${esc(spec.deltaLabel)}</text>` : '');
  }
  if (Array.isArray(spec.data) && spec.data.length > 1) {
    const pts = points(spec.data);
    const max = Math.max(...pts.map((p) => p.value)), min = Math.min(...pts.map((p) => p.value));
    const line = pts.map((p, i) => `${(180 + (i / (pts.length - 1)) * (w - 204)).toFixed(1)},${(128 - ((p.value - min) / (max - min || 1)) * 44).toFixed(1)}`).join(' ');
    body += `<polyline points="${line}" fill="none" stroke="${t.palette[0]}" stroke-width="2.2" stroke-linejoin="round"/>`;
  }
  return svgOpen(spec, t, w, h, `${spec.label || 'metric'}: ${value}`) + body + '</svg>';
}

function renderTimeline(spec, t) {
  const pts = points(spec.data);
  const w = spec.width || 760, h = spec.height || 300;
  const head = header(spec, t, w);
  const left = 50, right = w - 50, cy = head.top + (h - head.top) / 2;
  let body = head.svg + `<line x1="${left}" y1="${cy}" x2="${right}" y2="${cy}" stroke="${t.grid}" stroke-width="3" stroke-linecap="round"/>`;
  pts.forEach((p, i) => {
    const x = pts.length === 1 ? w / 2 : left + (i / (pts.length - 1)) * (right - left);
    const up = i % 2 === 0;
    const ly = up ? cy - 44 : cy + 58;
    body += `<circle cx="${x.toFixed(1)}" cy="${cy}" r="8" fill="${color(t, i, p)}" stroke="${t.bg}" stroke-width="3"/>`
      + `<line x1="${x.toFixed(1)}" y1="${cy}" x2="${x.toFixed(1)}" y2="${up ? cy - 26 : cy + 26}" stroke="${t.grid}" stroke-width="2"/>`
      + `<text x="${x.toFixed(1)}" y="${ly}" font-size="13" font-weight="700" text-anchor="middle" fill="${t.ink}">${esc(fmt(p.value, { compact: false }))}</text>`
      + `<text x="${x.toFixed(1)}" y="${ly + (up ? -18 : 18)}" font-size="11.5" text-anchor="middle" fill="${t.muted}">${esc(trunc(p.label, 16))}</text>`;
  });
  return svgOpen(spec, t, w, h, describe(pts)) + body + '</svg>';
}

function renderScatter(spec, t) {
  const pts = spec.data.map((d, i) => ({ x: num(d.x, `data[${i}].x`), y: num(d.y, `data[${i}].y`), label: d.label, color: d.color }));
  const w = spec.width || 640, h = spec.height || 400;
  const head = header(spec, t, w);
  const left = 56, right = w - 24, bottom = h - 48, top = head.top;
  const xMax = niceMax(Math.max(...pts.map((p) => p.x))), xMin = Math.min(0, ...pts.map((p) => p.x));
  const yMax = niceMax(Math.max(...pts.map((p) => p.y))), yMin = Math.min(0, ...pts.map((p) => p.y));
  const X = (v) => left + ((v - xMin) / (xMax - xMin)) * (right - left);
  const Y = (v) => bottom - ((v - yMin) / (yMax - yMin)) * (bottom - top);
  let body = head.svg;
  for (let i = 0; i <= 4; i++) {
    const v = yMin + ((yMax - yMin) * i) / 4;
    body += `<line x1="${left}" y1="${Y(v)}" x2="${right}" y2="${Y(v)}" stroke="${t.grid}"/>`
      + `<text x="${left - 8}" y="${Y(v) + 4}" font-size="11" text-anchor="end" fill="${t.muted}">${esc(fmt(v))}</text>`;
    const xv = xMin + ((xMax - xMin) * i) / 4;
    body += `<text x="${X(xv)}" y="${bottom + 20}" font-size="11" text-anchor="middle" fill="${t.muted}">${esc(fmt(xv))}</text>`;
  }
  // Least-squares trend line, only when x actually varies.
  const mx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const my = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const denom = pts.reduce((a, p) => a + (p.x - mx) ** 2, 0);
  if (denom > 0 && spec.trend !== false) {
    const slope = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / denom;
    const at = (x) => my + slope * (x - mx);
    body += `<line x1="${X(xMin).toFixed(1)}" y1="${Y(Math.max(yMin, Math.min(yMax, at(xMin)))).toFixed(1)}" x2="${X(xMax).toFixed(1)}" y2="${Y(Math.max(yMin, Math.min(yMax, at(xMax)))).toFixed(1)}" stroke="${t.muted}" stroke-dasharray="5 5" stroke-width="1.6"/>`;
  }
  pts.forEach((p, i) => {
    body += `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="5.5" fill="${p.color || t.palette[i % t.palette.length]}" opacity="0.85"/>`
      + (p.label ? `<text x="${(X(p.x) + 9).toFixed(1)}" y="${(Y(p.y) + 4).toFixed(1)}" font-size="11.5" fill="${t.ink}">${esc(trunc(p.label, 14))}</text>` : '');
  });
  if (spec.xLabel) body += `<text x="${(left + right) / 2}" y="${h - 8}" font-size="12" text-anchor="middle" fill="${t.muted}">${esc(spec.xLabel)}</text>`;
  if (spec.yLabel) body += `<text x="16" y="${(top + bottom) / 2}" font-size="12" text-anchor="middle" fill="${t.muted}" transform="rotate(-90 16 ${(top + bottom) / 2})">${esc(spec.yLabel)}</text>`;
  return svgOpen(spec, t, w, h, `${pts.length} points`) + body + '</svg>';
}

function renderTreemap(spec, t) {
  const pts = points(spec.data).filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
  const w = spec.width || 640, h = spec.height || 400;
  const head = header(spec, t, w);
  const total = pts.reduce((a, p) => a + p.value, 0);
  // Slice-and-dice: alternate split direction by rectangle aspect.
  const rects = [];
  (function split(items, x, y, rw, rh) {
    if (!items.length) return;
    if (items.length === 1) { rects.push({ p: items[0], x, y, rw, rh }); return; }
    const sum = items.reduce((a, p) => a + p.value, 0);
    let acc = 0, cut = 1;
    while (cut < items.length - 1 && acc + items[cut - 1].value < sum / 2) { acc += items[cut - 1].value; cut++; }
    const first = items.slice(0, cut), rest = items.slice(cut);
    const fSum = first.reduce((a, p) => a + p.value, 0);
    if (rw >= rh) {
      const fw = (fSum / sum) * rw;
      split(first, x, y, fw, rh); split(rest, x + fw, y, rw - fw, rh);
    } else {
      const fh = (fSum / sum) * rh;
      split(first, x, y, rw, fh); split(rest, x, y + fh, rw, rh - fh);
    }
  })(pts, 24, head.top, w - 48, h - head.top - 24);
  let body = head.svg;
  rects.forEach(({ p, x, y, rw, rh }, i) => {
    body += `<rect x="${(x + 2).toFixed(1)}" y="${(y + 2).toFixed(1)}" width="${Math.max(0, rw - 4).toFixed(1)}" height="${Math.max(0, rh - 4).toFixed(1)}" rx="6" fill="${color(t, i, p)}"/>`;
    if (rw > 74 && rh > 40) {
      body += `<text x="${(x + 12).toFixed(1)}" y="${(y + 24).toFixed(1)}" font-size="13" font-weight="700" fill="#ffffff">${esc(trunc(p.label, Math.floor(rw / 9)))}</text>`
        + `<text x="${(x + 12).toFixed(1)}" y="${(y + 44).toFixed(1)}" font-size="12" fill="#ffffff" opacity="0.9">${esc(fmt(p.value))} · ${((p.value / total) * 100).toFixed(1)}%</text>`;
    }
  });
  return svgOpen(spec, t, w, h, describe(pts)) + body + '</svg>';
}

const RENDERERS = {
  bar: (s, t) => renderBar(s, t, false),
  hbar: (s, t) => renderBar(s, t, true),
  line: (s, t) => renderLine(s, t, false),
  area: (s, t) => renderLine(s, t, true),
  donut: renderDonut, gauge: renderGauge, funnel: renderFunnel,
  waffle: renderWaffle, heatmap: renderHeatmap, sparkline: renderSparkline,
  kpi: renderKpi, timeline: renderTimeline, scatter: renderScatter, treemap: renderTreemap,
};

function render(spec) {
  const problems = validate(spec);
  if (problems.length) throw new Error(problems.join('; '));
  return RENDERERS[spec.type](spec, theme(spec.theme));
}

/** Suggest a chart type from the shape of the data, with the reason. */
function recommend(data, hint) {
  if (Array.isArray(data) && data.length && Array.isArray(data[0])) {
    return { type: 'heatmap', reason: '2D grid of numbers reads best as a heatmap', alternatives: [] };
  }
  if (Array.isArray(data) && data.length && data[0] && typeof data[0] === 'object' && 'x' in data[0] && 'y' in data[0]) {
    return { type: 'scatter', reason: 'paired x/y values show correlation as a scatter plot', alternatives: [] };
  }
  const pts = points(data);
  const neg = pts.some((p) => p.value < 0);
  const total = pts.reduce((a, p) => a + p.value, 0);
  const shares = !neg && total > 0;
  const timeLike = pts.every((p) => /(\d{4}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|q[1-4]|week|day|mon|tue|wed|thu|fri|sat|sun)/i.test(p.label));
  if (hint === 'share' && shares) {
    return pts.length <= 6
      ? { type: 'donut', reason: 'few categories, part-to-whole shares', alternatives: ['waffle', 'treemap'] }
      : { type: 'treemap', reason: 'many categories, area shows share without tiny slices', alternatives: ['hbar'] };
  }
  if (hint === 'conversion') return { type: 'funnel', reason: 'staged drop-off is a funnel', alternatives: ['bar'] };
  if (timeLike && pts.length >= 3) return { type: 'line', reason: 'labels look like time, trend over time is a line', alternatives: ['area', 'bar'] };
  if (pts.length === 1) return { type: 'kpi', reason: 'a single number is a KPI card, not a chart', alternatives: ['gauge'] };
  if (pts.length > 10) return { type: 'hbar', reason: 'many categories need horizontal labels to stay readable', alternatives: ['treemap'] };
  if (shares && pts.length <= 5 && pts.every((p) => p.value / total > 0.04)) {
    return { type: 'bar', reason: 'comparing category sizes; bar is safer than slices, donut works for shares', alternatives: ['donut', 'waffle'] };
  }
  return { type: 'bar', reason: 'comparing values across categories', alternatives: ['hbar'] };
}

/** Accessible data table for a spec (the numbers behind the picture). */
function dataTable(spec) {
  if (spec.type === 'heatmap') {
    const cols = spec.colLabels || spec.data[0].map((_, i) => `C${i + 1}`);
    const rows = spec.rowLabels || spec.data.map((_, i) => `R${i + 1}`);
    return `<table><thead><tr><th></th>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>`
      + spec.data.map((r, i) => `<tr><th>${esc(rows[i])}</th>${r.map((c) => `<td>${esc(fmt(Number(c), { compact: false }))}</td>`).join('')}</tr>`).join('')
      + '</tbody></table>';
  }
  const pts = points(spec.data || [{ label: spec.label || 'value', value: spec.value }]);
  return `<table><thead><tr><th>Label</th><th>Value</th></tr></thead><tbody>`
    + pts.map((p) => `<tr><td>${esc(p.label)}</td><td>${esc(fmt(p.value, { compact: false }))}</td></tr>`).join('')
    + '</tbody></table>';
}

function pageShell(title, t, inner) {
  return `<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8">`
    + `<meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>`
    + `<style>body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:${t.bg};color:${t.ink}}`
    + `.wrap{max-width:1180px;margin:0 auto;padding:28px 20px 48px}h1{font-size:26px;margin:0 0 6px}`
    + `.sub{color:${t.muted};margin:0 0 24px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:18px}`
    + `.card{border:1px solid ${t.grid};border-radius:14px;padding:10px;overflow:hidden}.card svg{width:100%;height:auto;display:block}`
    + `table{border-collapse:collapse;font-size:13px;margin-top:8px}th,td{border:1px solid ${t.grid};padding:4px 10px;text-align:left}`
    + `details{margin-top:8px}summary{cursor:pointer;color:${t.muted};font-size:12.5px}</style></head>`
    + `<body><div class="wrap">${inner}</div></body></html>`;
}

/** Standalone dashboard HTML from {title, subtitle?, theme?, charts:[spec]}. */
function dashboard(config) {
  if (!config || !Array.isArray(config.charts) || !config.charts.length) {
    throw new Error('dashboard needs charts: [spec, ...]');
  }
  const t = theme(config.theme);
  const cards = config.charts.map((spec) => {
    const s = { theme: config.theme, ...spec };
    return `<section class="card">${render(s)}<details><summary>Data table</summary>${dataTable(s)}</details></section>`;
  }).join('\n');
  return pageShell(config.title || 'Dashboard', t,
    `<h1>${esc(config.title || 'Dashboard')}</h1>`
    + (config.subtitle ? `<p class="sub">${esc(config.subtitle)}</p>` : '')
    + `<div class="grid">${cards}</div>`);
}

/** Standalone slide deck HTML: one chart per slide, arrow-key navigation. */
function deck(config) {
  if (!config || !Array.isArray(config.slides) || !config.slides.length) {
    throw new Error('deck needs slides: [{title, note?, chart: spec}]');
  }
  const t = theme(config.theme);
  const slides = config.slides.map((slide, i) => {
    const chart = slide.chart ? render({ theme: config.theme, width: 900, height: 520, ...slide.chart }) : '';
    return `<section class="slide" data-i="${i}"><h2>${esc(slide.title || `Slide ${i + 1}`)}</h2>${chart}`
      + (slide.note ? `<p class="note">${esc(slide.note)}</p>` : '') + '</section>';
  }).join('\n');
  const inner = `<h1>${esc(config.title || 'Deck')}</h1><div id="deck">${slides}</div>`
    + `<p class="sub"><button id="prev">← Prev</button> <span id="pos"></span> <button id="next">Next →</button> (arrow keys work too)</p>`
    + `<style>.slide{display:none}.slide.on{display:block}.slide svg{width:100%;height:auto}.note{color:${t.muted}}`
    + `button{font:inherit;padding:6px 14px;border-radius:8px;border:1px solid ${t.grid};background:${t.bg};color:${t.ink};cursor:pointer}</style>`
    + `<script>var slides=[].slice.call(document.querySelectorAll('.slide')),i=0;`
    + `function show(n){i=Math.max(0,Math.min(slides.length-1,n));slides.forEach(function(s,j){s.classList.toggle('on',j===i)});`
    + `document.getElementById('pos').textContent=(i+1)+' / '+slides.length;}`
    + `document.getElementById('prev').onclick=function(){show(i-1)};document.getElementById('next').onclick=function(){show(i+1)};`
    + `document.addEventListener('keydown',function(e){if(e.key==='ArrowRight')show(i+1);if(e.key==='ArrowLeft')show(i-1)});show(0);</script>`;
  return pageShell(config.title || 'Deck', t, inner);
}

const DEMO = {
  title: 'Product metrics — December',
  subtitle: 'Generated by VZ-4 from plain JSON',
  theme: 'light',
  charts: [
    { type: 'kpi', label: 'Monthly revenue', value: 48200, prefix: '$', delta: 12.4, deltaLabel: 'vs November', data: [31, 34, 33, 38, 41, 48] },
    { type: 'line', title: 'Signups by week', data: [
      { label: 'Week 1', value: 412 }, { label: 'Week 2', value: 486 }, { label: 'Week 3', value: 455 },
      { label: 'Week 4', value: 612 }, { label: 'Week 5', value: 704 }] },
    { type: 'donut', title: 'Traffic sources', centerLabel: 'visits', data: [
      { label: 'Search', value: 5200 }, { label: 'Social', value: 3100 },
      { label: 'Direct', value: 2400 }, { label: 'Referral', value: 1300 }] },
    { type: 'funnel', title: 'Signup funnel', data: [
      { label: 'Visited', value: 12000 }, { label: 'Started signup', value: 5400 },
      { label: 'Verified email', value: 3900 }, { label: 'First project', value: 2100 }] },
    { type: 'hbar', title: 'Top features used', data: [
      { label: 'Dashboards', value: 1840 }, { label: 'Exports', value: 1320 },
      { label: 'Alerts', value: 960 }, { label: 'API', value: 720 }, { label: 'Webhooks', value: 410 }] },
    { type: 'heatmap', title: 'Activity by day', rowLabels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      colLabels: ['Morning', 'Midday', 'Evening', 'Night'],
      data: [[42, 68, 55, 12], [48, 74, 61, 15], [51, 79, 66, 18], [47, 72, 70, 21], [39, 63, 58, 26]] },
  ],
};

module.exports = {
  THEMES, TYPES, theme, esc, fmt, points, parseCsv, validate,
  render, recommend, dataTable, dashboard, deck, DEMO,
};
