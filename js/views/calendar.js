import { store } from '../store.js';
import {
  escapeHtml,
  getTodayStr,
  parseDateStr,
  formatDateStr,
  formatMoney,
  formatCompactNet,
  formatYearMonthROC,
  toROCYear,
  getYearOptions,
  toTWD,
  calculateStreak
} from '../utils.js';

export function createCalendarView(ctx) {
  const defaultDate = parseDateStr(getTodayStr());
  let viewYear = defaultDate.getFullYear();
  let viewMonth = defaultDate.getMonth(); // 0-indexed
  let selectedDate = getTodayStr();

  function render() {
    const container = document.getElementById('tab-calendar');
    if (!container) return;

    ctx.setViewingYear(viewYear);

    const ledger = store.getActiveLedger();
    const todayStr = getTodayStr();
    const { currentStreak, bestStreak, dateSet } = calculateStreak(store.state.transactions, ledger.id);
    const yearOptions = getYearOptions(viewYear);

    // 彙整當月每日淨收支
    const monthPrefix = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;
    const dailyNet = new Map();
    for (const tx of store.state.transactions) {
      if (tx.ledgerId !== ledger.id || !tx.date.startsWith(monthPrefix)) continue;
      const cur = dailyNet.get(tx.date) || 0;
      dailyNet.set(tx.date, cur + (tx.type === 'income' ? tx.amount : -tx.amount));
    }

    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const cells = [];
    for (let i = 0; i < firstDay; i++) {
      cells.push('<div class="cal-cell cal-cell--empty"></div>');
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = formatDateStr(new Date(viewYear, viewMonth, d));
      const hasLog = dateSet.has(dateStr);
      const net = dailyNet.get(dateStr) || 0;
      const isToday = dateStr === todayStr;
      const isSelected = dateStr === selectedDate;
      const netStr = formatCompactNet(net);
      const netClass = net > 0 ? 'amt-income' : (net < 0 ? 'amt-expense' : '');

      cells.push(`
        <button type="button" class="cal-cell ${isToday ? 'is-today' : ''} ${isSelected ? 'is-selected' : ''}" data-cal-date="${dateStr}">
          <span class="cal-cell__top">
            <span>${d}</span>
            ${hasLog ? '<span class="cal-cell__flame" aria-label="已記帳">🔥</span>' : ''}
          </span>
          <span class="cal-cell__net num-font ${netClass}">${escapeHtml(netStr)}</span>
        </button>
      `);
    }

    const selectedTxs = store.state.transactions.filter(
      (t) => t.ledgerId === ledger.id && t.date === selectedDate
    );
    const dayIncome = selectedTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const dayExpense = selectedTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    const loggedToday = dateSet.has(todayStr);

    container.innerHTML = `
      <!-- 連勝火焰橫幅 -->
      <div class="comic-card streak-banner">
        <div class="streak-banner__fire" aria-hidden="true">🔥</div>
        <div class="streak-banner__info">
          <div class="streak-banner__days num-font">連續記帳 ${currentStreak} 天</div>
          <div class="streak-banner__sub">歷史最長紀錄：${bestStreak} 天</div>
        </div>
        <div class="streak-stamp">${loggedToday ? '今日達標 ✓' : '快來打卡!'}</div>
      </div>

      <!-- 萬國曆日曆卡片 -->
      <div class="comic-card">
        <div class="cal-roc-banner num-font" id="cal-roc-title">
          🗓️ ${escapeHtml(formatYearMonthROC(viewYear, viewMonth + 1))}
        </div>

        <div class="cal-picker-row">
          <button type="button" class="comic-btn comic-btn--sm" id="cal-prev-btn" aria-label="上個月">◀</button>
          <select id="cal-year-select" class="comic-select cal-select num-font" aria-label="選擇年份">
            ${yearOptions.map((y) => `
              <option value="${y}" ${y === viewYear ? 'selected' : ''}>${y}年</option>
            `).join('')}
          </select>
          <select id="cal-month-select" class="comic-select cal-select num-font" aria-label="選擇月份">
            ${Array.from({ length: 12 }, (_, idx) => `
              <option value="${idx}" ${idx === viewMonth ? 'selected' : ''}>${idx + 1}月</option>
            `).join('')}
          </select>
          <button type="button" class="comic-btn comic-btn--sm" id="cal-next-btn" aria-label="下個月">▶</button>
          <button type="button" class="comic-btn comic-btn--sm comic-btn--yellow" id="cal-today-btn">今天</button>
        </div>

        <div class="cal-weekdays">
          <span>日</span><span>一</span><span>二</span><span>三</span><span>四</span><span>五</span><span>六</span>
        </div>

        <div class="cal-grid">
          ${cells.join('')}
        </div>
      </div>

      <!-- 選中日期明細與補記 -->
      <div class="comic-card">
        <div class="section-heading">
          <h2 class="section-heading__title">📅 ${escapeHtml(selectedDate)} 明細</h2>
          <button type="button" class="comic-btn comic-btn--sm comic-btn--yellow" id="cal-backfill-btn">＋ 補記這一天</button>
        </div>

        ${selectedTxs.length > 0 ? `
          <div style="display:flex; gap:12px; font-size:13px; font-weight:800; margin-bottom:10px;">
            <span class="amt-income num-font">收入 ${formatMoney(dayIncome, ledger.currency)}</span>
            <span class="amt-expense num-font">支出 ${formatMoney(dayExpense, ledger.currency)}</span>
          </div>
        ` : ''}

        ${selectedTxs.length === 0
          ? `<div class="empty-state"><span class="empty-state__emoji">🗓️</span>${escapeHtml(selectedDate)} 尚無紀錄，點擊右上角即可補記！</div>`
          : `<div class="tx-list">
              ${selectedTxs.map((tx) => {
                const cat = store.getCategory(tx.type, tx.categoryId);
                const twdSub = ledger.currency !== 'TWD'
                  ? `<div class="tx-row__fx num-font">≈ NT$${toTWD(tx.amount, ledger).toLocaleString('zh-TW')}</div>`
                  : '';
                return `
                  <div class="tx-row">
                    <span class="cat-sticker cat-sticker--sm" style="background:${escapeHtml(cat.color)};">${escapeHtml(cat.icon)}</span>
                    <div class="tx-row__main" data-edit-tx="${tx.id}">
                      <div class="tx-row__title">${escapeHtml(cat.name)}</div>
                      <div class="tx-row__note">${escapeHtml(tx.note || '點擊編輯明細')}</div>
                    </div>
                    <div class="tx-row__right">
                      <div class="tx-row__amount num-font ${tx.type === 'income' ? 'amt-income' : 'amt-expense'}">
                        ${tx.type === 'income' ? '+' : '-'}${formatMoney(tx.amount, ledger.currency)}
                      </div>
                      ${twdSub}
                    </div>
                    <button type="button" class="tx-row__del" data-del-tx="${tx.id}" aria-label="刪除紀錄">✕</button>
                  </div>
                `;
              }).join('')}
            </div>`
        }
      </div>
    `;

    container.querySelector('#cal-prev-btn').addEventListener('click', () => {
      viewMonth -= 1;
      if (viewMonth < 0) {
        viewMonth = 11;
        viewYear -= 1;
      }
      render();
    });

    container.querySelector('#cal-next-btn').addEventListener('click', () => {
      viewMonth += 1;
      if (viewMonth > 11) {
        viewMonth = 0;
        viewYear += 1;
      }
      render();
    });

    container.querySelector('#cal-year-select').addEventListener('change', (e) => {
      viewYear = parseInt(e.target.value, 10);
      render();
    });

    container.querySelector('#cal-month-select').addEventListener('change', (e) => {
      viewMonth = parseInt(e.target.value, 10);
      render();
    });

    container.querySelector('#cal-today-btn').addEventListener('click', () => {
      const t = parseDateStr(getTodayStr());
      viewYear = t.getFullYear();
      viewMonth = t.getMonth();
      selectedDate = getTodayStr();
      render();
    });

    container.querySelectorAll('[data-cal-date]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedDate = btn.dataset.calDate;
        render();
      });
    });

    container.querySelector('#cal-backfill-btn').addEventListener('click', () => {
      ctx.jumpToQuickEntryWithDate(selectedDate);
    });

    container.querySelectorAll('[data-edit-tx]').forEach((el) => {
      el.addEventListener('click', () => ctx.openEditTxModal(el.dataset.editTx));
    });

    container.querySelectorAll('[data-del-tx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const removed = store.deleteTransaction(btn.dataset.delTx);
        if (removed) {
          ctx.showToast('已刪除該筆紀錄', () => {
            store.restoreTransaction(removed);
            ctx.showToast('已復原該筆紀錄');
          });
        }
      });
    });
  }

  return { render };
}
