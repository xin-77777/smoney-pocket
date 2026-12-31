import { STICKER_COLORS, CURRENCY_PRESETS, getTodayStr, addDays, normalizeDateStr, genId } from './utils.js';

// 固定單一 Key 儲存所有記帳資料（嚴禁清快取時清空或覆寫）
export const RECORDS_STORAGE_KEY = 'smoney_records';
// 設定、帳本、分類與同步佇列儲存 Key
export const SETTINGS_STORAGE_KEY = 'smoney_settings';
// 舊版資料 Key（僅用於無痛遷移至 smoney_records）
const LEGACY_STORAGE_KEY = 'simple_accounting_data_v1';

// 16 種真實支出分類（雙名稱結構：label 供手機貼紙顯示、sheetName 供試算表精準同步）
export const REAL_EXPENSE_CATEGORIES = [
  { id: 'exp_food', label: '餐飲', name: '餐飲', sheetName: '餐飲', icon: '🍱', color: '#FFD43B', isCustom: false },
  { id: 'exp_3c', label: '3C產品', name: '3C產品', sheetName: '3C產品', icon: '📱', color: '#74C0FC', isCustom: false },
  { id: 'exp_travel', label: '旅遊', name: '旅遊', sheetName: '旅遊', icon: '✈️', color: '#63E6BE', isCustom: false },
  { id: 'exp_ipass', label: '一卡通', name: '一卡通', sheetName: '一卡通儲值/交通', icon: '🚇', color: '#B197FC', isCustom: false },
  { id: 'exp_medical', label: '醫療保健', name: '醫療保健', sheetName: '醫療保健', icon: '💊', color: '#FFA8A8', isCustom: false },
  { id: 'exp_scooter', label: '機車交通', name: '機車交通', sheetName: '交通/機車(含加油，停車，修理費用)', icon: '🛵', color: '#FFC078', isCustom: false },
  { id: 'exp_other', label: '其他', name: '其他', sheetName: '其他', icon: '📦', color: '#CED4DA', isCustom: false },
  { id: 'exp_ent', label: '鞋衣娛樂', name: '鞋衣娛樂', sheetName: '鞋/衣/娛樂', icon: '🛍️', color: '#FAA2C1', isCustom: false },
  { id: 'exp_beauty', label: '保養美妝', name: '保養美妝', sheetName: '保養/化妝品', icon: '🧴', color: '#F3D9FA', isCustom: false },
  { id: 'exp_parents', label: '孝敬父母', name: '孝敬父母', sheetName: '孝敬父母', icon: '❤️', color: '#FF8787', isCustom: false },
  { id: 'exp_insurance', label: '保險', name: '保險', sheetName: '保險', icon: '🛡️', color: '#A5D8FF', isCustom: false },
  { id: 'exp_phone', label: '電話費', name: '電話費', sheetName: '電話費', icon: '📞', color: '#96F2D7', isCustom: false },
  { id: 'exp_tax', label: '稅金', name: '稅金', sheetName: '稅金', icon: '🧾', color: '#FFE066', isCustom: false },
  { id: 'exp_home', label: '家用', name: '家用', sheetName: '家用', icon: '🏠', color: '#8CE99A', isCustom: false },
  { id: 'exp_credit', label: '信用卡', name: '信用卡', sheetName: '信用卡帳單', icon: '💳', color: '#D0BFFF', isCustom: false },
  { id: 'exp_donate', label: '捐錢交際', name: '捐錢交際', sheetName: '捐錢/香油錢/交際費', icon: '🙏', color: '#FFD8A8', isCustom: false }
];

// 舊版分類 ID 對應至新版 16 分類 ID，確保舊紀錄不失真
const LEGACY_CATEGORY_ID_MAP = {
  exp_transport: 'exp_ipass',
  exp_shopping: 'exp_ent',
  exp_fun: 'exp_ent',
  exp_invest: 'exp_other'
};

function createDefaultCategories() {
  const incomeRaw = [
    { id: 'inc_salary', label: '薪資', name: '薪資', sheetName: '薪資', icon: '💼', color: '#63E6BE', isCustom: false },
    { id: 'inc_bonus', label: '獎金', name: '獎金', sheetName: '獎金', icon: '🎁', color: '#FFD43B', isCustom: false },
    { id: 'inc_dividend', label: '股息', name: '股息', sheetName: '股息', icon: '💰', color: '#74C0FC', isCustom: false },
    { id: 'inc_other', label: '其他', name: '其他', sheetName: '其他', icon: '✨', color: '#B197FC', isCustom: false }
  ];

  return {
    expense: REAL_EXPENSE_CATEGORIES.map((c) => ({ ...c })),
    income: incomeRaw.map((c) => ({ ...c }))
  };
}

