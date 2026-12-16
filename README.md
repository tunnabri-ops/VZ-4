# VZ-4

**Data in, publication-ready SVG infographics out.** Fourteen chart types,
dashboards, and slide decks from plain JSON or CSV — built for people and for
AI agents that need a chart *now*, without a browser, a charting library, or
an API key.

Zero dependencies. Node ≥ 18. Every chart is a standalone `<svg>` string with
an accessible `<title>`/`<desc>`, so it drops straight into a README, a deck,
a report, or a web page.

Inspired by [gongnyang/awesome-ai-infographics](https://github.com/gongnyang/awesome-ai-infographics)
— visualisation pieces AI agents can grab when building decks and dashboards.
VZ-4 is an original implementation of that idea: instead of a gallery of
snippets, it is a small engine that renders the pieces from your data.

## Quick start

```bash
node src/cli.js demo                  # writes vz4-demo.html — open it
node src/cli.js serve                 # local studio at http://127.0.0.1:4174
node src/cli.js csv examples/signups.csv --type donut --title "Signups" -o chart.svg
node src/cli.js dashboard examples/dashboard.json -o dashboard.html
node src/cli.js deck examples/deck.json -o deck.html
node src/cli.js recommend examples/signups.csv
```

No install step: clone and run. `npm test` runs the test suite.

## Chart types

| Type | Good for |
|---|---|
| `bar` / `hbar` | comparing categories (negative values supported) |
| `line` / `area` | trends over time, multiple series with legend |
| `donut` | part-to-whole shares with percentages |
| `gauge` | one value against a min–max range |
| `funnel` | staged conversion with drop-off percentages |
| `waffle` | shares as 100 squares (cells always sum to exactly 100) |
| `heatmap` | a 2D grid — activity by day/hour, cohorts |
| `sparkline` | tiny trend with last value and % change |
| `kpi` | one big number, delta badge, optional mini trend |
| `timeline` | milestones along a line |
| `scatter` | x/y correlation, with a least-squares trend line |
| `treemap` | many categories sized by share |

Themes: `light`, `dark`, `mono`, `sunset`. Per-point `color`, custom
`width`/`height`, titles and subtitles on every chart.

## Use it from code

```js
const vz = require('./src/vz4');

const svg = vz.render({
  type: 'donut',
  title: 'Traffic sources',
  theme: 'dark',
  data: [
    { label: 'Search', value: 5200 },
    { label: 'Social', value: 3100 },
    { label: 'Direct', value: 2400 },
  ],
});

vz.recommend([{ label: 'Jan', value: 3 }, { label: 'Feb', value: 5 }, { label: 'Mar', value: 4 }]);
// → { type: 'line', reason: 'labels look like time…', alternatives: ['area', 'bar'] }

const page = vz.dashboard({ title: 'Metrics', charts: [/* specs */] }); // standalone HTML
const deck = vz.deck({ title: 'Q4 review', slides: [{ title: 'Growth', chart: {/* spec */} }] });
```

`vz.validate(spec)` returns a list of readable problems (empty when valid) —
useful when a model generates the spec. `vz.parseCsv(text)` reads
`label,value` CSV with quoted fields and thousands separators.

## For AI agents (MCP)

```bash
node src/cli.js mcp
```

Stdio MCP server with five tools: `vz4_render`, `vz4_recommend`,
`vz4_dashboard`, `vz4_deck`, `vz4_validate`. An agent can ask which chart fits
the data, render it, and embed the returned SVG — no image generation, no
headless browser, numbers stay exact.

There is also a `SKILL.md` in this repo describing the workflow for
skill-based agents.

## Honest limits

- SVG and HTML only — no PNG/PDF export (open the SVG in any browser or
  converter if you need a raster).
- Charts are static: no hover tooltips or animation. Dashboards include a
  collapsible data table under each chart instead, so the numbers are always
  reachable.
- Label truncation is simple; very long labels on small charts will be cut
  with an ellipsis rather than wrapped.
- The treemap uses slice-and-dice layout — readable, but not as square as a
  squarified treemap for extreme value ranges.

## Layout

```
src/vz4.js      core engine (pure functions, no I/O)
src/cli.js      command line interface
src/server.js   local studio server (127.0.0.1 only)
src/mcp.js      MCP stdio server
public/         studio page
examples/       dashboard, deck and CSV examples
test/           node:test suite (20 tests)
```

## License

MIT
