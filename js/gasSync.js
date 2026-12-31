import { store } from './store.js';
import { toTWD } from './utils.js';

/**
 * Google 試算表雙向同步客戶端（免金鑰 GAS Web App 版）
 * - GET：讀取「摘要」工作表中的支出類別清單並更新為漫畫貼紙分類按鈕
 * - POST：使用 text/plain;charset=utf-8 避開 CORS Preflight，批次上傳待同步帳務
 */

export async function syncCategoriesFromSheet() {
  const url = (store.state.gasSync?.webAppUrl || '').trim();
  if (!url) {
    throw new Error('請先貼上並儲存 Apps Script Web App 網址');
  }
  if (!navigator.onLine) {
    throw new Error('目前處於離線狀態，請連線後再同步類別');
  }

  const sep = url.includes('?') ? '&' : '?';
  const fetchUrl = `${url}${sep}action=categories&_t=${Date.now()}`;

  const res = await fetch(fetchUrl, {
    method: 'GET',
    redirect: 'follow'
  });

  if (!res.ok) {
    throw new Error(`試算表回應錯誤（HTTP ${res.status}）`);
  }

  const data = await res.json();
  if (!data || data.ok === false) {
    throw new Error(data?.error || '無法讀取試算表類別清單');
  }

  const names = Array.isArray(data.categories) ? data.categories : [];
  if (names.length === 0) {
    throw new Error('「摘要」工作表中未偵測到支出類別，請檢查標題欄位');
  }

  const updated = store.syncExpenseCategoriesFromSheet(names);
  store.updateGasSyncMeta({ lastCategorySyncAt: new Date().toISOString() });
  return { count: updated.length, names };
}

export async function uploadPendingTransactions() {
  const url = (store.state.gasSync?.webAppUrl || '').trim();
  if (!url) {
    throw new Error('請先貼上並儲存 Apps Script Web App 網址');
  }

  const queue = store.getSyncQueue();
  if (queue.length === 0) {
    return { uploaded: 0, remaining: 0 };
  }

  if (!navigator.onLine) {
    throw new Error(`目前離線中，${queue.length} 筆待同步帳務已安全暫存於本機`);
  }

  // 組裝完整交易欄位（附帶類別名稱、帳本名稱與折合台幣金額）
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
    payloadItems.push({
      id: tx.id,
      date: tx.date,
      type: tx.type,
      categoryName: cat.name,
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

  // 使用 text/plain;charset=utf-8 送出 JSON 字串，確保跨網域無需 OPTIONS Preflight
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
    // 若部分成功，仍清除已成功寫入的筆數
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
