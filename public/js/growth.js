/**
 * WHO 生长标准计算（纯函数，无 IO，浏览器与 Node 共用）
 * 数据：data/who-lms.json —— WHO Child Growth Standards (2006) 0-5 岁 LMS 展开表，
 *      按月龄采样的 [L, M, S]，索引 = 完整月龄。
 * 公式：z = ((X/M)^L - 1) / (L*S)  (L≈0 时 z = ln(X/M)/S)
 *       X = M * (1 + L*S*z)^(1/L)
 */

export const PERCENTILE_LINES = [3, 15, 50, 85, 97];

/** 标准正态分布 CDF（Abramowitz & Stegun 7.1.26 erf 近似） */
export function normalCdf(z) {
  const sign = z < 0 ? -1 : 1;
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * x);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return 0.5 * (1 + sign * y);
}

/** 标准正态分位数（erf 反解，二分法；精度 ~1e-9） */
export function normalQuantile(p) {
  const target = p / 100;
  if (target <= 0) return -8;
  if (target >= 1) return 8;
  let lo = -8, hi = 8;
  for (let i = 0; i < 70; i++) {
    const mid = (lo + hi) / 2;
    if (normalCdf(mid) < target) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/** 取指定月龄的 L/M/S（相邻月龄线性插值，支持小数月龄） */
export function lmsAt(curve, ageMonths) {
  if (!curve || !curve.length) return null;
  const a = Math.max(0, Math.min(curve.length - 1, ageMonths));
  const i = Math.floor(a);
  const j = Math.min(curve.length - 1, i + 1);
  const f = a - i;
  return [0, 1, 2].map(k => curve[i][k] + (curve[j][k] - curve[i][k]) * f);
}

export function zFromValue(lms, value) {
  const [L, M, S] = lms;
  if (!(M > 0) || !(S > 0) || !(value > 0)) return null;
  return Math.abs(L) < 1e-6 ? Math.log(value / M) / S : (Math.pow(value / M, L) - 1) / (L * S);
}

export function valueFromZ(lms, z) {
  const [L, M, S] = lms;
  return Math.abs(L) < 1e-6 ? M * Math.exp(S * z) : M * Math.pow(1 + L * S * z, 1 / L);
}

export function valueAtPercentile(curve, ageMonths, p) {
  const lms = lmsAt(curve, ageMonths);
  return lms ? valueFromZ(lms, normalQuantile(p)) : null;
}

/** 单次测量评估：返回百分位、z 值、所处区间 */
export function evaluateValue(who, indicator, sex, ageMonths, value) {
  const curve = who?.curves?.[indicator]?.[sex];
  if (!curve || value == null || value === '' || !Number.isFinite(Number(value)) || ageMonths == null) return null;
  const v = Number(value);
  const lms = lmsAt(curve, ageMonths);
  const z = zFromValue(lms, v);
  const percentile = normalCdf(z) * 100;
  let band = 'P50 附近';
  if (percentile < 3) band = '低于 P3';
  else if (percentile < 15) band = 'P3–P15';
  else if (percentile < 85) band = 'P15–P85';
  else if (percentile <= 97) band = 'P85–P97';
  else band = '高于 P97';
  return { z: +z.toFixed(3), percentile: +percentile.toFixed(1), band, median: +lms[1].toFixed(2) };
}

/**
 * 偏离判定（家庭趋势参考，非诊断）：
 *  - 单点在 P3 以下或 P97 以上 → level=danger
 *  - 与上一条同指标记录相比 z 下降 ≥ 1.0（约跨越两条主百分位带）→ level=danger
 *  - z 下降 ≥ 0.67（约跨越一条带）→ level=warn
 */
export function evaluateSeries(who, indicator, sex, records) {
  const sorted = [...records].sort((a, b) => String(a.ageMonths).localeCompare(String(b.ageMonths), undefined, { numeric: true }) || String(a.measured_at).localeCompare(String(b.measured_at)));
  let prev = null;
  return sorted.map(r => {
    const ev = evaluateValue(who, indicator, sex, r.ageMonths, r.value);
    if (!ev) return { ...r, eval: null, level: 'none', alerts: [] };
    const alerts = [];
    let level = 'ok';
    if (ev.percentile < 3) { level = 'danger'; alerts.push(`低于 WHO P3（当前 P${ev.percentile}）`); }
    else if (ev.percentile > 97) { level = 'danger'; alerts.push(`高于 WHO P97（当前 P${ev.percentile}）`); }
    if (prev && prev.eval) {
      const drop = prev.eval.z - ev.z;
      if (drop >= 1.0) { level = 'danger'; alerts.push(`较上次下降 ${drop.toFixed(2)} 个 z 值，曲线明显下移`); }
      else if (drop >= 0.67 && level !== 'danger') { level = 'warn'; alerts.push(`较上次下降 ${drop.toFixed(2)} 个 z 值，建议持续观察`); }
    }
    prev = { ...r, eval: ev };
    return { ...r, eval: ev, level, alerts };
  });
}

/** 生成绘图用百分位曲线：{ p, points: [[month, value], ...] } */
export function buildPercentileLines(who, indicator, sex, fromMonth = 0, toMonth = 36, step = 0.5, percentiles = PERCENTILE_LINES) {
  const curve = who?.curves?.[indicator]?.[sex];
  if (!curve) return [];
  const maxMonth = Math.min(60, toMonth);
  return percentiles.map(p => {
    const points = [];
    for (let m = Math.max(0, fromMonth); m <= maxMonth + 1e-9; m += step) {
      const v = valueAtPercentile(curve, m, p);
      if (Number.isFinite(v)) points.push([m, +v.toFixed(3)]);
    }
    return { p, points };
  });
}

/** 出生日期 → 测量时的月龄（按 365.25/12 天折算，支持早产校正胎龄） */
export function ageInMonths(birthDate, measuredAt, correctionDays = 0) {
  const b = new Date(`${String(birthDate).slice(0, 10)}T00:00:00`);
  const m = new Date(`${String(measuredAt).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(b.getTime()) || Number.isNaN(m.getTime())) return null;
  return +(((m - b) / 86400000 + correctionDays) / (365.25 / 12)).toFixed(3);
}

export function ageInDays(birthDate, at) {
  const b = new Date(`${String(birthDate).slice(0, 10)}T00:00:00`);
  const a = new Date(`${String(at).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(b.getTime()) || Number.isNaN(a.getTime())) return null;
  return Math.floor((a - b) / 86400000);
}
