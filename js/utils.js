// 復古美漫分類貼紙五色循環：晴空藍、薰衣草紫、蜜桃粉、活力黃、薄荷綠
export const STICKER_COLORS = [
  '#74C0FC',
  '#B197FC',
  '#FAA2C1',
  '#FFD43B',
  '#63E6BE'
];

// 內建幣別與對台幣參考匯率
export const CURRENCY_PRESETS = {
  TWD: { code: 'TWD', symbol: 'NT$', name: '新台幣', defaultRate: 1, decimals: 0 },
  JPY: { code: 'JPY', symbol: '¥', name: '日圓', defaultRate: 0.215, decimals: 0 },
  KRW: { code: 'KRW', symbol: '₩', name: '韓元', defaultRate: 0.023, decimals: 0 },
  MYR: { code: 'MYR', symbol: 'RM', name: '馬幣', defaultRate: 7.35, decimals: 2 },
  SGD: { code: 'SGD', symbol: 'S$', name: '新幣', defaultRate: 24.2, decimals: 2 },
  USD: { code: 'USD', symbol: 'US$', name: '美元', defaultRate: 32.5, decimals: 2 }
};

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export const MIN_CALENDAR_YEAR = 2020;
export const MAX_CALENDAR_YEAR = 2035;

export function toROCYear(adYear) {
  return Number(adYear) - 1911;
}

export function formatYearROC(adYear) {
  return `${adYear}年 (民國${toROCYear(adYear)}年)`;
}

export function formatYearMonthROC(adYear, month1Indexed) {
  return `${adYear}年 (民國${toROCYear(adYear)}年) ${month1Indexed}月`;
}

export function getYearOptions(selectedYear) {
  const minY = Math.min(MIN_CALENDAR_YEAR, selectedYear || MIN_CALENDAR_YEAR);
  const maxY = Math.max(MAX_CALENDAR_YEAR, selectedYear || MAX_CALENDAR_YEAR);
  const list = [];
  for (let y = minY; y <= maxY; y++) {
    list.push(y);
  }
  return list;
}

export function formatDateStr(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayStr() {
  return formatDateStr(new Date());
}

/**
 * 確保任何日期字串都標準化為完整 YYYY-MM-DD 格式
 */
export function normalizeDateStr(dateStr) {
  const m = String(dateStr || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return getTodayStr();
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

export function parseDateStr(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function addDays(dateStr, delta) {
  const d = parseDateStr(dateStr);
  d.setDate(d.getDate() + delta);
  return formatDateStr(d);
}

export function getMonthKey(dateStr) {
  return dateStr.slice(0, 7);
}

export function getCurrencyInfo(code) {
  return CURRENCY_PRESETS[code] || CURRENCY_PRESETS.TWD;
}

export function formatMoney(amount, currency = 'TWD', showSign = false) {
  const info = getCurrencyInfo(currency);
  const num = Number(amount) || 0;
  const absVal = Math.abs(num);
  const hasFraction = Math.abs(absVal - Math.round(absVal)) > 0.001;
  const maxFrac = info.decimals === 0 && !hasFraction ? 0 : 2;
  const formatted = absVal.toLocaleString('zh-TW', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFrac
  });
  const sign = num < 0 ? '-' : (showSign && num > 0 ? '+' : '');
  return `${sign}${info.symbol}${formatted}`;
}

export function formatCompactNet(amount) {
  const num = Number(amount) || 0;
  if (num === 0) return '';
  const sign = num > 0 ? '+' : '-';
  const abs = Math.abs(num);
  if (abs >= 10000) {
    return `${sign}${(abs / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  if (abs >= 1000) {
    return `${sign}${Math.round(abs).toLocaleString('zh-TW')}`;
  }
  return `${sign}${Math.round(abs * 10) / 10}`;
}

export function toTWD(amount, ledger) {
  const rate = ledger?.rateToTWD || 1;
  return Math.round((Number(amount) || 0) * rate);
}

/**
 * 安全解析簡易加減算式（例如 "120+45.5-10"），不使用 eval
 */
export function evaluateCalcExpr(expr) {
  if (!expr || typeof expr !== 'string') return 0;
  const cleaned = expr.replace(/\s+/g, '');
  if (!cleaned) return 0;

  const tokens = cleaned.match(/[+-]?(\d+(\.\d*)?|\.\d+)/g);
  if (!tokens) return 0;

  let total = 0;
  for (const tok of tokens) {
    const val = parseFloat(tok);
    if (!Number.isNaN(val)) {
      total += val;
    }
  }
  return Math.max(0, Math.round(total * 100) / 100);
}

/**
 * 計算連勝記帳天數（Streak）
 * 若今天有記帳則由今天往回算；若今天尚未記帳但昨天有，則保留截至昨天的連勝天數
 */
export function calculateStreak(transactions, ledgerId = null) {
  const filtered = ledgerId
    ? transactions.filter((t) => t.ledgerId === ledgerId)
    : transactions;

  const dateSet = new Set(filtered.map((t) => t.date).filter(Boolean));
  if (dateSet.size === 0) {
    return { currentStreak: 0, bestStreak: 0, dateSet };
  }

  const today = getTodayStr();
  const yesterday = addDays(today, -1);

  let currentStreak = 0;
  let cursor = dateSet.has(today) ? today : (dateSet.has(yesterday) ? yesterday : null);
  while (cursor && dateSet.has(cursor)) {
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  // 計算歷史最長連勝
  const sortedDates = Array.from(dateSet).sort();
  let bestStreak = 0;
  let run = 0;
  let prev = null;
  for (const d of sortedDates) {
    if (prev && addDays(prev, 1) === d) {
      run += 1;
    } else {
      run = 1;
    }
    if (run > bestStreak) bestStreak = run;
    prev = d;
  }

  return { currentStreak, bestStreak, dateSet };
}

export function genId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
