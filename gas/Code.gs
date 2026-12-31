/**
 * ============================================================================
 * 簡單記帳 Pocket (SMoney Pocket) — Google 試算表雙向同步 Apps Script (免金鑰版)
 * 對應試算表：「115支出趨勢預算」
 *
 * 【部署步驟】
 * 1. 開啟您的「115支出趨勢預算」Google 試算表。
 * 2. 點擊上方選單「擴充功能」→「Apps Script」。
 * 3. 將本檔案完整程式碼貼入 Code.gs 並按 Ctrl+S 儲存。
 * 4. 點擊右上角「部署」→「新增部署作業」→ 類型選「網頁應用程式」。
 *    - 執行身分：「我」
 *    - 誰可以存取：「所有人」
 * 5. 點擊「部署」，授權後複製產生的「網頁應用程式網址（.../exec）」。
 * 6. 貼入「簡單記帳」App 的「帳本與設定 → Google 試算表同步」即可使用！
 * ============================================================================
 */

const CONFIG = {
  SUMMARY_SHEET_NAME: '摘要',
  MONTH_SHEETS: [
    '一月', '二月', '三月', '四月', '五月', '六月',
    '七月', '八月', '九月', '十月', '十一月', '十二月'
  ],
  // 摘要工作表中用來自動辨識「費用類別」欄位的標題關鍵字
  CATEGORY_HEADER_KEYWORDS: ['費用類別', '支出類別', '類別', '項目', '分類'],
  // 讀取類別時自動排除的彙總或非類別列
  EXCLUDE_CATEGORY_WORDS: ['總計', '合計', '小計', '總支出', '總收入', '預算', '結餘', '餘額', '本月', '年度', '備註', '日期', '金額']
};

/**
 * 統一回傳 JSON（Google Apps Script Web App 會自動為簡單 GET / text/plain POST 加上 CORS 標頭）
 */
function createJsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * GET：從「摘要」工作表讀取支出類別清單，回傳 JSON 給 App 同步為分類貼紙按鈕
 */
function doGet(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(CONFIG.SUMMARY_SHEET_NAME);

    if (!sheet) {
      return createJsonResponse({
        ok: false,
        error: '找不到名為「' + CONFIG.SUMMARY_SHEET_NAME + '」的工作表，請確認工作表名稱。'
      });
    }

    const categories = extractCategoriesFromSummary_(sheet);

    return createJsonResponse({
      ok: true,
      sheetName: CONFIG.SUMMARY_SHEET_NAME,
      categories: categories,
      count: categories.length,
      syncedAt: new Date().toISOString()
    });
  } catch (err) {
    return createJsonResponse({
      ok: false,
      error: String(err && err.message ? err.message : err)
    });
  }
}

/**
 * POST：接收 App 上傳的單筆或批次記帳資料，依日期判斷月份寫入對應月份工作表
 * 注意：前端以 Content-Type: text/plain;charset=utf-8 送出 JSON 字串，避開瀏覽器 CORS Preflight
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);

    const rawBody = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const data = JSON.parse(rawBody);
    const items = Array.isArray(data.transactions)
      ? data.transactions
      : (data.transaction ? [data.transaction] : []);

    if (items.length === 0) {
      return createJsonResponse({
        ok: true,
        syncedIds: [],
        count: 0,
        message: '沒有需要寫入的記帳資料'
      });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const syncedIds = [];
    const errors = [];

    items.forEach(function (tx) {
      try {
        writeTransactionToMonthSheet_(ss, tx);
        if (tx.id) syncedIds.push(tx.id);
      } catch (itemErr) {
        errors.push({
          id: tx.id || '',
          error: String(itemErr && itemErr.message ? itemErr.message : itemErr)
        });
      }
    });

    return createJsonResponse({
      ok: errors.length === 0,
      syncedIds: syncedIds,
      count: syncedIds.length,
      errors: errors,
      syncedAt: new Date().toISOString()
    });
  } catch (err) {
    return createJsonResponse({
      ok: false,
      error: String(err && err.message ? err.message : err)
    });
  } finally {
    try {
      lock.releaseLock();
    } catch (_) {}
  }
}

/**
 * 從「摘要」工作表智慧偵測並提取費用類別清單
 */
