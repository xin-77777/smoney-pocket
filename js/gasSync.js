import { store } from './store.js';
import { toTWD, toROCYear, normalizeDateStr, parseDateStr } from './utils.js';

/**
 * Google 試算表跨年度雙向同步客戶端（免金鑰 GAS Web App 版）
 * - GET：自動帶入 ?year=當前民國年，讀取對應年度試算表「摘要」工作表中的支出類別並更新貼紙按鈕
 * - POST：每筆帳務必帶完整 YYYY-MM-DD 日期（並附帶 rocYear / month），讓後端 GAS 自動路由至對應年度試算表與月份工作表
 */

export async function syncCategoriesFromSheet(rocYear) {
  const url = (store.state.gasSync?.webAppUrl || '').trim();
  if (!url) {
    throw new Error('請先貼上並儲存 GAS 同步網址');
  }
  if (!navigator.onLine) {
    throw new Error('目前處於離線狀態，請連線後再同步分類');
  }

  const targetRocYear = Number(rocYear) > 0 ? Number(rocYear) : toROCYear(new Date().getFullYear());
  const sep = url.includes('?') ? '&' : '?';
  const fetchUrl = `${url}${sep}year=${encodeURIComponent(targetRocYear)}&action=categories&_t=${Date.now()}`;

  const res = await fetch(fetchUrl, {
    method: 'GET',
    redirect: 'follow'
  });

  if (!res.ok) {
    throw new Error(`試算表回應錯誤（HTTP ${res.status}）`);
  }

  const data = await res.json();

  // 相容直接回傳陣列 ["餐飲", "交通"] 或物件 { ok: true, categories: [...] }
  let names = [];
  if (Array.isArray(data)) {
    names = data;
  } else if (data && data.ok === false) {
    throw new Error(data.error || `無法讀取民國 ${targetRocYear} 年試算表分類`);
  } else if (Array.isArray(data?.categories)) {
    names = data.categories;
  }

  names = names.map((s) => String(s || '').trim()).filter(Boolean);
  if (names.length === 0) {
    throw new Error(`民國 ${targetRocYear} 年「摘要」工作表中未偵測到支出類別`);
  }

  const updated = store.syncExpenseCategoriesFromSheet(names);
  store.updateGasSyncMeta({
    lastCategorySyncAt: new Date().toISOString(),
    lastCategorySyncYear: targetRocYear
  });
  return { count: updated.length, names, rocYear: targetRocYear };
}

export async function uploadPendingTransactions() {
  const url = (store.state.gasSync?.webAppUrl || '').trim();
  if (!url) {
    throw new Error('請先貼上並儲存 GAS 同步網址');
  }

  const queue = store.getSyncQueue();
  if (queue.length === 0) {
    return { uploaded: 0, remaining: 0 };
  }

  if (!navigator.onLine) {
    throw new Error(`目前離線中，${queue.length} 筆待同步帳務已安全暫存於本機`);
  }

  const payloadItems = [];
  const staleIds = [];

  for (const item of queue) {
    const tx = store.state.transactions.find((t) => t.id === item.txId);
    if (!tx) {
      staleIds.push(item.txId);
      continue;
    }
    const ledger = store.state.ledgers.find((l) => l.id === tx.ledgerId) || store.getActiveLedger();
    const cat = store.getCategory(tx.type, tx.categoryId);
    const fullDate = normalizeDateStr(tx.date);
    const parsedDate = parseDateStr(fullDate);
    const adYear = parsedDate.getFullYear();
    const sheetCategory = cat.sheetName || tx.category || cat.label || cat.name;

    payloadItems.push({
      id: tx.id,
      date: fullDate, // 必帶完整 YYYY-MM-DD 日期，供後端自動判斷年度試算表與月份工作表
      adYear,
      rocYear: toROCYear(adYear),
      month: parsedDate.getMonth() + 1,
      type: tx.type,
      category: sheetCategory,
      categoryName: sheetCategory,
      amount: tx.amount,
      amountTWD: ledger.currency === 'TWD' ? tx.amount : toTWD(tx.amount, ledger),
      currency: ledger.currency,
      ledgerName: ledger.name,
      note: tx.note || ''
    });
  }

  if (staleIds.length > 0) {
    store.removeFromSyncQueue(staleIds);
  }

  if (payloadItems.length === 0) {
    return { uploaded: 0, remaining: 0 };
  }

  // 使用 text/plain;charset=utf-8 送出 JSON 字串，避開跨網域 CORS OPTIONS Preflight
  const res = await fetch(url, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8'
    },
    body: JSON.stringify({
      action: 'sync_transactions',
      transactions: payloadItems
    })
  });

  if (!res.ok) {
    throw new Error(`上傳失敗（HTTP ${res.status}），資料仍安全保留於排隊佇列`);
  }

  const data = await res.json();
  if (!data || data.ok === false) {
    if (Array.isArray(data?.syncedIds) && data.syncedIds.length > 0) {
      store.removeFromSyncQueue(data.syncedIds);
    }
    throw new Error(data?.error || '試算表寫入發生錯誤，未同步資料已保留');
  }

  const syncedIds = Array.isArray(data.syncedIds)
    ? data.syncedIds
    : payloadItems.map((p) => p.id);

  store.removeFromSyncQueue(syncedIds);
  store.updateGasSyncMeta({ lastUploadAt: new Date().toISOString() });

  return {
    uploaded: syncedIds.length,
    remaining: store.getSyncQueue().length
  };
}
