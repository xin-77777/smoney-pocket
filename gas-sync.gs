/**
 * ============================================================================
 * 簡單記帳 Pocket (SMoney Pocket) — 跨年度 Google 試算表雙向同步模組（免金鑰 GAS）
 * 檔案名稱：gas-sync.gs
 *
 * 【功能特色】
 * 1. GET (?year=民國年)：依據 App 傳來的民國年參數（如 ?year=115 或 ?year=116），
 *    自動開啟對應年度試算表的「摘要」工作表，抓回支出類別清單 JSON 更新 App 貼紙。
 * 2. POST：接收 App 批次上傳的記帳資料（每筆必帶完整 YYYY-MM-DD 日期），
 *    自動換算西元年/民國年與月份，寫入對應年度試算表的「一月～十二月」工作表。
 *
 * 【跨年度設定方式】
 * 若您有多個年度的試算表，只需在下方 YEAR_SPREADSHEET_MAP 填入各民國年的試算表 ID；
 * 若留空或未填寫該年度，則自動使用「目前這份試算表（getActiveSpreadsheet）」。
 * ============================================================================
 */

const CROSS_YEAR_CONFIG = {
  // 選填：跨年度試算表 ID 對照表（從試算表網址 /d/<這裡就是ID>/edit 複製）
  // 範例：'115': '1AbCdEfGhIjKlMnOpQrStUvWxYz...', '116': '1ZyXwVuTsRqPoNmLkJiHgFeDcBa...'
  YEAR_SPREADSHEET_MAP: {
    // '115': '',
    // '116': '',
    // '117': ''
  },
  SUMMARY_SHEET_NAME: '摘要',
  MONTH_SHEETS: [
    '一月', '二月', '三月', '四月', '五月', '六月',
    '七月', '八月', '九月', '十月', '十一月', '十二月'
  ],
  CATEGORY_HEADER_KEYWORDS: ['費用類別', '支出類別', '類別', '分類', '項目'],
  EXCLUDE_WORDS: ['範本提示', '範本', '使用說明', '注意事項', '提示', '總計', '合計', '小計', '總支出', '總收入', '預算', '結餘', '餘額', '本月', '年度', '備註', '日期', '金額']
};

function buildJsonOutput_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

/**
 * 依據民國年取得對應年度的試算表物件；若未設定對照表則回退至目前綁定的試算表
 */
function getSpreadsheetForRocYear_(rocYear) {
  const key = String(rocYear || '').trim();
  const mappedId = key && CROSS_YEAR_CONFIG.YEAR_SPREADSHEET_MAP[key]
    ? String(CROSS_YEAR_CONFIG.YEAR_SPREADSHEET_MAP[key]).trim()
    : '';
  if (mappedId) {
    return SpreadsheetApp.openById(mappedId);
  }
  return SpreadsheetApp.getActiveSpreadsheet();
}

/**
 * GET：支援 ?year=當前民國年（例如 ?year=115），讀取該年度試算表「摘要」工作表的分類清單
 */