function extractCategoriesFromSummary_(sheet) {
  const lastRow = sheet.getLastRow();
  const lastCol = Math.min(sheet.getLastColumn(), 15);
  if (lastRow < 2 || lastCol < 1) return [];

  const values = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  let headerRowIdx = -1;
  let catColIdx = -1;

  // 在前 10 列中尋找「費用類別 / 類別 / 項目」標題欄
  const scanRows = Math.min(10, values.length);
  for (let r = 0; r < scanRows; r++) {
    for (let c = 0; c < values[r].length; c++) {
      const cell = String(values[r][c] || '').trim();
      if (!cell) continue;
      const matched = CONFIG.CATEGORY_HEADER_KEYWORDS.some(function (kw) {
        return cell === kw || cell.indexOf(kw) !== -1;
      });
      if (matched) {
        headerRowIdx = r;
        catColIdx = c;
        break;
      }
    }
    if (catColIdx !== -1) break;
  }

  // 若未偵測到標題列，預設從第 1 欄第 2 列開始讀取
  if (catColIdx === -1) {
    headerRowIdx = 0;
    catColIdx = 0;
  }

  const seen = {};
  const result = [];
  for (let r = headerRowIdx + 1; r < values.length; r++) {
    const raw = String(values[r][catColIdx] || '').trim();
    if (!raw) continue;
    // 排除純數字、金額或彙總關鍵字
    if (/^[\d,.$¥₩+-]+$/.test(raw)) continue;
    const isExcluded = CONFIG.EXCLUDE_CATEGORY_WORDS.some(function (w) {
      return raw === w || raw.indexOf(w) === 0;
    });
    if (isExcluded) continue;
    if (!seen[raw]) {
      seen[raw] = true;
      result.push(raw);
    }
  }

  return result;
}

/**
 * 依據交易日期寫入對應月份工作表（如：一月～十二月）
 * 若工作表已有相同「同步ID」，則原地更新（支援 App 編輯同步）；否則追加新列
 */
function writeTransactionToMonthSheet_(ss, tx) {
  const dateStr = String(tx.date || '').trim();
  const match = dateStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const monthNum = match ? parseInt(match[2], 10) : (new Date().getMonth() + 1);
  const sheetName = CONFIG.MONTH_SHEETS[Math.max(0, Math.min(11, monthNum - 1))];

  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet.appendRow(['日期', '類別', '金額', '備註', '幣別', '帳本', '同步ID']);
  }

  const colMap = detectMonthSheetColumns_(sheet);
  const noteWithMeta = formatNote_(tx);
  const amountVal = Number(tx.amountTWD || tx.amount) || 0;
  const catName = String(tx.categoryName || '其他').trim();
  const txId = String(tx.id || '').trim();

  // 若有「同步ID」欄位，先檢查是否已存在該筆紀錄（編輯更新）
  if (txId && colMap.idCol > 0 && sheet.getLastRow() > colMap.headerRow) {
    const idRange = sheet.getRange(colMap.headerRow + 1, colMap.idCol, sheet.getLastRow() - colMap.headerRow, 1);
    const idVals = idRange.getDisplayValues();
    for (let i = 0; i < idVals.length; i++) {
      if (String(idVals[i][0]).trim() === txId) {
        const targetRow = colMap.headerRow + 1 + i;
        writeRowCells_(sheet, targetRow, colMap, {
          dateStr: dateStr,
          catName: catName,
          amountVal: amountVal,
          note: noteWithMeta,
          currency: tx.currency || 'TWD',
          ledgerName: tx.ledgerName || '日常台幣帳本',
          txId: txId
        });
        return;
      }
    }
  }

  // 尋找下一個可寫入的空白列（以類別欄與金額欄為主，避免被右側統計公式干擾）
  const nextRow = findNextEmptyRow_(sheet, colMap);
  writeRowCells_(sheet, nextRow, colMap, {
    dateStr: dateStr,
    catName: catName,
    amountVal: amountVal,
    note: noteWithMeta,
    currency: tx.currency || 'TWD',
    ledgerName: tx.ledgerName || '日常台幣帳本',
    txId: txId
  });
}

