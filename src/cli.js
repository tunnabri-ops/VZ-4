#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const vz = require('./vz4');

const USAGE = `VZ-4 — data in, SVG infographics out (zero dependencies)

Usage:
  vz4 types                          list chart types and themes
  vz4 render <spec.json|-> [-o out.svg]     render one chart spec to SVG
  vz4 csv <data.csv> --type bar [--title T] [--theme dark] [-o out.svg]
  vz4 recommend <data.json|data.csv> [--hint share|conversion]
  vz4 validate <spec.json>
  vz4 dashboard <config.json> [-o out.html]  standalone dashboard page
  vz4 deck <config.json> [-o out.html]       standalone slide deck
  vz4 demo [-o out.html]                     demo dashboard
  vz4 serve [--port 4174]                    local studio (127.0.0.1)
  vz4 mcp                                    MCP stdio server for agents
`;

function readInput(file) {
  return file === '-' ? fs.readFileSync(0, 'utf8') : fs.readFileSync(file, 'utf8');
}
function out(args, content, fallbackName) {
  const i = args.indexOf('-o');
  if (i >= 0 && args[i + 1]) {
    fs.writeFileSync(args[i + 1], content);
    console.error(`wrote ${args[i + 1]} (${content.length} bytes)`);
  } else if (fallbackName && process.stdout.isTTY) {
    fs.writeFileSync(fallbackName, content);
    console.error(`wrote ${fallbackName} (${content.length} bytes)`);
  } else {
    process.stdout.write(content + '\n');
  }
}
function flag(args, name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function main(argv) {
  const [cmd, arg] = argv;
  const rest = argv.slice(2);
  switch (cmd) {
    case 'types':
      console.log('types:  ' + vz.TYPES.join(', '));
      console.log('themes: ' + Object.keys(vz.THEMES).join(', '));
      break;
    case 'render': {
      if (!arg) throw new Error('render needs a spec file (or - for stdin)');
      out(rest, vz.render(JSON.parse(readInput(arg))));
      break;
    }
    case 'csv': {
      if (!arg) throw new Error('csv needs a .csv file');
      const spec = {
        type: flag(rest, '--type') || 'bar',
        title: flag(rest, '--title'),
        theme: flag(rest, '--theme'),
        data: vz.parseCsv(readInput(arg)),
      };
      out(rest, vz.render(spec));
      break;
    }
    case 'recommend': {
      if (!arg) throw new Error('recommend needs a data file');
      const text = readInput(arg);
      const data = arg.endsWith('.csv') ? vz.parseCsv(text) : JSON.parse(text);
      console.log(JSON.stringify(vz.recommend(data, flag(rest, '--hint')), null, 2));
      break;
    }
    case 'validate': {
      if (!arg) throw new Error('validate needs a spec file');
      const problems = vz.validate(JSON.parse(readInput(arg)));
      if (problems.length) { problems.forEach((p) => console.error('✗ ' + p)); process.exitCode = 1; }
      else console.log('✓ spec is valid');
      break;
    }
    case 'dashboard':
      if (!arg) throw new Error('dashboard needs a config file');
      out(rest, vz.dashboard(JSON.parse(readInput(arg))), 'dashboard.html');
      break;
    case 'deck':
      if (!arg) throw new Error('deck needs a config file');
      out(rest, vz.deck(JSON.parse(readInput(arg))), 'deck.html');
      break;
    case 'demo':
      out(argv.slice(1), vz.dashboard(vz.DEMO), 'vz4-demo.html');
      break;
    case 'serve': {
      const port = Number(flag(argv, '--port') || 4174);
      require('./server').start(port);
      break;
    }
    case 'mcp':
      require('./mcp').start();
      break;
    default:
      console.log(USAGE);
      if (cmd && cmd !== 'help' && cmd !== '--help') process.exitCode = 1;
  }
}

if (require.main === module) {
  try { main(process.argv.slice(2)); }
  catch (e) { console.error('error: ' + e.message); process.exitCode = 1; }
}
module.exports = { main };