function doGet(e) {
  try {
    const paramYear = e && e.parameter && e.parameter.year
      ? parseInt(e.parameter.year, 10)
      : (new Date().getFullYear() - 1911);
    const rocYear = isNaN(paramYear) ? (new Date().getFullYear() - 1911) : paramYear;

    const ss = getSpreadsheetForRocYear_(rocYear);
    const summarySheet = ss.getSheetByName(CROSS_YEAR_CONFIG.SUMMARY_SHEET_NAME);

    if (!summarySheet) {
      return buildJsonOutput_({
        ok: false,
        year: rocYear,
        error: '在試算表「' + ss.getName() + '」中找不到「' + CROSS_YEAR_CONFIG.SUMMARY_SHEET_NAME + '」工作表。'
      });
    }

    const categories = readSummaryCategories_(summarySheet);

    return buildJsonOutput_({
      ok: true,
      year: rocYear,
      spreadsheetName: ss.getName(),
      sheetName: CROSS_YEAR_CONFIG.SUMMARY_SHEET_NAME,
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
 * POST：依每筆交易的完整 YYYY-MM-DD 日期自動判斷年度（民國年）與月份（一月～十二月）並寫入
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
      return buildJsonOutput_({ ok: true, syncedIds: [], count: 0, message: '沒有需要寫入的記帳資料' });
    }

    const syncedIds = [];
    const errors = [];

    items.forEach(function (tx) {
      try {
        writeCrossYearTransaction_(tx);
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
    try { lock.releaseLock(); } catch (_) {}
  }
}

function readSummaryCategories_(sheet) {
  const lastRow = sheet.getLastRow();
  const lastCol = Math.min(sheet.getLastColumn(), 20);
  if (lastRow < 2 || lastCol < 1) return [];

  const values = sheet.getRange(1, 1, lastRow, lastCol).getDisplayValues();
  const isJunk = function (val) {
    if (!val || /^[\d,.$¥₩%+-]+$/.test(val)) return true;
    return CROSS_YEAR_CONFIG.EXCLUDE_WORDS.some(function (w) {
      return val === w || val.indexOf(w) === 0;
    });
  };

  // 輔助：從指定 (startRow, col) 往下收集連續有效類別，遇到總計列或連續兩列空白即停止
  const collectDown = function (startRow, col) {
    const seen = {};
    const list = [];
    let emptyStreak = 0;
    for (let r = startRow; r < values.length; r++) {
      const val = String(values[r][col] || '').trim();
      if (!val) {
        emptyStreak++;
        if (emptyStreak >= 2 && list.length > 0) break;
        continue;
      }
      emptyStreak = 0;
      if (/^(總計|合計|小計|總支出|總收入)/.test(val)) {
        if (list.length > 0) break;
        continue;
      }
      if (isJunk(val)) continue;
      if (!seen[val]) {
        seen[val] = true;
        list.push(val);
      }
    }
    return list;
  };

  // 策略 1：掃描整個工作表所有符合標題關鍵字的儲存格，挑選下方有效類別數量最多的那一欄
  let bestList = [];
  for (let r = 0; r < values.length; r++) {
    for (let c = 0; c < values[r].length; c++) {
      const text = String(values[r][c] || '').trim();
      if (!text || text.length > 12) continue;
      const isHeader = CROSS_YEAR_CONFIG.CATEGORY_HEADER_KEYWORDS.some(function (kw) {
        return text === kw || text.indexOf(kw) !== -1;
      });
      if (isHeader) {
        const candidate = collectDown(r + 1, c);
        if (candidate.length > bestList.length) {
          bestList = candidate;
        }
      }
    }
  }

  // 策略 2（備援）：若標題名稱不同，直接尋找包含「餐飲 / 保險 / 稅金 / 家用」等常見類別的欄位
  if (bestList.length < 3) {
    const anchors = ['餐飲', '保險', '稅金', '家用', '醫療保健', '3C產品'];
    for (let r = 0; r < values.length; r++) {
      for (let c = 0; c < values[r].length; c++) {
        const text = String(values[r][c] || '').trim();
        if (anchors.indexOf(text) !== -1) {
          // 往上找該區塊起始列
          let topRow = r;
          while (topRow > 0 && String(values[topRow - 1][c] || '').trim() !== '' && !isJunk(String(values[topRow - 1][c] || '').trim())) {
            topRow--;
          }
          const candidate = collectDown(topRow, c);
          if (candidate.length > bestList.length) {
            bestList = candidate;
          }
        }
      }
    }
  }

  return bestList;
}

function writeCrossYearTransaction_(tx) {
  const dateStr = String(tx.date || '').trim();
  const match = dateStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  const now = new Date();
  const adYear = match ? parseInt(match[1], 10) : now.getFullYear();
  const monthIdx = match ? Math.max(0, Math.min(11, parseInt(match[2], 10) - 1)) : now.getMonth();
  const dayNum = match ? parseInt(match[3], 10) : now.getDate();
  const rocYear = adYear - 1911;

  const ss = getSpreadsheetForRocYear_(rocYear);
  const monthSheetName = CROSS_YEAR_CONFIG.MONTH_SHEETS[monthIdx];

  let sheet = ss.getSheetByName(monthSheetName);
  if (!sheet) {
    const alt1 = (monthIdx + 1) + '月';
    const alt2 = ('0' + (monthIdx + 1)).slice(-2) + '月';
    sheet = ss.getSheetByName(alt1) || ss.getSheetByName(alt2);
  }
  if (!sheet) {
    sheet = ss.insertSheet(monthSheetName);
    sheet.appendRow(['日期', '項目', '金額', '類別']);
  }

  const cols = detectMonthColumns_(sheet);
  const catName = String(tx.category || tx.categoryName || '其他').trim();
  const noteText = formatRecordNote_(tx) || catName;

  const record = {
    // 使用 YYYY/M/D 寫入，由試算表依本地時區原生解析為日期，徹底避免 GAS 與試算表時區差導致日期少一天
    dateVal: adYear + '/' + (monthIdx + 1) + '/' + dayNum,
    categoryName: catName,
    amount: Number(tx.amountTWD || tx.amount) || 0,
    note: noteText,
    txId: String(tx.id || '').trim()
  };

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

/**
 * 精準對應「一月～十二月」表頭：
 * A 欄＝日期、B 欄＝項目（備註）、C 欄＝金額、D 欄＝類別
 */
function detectMonthColumns_(sheet) {
  const scanRows = Math.min(5, Math.max(1, sheet.getLastRow()));
  const scanCols = Math.min(12, Math.max(5, sheet.getLastColumn()));
  const values = sheet.getRange(1, 1, scanRows, scanCols).getDisplayValues();
  const cols = { headerRow: 2, dateCol: 1, noteCol: 2, amountCol: 3, catCol: 4, idCol: 0 };

  for (let r = 0; r < values.length; r++) {
    let hits = 0;
    const found = { dateCol: 0, noteCol: 0, amountCol: 0, catCol: 0, idCol: 0 };
    for (let c = 0; c < values[r].length; c++) {
      const h = String(values[r][c] || '').trim();
      if (!h) continue;
      if (!found.dateCol && (h.indexOf('日期') !== -1 || h.indexOf('時間') !== -1)) { found.dateCol = c + 1; hits++; }
      else if (!found.catCol && (h.indexOf('類別') !== -1 || h.indexOf('分類') !== -1)) { found.catCol = c + 1; hits++; }
      else if (!found.amountCol && (h.indexOf('金額') !== -1 || h.indexOf('支出') !== -1 || h.indexOf('費用') !== -1 || h.indexOf('花費') !== -1)) { found.amountCol = c + 1; hits++; }
      else if (!found.noteCol && (h.indexOf('項目') !== -1 || h.indexOf('備註') !== -1 || h.indexOf('說明') !== -1 || h.indexOf('內容') !== -1)) { found.noteCol = c + 1; hits++; }
      else if (!found.idCol && (h.indexOf('同步ID') !== -1 || h.toUpperCase() === 'ID')) { found.idCol = c + 1; }
    }
    if (hits >= 3) {
      cols.headerRow = r + 1;
      cols.dateCol = found.dateCol || 1;
      cols.noteCol = found.noteCol || 2;
      cols.amountCol = found.amountCol || 3;
      cols.catCol = found.catCol || 4;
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
  const dateVals = sheet.getRange(cols.headerRow + 1, cols.dateCol, numRows, 1).getDisplayValues();
  const amtVals = sheet.getRange(cols.headerRow + 1, cols.amountCol, numRows, 1).getDisplayValues();
  const catVals = sheet.getRange(cols.headerRow + 1, cols.catCol, numRows, 1).getDisplayValues();
  for (let i = numRows - 1; i >= 0; i--) {
    if (
      String(dateVals[i][0]).trim() !== '' ||
      String(amtVals[i][0]).trim() !== '' ||
      String(catVals[i][0]).trim() !== ''
    ) {
      return cols.headerRow + 1 + i + 1;
    }
  }
  return cols.headerRow + 1;
}

function writeRecordToRow_(sheet, row, cols, record) {
  if (cols.dateCol > 0) sheet.getRange(row, cols.dateCol).setValue(record.dateVal);
  if (cols.noteCol > 0) sheet.getRange(row, cols.noteCol).setValue(record.note);
  if (cols.amountCol > 0) sheet.getRange(row, cols.amountCol).setValue(record.amount);
  if (cols.catCol > 0) sheet.getRange(row, cols.catCol).setValue(record.categoryName);
  if (cols.idCol > 0) sheet.getRange(row, cols.idCol).setValue(record.txId);
}

function formatRecordNote_(tx) {
  const parts = [];
  if (tx.note) parts.push(String(tx.note).trim());
  if (tx.currency && tx.currency !== 'TWD') parts.push('[' + tx.currency + ' ' + tx.amount + ']');
  if (tx.type === 'income') parts.push('[收入]');
  return parts.join(' ');
}