function createDefaultSettings() {
  return {
    version: 2,
    categoriesSchemaVersion: 2,
    theme: 'light',
    activeLedgerId: 'ledger_daily_twd',
    ledgers: [
      {
        id: 'ledger_daily_twd',
        name: '日常台幣帳本',
        type: 'daily',
        currency: 'TWD',
        rateToTWD: 1,
        budget: 20000
      }
    ],
    categories: createDefaultCategories(),
    templates: [
      {
        id: 'tpl_breakfast',
        name: '早餐',
        type: 'expense',
        categoryId: 'exp_food',
        amount: 65,
        icon: '🍱'
      },
      {
        id: 'tpl_coffee',
        name: '超商咖啡',
        type: 'expense',
        categoryId: 'exp_food',
        amount: 55,
        icon: '☕'
      },
      {
        id: 'tpl_ipass',
        name: '一卡通通勤',
        type: 'expense',
        categoryId: 'exp_ipass',
        amount: 30,
        icon: '🚇'
      }
    ],
    gasSync: {
      webAppUrl: '',
      lastCategorySyncAt: null,
      lastCategorySyncYear: null,
      lastUploadAt: null
    },
    syncQueue: []
  };
}

function normalizeCategoryObj(c, idx) {
  const label = String(c?.label || c?.name || '其他').trim();
  const sheetName = String(c?.sheetName || c?.name || label).trim();
  return {
    id: c?.id || genId('cat'),
    label,
    name: label,
    sheetName,
    icon: c?.icon || '📦',
    color: c?.color || STICKER_COLORS[idx % STICKER_COLORS.length],
    isCustom: Boolean(c?.isCustom),
    fromSheet: Boolean(c?.fromSheet)
  };
}

class Store {
  constructor() {
    this.recordsCorrupted = false;
    this.state = this.load();
    this.listeners = new Set();
  }

