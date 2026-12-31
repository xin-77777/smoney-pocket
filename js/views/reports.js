import { store } from '../store.js';
import { renderDonutSVG } from '../charts.js';
import {
  escapeHtml,
  getTodayStr,
  parseDateStr,
  formatMoney,
  formatYearROC,
  formatYearMonthROC,
  toROCYear,
  getYearOptions,
  toTWD
} from '../utils.js';

export function createReportsView(ctx) {
  const initDate = parseDateStr(getTodayStr());
  let period = 'month'; // 'month' | 'halfYear' | 'year' | 'travel'
  let reportType = 'expense'; // 'expense' | 'income'
  let viewYear = initDate.getFullYear();
  let viewMonth = initDate.getMonth(); // 0-indexed
  let selectedTravelLedgerId = null;
  let expandedCatId = null;

  function filterTransactions(targetLedger) {
    return store.state.transactions.filter((tx) => {
      if (tx.ledgerId !== targetLedger.id) return false;
      if (period === 'travel') return true;

      const d = parseDateStr(tx.date);
      if (period === 'month') {
        return d.getFullYear() === viewYear && d.getMonth() === viewMonth;
      }
      if (period === 'halfYear') {
        const endDate = new Date(viewYear, viewMonth + 1, 0, 23, 59, 59);
        const startDate = new Date(viewYear, viewMonth - 5, 1);
        return d >= startDate && d <= endDate;
      }
      if (period === 'year') {
        return d.getFullYear() === viewYear;
      }
      return true;
    });
  }

  function render() {
    const container = document.getElementById('tab-reports');
    if (!container) return;

    ctx.setViewingYear(viewYear);

    const travelLedgers = store.state.ledgers.filter((l) => l.type === 'travel' || l.currency !== 'TWD');
    let targetLedger = store.getActiveLedger();

    if (period === 'travel') {
      if (travelLedgers.length > 0) {
        if (!travelLedgers.some((l) => l.id === selectedTravelLedgerId)) {
          selectedTravelLedgerId = travelLedgers[0].id;
        }
        targetLedger = travelLedgers.find((l) => l.id === selectedTravelLedgerId);
      } else {
        targetLedger = null;
      }
    }

    const yearOptions = getYearOptions(viewYear);
    const periodLabel = period === 'year'
      ? `${formatYearROC(viewYear)} 全年`
      : (period === 'halfYear'
        ? `截至 ${formatYearMonthROC(viewYear, viewMonth + 1)} 近半年`
        : formatYearMonthROC(viewYear, viewMonth + 1));

    const periodHeader = `
      <div class="period-tabs" role="tablist">
        <button type="button" class="period-tab ${period === 'month' ? 'is-active' : ''}" data-period="month">單月</button>
        <button type="button" class="period-tab ${period === 'halfYear' ? 'is-active' : ''}" data-period="halfYear">近半年</button>
        <button type="button" class="period-tab ${period === 'year' ? 'is-active' : ''}" data-period="year">全年度</button>
        <button type="button" class="period-tab ${period === 'travel' ? 'is-active' : ''}" data-period="travel">旅遊專案</button>
      </div>
    `;

    const calendarBar = period !== 'travel' ? `
      <div class="comic-card" style="padding:10px 12px;">
        <div class="cal-roc-banner num-font" id="rep-roc-title" style="margin-bottom:8px;">
          📊 ${escapeHtml(periodLabel)}
        </div>
        <div class="cal-picker-row">
          <button type="button" class="comic-btn comic-btn--sm" id="rep-prev-btn" aria-label="上一段期間">◀</button>
          <select id="rep-year-select" class="comic-select cal-select num-font" aria-label="選擇統計年份">
            ${yearOptions.map((y) => `
              <option value="${y}" ${y === viewYear ? 'selected' : ''}>${y}年</option>
            `).join('')}
          </select>
          ${period !== 'year' ? `
            <select id="rep-month-select" class="comic-select cal-select num-font" aria-label="選擇統計月份">
              ${Array.from({ length: 12 }, (_, idx) => `
                <option value="${idx}" ${idx === viewMonth ? 'selected' : ''}>${idx + 1}月</option>
              `).join('')}
            </select>
          ` : ''}
          <button type="button" class="comic-btn comic-btn--sm" id="rep-next-btn" aria-label="下一段期間">▶</button>
          <button type="button" class="comic-btn comic-btn--sm comic-btn--yellow" id="rep-today-btn">本月</button>
        </div>
      </div>
    ` : '';

    if (period === 'travel' && !targetLedger) {
      container.innerHTML = `
        ${periodHeader}
        <div class="comic-card">
          <div class="empty-state">
            <span class="empty-state__emoji">✈️</span>
            尚未建立多幣別旅遊帳本！<br/>前往「帳本與設定」新增外幣帳本（或載入 15 筆測試資料）即可查看旅遊專案統計。
            <div style="margin-top:14px;">
              <button type="button" class="comic-btn comic-btn--yellow" id="rep-goto-settings">前往新增旅遊帳本</button>
            </div>
          </div>
        </div>
      `;
      bindPeriodEvents(container);
      container.querySelector('#rep-goto-settings').addEventListener('click', () => ctx.switchTab('settings'));
      return;
    }

    const allInPeriod = filterTransactions(targetLedger);
    const totalIncome = allInPeriod.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const totalExpense = allInPeriod.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);

    const typedTxs = allInPeriod.filter((t) => t.type === reportType);
    const totalTyped = typedTxs.reduce((s, t) => s + t.amount, 0);

    // 依分類分組
    const groupMap = new Map();
    for (const tx of typedTxs) {
      const cat = store.getCategory(reportType, tx.categoryId);
      if (!groupMap.has(cat.id)) {
        groupMap.set(cat.id, {
          id: cat.id,
          name: cat.name,
          icon: cat.icon,
          color: cat.color,
          value: 0,
          items: []
        });
      }
      const g = groupMap.get(cat.id);
      g.value += tx.amount;
      g.items.push(tx);
    }

    const CHART_EXTRA_COLORS = ['#FF6B6B', '#FFA94D', '#3BC9DB', '#A9E34B', '#F783AC', '#9775FA'];
    const usedColors = new Set();
    let extraIdx = 0;

    const slices = Array.from(groupMap.values())
      .sort((a, b) => b.value - a.value)
      .map((g) => {
        let sliceColor = g.color;
        if (usedColors.has(sliceColor)) {
          while (extraIdx < CHART_EXTRA_COLORS.length && usedColors.has(CHART_EXTRA_COLORS[extraIdx])) {
            extraIdx += 1;
          }
          if (extraIdx < CHART_EXTRA_COLORS.length) {
            sliceColor = CHART_EXTRA_COLORS[extraIdx++];
          }
        }
        usedColors.add(sliceColor);
        return {
          ...g,
          color: sliceColor,
          percent: totalTyped > 0 ? (g.value / totalTyped) * 100 : 0
        };
      });

    const activeSlice = slices.find((s) => s.id === expandedCatId) || null;
    const isFX = targetLedger.currency !== 'TWD';

    // 旅遊預算進度
    let travelCardHtml = '';
    if (period === 'travel') {
      const budgetRatio = targetLedger.budget > 0
        ? Math.min(100, (totalExpense / targetLedger.budget) * 100)
        : 0;
      const barCol = budgetRatio >= 90 ? '#FF6B6B' : (budgetRatio >= 70 ? '#FFD43B' : '#20C997');
      travelCardHtml = `
        <div class="comic-card comic-card--alt">
          <div class="section-heading">
            <h2 class="section-heading__title">✈️ 多幣別旅遊專案</h2>
            <select id="rep-travel-select" class="comic-select" style="width:auto; padding:5px 10px; font-size:14px;">
              ${travelLedgers.map((l) => `
                <option value="${l.id}" ${l.id === targetLedger.id ? 'selected' : ''}>${escapeHtml(l.name)} (${l.currency})</option>
              `).join('')}
            </select>
          </div>
          <div class="summary-metrics" style="margin-top:6px;">
            <div class="metric-box">
              <span class="metric-box__label">原幣總支出</span>
              <span class="metric-box__value num-font amt-expense">${formatMoney(totalExpense, targetLedger.currency)}</span>
            </div>
            <div class="metric-box">
              <span class="metric-box__label">折合台幣</span>
              <span class="metric-box__value num-font">NT$${toTWD(totalExpense, targetLedger).toLocaleString('zh-TW')}</span>
            </div>
            <div class="metric-box">
              <span class="metric-box__label">套用匯率</span>
              <span class="metric-box__value num-font">${targetLedger.rateToTWD}</span>
            </div>
          </div>
          ${targetLedger.budget > 0 ? `
            <div class="hp-bar-wrap">
              <div class="hp-bar-meta">
                <span>已用預算 ${Math.round(budgetRatio)}%</span>
                <span class="num-font">上限 ${formatMoney(targetLedger.budget, targetLedger.currency)} (≈ NT$${toTWD(targetLedger.budget, targetLedger).toLocaleString('zh-TW')})</span>
              </div>
              <div class="hp-bar-track">
                <div class="hp-bar-fill" style="width:${budgetRatio.toFixed(1)}%; background:${barCol};"></div>
                <div class="hp-bar-ticks"></div>
              </div>
            </div>
          ` : ''}
        </div>
      `;
    }

    container.innerHTML = `
      ${periodHeader}
      ${calendarBar}
      ${travelCardHtml}

      <!-- 圓餅圖與總覽卡片 -->
      <div class="comic-card">
        <div class="entry-top-controls" style="margin-bottom:12px;">
          <div class="type-switch">
            <button type="button" class="type-switch__btn ${reportType === 'expense' ? 'is-active' : ''}" data-rep-type="expense">支出分析</button>
            <button type="button" class="type-switch__btn ${reportType === 'income' ? 'is-active' : ''}" data-rep-type="income">收入分析</button>
          </div>
          <span class="section-heading__badge">${escapeHtml(targetLedger.name)}</span>
        </div>

        <div class="chart-card-body">
          <div class="donut-svg-wrap">
            ${renderDonutSVG(slices, expandedCatId)}
            <div class="donut-center">
              <span class="donut-center__label">${activeSlice ? `${escapeHtml(activeSlice.icon)} ${escapeHtml(activeSlice.name)}` : (reportType === 'expense' ? '總支出' : '總收入')}</span>
              <span class="donut-center__value num-font ${reportType === 'income' ? 'amt-income' : 'amt-expense'}">
                ${formatMoney(activeSlice ? activeSlice.value : totalTyped, targetLedger.currency)}
              </span>
              <span class="donut-center__sub num-font">
                ${activeSlice
                  ? `${activeSlice.percent.toFixed(1)}%`
                  : (isFX ? `≈ NT$${toTWD(totalTyped, targetLedger).toLocaleString('zh-TW')}` : `共 ${typedTxs.length} 筆`)}
              </span>
            </div>
          </div>

          <div style="display:flex; gap:14px; font-size:13px; font-weight:800;">
            <span class="amt-income num-font">區間收入 ${formatMoney(totalIncome, targetLedger.currency)}</span>
            <span class="amt-expense num-font">區間支出 ${formatMoney(totalExpense, targetLedger.currency)}</span>
          </div>
        </div>
      </div>

      <!-- 分類金額排行榜（可點擊展開明細） -->
      <div class="comic-card">
        <div class="section-heading">
          <h2 class="section-heading__title">🏆 分類排行榜</h2>
          <span class="section-heading__badge">點擊展開明細</span>
        </div>

        ${slices.length === 0
          ? `<div class="empty-state"><span class="empty-state__emoji">📊</span>此區間尚無${reportType === 'expense' ? '支出' : '收入'}紀錄</div>`
          : `<div class="rank-list">
              ${slices.map((s) => {
                const isOpen = expandedCatId === s.id;
                return `
                  <div class="rank-item">
                    <button type="button" class="rank-item__head" data-toggle-cat="${s.id}" aria-expanded="${isOpen}">
                      <span class="cat-sticker cat-sticker--sm" style="background:${escapeHtml(s.color)};">${escapeHtml(s.icon)}</span>
                      <div class="rank-item__info">
                        <div class="rank-item__top">
                          <span class="rank-item__name">${escapeHtml(s.name)} <small style="color:var(--ink-muted)">(${s.percent.toFixed(1)}%)</small></span>
                          <span class="rank-item__amt num-font ${reportType === 'income' ? 'amt-income' : 'amt-expense'}">
                            ${formatMoney(s.value, targetLedger.currency)}
                          </span>
                        </div>
                        <div class="rank-bar-track">
                          <div class="rank-bar-fill" style="width:${s.percent.toFixed(1)}%; background:${escapeHtml(s.color)};"></div>
                        </div>
                        ${isFX ? `<div class="tx-row__fx num-font" style="margin-top:3px;">≈ NT$${toTWD(s.value, targetLedger).toLocaleString('zh-TW')} · ${s.items.length} 筆</div>` : ''}
                      </div>
                      <span style="font-weight:900; font-size:14px;">${isOpen ? '▲' : '▼'}</span>
                    </button>

                    ${isOpen ? `
                      <div class="rank-item__details">
                        ${s.items
                          .slice()
                          .sort((a, b) => b.date.localeCompare(a.date))
                          .map((tx) => `
                            <div class="rank-sub-row">
                              <span>${escapeHtml(tx.date)} · ${escapeHtml(tx.note || s.name)}</span>
                              <span class="num-font ${tx.type === 'income' ? 'amt-income' : 'amt-expense'}">${formatMoney(tx.amount, targetLedger.currency)}</span>
                            </div>
                          `).join('')}
                      </div>
                    ` : ''}
                  </div>
                `;
              }).join('')}
            </div>`
        }
      </div>
    `;

    bindPeriodEvents(container);

    container.querySelector('#rep-prev-btn')?.addEventListener('click', () => {
      if (period === 'year') {
        viewYear -= 1;
      } else {
        viewMonth -= 1;
        if (viewMonth < 0) {
          viewMonth = 11;
          viewYear -= 1;
        }
      }
      expandedCatId = null;
      render();
    });

    container.querySelector('#rep-next-btn')?.addEventListener('click', () => {
      if (period === 'year') {
        viewYear += 1;
      } else {
        viewMonth += 1;
        if (viewMonth > 11) {
          viewMonth = 0;
          viewYear += 1;
        }
      }
      expandedCatId = null;
      render();
    });

    container.querySelector('#rep-year-select')?.addEventListener('change', (e) => {
      viewYear = parseInt(e.target.value, 10);
      expandedCatId = null;
      render();
    });

    container.querySelector('#rep-month-select')?.addEventListener('change', (e) => {
      viewMonth = parseInt(e.target.value, 10);
      expandedCatId = null;
      render();
    });

    container.querySelector('#rep-today-btn')?.addEventListener('click', () => {
      const t = parseDateStr(getTodayStr());
      viewYear = t.getFullYear();
      viewMonth = t.getMonth();
      expandedCatId = null;
      render();
    });

    container.querySelectorAll('[data-rep-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        reportType = btn.dataset.repType;
        expandedCatId = null;
        render();
      });
    });

    const travelSel = container.querySelector('#rep-travel-select');
    if (travelSel) {
      travelSel.addEventListener('change', (e) => {
        selectedTravelLedgerId = e.target.value;
        expandedCatId = null;
        render();
      });
    }

    container.querySelectorAll('[data-slice-id]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.sliceId;
        expandedCatId = expandedCatId === id ? null : id;
        render();
      });
    });

    container.querySelectorAll('[data-toggle-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.toggleCat;
        expandedCatId = expandedCatId === id ? null : id;
        render();
      });
    });
  }

  function bindPeriodEvents(container) {
    container.querySelectorAll('[data-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        period = btn.dataset.period;
        expandedCatId = null;
        render();
      });
    });
  }

  return { render };
}
