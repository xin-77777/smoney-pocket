import { store } from './store.js';
import { escapeHtml, formatMoney } from './utils.js';
import { createQuickEntryView } from './views/quickEntry.js';
import { createCalendarView } from './views/calendar.js';
import { createReportsView } from './views/reports.js';
import { createSettingsView } from './views/settings.js';

let activeTab = 'quick';
let toastTimer = null;

const modalRoot = document.getElementById('modal-root');
const toastRoot = document.getElementById('toast-root');

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  const icon = document.getElementById('theme-toggle-icon');
  if (icon) icon.textContent = theme === 'dark' ? '☀️' : '🌙';
  const metaTheme = document.getElementById('meta-theme-color');
  if (metaTheme) metaTheme.setAttribute('content', '#FFD43B');
}

function updateHeader() {
  const ledger = store.getActiveLedger();
  const nameEl = document.getElementById('header-ledger-name');
  const curEl = document.getElementById('header-ledger-currency');
  if (nameEl) nameEl.textContent = ledger.name;
  if (curEl) curEl.textContent = ledger.currency;
}

function showToast(message, onUndo = null) {
  if (toastTimer) clearTimeout(toastTimer);
  toastRoot.innerHTML = `
    <div class="toast-item">
      <span>${escapeHtml(message)}</span>
      ${onUndo ? '<button type="button" class="toast-undo-btn" id="toast-undo-btn">復原</button>' : ''}
    </div>
  `;
  if (onUndo) {
    const undoBtn = document.getElementById('toast-undo-btn');
    undoBtn?.addEventListener('click', () => {
      onUndo();
      toastRoot.innerHTML = '';
    });
  }
  toastTimer = setTimeout(() => {
    toastRoot.innerHTML = '';
  }, 3600);
}

function closeModal() {
  modalRoot.hidden = true;
  modalRoot.innerHTML = '';
}

function openModal(html, onBind) {
  modalRoot.innerHTML = html;
  modalRoot.hidden = false;
  modalRoot.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', closeModal);
  });
  if (typeof onBind === 'function') {
    onBind(modalRoot);
  }
}

modalRoot.addEventListener('click', (e) => {
  if (e.target === modalRoot) closeModal();
});

function openEditTxModal(txId) {
  const tx = store.state.transactions.find((t) => t.id === txId);
  if (!tx) return;
  const ledger = store.state.ledgers.find((l) => l.id === tx.ledgerId) || store.getActiveLedger();
  const expCats = store.state.categories.expense;
  const incCats = store.state.categories.income;
  const curCats = tx.type === 'income' ? incCats : expCats;

  const html = `
    <div class="modal-sheet">
      <div class="modal-header">
        <h3 class="modal-title">✏️ 編輯記帳明細</h3>
        <button type="button" class="modal-close-btn" data-close-modal>✕</button>
      </div>
      <form id="edit-tx-form">
        <div class="settings-btn-grid">
          <div class="form-field">
            <label class="form-label" for="et-type">收支類型</label>
            <select id="et-type" class="comic-select">
              <option value="expense" ${tx.type === 'expense' ? 'selected' : ''}>支出</option>
              <option value="income" ${tx.type === 'income' ? 'selected' : ''}>收入</option>
            </select>
          </div>
          <div class="form-field">
            <label class="form-label" for="et-date">日期</label>
            <input id="et-date" class="comic-input" type="date" value="${escapeHtml(tx.date)}" required />
          </div>
        </div>
        <div class="form-field">
          <label class="form-label" for="et-amount">金額 (${escapeHtml(ledger.currency)})</label>
          <input id="et-amount" class="comic-input num-font" type="number" step="any" min="0.01" value="${tx.amount}" required />
        </div>
        <div class="form-field">
          <label class="form-label" for="et-cat">分類</label>
          <select id="et-cat" class="comic-select">
            ${curCats.map((c) => `<option value="${c.id}" ${c.id === tx.categoryId ? 'selected' : ''}>${c.icon} ${escapeHtml(c.name)}</option>`).join('')}
          </select>
        </div>
        <div class="form-field">
          <label class="form-label" for="et-note">備註</label>
          <input id="et-note" class="comic-input" type="text" maxlength="40" value="${escapeHtml(tx.note)}" />
        </div>
        <div class="modal-actions">
          <button type="button" class="comic-btn comic-btn--coral" id="et-del-btn">刪除</button>
          <button type="submit" class="comic-btn comic-btn--yellow" style="flex:1">儲存修改</button>
        </div>
      </form>
    </div>
  `;

  openModal(html, (root) => {
    const typeSel = root.querySelector('#et-type');
    const catSel = root.querySelector('#et-cat');
    typeSel.addEventListener('change', () => {
      const list = typeSel.value === 'income' ? incCats : expCats;
      catSel.innerHTML = list.map((c) => `<option value="${c.id}">${c.icon} ${escapeHtml(c.name)}</option>`).join('');
    });

    root.querySelector('#et-del-btn').addEventListener('click', () => {
      const removed = store.deleteTransaction(tx.id);
      closeModal();
      if (removed) {
        showToast('已刪除該筆紀錄', () => {
          store.restoreTransaction(removed);
          showToast('已復原該筆紀錄');
        });
      }
    });

    root.querySelector('#edit-tx-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const type = typeSel.value;
      const date = root.querySelector('#et-date').value;
      const amount = parseFloat(root.querySelector('#et-amount').value);
      const categoryId = catSel.value;
      const note = root.querySelector('#et-note').value;
      if (!(amount > 0)) return;
      store.updateTransaction(tx.id, { type, date, amount, categoryId, note });
      closeModal();
      showToast(`已更新明細：${formatMoney(amount, ledger.currency)}`);
    });
  });
}

