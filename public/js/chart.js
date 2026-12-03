/** 生长曲线 SVG（无第三方图表库，离线可用） */
import { esc } from './ui.js';

const C = {
  text: '#8a7c8d', grid: '#eadfe9', band: 'rgba(196,181,253,.16)',
  p3: '#cbb8d8', p15: '#c4b5fd', p50: '#a78bfa', p85: '#c4b5fd', p97: '#cbb8d8',
  actual: '#f472b6', danger: '#e05a68', warn: '#d98324'
};

export function growthChart({ lines = [], points = [], indicator, unit = '', maxAge = 24 }) {
  const W = 760, H = 390;
  const pad = { l: 54, r: 20, t: 20, b: 40 };
  const iw = W - pad.l - pad.r, ih = H - pad.t - pad.b;
  // 只用显示范围内的曲线值，避免被范围外的数据拉伸坐标轴
  const allValues = [];
  for (const l of lines) for (const [m, v] of l.points) if (m <= maxAge + 1e-9) allValues.push(v);
  for (const p of points) if (p.value != null && p.ageMonths <= maxAge + 1e-9) allValues.push(Number(p.value));
  if (!allValues.length) allValues.push(0, 10);
  let yMin = Math.min(...allValues), yMax = Math.max(...allValues);
  const span = (yMax - yMin) || 1;
  yMin = Math.max(0, yMin - span * .12); yMax = yMax + span * .12;
  const x = m => pad.l + (m / maxAge) * iw;
  const y = v => pad.t + ih - ((v - yMin) / (yMax - yMin)) * ih;

  const xStep = maxAge <= 12 ? 2 : maxAge <= 24 ? 3 : maxAge <= 36 ? 6 : 12;
  const grid = [];
  for (let m = 0; m <= maxAge + 1e-9; m += xStep) {
    grid.push(`<line x1="${x(m).toFixed(1)}" y1="${pad.t}" x2="${x(m).toFixed(1)}" y2="${pad.t + ih}" stroke="${C.grid}" stroke-width="1" stroke-dasharray="3 6"/>`);
    grid.push(`<text x="${x(m).toFixed(1)}" y="${H - 14}" fill="${C.text}" font-size="11" text-anchor="middle">${m}月</text>`);
  }
  const yTicks = 5;
  for (let i = 0; i <= yTicks; i++) {
    const v = yMin + (yMax - yMin) * i / yTicks;
    grid.push(`<line x1="${pad.l}" y1="${y(v).toFixed(1)}" x2="${W - pad.r}" y2="${y(v).toFixed(1)}" stroke="${C.grid}" stroke-width="1" stroke-dasharray="3 6"/>`);
    grid.push(`<text x="${pad.l - 9}" y="${(y(v) + 4).toFixed(1)}" fill="${C.text}" font-size="11" text-anchor="end">${v.toFixed(unit === 'kg' ? 1 : 0)}</text>`);
  }

  // P3–P97 背景带
  const p3 = lines.find(l => l.p === 3)?.points || [];
  const p97 = lines.find(l => l.p === 97)?.points || [];
  let band = '';
  if (p3.length && p97.length) {
    const clip = arr => arr.filter(([m]) => m <= maxAge + 1e-9);
    const a = clip(p97).map(([m, v]) => `${x(m).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const b = clip(p3).reverse().map(([m, v]) => `${x(m).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    band = `<polygon points="${a} ${b}" fill="${C.band}"/>`;
  }

  const curves = lines.map(l => {
    const pts = l.points.filter(([m]) => m <= maxAge + 1e-9).map(([m, v]) => `${x(m).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const major = l.p === 50;
    return `<polyline points="${pts}" fill="none" stroke="${C['p' + l.p] || C.p15}"
      stroke-width="${major ? 2.6 : 1.5}" stroke-linecap="round" stroke-linejoin="round"
      ${major ? '' : 'stroke-dasharray="5 6"'} opacity="${major ? 1 : .85}"/>`;
  }).join('');

  const sorted = [...points].filter(p => p.value != null && p.ageMonths != null && p.ageMonths <= maxAge + 1e-9)
    .sort((a, b) => a.ageMonths - b.ageMonths);
  const actualPath = sorted.map((p, i) => `${i ? 'L' : 'M'}${x(p.ageMonths).toFixed(1)},${y(Number(p.value)).toFixed(1)}`).join(' ');
  const dots = sorted.map(p => {
    const px = x(p.ageMonths).toFixed(1), py = y(Number(p.value)).toFixed(1);
    const color = p.level === 'danger' ? C.danger : p.level === 'warn' ? C.warn : C.actual;
    const halo = p.level === 'danger' ? `<circle cx="${px}" cy="${py}" r="11" fill="rgba(224,90,104,.18)"/>` : '';
    const pct = p.eval?.percentile != null ? ` · P${p.eval.percentile}` : '';
    const tip = `${esc(p.date || '')} · ${p.ageMonths.toFixed(1)} 月龄 · ${p.value}${esc(unit)}${pct}${p.alerts?.length ? ' · ' + esc(p.alerts.join('；')) : ''}`;
    return `${halo}<circle cx="${px}" cy="${py}" r="${p.level === 'danger' ? 6 : 4.5}" fill="${color}" stroke="#ffffff" stroke-width="2"><title>${tip}</title></circle>`;
  }).join('');

  const legend = `<div class="chart-legend">
    <span><i style="background:${C.p50}"></i>WHO P50</span>
    <span><i style="background:${C.p15}"></i>P15 / P85</span>
    <span><i style="background:${C.p3}"></i>P3 / P97</span>
    <span><i style="background:${C.actual}"></i>实测值</span>
    <span><i style="background:${C.danger}"></i>偏离提示</span>
    <span class="tiny">单位 ${esc(unit)} · 横轴月龄</span>
  </div>`;

  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(indicator)} WHO 生长曲线">
    <g>${grid.join('')}</g>${band}${curves}
    <path d="${actualPath}" fill="none" stroke="${C.actual}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>
    ${dots}
  </svg>`;
  return { svg, legend };
}
