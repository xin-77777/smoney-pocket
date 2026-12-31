import { escapeHtml } from './utils.js';

/**
 * 使用純 SVG 繪製復古美漫粗黑描邊甜甜圈圓餅圖
 * @param {Array<{id: string, name: string, color: string, value: number, percent: number}>} slices
 * @param {string|null} activeId
 */
export function renderDonutSVG(slices, activeId = null) {
  const size = 220;
  const cx = size / 2;
  const cy = size / 2;
  const outerR = 92;
  const innerR = 56;

  if (!slices || slices.length === 0) {
    return `
      <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-label="尚無統計資料">
        <circle cx="${cx}" cy="${cy}" r="${outerR}" fill="var(--surface-alt)" stroke="#1A1A1A" stroke-width="3" stroke-dasharray="8 6" />
        <circle cx="${cx}" cy="${cy}" r="${innerR}" fill="var(--surface)" stroke="#1A1A1A" stroke-width="2.5" />
      </svg>
    `;
  }

  // 單一分類佔 100% 時直接畫同心圓，避免 SVG Arc 起終點重疊失效
  if (slices.length === 1) {
    const s = slices[0];
    return `
      <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="分類占比圓餅圖">
        <circle cx="${cx + 3}" cy="${cy + 3}" r="${outerR}" fill="#1A1A1A" />
        <circle
          cx="${cx}"
          cy="${cy}"
          r="${outerR}"
          fill="${escapeHtml(s.color)}"
          stroke="#1A1A1A"
          stroke-width="3"
          data-slice-id="${escapeHtml(s.id)}"
          style="cursor:pointer;"
        />
        <circle cx="${cx}" cy="${cy}" r="${innerR}" fill="var(--surface)" stroke="#1A1A1A" stroke-width="2.5" />
      </svg>
    `;
  }

  const polar = (r, deg) => {
    const rad = ((deg - 90) * Math.PI) / 180;
    return {
      x: cx + r * Math.cos(rad),
      y: cy + r * Math.sin(rad)
    };
  };

  let startAngle = 0;
  const paths = slices.map((s) => {
    const sweep = Math.max(2, (s.percent / 100) * 360);
    const endAngle = Math.min(360, startAngle + sweep);
    const isSelected = activeId === s.id;
    const midAngle = (startAngle + endAngle) / 2;
    const popOffset = isSelected ? 6 : 0;
    const rad = ((midAngle - 90) * Math.PI) / 180;
    const dx = Math.cos(rad) * popOffset;
    const dy = Math.sin(rad) * popOffset;

    const p1 = polar(outerR, startAngle);
    const p2 = polar(outerR, endAngle);
    const p3 = polar(innerR, endAngle);
    const p4 = polar(innerR, startAngle);
    const largeArc = endAngle - startAngle > 180 ? 1 : 0;

    const d = [
      `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
      `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
      `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
      `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
      'Z'
    ].join(' ');

    startAngle = endAngle;

    return `
      <path
        d="${d}"
        fill="${escapeHtml(s.color)}"
        stroke="#1A1A1A"
        stroke-width="${isSelected ? '3.5' : '2.5'}"
        stroke-linejoin="round"
        transform="translate(${dx.toFixed(2)}, ${dy.toFixed(2)})"
        data-slice-id="${escapeHtml(s.id)}"
        style="cursor:pointer; transition: transform 0.16s ease;"
      >
        <title>${escapeHtml(s.name)}：${s.percent.toFixed(1)}%</title>
      </path>
    `;
  }).join('');

  return `
    <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="分類占比圓餅圖">
      <circle cx="${cx + 3}" cy="${cy + 3}" r="${outerR}" fill="#1A1A1A" />
      <circle cx="${cx}" cy="${cy}" r="${outerR}" fill="var(--surface)" />
      ${paths}
      <circle cx="${cx}" cy="${cy}" r="${innerR - 1}" fill="var(--surface)" pointer-events="none" />
    </svg>
  `;
}
