---
name: vz-4
description: Render charts, infographics, dashboards and slide decks as exact SVG/HTML from JSON or CSV data. Use when a report, deck or dashboard needs a chart and the numbers must stay exact — no image generation, no browser, no API key.
---

# VZ-4 — data to SVG infographics

## When to use

- A report, README, deck or dashboard needs a chart from real numbers.
- You are about to describe data in prose that a chart would show better.
- Numbers must be exact (never hand-draw or image-generate a chart).

## Workflow

1. Shape the data: `[{label, value}]` for categories, `[{x, y}]` for
   correlation, a 2D array for a grid, `{value, delta}` for a KPI.
2. If unsure of the chart type, ask the recommender first:
   `node src/cli.js recommend data.json` (add `--hint share` or
   `--hint conversion` when that is the story).
3. Render: `node src/cli.js render spec.json -o chart.svg`, or from code
   `require('./src/vz4').render(spec)`.
4. For several charts, build one page instead of loose files:
   `node src/cli.js dashboard config.json -o dashboard.html`, or a deck with
   `node src/cli.js deck config.json -o deck.html`.
5. Validate model-written specs before rendering:
   `node src/cli.js validate spec.json` — fix every reported problem.

## Spec shape

```json
{ "type": "donut", "title": "Traffic sources", "theme": "dark",
  "data": [{ "label": "Search", "value": 5200 }, { "label": "Social", "value": 3100 }] }
```

Types: bar, hbar, line, area, donut, gauge, funnel, waffle, heatmap,
sparkline, kpi, timeline, scatter, treemap.
Themes: light, dark, mono, sunset.

## MCP

`node src/cli.js mcp` exposes `vz4_render`, `vz4_recommend`, `vz4_dashboard`,
`vz4_deck`, `vz4_validate` over stdio.

## Limits

SVG/HTML only (no PNG/PDF), static charts (no tooltips), long labels are
truncated with an ellipsis. State these instead of promising more.
