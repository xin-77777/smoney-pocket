import { store } from '../store.js';
import { CURRENCY_PRESETS, escapeHtml, formatMoney, getTodayStr, toROCYear, formatYearROC, getYearOptions } from '../utils.js';
import { syncCategoriesFromSheet, uploadPendingTransactions } from '../gasSync.js';

const FOREIGN_CURRENCIES = ['JPY', 'KRW', 'MYR', 'SGD', 'USD'];

export function createSettingsView(ctx) {
  function openAddLedgerModal() {
    const html = `
      <div class="modal-sheet">
        <div class="modal-header">
          <h3 class="modal-title">✈️ 新增旅遊外幣帳本</h3>
          <button type="button" class="modal-close-btn" data-close-modal>✕</button>
        </div>
        <form id="add-ledger-form">
          <div class="form-field">
            <label class="form-label" for="lg-name">帳本名稱</label>
            <input id="lg-name" class="comic-input" type="text" maxlength="16" placeholder="例如：大阪美食之旅" required />
          </div>
          <div class="settings-btn-grid">
            <div class="form-field">
              <label class="form-label" for="lg-currency">外幣幣別</label>
              <select id="lg-currency" class="comic-select">
                ${FOREIGN_CURRENCIES.map((code) => {
                  const p = CURRENCY_PRESETS[code];
                  return `<option value="${code}">${code} (${p.name} ${p.symbol})</option>`;
                }).join('')}
              </select>
            </div>
            <div class="form-field">
              <label class="form-label" for="lg-rate">對台幣匯率</label>
              <input id="lg-rate" class="comic-input num-font" type="number" step="0.001" min="0.001" value="${CURRENCY_PRESETS.JPY.defaultRate}" required />
            </div>
          </div>
          <div class="form-field">
            <label class="form-label" for="lg-budget">預算上限（原幣）</label>
            <input id="lg-budget" class="comic-input num-font" type="number" step="any" min="0" value="100000" />
            <div id="lg-budget-twd" class="tx-row__note num-font" style="margin-top:3px;">約折合台幣 NT$21,500</div>
          </div>
          <div class="modal-actions">
            <button type="button" class="comic-btn" style="flex:1" data-close-modal>取消</button>
            <button type="submit" class="comic-btn comic-btn--yellow" style="flex:1.4">建立並切換</button>
          </div>
        </form>
      </div>
    `;

    ctx.openModal(html, (root) => {
      const curSel = root.querySelector('#lg-currency');
      const rateInput = root.querySelector('#lg-rate');
      const budgetInput = root.querySelector('#lg-budget');
      const previewEl = root.querySelector('#lg-budget-twd');

      const updatePreview = () => {
        const rate = parseFloat(rateInput.value) || 0;
        const bud = parseFloat(budgetInput.value) || 0;
        previewEl.textContent = bud > 0
          ? `約折合台幣 NT$${Math.round(bud * rate).toLocaleString('zh-TW')}`
          : '不限制預算上限';
      };

      curSel.addEventListener('change', () => {
        const preset = CURRENCY_PRESETS[curSel.value];
        rateInput.value = preset.defaultRate;
        updatePreview();
      });
      rateInput.addEventListener('input', updatePreview);
      budgetInput.addEventListener('input', updatePreview);

      root.querySelector('#add-ledger-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = root.querySelector('#lg-name').value.trim();
        const currency = curSel.value;
        const rateToTWD = parseFloat(rateInput.value);
        const budget = parseFloat(budgetInput.value) || 0;
        if (!name || !(rateToTWD > 0)) return;
        const created = store.addLedger({ name, type: 'travel', currency, rateToTWD, budget });
        ctx.closeModal();
        ctx.showToast(`已建立並切換至「${created.name} (${created.currency})」`);
      });
    });
  }

  function openEditLedgerModal(ledgerId) {
    const ledger = store.state.ledgers.find((l) => l.id === ledgerId);
    if (!ledger) return;

    const html = `
      <div class="modal-sheet">
        <div class="modal-header">
          <h3 class="modal-title">✏️ 編輯帳本設定</h3>
          <button type="button" class="modal-close-btn" data-close-modal>✕</button>
        </div>
        <form id="edit-ledger-form">
          <div class="form-field">
            <label class="form-label" for="ed-lg-name">帳本名稱</label>
            <input id="ed-lg-name" class="comic-input" type="text" maxlength="16" value="${escapeHtml(ledger.name)}" required />
          </div>
          ${ledger.currency !== 'TWD' ? `
            <div class="form-field">
              <label class="form-label" for="ed-lg-rate">1 ${escapeHtml(ledger.currency)} 對台幣匯率</label>
              <input id="ed-lg-rate" class="comic-input num-font" type="number" step="0.001" min="0.001" value="${ledger.rateToTWD}" required />
            </div>
          ` : ''}
          <div class="form-field">
            <label class="form-label" for="ed-lg-budget">預算上限 (${escapeHtml(ledger.currency)})（填 0 代表不設上限）</label>
            <input id="ed-lg-budget" class="comic-input num-font" type="number" step="any" min="0" value="${ledger.budget || 0}" />
          </div>
          <div class="modal-actions">
            ${ledger.id !== 'ledger_daily_twd' ? `<button type="button" class="comic-btn comic-btn--coral" id="del-ledger-btn">刪除帳本</button>` : ''}
            <button type="submit" class="comic-btn comic-btn--yellow" style="flex:1">儲存設定</button>
          </div>
        </form>
      </div>
    `;

    ctx.openModal(html, (root) => {
      const delBtn = root.querySelector('#del-ledger-btn');
      if (delBtn) {
        delBtn.addEventListener('click', () => {
          if (confirm(`確定要刪除「${ledger.name}」及其所有記帳明細嗎？`)) {
            store.deleteLedger(ledger.id);
            ctx.closeModal();
            ctx.showToast(`已刪除帳本「${ledger.name}」`);
          }
        });
      }

      root.querySelector('#edit-ledger-form').addEventListener('submit', (e) => {
        e.preventDefault();
        const name = root.querySelector('#ed-lg-name').value.trim();
        const budget = parseFloat(root.querySelector('#ed-lg-budget').value) || 0;
        const rateEl = root.querySelector('#ed-lg-rate');
        const rateToTWD = rateEl ? parseFloat(rateEl.value) : 1;
        if (!name) return;
        store.updateLedger(ledger.id, { name, budget, rateToTWD });
        ctx.closeModal();
        ctx.showToast(`已更新「${name}」設定`);
      });
    });
  }

  async function handleSafeAppUpdate() {
    try {
      ctx.showToast('正在清除舊版介面快取（嚴格保留 smoney_records 記帳資料）...');
      // 嚴格禁止呼叫 localStorage.clear()：僅清除 Cache Storage 與重新註冊 Service Worker
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
        await navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
      }
      setTimeout(() => {
        window.location.reload();
      }, 450);
    } catch (err) {
      console.error('安全更新失敗：', err);
      ctx.showToast('快取清理完成，正在重新載入...');
      window.location.reload();
    }
  }

  function render() {
    const container = document.getElementById('tab-settings');
    if (!container) return;

    const activeId = store.state.activeLedgerId;
    const isDark = store.state.theme === 'dark';
    const gasUrl = store.state.gasSync?.webAppUrl || '';
    const queueCount = store.getSyncQueue().length;
    const totalSavedRecords = store.state.transactions.length;
    const viewingYear = ctx.getViewingYear();
    const rocYear = toROCYear(viewingYear);
    const yearOptions = getYearOptions(viewingYear);
    const lastSyncText = store.state.gasSync?.lastUploadAt
      ? `上次上傳：${new Date(store.state.gasSync.lastUploadAt).toLocaleString('zh-TW', { hour12: false })}`
      : (store.state.gasSync?.lastCategorySyncAt
        ? `上次同步民國${store.state.gasSync.lastCategorySyncYear || rocYear}年分類：${new Date(store.state.gasSync.lastCategorySyncAt).toLocaleString('zh-TW', { hour12: false })}`
        : '離線時自動暫存於本機，連線後依每筆 YYYY-MM-DD 日期自動寫入對應年度與月份');

    container.innerHTML = `
      <!-- 1. 多帳本管理 -->
      <div class="comic-card">
        <div class="section-heading">
          <h2 class="section-heading__title">📚 多帳本切換與外幣設定</h2>
          <button type="button" class="comic-btn comic-btn--sm comic-btn--yellow" id="st-add-ledger-btn">＋ 旅遊外幣帳本</button>
        </div>
        <div class="ledger-list">
          ${store.state.ledgers.map((lg) => {
            const isActive = lg.id === activeId;
            const count = store.state.transactions.filter((t) => t.ledgerId === lg.id).length;
            const rateMeta = lg.currency === 'TWD'
              ? '新台幣基準帳本'
              : `1 ${lg.currency} ≈ ${lg.rateToTWD} TWD`;
            const budMeta = lg.budget > 0 ? `預算 ${formatMoney(lg.budget, lg.currency)}` : '無預算上限';
            return `
              <div class="ledger-card ${isActive ? 'is-active' : ''}">
                <div class="ledger-card__info" data-select-ledger="${lg.id}">
                  <div class="ledger-card__name">
                    <span>${lg.type === 'travel' ? '✈️' : '📒'} ${escapeHtml(lg.name)}</span>
                    <span class="ledger-pill-currency">${escapeHtml(lg.currency)}</span>
                    ${isActive ? '<span class="section-heading__badge" style="background:#20C997;">使用中</span>' : ''}
                  </div>
                  <div class="ledger-card__meta num-font">${rateMeta} · ${budMeta} · ${count} 筆</div>
                </div>
                <button type="button" class="comic-btn comic-btn--sm" data-edit-ledger="${lg.id}">設定</button>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <!-- 2. 跨年度 Google 試算表同步中心（免金鑰 GAS 版） -->
      <div class="comic-card">
        <div class="section-heading">
          <h2 class="section-heading__title">☁️ Google 試算表同步中心</h2>
          <span class="hp-status-tag ${queueCount > 0 ? 'hp-status-tag--danger' : 'hp-status-tag--safe'}" id="st-gas-queue-badge">
            ${queueCount > 0 ? `離線排隊 ${queueCount} 筆` : '已全部同步 ✓'}
          </span>
        </div>
        <div class="form-field" style="margin-bottom:10px;">
          <label class="form-label" for="st-gas-url-input">GAS 同步網址（免金鑰跨年度版）</label>
          <div style="display:flex; gap:8px;">
            <input
              type="url"
              id="st-gas-url-input"
              class="comic-input"
              placeholder="https://script.google.com/macros/s/.../exec"
              value="${escapeHtml(gasUrl)}"
            />
            <button type="button" class="comic-btn comic-btn--sm comic-btn--yellow" id="st-gas-save-btn" style="flex-shrink:0;">儲存網址</button>
          </div>
        </div>
        <div class="form-field" style="margin-bottom:10px;">
          <label class="form-label" for="st-gas-year-select">同步分類目標年度（自動連動日曆／報表年份）</label>
          <select id="st-gas-year-select" class="comic-select num-font">
            ${yearOptions.map((y) => `
              <option value="${y}" ${y === viewingYear ? 'selected' : ''}>${escapeHtml(formatYearROC(y))}（?year=${toROCYear(y)}）</option>
            `).join('')}
          </select>
          <div class="tx-row__note" style="margin-top:4px;">${escapeHtml(lastSyncText)}</div>
        </div>
        <div class="settings-stack">
          <button type="button" class="comic-btn comic-btn--yellow comic-btn--block" id="st-gas-sync-cats-btn">
            🏷️ 同步分類（民國${rocYear}年 · ?year=${rocYear}）
          </button>
          <button type="button" class="comic-btn comic-btn--mint comic-btn--block" id="st-gas-upload-btn">
            ☁️ 上傳待同步帳務${queueCount > 0 ? `（排隊 ${queueCount} 筆）` : '（目前 0 筆）'}
          </button>
          <button type="button" class="comic-btn comic-btn--block" id="st-reset-cats-btn">
            🍱 還原 16 種預設支出分類（不動記帳資料）
          </button>
        </div>
      </div>

      <!-- 3. 外觀主題 -->
      <div class="comic-card">
        <div class="section-heading">
          <h2 class="section-heading__title">🎨 漫畫主題外觀</h2>
          <span class="section-heading__badge">${isDark ? '夜間深色' : '日間美漫'}</span>
        </div>
        <div class="settings-btn-grid">
          <button type="button" class="comic-btn ${!isDark ? 'comic-btn--yellow' : ''}" id="st-theme-light">☀️ 日間美漫</button>
          <button type="button" class="comic-btn ${isDark ? 'comic-btn--yellow' : ''}" id="st-theme-dark">🌙 夜間深色</button>
        </div>
      </div>

      <!-- 4. 資料管理與測試資料 -->
      <div class="comic-card">
        <div class="section-heading">
          <h2 class="section-heading__title">💾 資料備份與還原</h2>
          <span class="hp-status-tag hp-status-tag--safe num-font" id="st-local-records-badge">本機已儲存 ${totalSavedRecords} 筆</span>
        </div>
        <p style="margin:0 0 10px; font-size:13px; font-weight:700; color:var(--ink-muted);">
          所有帳務皆獨立保存於本機固定鍵值 <code>smoney_records</code>，版本更新不會覆蓋既有紀錄。
        </p>
        <div class="settings-stack">
          <div class="settings-btn-grid">
            <button type="button" class="comic-btn comic-btn--mint" id="st-export-btn">📤 匯出 JSON 備份</button>
            <button type="button" class="comic-btn" id="st-import-btn">📥 匯入還原 JSON</button>
          </div>
          <input type="file" id="st-import-file" accept=".json,application/json" hidden />
          <button type="button" class="comic-btn comic-btn--yellow comic-btn--block" id="st-demo-btn">
            🧪 載入 15 筆測試假資料（含東京 JPY 旅遊帳本）
          </button>
        </div>
      </div>

      <!-- 5. PWA 安全更新按鈕 -->
      <div class="comic-card comic-card--alt">
        <div class="section-heading">
          <h2 class="section-heading__title">🛡️ PWA 離線安全更新</h2>
          <span class="section-heading__badge">v1.4.1</span>
        </div>
        <p style="margin:0 0 12px; font-size:14px; font-weight:700; color:var(--ink-muted);">
          本機目前安全保存 <strong class="num-font">${totalSavedRecords} 筆</strong> 帳務（<code>smoney_records</code>）。點擊下方按鈕僅清除 Cache Storage 與重新註冊 Service Worker，<strong>絕不清除 localStorage 資料</strong>。
        </p>
        <button type="button" class="comic-btn comic-btn--coral comic-btn--block" id="st-safe-update-btn">
          🔄 更新 App 介面（保留記帳資料）
        </button>
      </div>
    `;

    // 跨年度 Google 試算表同步中心事件
    const gasUrlInput = container.querySelector('#st-gas-url-input');
    const gasYearSelect = container.querySelector('#st-gas-year-select');
    const syncCatsBtn = container.querySelector('#st-gas-sync-cats-btn');

    container.querySelector('#st-reset-cats-btn').addEventListener('click', () => {
      const list = store.resetExpenseCategoriesToDefault();
      ctx.showToast(`🍱 已還原 ${list.length} 種真實支出分類（所有記帳資料完整保留）！`);
    });

    gasYearSelect.addEventListener('change', (e) => {
      const pickedAdYear = parseInt(e.target.value, 10);
      ctx.setViewingYear(pickedAdYear);
      const nextRoc = toROCYear(pickedAdYear);
      syncCatsBtn.textContent = `🏷️ 同步分類（民國${nextRoc}年 · ?year=${nextRoc}）`;
    });

    container.querySelector('#st-gas-save-btn').addEventListener('click', () => {
      const val = gasUrlInput.value.trim();
      store.setGasWebAppUrl(val);
      ctx.showToast(val ? '✅ 已儲存 GAS 同步網址！' : '已清除 GAS 同步網址');
    });

    syncCatsBtn.addEventListener('click', async () => {
      const val = gasUrlInput.value.trim();
      if (val !== store.state.gasSync?.webAppUrl) {
        store.setGasWebAppUrl(val);
      }
      const targetRoc = toROCYear(parseInt(gasYearSelect.value, 10));
      syncCatsBtn.disabled = true;
      syncCatsBtn.textContent = `⏳ 正在同步民國${targetRoc}年分類...`;
      try {
        const res = await syncCategoriesFromSheet(targetRoc);
        ctx.showToast(`🏷️ 已從民國${res.rocYear}年「摘要」同步 ${res.count} 個分類貼紙！`);
      } catch (err) {
        ctx.showToast(`同步失敗：${err.message}`);
      } finally {
        syncCatsBtn.disabled = false;
        syncCatsBtn.textContent = `🏷️ 同步分類（民國${targetRoc}年 · ?year=${targetRoc}）`;
      }
    });

    const uploadBtn = container.querySelector('#st-gas-upload-btn');
    uploadBtn.addEventListener('click', async () => {
      const val = gasUrlInput.value.trim();
      if (val !== store.state.gasSync?.webAppUrl) {
        store.setGasWebAppUrl(val);
      }
      if (store.getSyncQueue().length === 0) {
        ctx.showToast('目前沒有待同步的帳務資料 ✓');
        return;
      }
      uploadBtn.disabled = true;
      uploadBtn.textContent = '⏳ 上傳中...';
      try {
        const res = await uploadPendingTransactions();
        ctx.showToast(`☁️ 已成功上傳 ${res.uploaded} 筆帳務至對應月份工作表！`);
      } catch (err) {
        ctx.showToast(`上傳失敗：${err.message}`);
      } finally {
        uploadBtn.disabled = false;
      }
    });

    container.querySelector('#st-add-ledger-btn').addEventListener('click', openAddLedgerModal);

    container.querySelectorAll('[data-select-ledger]').forEach((el) => {
      el.addEventListener('click', () => {
        const id = el.dataset.selectLedger;
        if (id !== store.state.activeLedgerId) {
          store.setActiveLedger(id);
          const lg = store.getActiveLedger();
          ctx.showToast(`已切換帳本：${lg.name} (${lg.currency})`);
        }
      });
    });

    container.querySelectorAll('[data-edit-ledger]').forEach((btn) => {
      btn.addEventListener('click', () => openEditLedgerModal(btn.dataset.editLedger));
    });

    container.querySelector('#st-theme-light').addEventListener('click', () => store.setTheme('light'));
    container.querySelector('#st-theme-dark').addEventListener('click', () => store.setTheme('dark'));

    // 匯出 JSON
    container.querySelector('#st-export-btn').addEventListener('click', () => {
      const json = store.exportJSON();
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `simple-accounting-backup-${getTodayStr().replace(/-/g, '')}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      ctx.showToast('📤 已匯出 JSON 備份檔案！');
    });

    // 匯入 JSON
    const fileInput = container.querySelector('#st-import-file');
    container.querySelector('#st-import-btn').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          store.importJSON(String(reader.result));
          ctx.showToast('📥 已成功匯入還原 JSON 備份資料！');
        } catch (err) {
          ctx.showToast(`匯入失敗：${err.message}`);
        }
      };
      reader.readAsText(file);
      fileInput.value = '';
    });

    // 載入 15 筆測試假資料
    container.querySelector('#st-demo-btn').addEventListener('click', () => {
      const count = store.loadDemoData();
      ctx.showToast(`🧪 已載入 ${count} 筆測試假資料（含連勝紀錄與東京旅遊 JPY 帳本）！`);
    });

    // 安全更新按鈕
    container.querySelector('#st-safe-update-btn').addEventListener('click', handleSafeAppUpdate);
  }

  return { render };
}