  /**
   * 安全讀取 smoney_records：
   * 僅在 localStorage 中完全不存在 smoney_records（回傳 null）時才初始化為 [] 或遷移舊版紀錄；
   * 絕不在版本更新時覆蓋或清空既有資料。
   */
  loadRecordsSafe(legacyTransactions = null) {
    try {
      const raw = localStorage.getItem(RECORDS_STORAGE_KEY);
      if (raw === null) {
        const initial = Array.isArray(legacyTransactions) ? legacyTransactions : [];
        localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(initial));
        return initial;
      }
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
      console.error('smoney_records 格式異常，保留原始資料不覆寫');
      this.recordsCorrupted = true;
      return [];
    } catch (err) {
      console.error('解析 smoney_records 失敗，保留原始資料不覆寫：', err);
      this.recordsCorrupted = true;
      return [];
    }
  }

  load() {
    let legacyData = null;
    try {
      const rawLegacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (rawLegacy) legacyData = JSON.parse(rawLegacy);
    } catch (_) {}

    let settingsData = null;
    try {
      const rawSettings = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (rawSettings) settingsData = JSON.parse(rawSettings);
    } catch (_) {}

    const baseSettings = settingsData || legacyData || null;
    const records = this.loadRecordsSafe(legacyData?.transactions);

    return this.normalize(baseSettings, records);
  }

  normalize(data, records) {
    const def = createDefaultSettings();
    const rawLedgers = Array.isArray(data?.ledgers) && data.ledgers.length > 0 ? data.ledgers : def.ledgers;
    const ledgers = rawLedgers.map((lg) => (
      lg.id === 'ledger_daily_twd' && lg.name === '116 日常帳本'
        ? { ...lg, name: '日常台幣帳本' }
        : lg
    ));

    // 自動修復：若版本低於 v3、分類少於 3 項、或誤同步到「範本提示」，立即還原 16 種真實支出分類（保留自訂分類）
    let expenseCats;
    const rawExpense = Array.isArray(data?.categories?.expense) ? data.categories.expense : [];
    const looksPolluted = rawExpense.length < 3 || rawExpense.some((c) => /範本提示|使用說明/.test(String(c?.label || c?.name || '')));
    const hasSchemaV3 = Number(data?.categoriesSchemaVersion) >= 3 && rawExpense.length >= 3 && !looksPolluted;
    if (hasSchemaV3) {
      expenseCats = rawExpense.map(normalizeCategoryObj);
    } else {
      const customExpense = rawExpense
        .filter((c) => c && c.isCustom)
        .map(normalizeCategoryObj);
      expenseCats = [...def.categories.expense, ...customExpense];
    }

    const rawIncome = Array.isArray(data?.categories?.income) && data.categories.income.length > 0
      ? data.categories.income
      : def.categories.income;
    const incomeCats = rawIncome.map(normalizeCategoryObj);

    const normalizedTemplates = (Array.isArray(data?.templates) ? data.templates : def.templates).map((tpl) => ({
      ...tpl,
      categoryId: LEGACY_CATEGORY_ID_MAP[tpl.categoryId] || tpl.categoryId
    }));

    const normalizedRecords = (Array.isArray(records) ? records : []).map((tx) => {
      const mappedCatId = LEGACY_CATEGORY_ID_MAP[tx.categoryId] || tx.categoryId;
      return {
        ...tx,
        categoryId: mappedCatId
      };
    });

    const state = {
      version: 2,
      categoriesSchemaVersion: 3,
      theme: data?.theme === 'dark' ? 'dark' : 'light',
      activeLedgerId: data?.activeLedgerId || def.activeLedgerId,
      ledgers,
      categories: {
        expense: expenseCats,
        income: incomeCats
      },
      templates: normalizedTemplates,
      transactions: normalizedRecords,
      gasSync: {
        webAppUrl: typeof data?.gasSync?.webAppUrl === 'string' ? data.gasSync.webAppUrl : '',
        lastCategorySyncAt: data?.gasSync?.lastCategorySyncAt || null,
        lastCategorySyncYear: data?.gasSync?.lastCategorySyncYear || null,
        lastUploadAt: data?.gasSync?.lastUploadAt || null
      },
      syncQueue: Array.isArray(data?.syncQueue) ? data.syncQueue : []
    };

    if (!state.ledgers.some((l) => l.id === state.activeLedgerId)) {
      state.activeLedgerId = state.ledgers[0].id;
    }

    // 確保設定已寫入 smoney_settings（不觸碰 smoney_records 除非尚未建立）
    try {
      const { transactions: _t, ...settingsOnly } = state;
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settingsOnly));
    } catch (_) {}

    return state;
  }

  save({ saveRecords = true } = {}) {
    try {
      const { transactions, ...settingsOnly } = this.state;
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settingsOnly));
      if (saveRecords && !this.recordsCorrupted) {
        localStorage.setItem(RECORDS_STORAGE_KEY, JSON.stringify(transactions));
      }
    } catch (err) {
      console.error('儲存 localStorage 失敗：', err);
    }
    this.notify();
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  getActiveLedger() {
    return this.state.ledgers.find((l) => l.id === this.state.activeLedgerId) || this.state.ledgers[0];
  }

  setActiveLedger(ledgerId) {
    if (this.state.ledgers.some((l) => l.id === ledgerId)) {
      this.state.activeLedgerId = ledgerId;
      this.save({ saveRecords: false });
    }
  }

  setTheme(theme) {
    this.state.theme = theme === 'dark' ? 'dark' : 'light';
    this.save({ saveRecords: false });
  }

  toggleTheme() {
    this.setTheme(this.state.theme === 'dark' ? 'light' : 'dark');
  }

  getCategory(type, categoryId) {
    const list = this.state.categories[type] || [];
    const mappedId = LEGACY_CATEGORY_ID_MAP[categoryId] || categoryId;
    return list.find((c) => c.id === mappedId) || list[0] || {
      id: 'exp_other',
      label: '其他',
      name: '其他',
      sheetName: '其他',
      icon: '📦',
      color: '#CED4DA'
    };
  }

  addCategory(type, { name, sheetName, icon, color }) {
    const list = this.state.categories[type];
    if (!list) return null;
    const cleanLabel = String(name || '').trim();
    const cleanSheetName = String(sheetName || cleanLabel).trim();
    const cat = {
      id: genId(type === 'income' ? 'inc' : 'exp'),
      label: cleanLabel,
      name: cleanLabel,
      sheetName: cleanSheetName,
      icon: icon || '⭐',
      color: color || STICKER_COLORS[list.length % STICKER_COLORS.length],
      isCustom: true
    };
    list.push(cat);
    this.save({ saveRecords: false });
    return cat;
  }

  addTransaction({ ledgerId, type, amount, categoryId, date, note }) {
    const txType = type === 'income' ? 'income' : 'expense';
    const cat = this.getCategory(txType, categoryId);
    const tx = {
      id: genId('tx'),
      ledgerId: ledgerId || this.state.activeLedgerId,
      type: txType,
      amount: Math.max(0, Number(amount) || 0),
      categoryId: cat.id,
      // 儲存該分類的完整精準 sheetName 作為 category 欄位，確保與試算表「摘要」100% 吻合
      category: cat.sheetName || cat.label || cat.name,
      date: normalizeDateStr(date || getTodayStr()),
      note: (note || '').trim(),
      createdAt: Date.now()
    };
    this.state.transactions.unshift(tx);
    this._enqueueTxId(tx.id);
    this.save({ saveRecords: true });
    return tx;
  }

  updateTransaction(id, patch) {
    const idx = this.state.transactions.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    const prev = this.state.transactions[idx];
    const nextType = patch.type || prev.type;
    const nextCatId = patch.categoryId || prev.categoryId;
    const cat = this.getCategory(nextType, nextCatId);

    this.state.transactions[idx] = {
      ...prev,
      ...patch,
      type: nextType,
      categoryId: cat.id,
      category: cat.sheetName || cat.label || cat.name,
      date: patch.date ? normalizeDateStr(patch.date) : prev.date,
      amount: patch.amount !== undefined ? Math.max(0, Number(patch.amount) || 0) : prev.amount
    };
    this._enqueueTxId(id);
    this.save({ saveRecords: true });
    return this.state.transactions[idx];
  }

  deleteTransaction(id) {
    const idx = this.state.transactions.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    const [removed] = this.state.transactions.splice(idx, 1);
    this.state.syncQueue = this.state.syncQueue.filter((q) => q.txId !== id);
    this.save({ saveRecords: true });
    return removed;
  }

  restoreTransaction(tx) {
    if (!tx) return;
    if (!this.state.transactions.some((t) => t.id === tx.id)) {
      this.state.transactions.unshift(tx);
      this._enqueueTxId(tx.id);
      this.save({ saveRecords: true });
    }
  }

  _enqueueTxId(txId) {
    if (!txId) return;
    const existing = this.state.syncQueue.find((q) => q.txId === txId);
    if (existing) {
      existing.updatedAt = Date.now();
    } else {
      this.state.syncQueue.push({ txId, updatedAt: Date.now() });
    }
  }

  getSyncQueue() {
    return this.state.syncQueue || [];
  }

  removeFromSyncQueue(txIds) {
    const idSet = new Set(txIds || []);
    this.state.syncQueue = this.state.syncQueue.filter((q) => !idSet.has(q.txId));
    this.save({ saveRecords: false });
  }

  setGasWebAppUrl(url) {
    this.state.gasSync.webAppUrl = String(url || '').trim();
    this.save({ saveRecords: false });
  }

  updateGasSyncMeta(patch) {
    this.state.gasSync = {
      ...this.state.gasSync,
      ...patch
    };
    this.save({ saveRecords: false });
  }

  resetExpenseCategoriesToDefault() {
    const customExpense = (this.state.categories.expense || []).filter((c) => c && c.isCustom);
    this.state.categories.expense = [
      ...REAL_EXPENSE_CATEGORIES.map((c) => ({ ...c })),
      ...customExpense
    ];
    this.save({ saveRecords: false });
    return this.state.categories.expense;
  }

  /**
   * 依試算表「摘要」讀取到的支出類別名稱清單，自動更新 App 支出分類貼紙按鈕
   * 防呆保護：過濾「範本提示」等無效字詞，若有效分類少於 3 項則拒絕覆蓋，保護現有 16 種分類
   */
  syncExpenseCategoriesFromSheet(names) {
    const junkPattern = /^(範本提示|範本|使用說明|注意事項|提示|總計|合計|小計|預算|結餘)$/;
    const cleanedNames = (Array.isArray(names) ? names : [])
      .map((n) => String(n || '').trim())
      .filter((n) => n && !junkPattern.test(n) && n.indexOf('範本提示') === -1);

    if (cleanedNames.length < 3) {
      throw new Error(`試算表「摘要」僅偵測到 ${cleanedNames.length} 個有效類別，已自動保留原本的 16 種分類不被覆蓋`);
    }

    const existing = this.state.categories.expense || [];
    const presetPool = [...existing, ...REAL_EXPENSE_CATEGORIES];
    const findMatch = (rawName) => presetPool.find(
      (c) => c.sheetName === rawName || c.label === rawName || c.name === rawName
    );
    const fallbackEmojis = ['🏷️', '📌', '🧾', '⭐', '🎯', '🧩', '🔔', '🗂️'];

    const guessEmoji = (name, idx) => {
      if (/餐|食|吃|飯|飲|咖啡|茶|早餐|午餐|晚餐/.test(name)) return '🍱';
      if (/3C|電腦|相機|耳機/.test(name)) return '📱';
      if (/旅遊|旅行|機票/.test(name)) return '✈️';
      if (/一卡通|悠遊卡|捷運|高鐵/.test(name)) return '🚇';
      if (/機車|加油|停車|修理|交通/.test(name)) return '🛵';
      if (/醫|藥|健|診|牙|保健/.test(name)) return '💊';
      if (/鞋|衣|娛|玩|電影|購物/.test(name)) return '🛍️';
      if (/保養|化妝|美妝/.test(name)) return '🧴';
      if (/父母|孝敬|長輩/.test(name)) return '❤️';
      if (/保|險/.test(name)) return '🛡️';
      if (/電話|電信|網路/.test(name)) return '📞';
      if (/稅/.test(name)) return '🧾';
      if (/家用|住|房|水電/.test(name)) return '🏠';
      if (/信用卡|卡費/.test(name)) return '💳';
      if (/捐|香油|交際|紅包/.test(name)) return '🙏';
      if (/其他|雜/.test(name)) return '📦';
      return fallbackEmojis[idx % fallbackEmojis.length];
    };

    const nextList = cleanedNames.map((rawName, idx) => {
      const sheetName = String(rawName).trim();
      const matched = findMatch(sheetName);
      if (matched) {
        return {
          ...matched,
          sheetName,
          fromSheet: true
        };
      }
      const shortLabel = sheetName.length > 5 ? sheetName.slice(0, 4) : sheetName;
      return {
        id: genId('exp_gas'),
        label: shortLabel,
        name: shortLabel,
        sheetName,
        icon: guessEmoji(sheetName, idx),
        color: STICKER_COLORS[idx % STICKER_COLORS.length],
        isCustom: false,
        fromSheet: true
      };
    });

    this.state.categories.expense = nextList;
    this.save({ saveRecords: false });
    return nextList;
  }

  addTemplate({ name, type, categoryId, amount, icon }) {
    const tpl = {
      id: genId('tpl'),
      name: name.trim(),
      type: type === 'income' ? 'income' : 'expense',
      categoryId,
      amount: Math.max(0, Number(amount) || 0),
      icon: icon || '⚡'
    };
    this.state.templates.push(tpl);
    this.save({ saveRecords: false });
    return tpl;
  }

  deleteTemplate(id) {
    this.state.templates = this.state.templates.filter((t) => t.id !== id);
    this.save({ saveRecords: false });
  }

  addLedger({ name, type, currency, rateToTWD, budget }) {
    const preset = CURRENCY_PRESETS[currency] || CURRENCY_PRESETS.TWD;
    const ledger = {
      id: genId('ledger'),
      name: name.trim(),
      type: type || (currency === 'TWD' ? 'daily' : 'travel'),
      currency: preset.code,
      rateToTWD: Number(rateToTWD) > 0 ? Number(rateToTWD) : preset.defaultRate,
      budget: Math.max(0, Number(budget) || 0)
    };
    this.state.ledgers.push(ledger);
    this.state.activeLedgerId = ledger.id;
    this.save({ saveRecords: false });
    return ledger;
  }

  updateLedger(id, patch) {
    const idx = this.state.ledgers.findIndex((l) => l.id === id);
    if (idx === -1) return null;
    this.state.ledgers[idx] = {
      ...this.state.ledgers[idx],
      ...patch
    };
    this.save({ saveRecords: false });
    return this.state.ledgers[idx];
  }

  deleteLedger(id) {
    if (id === 'ledger_daily_twd' || this.state.ledgers.length <= 1) return false;
    this.state.ledgers = this.state.ledgers.filter((l) => l.id !== id);
    this.state.transactions = this.state.transactions.filter((t) => t.ledgerId !== id);
    if (this.state.activeLedgerId === id) {
      this.state.activeLedgerId = this.state.ledgers[0].id;
    }
    this.save({ saveRecords: true });
    return true;
  }

  exportJSON() {
    return JSON.stringify(this.state, null, 2);
  }

  importJSON(rawText) {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.transactions) || !Array.isArray(parsed.ledgers)) {
      throw new Error('JSON 檔案格式不正確，缺少必要帳本或交易資料');
    }
    this.recordsCorrupted = false;
    this.state = this.normalize(parsed, parsed.transactions);
    this.save({ saveRecords: true });
  }

  /**
   * 載入 15 筆測試假資料（使用 16 種真實支出分類，涵蓋連續 6 天連勝紀錄與東京旅遊 JPY 帳本）
   */
  loadDemoData() {
    const today = getTodayStr();
    const dailyId = 'ledger_daily_twd';
    const travelId = 'ledger_travel_jpy_demo';

    if (!this.state.ledgers.some((l) => l.id === travelId)) {
      this.state.ledgers.push({
        id: travelId,
        name: '東京自由行',
        type: 'travel',
        currency: 'JPY',
        rateToTWD: 0.215,
        budget: 120000
      });
    }

    const demoTxs = [
      // 日常台幣帳本（11 筆）
      { ledgerId: dailyId, type: 'income', amount: 52000, categoryId: 'inc_salary', date: addDays(today, -5), note: '本月薪資入帳' },
      { ledgerId: dailyId, type: 'expense', amount: 145, categoryId: 'exp_food', date: addDays(today, -5), note: '招牌牛肉麵' },
      { ledgerId: dailyId, type: 'expense', amount: 500, categoryId: 'exp_ipass', date: addDays(today, -4), note: '一卡通自動加值' },
      { ledgerId: dailyId, type: 'expense', amount: 890, categoryId: 'exp_ent', date: addDays(today, -3), note: '休閒球鞋與電影票' },
      { ledgerId: dailyId, type: 'expense', amount: 180, categoryId: 'exp_scooter', date: addDays(today, -3), note: '機車加滿油與停車費' },
      { ledgerId: dailyId, type: 'expense', amount: 1680, categoryId: 'exp_home', date: addDays(today, -2), note: '電費與日用品補貨' },
      { ledgerId: dailyId, type: 'expense', amount: 200, categoryId: 'exp_medical', date: addDays(today, -2), note: '牙科定期洗牙掛號' },
      { ledgerId: dailyId, type: 'income', amount: 2800, categoryId: 'inc_dividend', date: addDays(today, -1), note: 'ETF 季度配息' },
      { ledgerId: dailyId, type: 'expense', amount: 699, categoryId: 'exp_phone', date: addDays(today, -1), note: '手機月租費扣款' },
      { ledgerId: dailyId, type: 'expense', amount: 125, categoryId: 'exp_food', date: today, note: '雞腿便當＋無糖綠' },
      { ledgerId: dailyId, type: 'expense', amount: 85, categoryId: 'exp_beauty', date: today, note: '開架保濕護唇膏' },

      // 東京自由行外幣帳本（4 筆 JPY，共 15 筆）
      { ledgerId: travelId, type: 'expense', amount: 1450, categoryId: 'exp_food', date: addDays(today, -2), note: '一蘭拉麵＋替玉' },
      { ledgerId: travelId, type: 'expense', amount: 3200, categoryId: 'exp_travel', date: addDays(today, -2), note: 'Skyliner 機場快線' },
      { ledgerId: travelId, type: 'expense', amount: 12800, categoryId: 'exp_ent', date: addDays(today, -1), note: '澀谷藥妝與伴手禮' },
      { ledgerId: travelId, type: 'expense', amount: 6500, categoryId: 'exp_travel', date: today, note: '晴空塔觀景台門票' }
    ];

    const now = Date.now();
    const created = demoTxs.map((tx, idx) => {
      const cat = this.getCategory(tx.type, tx.categoryId);
      return {
        ...tx,
        id: genId(`demo${idx}`),
        category: cat.sheetName || cat.label || cat.name,
        createdAt: now - (15 - idx) * 60000
      };
    });

    this.state.transactions = [...created.reverse(), ...this.state.transactions];
    this.save({ saveRecords: true });
    return created.length;
  }
}

export const store = new Store();
