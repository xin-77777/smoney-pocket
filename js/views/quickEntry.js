import { store } from '../store.js';
import {
  STICKER_COLORS,
  escapeHtml,
  getTodayStr,
  getMonthKey,
  parseDateStr,
  normalizeDateStr,
  formatYearMonthROC,
  formatMoney,
  toTWD,
  evaluateCalcExpr,
  getCurrencyInfo
} from '../utils.js';

const CUSTOM_EMOJIS = ['🍕', '🧋', '🚗', '✈️', '🎬', '📚', '🏋️', '🐶', '🎁', '💅', '💻', '🎵'];

export function createQuickEntryView(ctx) {
  let entryType = 'expense';
  let selectedDate = getTodayStr();
  let selectedCategoryId = store.state.categories.expense[0]?.id || 'exp_food';
  let expr = '';
  let note = '';

  function setDateAndFocus(dateStr) {
    selectedDate = normalizeDateStr(dateStr || getTodayStr());
    ctx.setViewingYear(parseDateStr(selectedDate).getFullYear());
    render();
  }

  function ensureValidCategory() {
    const list = store.state.categories[entryType] || [];
    if (!list.some((c) => c.id === selectedCategoryId)) {
      selectedCategoryId = list[0]?.id || '';
    }
  }

  function computeMonthlySummary(ledger) {
    const monthKey = getMonthKey(selectedDate);
    const txs = store.state.transactions.filter(
      (t) => t.ledgerId === ledger.id && getMonthKey(t.date) === monthKey
    );
    let income = 0;
    let expense = 0;
    for (const t of txs) {
      if (t.type === 'income') income += t.amount;
      else expense += t.amount;
    }
    const net = income - expense;

    // 計算漫畫能量條（剩餘血量百分比）
    let hpPercent = 100;
    let hpLabel = '';
    if (ledger.budget > 0) {
      const remain = ledger.budget - expense;
      hpPercent = Math.max(0, Math.min(100, (remain / ledger.budget) * 100));
      hpLabel = remain >= 0
        ? `剩餘預算 ${formatMoney(remain, ledger.currency)}`
        : `已超支 ${formatMoney(Math.abs(remain), ledger.currency)}`;
    } else if (income > 0) {
      hpPercent = Math.max(0, Math.min(100, (net / income) * 100));
      hpLabel = `結餘率 ${Math.round(hpPercent)}%`;
    } else {
      hpPercent = expense > 0 ? 0 : 100;
      hpLabel = expense > 0 ? '尚無本月收入或預算' : '能量滿滿 100%';
    }

    let barColor = '#20C997';
    let statusClass = 'hp-status-tag--safe';
    let statusText = '充沛';
    if (hpPercent < 20) {
      barColor = '#FF6B6B';
      statusClass = 'hp-status-tag--danger';
      statusText = hpPercent === 0 ? '警報!' : '偏低';
    } else if (hpPercent < 50) {
      barColor = '#FFD43B';
      statusClass = 'hp-status-tag--warn';
      statusText = '注意';
    }

    return { monthKey, income, expense, net, hpPercent, hpLabel, barColor, statusClass, statusText };
  }

  function handleKeypad(key) {
    if (key === 'C') {
      expr = '';
    } else if (key === 'DEL') {
      expr = expr.slice(0, -1);
    } else if (key === '=') {
      const val = evaluateCalcExpr(expr);
      expr = val > 0 ? String(val) : '';
    } else if (key === '+' || key === '-') {
      if (!expr) return;
      if (/[+-]$/.test(expr)) {
        expr = expr.slice(0, -1) + key;
      } else {
        expr += key;
      }
    } else if (key === '.') {
      const parts = expr.split(/[+-]/);
      const last = parts[parts.length - 1];
      if (!last.includes('.')) {
        expr += last === '' ? '0.' : '.';
      }
    } else {
      // 數字鍵 0-9
      if (expr === '0') {
        expr = key;
      } else if (expr.length < 18) {
        expr += key;
      }
    }
    updateAmountScreenOnly();
  }

  function updateAmountScreenOnly() {
    const ledger = store.getActiveLedger();
    const exprEl = document.getElementById('qe-amount-expr');
    const fxEl = document.getElementById('qe-amount-fx');
    if (!exprEl) return;

    const evaluated = evaluateCalcExpr(expr);
    const hasOp = /[+-]/.test(expr);
    exprEl.textContent = expr || '0';

    if (fxEl) {
      const parts = [];
      if (hasOp) {
        parts.push(`= ${formatMoney(evaluated, ledger.currency)}`);
      }
      if (ledger.currency !== 'TWD') {
        parts.push(`約折合 NT$${toTWD(evaluated, ledger).toLocaleString('zh-TW')}`);
      }
      fxEl.textContent = parts.join(' ｜ ') || (ledger.currency === 'TWD' ? '支援簡易加減運算（例如 85+40）' : `匯率 1 ${ledger.currency} ≈ ${ledger.rateToTWD} TWD`);
    }
  }

  function handleSubmit() {
    const amount = evaluateCalcExpr(expr);
    if (amount <= 0) {
      ctx.showToast('請先輸入大於 0 的金額！');
      return;
    }
    const ledger = store.getActiveLedger();
    const noteToSave = note;
    expr = '';
    note = '';
    const tx = store.addTransaction({
      ledgerId: ledger.id,
      type: entryType,
      amount,
      categoryId: selectedCategoryId,
      date: selectedDate,
      note: noteToSave
    });
    const cat = store.getCategory(entryType, selectedCategoryId);
    ctx.showToast(
      `已記帳：${cat.icon} ${cat.name} ${formatMoney(tx.amount, ledger.currency)}`,
      () => {
        store.deleteTransaction(tx.id);
        ctx.showToast('已復原該筆紀錄');
      }
    );
  }

  function openAddCategoryModal() {
    let pickedEmoji = CUSTOM_EMOJIS[0];
    let pickedColor = STICKER_COLORS[store.state.categories[entryType].length % STICKER_COLORS.length];

    const html = `
      <div class="modal-sheet">
        <div class="modal-header">
          <h3 class="modal-title">新增自訂${entryType === 'expense' ? '支出' : '收入'}分類</h3>
          <button type="button" class="modal-close-btn" data-close-modal>✕</button>
        </div>
        <form id="add-cat-form">
          <div class="form-field">
            <label class="form-label" for="new-cat-name">分類名稱</label>
            <input id="new-cat-name" class="comic-input" type="text" maxlength="10" placeholder="例如：毛小孩、健身、副業" required />
          </div>
          <div class="form-field">
            <span class="form-label">挑選貼紙圖示</span>
            <div class="emoji-picker-grid" id="cat-emoji-grid">
              ${CUSTOM_EMOJIS.map((em, i) => `
                <button type="button" class="emoji-choice ${i === 0 ? 'is-selected' : ''}" data-emoji="${em}">${em}</button>
              `).join('')}
            </div>
          </div>
          <div class="form-field">
            <span class="form-label">挑選貼紙底色</span>
            <div class="color-picker-row" id="cat-color-row">
              ${STICKER_COLORS.map((col) => `
                <button type="button" class="color-dot ${col === pickedColor ? 'is-selected' : ''}" data-color="${col}" style="background:${col}" aria-label="${col}"></button>
              `).join('')}
            </div>
          </div>
          <div class="modal-actions">
            <button type="button" class="comic-btn" style="flex:1" data-close-modal>取消</button>
            <button type="submit" class="comic-btn comic-btn--yellow" style="flex:1.4">儲存分類</button>
          </div>
        </form>
      </div>
    `;

    ctx.openModal(html, (root) => {
      root.querySelectorAll('[data-emoji]').forEach((btn) => {
        btn.addEventListener('click', () => {
          pickedEmoji = btn.dataset.emoji;
          root.querySelectorAll('[data-emoji]').forEach((b) => b.classList.toggle('is-selected', b === btn));
        });
      });
      root.querySelectorAll('[data-color]').forEach((btn) => {
        btn.addEventListener('click', () => {
          pickedColor = btn.dataset.color;
          root.querySelectorAll('[data-color]').forEach((b) => b.classList.toggle('is-selected', b === btn));
        });
      });
      root.querySelector('#add-cat-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = root.querySelector('#new-cat-name').value.trim();
        if (!name) return;
        const created = store.addCategory(entryType, { name, icon: pickedEmoji, color: pickedColor });
        if (created) {
          selectedCategoryId = created.id;
          ctx.closeModal();
          ctx.showToast(`已新增分類「${created.icon} ${created.name}」`);
        }
      });
    });
  }

  function openTemplateModal() {
    const ledger = store.getActiveLedger();
    const expCats = store.state.categories.expense;
    const incCats = store.state.categories.income;

    const html = `
      <div class="modal-sheet">
        <div class="modal-header">
          <h3 class="modal-title">⚡ 管理一鍵快捷記帳</h3>
          <button type="button" class="modal-close-btn" data-close-modal>✕</button>
        </div>
        <form id="add-tpl-form">
          <div class="form-field">
            <label class="form-label" for="tpl-name">快捷名稱</label>
            <input id="tpl-name" class="comic-input" type="text" maxlength="12" placeholder="例如：午間便當、高鐵票" required />
          </div>
          <div class="settings-btn-grid">
            <div class="form-field">
              <label class="form-label" for="tpl-type">類型</label>
              <select id="tpl-type" class="comic-select">
                <option value="expense">支出</option>
                <option value="income">收入</option>
              </select>
            </div>
            <div class="form-field">
              <label class="form-label" for="tpl-amount">金額 (${escapeHtml(ledger.currency)})</label>
              <input id="tpl-amount" class="comic-input" type="number" step="any" min="1" placeholder="100" required />
            </div>
          </div>
          <div class="form-field">
            <label class="form-label" for="tpl-cat">分類</label>
            <select id="tpl-cat" class="comic-select">
              ${expCats.map((c) => `<option value="${c.id}">${c.icon} ${escapeHtml(c.name)}</option>`).join('')}
            </select>
          </div>
          <button type="submit" class="comic-btn comic-btn--yellow comic-btn--block">＋ 存為一鍵快捷按鈕</button>
        </form>

        <div style="margin-top:16px; padding-top:12px; border-top:2px dashed var(--border-color);">
          <div class="form-label" style="margin-bottom:8px;">現有快捷模板</div>
          <div class="tx-list" id="tpl-manage-list">
            ${store.state.templates.length === 0 ? '<div class="empty-state">目前沒有快捷模板</div>' : store.state.templates.map((tpl) => `
              <div class="tx-row">
                <div class="tx-row__main">
                  <div class="tx-row__title">${escapeHtml(tpl.icon)} ${escapeHtml(tpl.name)}</div>
                  <div class="tx-row__note">${tpl.type === 'income' ? '收入' : '支出'} · ${formatMoney(tpl.amount, ledger.currency)}</div>
                </div>
                <button type="button" class="tx-row__del" data-del-tpl="${tpl.id}" aria-label="刪除模板">✕</button>
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;

    ctx.openModal(html, (root) => {
      const typeSel = root.querySelector('#tpl-type');
      const catSel = root.querySelector('#tpl-cat');
      typeSel.addEventListener('change', () => {
        const list = typeSel.value === 'income' ? incCats : expCats;
        catSel.innerHTML = list.map((c) => `<option value="${c.id}">${c.icon} ${escapeHtml(c.name)}</option>`).join('');
      });

      root.querySelector('#add-tpl-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = root.querySelector('#tpl-name').value.trim();
        const type = typeSel.value;
        const amount = parseFloat(root.querySelector('#tpl-amount').value);
        const categoryId = catSel.value;
        const cat = store.getCategory(type, categoryId);
        if (!name || !(amount > 0)) return;
        store.addTemplate({ name, type, categoryId, amount, icon: cat.icon });
        ctx.closeModal();
        ctx.showToast(`已新增快捷「${cat.icon} ${name}」`);
      });

      root.querySelectorAll('[data-del-tpl]').forEach((btn) => {
        btn.addEventListener('click', () => {
          store.deleteTemplate(btn.dataset.delTpl);
          ctx.closeModal();
          ctx.showToast('已刪除快捷模板');
        });
      });
    });
  }

  function render() {
    const container = document.getElementById('tab-quick');
    if (!container) return;

    ensureValidCategory();
    const ledger = store.getActiveLedger();
    const curInfo = getCurrencyInfo(ledger.currency);
    const summary = computeMonthlySummary(ledger);
    const categories = store.state.categories[entryType] || [];
    const dayTxs = store.state.transactions.filter(
      (t) => t.ledgerId === ledger.id && t.date === selectedDate
    );

    const evaluated = evaluateCalcExpr(expr);
    const hasOp = /[+-]/.test(expr);
    const fxParts = [];
    if (hasOp) fxParts.push(`= ${formatMoney(evaluated, ledger.currency)}`);
    if (ledger.currency !== 'TWD') {
      fxParts.push(`約折合 NT$${toTWD(evaluated, ledger).toLocaleString('zh-TW')}`);
    }
    const fxHint = fxParts.join(' ｜ ') || (ledger.currency === 'TWD'
      ? '支援簡易加減運算（例如 85+40）'
      : `匯率 1 ${ledger.currency} ≈ ${ledger.rateToTWD} TWD`);

    container.innerHTML = `
      <!-- 1. 本月結餘血條與收支摘要卡 -->
      <div class="comic-card">
        <div class="section-heading">
          <h2 class="section-heading__title">⚡ ${escapeHtml(summary.monthKey)} 本月能量血條</h2>
          <span class="hp-status-tag ${summary.statusClass}">${summary.statusText} ${Math.round(summary.hpPercent)}%</span>
        </div>

        <div class="hp-bar-wrap">
          <div class="hp-bar-meta">
            <span>${escapeHtml(summary.hpLabel)}</span>
            <span class="num-font">${ledger.budget > 0 ? `上限 ${formatMoney(ledger.budget, ledger.currency)}` : '未設上限'}</span>
          </div>
          <div class="hp-bar-track" role="progressbar" aria-valuenow="${Math.round(summary.hpPercent)}" aria-valuemin="0" aria-valuemax="100">
            <div class="hp-bar-fill" style="width:${summary.hpPercent.toFixed(1)}%; background:${summary.barColor};"></div>
            <div class="hp-bar-ticks"></div>
          </div>
        </div>

        <div class="summary-metrics">
          <div class="metric-box">
            <span class="metric-box__label">本月收入</span>
            <span class="metric-box__value num-font amt-income">${formatMoney(summary.income, ledger.currency)}</span>
          </div>
          <div class="metric-box">
            <span class="metric-box__label">本月支出</span>
            <span class="metric-box__value num-font amt-expense">${formatMoney(summary.expense, ledger.currency)}</span>
          </div>
          <div class="metric-box">
            <span class="metric-box__label">本月結餘</span>
            <span class="metric-box__value num-font ${summary.net >= 0 ? 'amt-income' : 'amt-expense'}">${formatMoney(summary.net, ledger.currency, true)}</span>
          </div>
        </div>
      </div>

      <!-- 2. 置頂一鍵快捷記帳膠囊 -->
      <div class="quick-pills-row no-scrollbar" aria-label="一鍵快捷記帳">
        ${store.state.templates.map((tpl) => `
          <button type="button" class="quick-pill ${tpl.type === 'income' ? 'quick-pill--income' : ''}" data-tpl-id="${tpl.id}">
            <span>${escapeHtml(tpl.icon)} ${escapeHtml(tpl.name)}</span>
            <span class="quick-pill__amt num-font">${formatMoney(tpl.amount, ledger.currency)}</span>
          </button>
        `).join('')}
        <button type="button" class="quick-pill quick-pill--add" id="qe-manage-tpl-btn">＋ 快捷模板</button>
      </div>

      <!-- 3. 極速記帳輸入與計算機卡片 -->
      <div class="comic-card">
        <div class="entry-top-controls">
          <div class="type-switch" role="tablist">
            <button type="button" class="type-switch__btn ${entryType === 'expense' ? 'is-active' : ''}" data-type="expense">支出</button>
            <button type="button" class="type-switch__btn ${entryType === 'income' ? 'is-active' : ''}" data-type="income">收入</button>
          </div>
          <input type="date" id="qe-date-input" class="comic-input entry-date-input" value="${escapeHtml(selectedDate)}" aria-label="記帳日期" />
        </div>

        <div class="amount-screen">
          <div class="amount-screen__row">
            <span class="amount-screen__currency">${escapeHtml(curInfo.symbol)} ${escapeHtml(ledger.currency)}</span>
            <div id="qe-amount-expr" class="amount-screen__expr num-font ${entryType === 'income' ? 'amt-income' : 'amt-expense'}">${escapeHtml(expr || '0')}</div>
          </div>
          <div id="qe-amount-fx" class="amount-screen__fx num-font">${escapeHtml(fxHint)}</div>
        </div>

        <!-- 分類漫畫貼紙格 -->
        <div class="category-grid" role="radiogroup" aria-label="記帳分類">
          ${categories.map((cat) => `
            <button type="button" class="cat-item ${cat.id === selectedCategoryId ? 'is-selected' : ''}" data-cat-id="${cat.id}" aria-pressed="${cat.id === selectedCategoryId}">
              <span class="cat-sticker" style="background:${escapeHtml(cat.color)};">${escapeHtml(cat.icon)}</span>
              <span class="cat-item__name">${escapeHtml(cat.name)}</span>
            </button>
          `).join('')}
          <button type="button" class="cat-item" id="qe-add-cat-btn">
            <span class="cat-sticker" style="background:var(--surface-alt); border-style:dashed;">＋</span>
            <span class="cat-item__name">自訂</span>
          </button>
        </div>

        <!-- 備註欄 -->
        <div class="note-row">
          <input type="text" id="qe-note-input" class="comic-input" placeholder="寫點備註...（例如：招牌雞腿飯）" value="${escapeHtml(note)}" maxlength="40" />
        </div>

        <!-- 內建大按鈕計算機數字鍵盤 -->
        <div class="calc-keypad" id="qe-keypad">
          <button type="button" class="calc-key" data-key="7">7</button>
          <button type="button" class="calc-key" data-key="8">8</button>
          <button type="button" class="calc-key" data-key="9">9</button>
          <button type="button" class="calc-key calc-key--op" data-key="DEL" aria-label="退格">⌫</button>

          <button type="button" class="calc-key" data-key="4">4</button>
          <button type="button" class="calc-key" data-key="5">5</button>
          <button type="button" class="calc-key" data-key="6">6</button>
          <button type="button" class="calc-key calc-key--op" data-key="+">＋</button>

          <button type="button" class="calc-key" data-key="1">1</button>
          <button type="button" class="calc-key" data-key="2">2</button>
          <button type="button" class="calc-key" data-key="3">3</button>
          <button type="button" class="calc-key calc-key--op" data-key="-">－</button>

          <button type="button" class="calc-key calc-key--clear" data-key="C">C</button>
          <button type="button" class="calc-key" data-key="0">0</button>
          <button type="button" class="calc-key" data-key=".">.</button>
          <button type="button" class="calc-key calc-key--op" data-key="=">＝</button>
        </div>

        <div style="margin-top:10px;">
          <button type="button" id="qe-submit-btn" class="comic-btn ${entryType === 'income' ? 'comic-btn--mint' : 'comic-btn--yellow'} comic-btn--block" style="height:50px; font-size:18px;">
            ${entryType === 'income' ? '✓ 記一筆收入！' : '✓ 記一筆支出！'}
          </button>
        </div>
      </div>

      <!-- 4. 當日明細列表 -->
      <div class="comic-card">
        <div class="section-heading">
          <h2 class="section-heading__title">📝 ${escapeHtml(selectedDate === getTodayStr() ? '今日明細' : `${selectedDate} 明細`)}</h2>
          <span class="section-heading__badge">${dayTxs.length} 筆</span>
        </div>
        ${dayTxs.length === 0
          ? `<div class="empty-state"><span class="empty-state__emoji">✏️</span>這一天還沒有記帳紀錄，馬上用上方鍵盤記一筆吧！</div>`
          : `<div class="tx-list">
              ${dayTxs.map((tx) => {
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

    // 綁定事件
    container.querySelectorAll('[data-type]').forEach((btn) => {
      btn.addEventListener('click', () => {
        entryType = btn.dataset.type;
        ensureValidCategory();
        render();
      });
    });

    container.querySelector('#qe-date-input').addEventListener('change', (e) => {
      if (e.target.value) {
        selectedDate = normalizeDateStr(e.target.value);
        ctx.setViewingYear(parseDateStr(selectedDate).getFullYear());
        render();
      }
    });

    container.querySelectorAll('[data-cat-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedCategoryId = btn.dataset.catId;
        render();
      });
    });

    container.querySelector('#qe-add-cat-btn').addEventListener('click', openAddCategoryModal);
    container.querySelector('#qe-manage-tpl-btn').addEventListener('click', openTemplateModal);

    container.querySelectorAll('[data-tpl-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tpl = store.state.templates.find((t) => t.id === btn.dataset.tplId);
        if (!tpl) return;
        const tx = store.addTransaction({
          ledgerId: ledger.id,
          type: tpl.type,
          amount: tpl.amount,
          categoryId: tpl.categoryId,
          date: selectedDate,
          note: tpl.name
        });
        ctx.showToast(
          `⚡ 快捷入帳：${tpl.icon} ${tpl.name} ${formatMoney(tpl.amount, ledger.currency)}`,
          () => {
            store.deleteTransaction(tx.id);
            ctx.showToast('已復原快捷記帳');
          }
        );
      });
    });

    const noteInput = container.querySelector('#qe-note-input');
    noteInput.addEventListener('input', (e) => {
      note = e.target.value;
    });

    container.querySelectorAll('[data-key]').forEach((btn) => {
      btn.addEventListener('click', () => handleKeypad(btn.dataset.key));
    });

    container.querySelector('#qe-submit-btn').addEventListener('click', handleSubmit);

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

  return { render, setDateAndFocus };
}