function openQuickLedgerSwitcher() {
  const activeId = store.state.activeLedgerId;
  const html = `
    <div class="modal-sheet">
      <div class="modal-header">
        <h3 class="modal-title">📚 快速切換帳本</h3>
        <button type="button" class="modal-close-btn" data-close-modal>✕</button>
      </div>
      <div class="ledger-list">
        ${store.state.ledgers.map((lg) => `
          <button type="button" class="ledger-card ${lg.id === activeId ? 'is-active' : ''}" data-pick-ledger="${lg.id}" style="text-align:left; width:100%;">
            <div class="ledger-card__info">
              <div class="ledger-card__name">
                <span>${lg.type === 'travel' ? '✈️' : '📒'} ${escapeHtml(lg.name)}</span>
                <span class="ledger-pill-currency">${escapeHtml(lg.currency)}</span>
              </div>
              <div class="ledger-card__meta num-font">${lg.currency === 'TWD' ? '日常台幣帳本' : `匯率 1 ${lg.currency} ≈ ${lg.rateToTWD} TWD`}</div>
            </div>
            <span style="font-weight:900;">${lg.id === activeId ? '✓' : '切換'}</span>
          </button>
        `).join('')}
      </div>
      <div class="modal-actions">
        <button type="button" class="comic-btn comic-btn--yellow comic-btn--block" id="ql-manage-btn">管理或新增外幣帳本</button>
      </div>
    </div>
  `;

  openModal(html, (root) => {
    root.querySelectorAll('[data-pick-ledger]').forEach((btn) => {
      btn.addEventListener('click', () => {
        store.setActiveLedger(btn.dataset.pickLedger);
        closeModal();
        const lg = store.getActiveLedger();
        showToast(`已切換帳本：${lg.name} (${lg.currency})`);
      });
    });
    root.querySelector('#ql-manage-btn').addEventListener('click', () => {
      closeModal();
      switchTab('settings');
    });
  });
}

let viewingYear = new Date().getFullYear();

const ctx = {
  showToast,
  openModal,
  closeModal,
  openEditTxModal,
  switchTab,
  jumpToQuickEntryWithDate,
  getViewingYear: () => viewingYear,
  setViewingYear: (y) => {
    const parsed = parseInt(y, 10);
    if (!Number.isNaN(parsed) && parsed >= 1912 && parsed <= 2100) {
      viewingYear = parsed;
    }
  }
};

const views = {
  quick: createQuickEntryView(ctx),
  calendar: createCalendarView(ctx),
  reports: createReportsView(ctx),
  settings: createSettingsView(ctx)
};

function switchTab(tabName) {
  if (!views[tabName]) return;
  activeTab = tabName;

  document.querySelectorAll('.tab-panel').forEach((panel) => {
    const match = panel.id === `tab-${tabName}`;
    panel.hidden = !match;
    panel.classList.toggle('is-active', match);
  });

  document.querySelectorAll('.bottom-nav__item').forEach((btn) => {
    btn.classList.toggle('is-active', btn.dataset.tab === tabName);
  });

  views[tabName].render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function jumpToQuickEntryWithDate(dateStr) {
  switchTab('quick');
  views.quick.setDateAndFocus(dateStr);
  showToast(`📅 已切換至補記日期：${dateStr}`);
}

function renderAll() {
  applyTheme(store.state.theme);
  updateHeader();
  views[activeTab].render();
}

// 綁定全域控制元件
document.getElementById('theme-toggle-btn')?.addEventListener('click', () => {
  store.toggleTheme();
});

document.getElementById('header-ledger-btn')?.addEventListener('click', openQuickLedgerSwitcher);

document.querySelectorAll('.bottom-nav__item').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// 訂閱狀態更新
store.subscribe(renderAll);

// 初次渲染
renderAll();

// 註冊離線優先 Service Worker（相對路徑 ./sw.js）
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => {
      console.warn('Service Worker 註冊失敗：', err);
    });
  });
}
