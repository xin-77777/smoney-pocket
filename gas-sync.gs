/**
 * ============================================================================
 * 簡單記帳 Pocket (SMoney Pocket) — 116支出趨勢預算（2027 年度）雙向同步模組
 * 檔案名稱：gas-sync.gs（免金鑰 Google Apps Script 版）
 *
 * 【使用步驟】
 * 1. 開啟您的 Google 試算表「116支出趨勢預算」。
 * 2. 點擊上方選單「擴充功能」→「Apps Script」。
 * 3. 清空編輯器預設內容，將本檔案程式碼完整貼上並儲存（Ctrl+S）。
 * 4. 點擊右上角「部署」→「新增部署作業」→ 類型選擇「網頁應用程式」：
 *    - 說明：116支出趨勢預算同步
 *    - 執行身分：「我」
 *    - 誰可以存取：「所有人」
 * 5. 點擊「部署」並完成授權，複製產生的 Web App 網址（.../exec）。
 * 6. 貼入 App「帳本與設定 → 116 試算表同步中心」並按「儲存網址」即可開始使用！
 * ============================================================================
 */

const SHEET_116_CONFIG = {
  YEAR_LABEL: '116支出趨勢預算 (2027)',
  SUMMARY_SHEET_NAME: '摘要',
  MONTH_SHEETS: [
    '一月', '二月', '三月', '四月', '五月', '六月',
    '七月', '八月', '九月', '十月', '十一月', '十二月'
  ],
  // 摘要工作表中用來偵測「支出類別」欄位的標題關鍵字
  CATEGORY_HEADER_KEYWORDS: ['費用類別', '支出類別', '類別', '分類', '項目'],
  // 排除彙總或非類別文字
  EXCLUDE_WORDS: ['總計', '合計', '小計', '總支出', '總收入', '預算', '結餘', '餘額', '本月', '年度', '備註', '日期', '金額']
};

/**
 * 統一回傳 JSON 格式（搭配前端簡單 GET 與 text/plain POST 可完美相容 CORS）
 */
function buildJsonOutput_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * GET：讀取「摘要」工作表中的自訂支出類別清單，回傳 JSON 陣列給 App 更新分類貼紙
 */
function doGet(e) {
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const summarySheet = ss.getSheetByName(SHEET_116_CONFIG.SUMMARY_SHEET_NAME);

    if (!summarySheet) {
      return buildJsonOutput_({
        ok: false,
        error: '找不到「' + SHEET_116_CONFIG.SUMMARY_SHEET_NAME + '」工作表，請確認試算表分頁名稱。'
      });
    }

    const categories = readSummaryCategories_(summarySheet);

    return buildJsonOutput_({
      ok: true,
      spreadsheet: SHEET_116_CONFIG.YEAR_LABEL,
      sheetName: SHEET_116_CONFIG.SUMMARY_SHEET_NAME,
      categories: categories,
      count: categories.length,
      syncedAt: new Date().toISOString()
    });
  } catch (err) {
    return buildJsonOutput_({
      ok: false,
      error: String(err && err.message ? err.message : err)
    });
  }
}

/**
 * POST：接收 App 批次上傳的記帳資料，依日期判斷月份並追加寫入「一月～十二月」對應工作表
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);

    const raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    const body = JSON.parse(raw);
    const items = Array.isArray(body.transactions)
      ? body.transactions
      : (body.transaction ? [body.transaction] : []);

    if (items.length === 0) {
      return buildJsonOutput_({
        ok: true,
        syncedIds: [],
        count: 0,
        message: '目前沒有需要寫入的記帳資料'
      });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const syncedIds = [];
    const errors = [];

    items.forEach(function (tx) {
      try {
        appendOrUpdateMonthRecord_(ss, tx);
        if (tx.id) syncedIds.push(tx.id);
      } catch (itemErr) {
        errors.push({
          id: tx.id || '',
          error: String(itemErr && itemErr.message ? itemErr.message : itemErr)
        });
      }
    });

    return buildJsonOutput_({
      ok: errors.length === 0,
      spreadsheet: SHEET_116_CONFIG.YEAR_LABEL,
      syncedIds: syncedIds,
      count: syncedIds.length,
      errors: errors,
      syncedAt: new Date().toISOString()
    });
  } catch (err) {
    return buildJsonOutput_({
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
 * 從「摘要」工作表自動偵測類別欄位並擷取不重複清單
 */
function readSummaryCategories_(sheet) {
  const lastRow = sheet.getLastRow();
  const lastCol = Math.min(sheet.getLastColumn(), 15);
  if (lastRow < 2 || lastCol < 1) return [];

  const values = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  let headerRowIdx = -1;
  let catColIdx = -1;

  const scanLimit = Math.min(10, values.length);
  for (let r = 0; r < scanLimit; r++) {
    for (let c = 0; c < values[r].length; c++) {
      const text = String(values[r][c] || '').trim();
      if (!text) continue;
      const isHeader = SHEET_116_CONFIG.CATEGORY_HEADER_KEYWORDS.some(function (kw) {
        return text === kw || text.indexOf(kw) !== -1;
      });
      if (isHeader) {
        headerRowIdx = r;
        catColIdx = c;
        break;
      }
    }
    if (catColIdx !== -1) break;
  }

  if (catColIdx === -1) {
    headerRowIdx = 0;
    catColIdx = 0;
  }

  const seen = {};
  const categories = [];
  for (let r = headerRowIdx + 1; r < values.length; r++) {
    const val = String(values[r][catColIdx] || '').trim();
    if (!val || /^[\d,.$¥₩+-]+$/.test(val)) continue;
    const excluded = SHEET_116_CONFIG.EXCLUDE_WORDS.some(function (w) {
      return val === w || val.indexOf(w) === 0;
    });
    if (excluded) continue;
    if (!seen[val]) {
      seen[val] = true;
      categories.push(val);
    }
  }

  return categories;
}

