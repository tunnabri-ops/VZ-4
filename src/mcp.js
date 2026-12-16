'use strict';
/** Minimal MCP stdio server (JSON-RPC 2.0, newline-delimited). */
const vz = require('./vz4');

const TOOLS = [
  {
    name: 'vz4_render',
    description: 'Render one chart spec {type, title?, theme?, data} to a standalone SVG string. Types: ' + vz.TYPES.join(', '),
    inputSchema: { type: 'object', properties: { spec: { type: 'object' } }, required: ['spec'] },
    run: (a) => vz.render(a.spec),
  },
  {
    name: 'vz4_recommend',
    description: 'Recommend a chart type for data ([{label,value}], [{x,y}], or a 2D grid), with the reason and alternatives.',
    inputSchema: { type: 'object', properties: { data: {}, hint: { type: 'string', enum: ['share', 'conversion'] } }, required: ['data'] },
    run: (a) => JSON.stringify(vz.recommend(a.data, a.hint)),
  },
  {
    name: 'vz4_dashboard',
    description: 'Build a standalone dashboard HTML page from {title, subtitle?, theme?, charts:[spec]}.',
    inputSchema: { type: 'object', properties: { config: { type: 'object' } }, required: ['config'] },
    run: (a) => vz.dashboard(a.config),
  },
  {
    name: 'vz4_deck',
    description: 'Build a standalone slide-deck HTML page from {title, theme?, slides:[{title, note?, chart:spec}]}.',
    inputSchema: { type: 'object', properties: { config: { type: 'object' } }, required: ['config'] },
    run: (a) => vz.deck(a.config),
  },
  {
    name: 'vz4_validate',
    description: 'Validate a chart spec; returns a JSON list of problems (empty when valid).',
    inputSchema: { type: 'object', properties: { spec: { type: 'object' } }, required: ['spec'] },
    run: (a) => JSON.stringify(vz.validate(a.spec)),
  },
];

function handle(msg) {
  const { id, method, params } = msg;
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: (params && params.protocolVersion) || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'vz-4', version: '1.0.0' },
      });
    case 'notifications/initialized':
      return null;
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === (params && params.name));
      if (!tool) return fail(-32602, `unknown tool: ${params && params.name}`);
      try {
        return reply({ content: [{ type: 'text', text: String(tool.run(params.arguments || {})) }] });
      } catch (e) {
        return reply({ content: [{ type: 'text', text: 'error: ' + e.message }], isError: true });
      }
    }
    default:
      return id == null ? null : fail(-32601, `unknown method: ${method}`);
  }
}

function start(input = process.stdin, output = process.stdout) {
  let buffer = '';
  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buffer += chunk;
    let i;
    while ((i = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, i).trim();
      buffer = buffer.slice(i + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      const res = handle(msg);
      if (res) output.write(JSON.stringify(res) + '\n');
    }
  });
}

module.exports = { TOOLS, handle, start };