function detectMonthSheetColumns_(sheet) {
  const maxScanRows = Math.min(5, Math.max(1, sheet.getLastRow()));
  const maxScanCols = Math.min(12, Math.max(7, sheet.getLastColumn()));
  const values = sheet.getRange(1, 1, maxScanRows, maxScanCols).getDisplayValues();

  const map = {
    headerRow: 1,
    dateCol: 1,
    catCol: 2,
    amountCol: 3,
    noteCol: 4,
    currencyCol: 0,
    ledgerCol: 0,
    idCol: 0
  };

  for (let r = 0; r < values.length; r++) {
    let hits = 0;
    const temp = { dateCol: 0, catCol: 0, amountCol: 0, noteCol: 0, currencyCol: 0, ledgerCol: 0, idCol: 0 };
    for (let c = 0; c < values[r].length; c++) {
      const h = String(values[r][c] || '').trim();
      if (!h) continue;
      if (!temp.dateCol && (h.indexOf('日期') !== -1 || h.indexOf('時間') !== -1)) { temp.dateCol = c + 1; hits++; }
      else if (!temp.catCol && (h.indexOf('類別') !== -1 || h.indexOf('分類') !== -1 || h.indexOf('項目') !== -1)) { temp.catCol = c + 1; hits++; }
      else if (!temp.amountCol && (h.indexOf('金額') !== -1 || h.indexOf('支出') !== -1 || h.indexOf('花費') !== -1 || h.indexOf('費用') !== -1)) { temp.amountCol = c + 1; hits++; }
      else if (!temp.noteCol && (h.indexOf('備註') !== -1 || h.indexOf('說明') !== -1 || h.indexOf('內容') !== -1 || h.indexOf('筆記') !== -1)) { temp.noteCol = c + 1; hits++; }
      else if (!temp.currencyCol && h.indexOf('幣別') !== -1) { temp.currencyCol = c + 1; }
      else if (!temp.ledgerCol && h.indexOf('帳本') !== -1) { temp.ledgerCol = c + 1; }
      else if (!temp.idCol && (h.indexOf('同步ID') !== -1 || h.toUpperCase() === 'ID')) { temp.idCol = c + 1; }
    }
    if (hits >= 2) {
      map.headerRow = r + 1;
      map.dateCol = temp.dateCol || 1;
      map.catCol = temp.catCol || 2;
      map.amountCol = temp.amountCol || 3;
      map.noteCol = temp.noteCol || 4;
      map.currencyCol = temp.currencyCol;
      map.ledgerCol = temp.ledgerCol;
      map.idCol = temp.idCol;
      break;
    }
  }

  return map;
}

function findNextEmptyRow_(sheet, colMap) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= colMap.headerRow) return colMap.headerRow + 1;

  const checkCol = colMap.catCol || 2;
  const amtCol = colMap.amountCol || 3;
  const numRows = lastRow - colMap.headerRow;
  const catVals = sheet.getRange(colMap.headerRow + 1, checkCol, numRows, 1).getDisplayValues();
  const amtVals = sheet.getRange(colMap.headerRow + 1, amtCol, numRows, 1).getDisplayValues();

  // 從底部往上找最後一筆有填類別或金額的列，再 +1
  for (let i = numRows - 1; i >= 0; i--) {
    if (String(catVals[i][0]).trim() !== '' || String(amtVals[i][0]).trim() !== '') {
      return colMap.headerRow + 1 + i + 1;
    }
  }
  return colMap.headerRow + 1;
}

function writeRowCells_(sheet, row, colMap, payload) {
  if (colMap.dateCol > 0) sheet.getRange(row, colMap.dateCol).setValue(payload.dateStr);
  if (colMap.catCol > 0) sheet.getRange(row, colMap.catCol).setValue(payload.catName);
  if (colMap.amountCol > 0) sheet.getRange(row, colMap.amountCol).setValue(payload.amountVal);
  if (colMap.noteCol > 0) sheet.getRange(row, colMap.noteCol).setValue(payload.note);
  if (colMap.currencyCol > 0) sheet.getRange(row, colMap.currencyCol).setValue(payload.currency);
  if (colMap.ledgerCol > 0) sheet.getRange(row, colMap.ledgerCol).setValue(payload.ledgerName);
  if (colMap.idCol > 0) sheet.getRange(row, colMap.idCol).setValue(payload.txId);
}

function formatNote_(tx) {
  const base = String(tx.note || '').trim();
  const parts = [];
  if (base) parts.push(base);
  if (tx.currency && tx.currency !== 'TWD') {
    parts.push('[' + tx.currency + ' ' + tx.amount + ']');
  }
  if (tx.type === 'income') {
    parts.push('[收入]');
  }
  return parts.join(' ');
}