/**
 * 依據日期（YYYY-MM-DD）判斷月份，寫入對應的「一月～十二月」工作表
 */
function appendOrUpdateMonthRecord_(ss, tx) {
  const dateStr = String(tx.date || '2027-01-01').trim();
  const match = dateStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const monthIdx = match
    ? Math.max(0, Math.min(11, parseInt(match[2], 10) - 1))
    : 0;
  const monthSheetName = SHEET_116_CONFIG.MONTH_SHEETS[monthIdx];

  let sheet = ss.getSheetByName(monthSheetName);
  if (!sheet) {
    sheet = ss.insertSheet(monthSheetName);
    sheet.appendRow(['日期', '類別', '金額', '備註', '同步ID']);
  }

  const cols = detectMonthColumns_(sheet);
  const record = {
    dateStr: dateStr,
    categoryName: String(tx.categoryName || '其他').trim(),
    amount: Number(tx.amountTWD || tx.amount) || 0,
    note: formatRecordNote_(tx),
    txId: String(tx.id || '').trim()
  };

  // 若工作表具備「同步ID」欄且已存在該筆 ID，則原地更新（對應 App 編輯）
  if (record.txId && cols.idCol > 0 && sheet.getLastRow() > cols.headerRow) {
    const idVals = sheet
      .getRange(cols.headerRow + 1, cols.idCol, sheet.getLastRow() - cols.headerRow, 1)
      .getDisplayValues();
    for (let i = 0; i < idVals.length; i++) {
      if (String(idVals[i][0]).trim() === record.txId) {
        writeRecordToRow_(sheet, cols.headerRow + 1 + i, cols, record);
        return;
      }
    }
  }

  const targetRow = findNextWritableRow_(sheet, cols);
  writeRecordToRow_(sheet, targetRow, cols, record);
}

function detectMonthColumns_(sheet) {
  const scanRows = Math.min(5, Math.max(1, sheet.getLastRow()));
  const scanCols = Math.min(12, Math.max(5, sheet.getLastColumn()));
  const values = sheet.getRange(1, 1, scanRows, scanCols).getDisplayValues();

  const cols = { headerRow: 1, dateCol: 1, catCol: 2, amountCol: 3, noteCol: 4, idCol: 0 };

  for (let r = 0; r < values.length; r++) {
    let hits = 0;
    const found = { dateCol: 0, catCol: 0, amountCol: 0, noteCol: 0, idCol: 0 };
    for (let c = 0; c < values[r].length; c++) {
      const h = String(values[r][c] || '').trim();
      if (!h) continue;
      if (!found.dateCol && (h.indexOf('日期') !== -1 || h.indexOf('時間') !== -1)) { found.dateCol = c + 1; hits++; }
      else if (!found.catCol && (h.indexOf('類別') !== -1 || h.indexOf('分類') !== -1 || h.indexOf('項目') !== -1)) { found.catCol = c + 1; hits++; }
      else if (!found.amountCol && (h.indexOf('金額') !== -1 || h.indexOf('支出') !== -1 || h.indexOf('費用') !== -1 || h.indexOf('花費') !== -1)) { found.amountCol = c + 1; hits++; }
      else if (!found.noteCol && (h.indexOf('備註') !== -1 || h.indexOf('說明') !== -1 || h.indexOf('內容') !== -1)) { found.noteCol = c + 1; hits++; }
      else if (!found.idCol && (h.indexOf('同步ID') !== -1 || h.toUpperCase() === 'ID')) { found.idCol = c + 1; }
    }
    if (hits >= 2) {
      cols.headerRow = r + 1;
      cols.dateCol = found.dateCol || 1;
      cols.catCol = found.catCol || 2;
      cols.amountCol = found.amountCol || 3;
      cols.noteCol = found.noteCol || 4;
      cols.idCol = found.idCol;
      break;
    }
  }

  return cols;
}

function findNextWritableRow_(sheet, cols) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= cols.headerRow) return cols.headerRow + 1;

  const numRows = lastRow - cols.headerRow;
  const catVals = sheet.getRange(cols.headerRow + 1, cols.catCol, numRows, 1).getDisplayValues();
  const amtVals = sheet.getRange(cols.headerRow + 1, cols.amountCol, numRows, 1).getDisplayValues();

  for (let i = numRows - 1; i >= 0; i--) {
    if (String(catVals[i][0]).trim() !== '' || String(amtVals[i][0]).trim() !== '') {
      return cols.headerRow + 1 + i + 1;
    }
  }
  return cols.headerRow + 1;
}

function writeRecordToRow_(sheet, row, cols, record) {
  if (cols.dateCol > 0) sheet.getRange(row, cols.dateCol).setValue(record.dateStr);
  if (cols.catCol > 0) sheet.getRange(row, cols.catCol).setValue(record.categoryName);
  if (cols.amountCol > 0) sheet.getRange(row, cols.amountCol).setValue(record.amount);
  if (cols.noteCol > 0) sheet.getRange(row, cols.noteCol).setValue(record.note);
  if (cols.idCol > 0) sheet.getRange(row, cols.idCol).setValue(record.txId);
}

function formatRecordNote_(tx) {
  const parts = [];
  if (tx.note) parts.push(String(tx.note).trim());
  if (tx.currency && tx.currency !== 'TWD') {
    parts.push('[' + tx.currency + ' ' + tx.amount + ']');
  }
  if (tx.type === 'income') {
    parts.push('[收入]');
  }
  return parts.join(' ');
}
