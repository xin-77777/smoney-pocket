import { STICKER_COLORS, CURRENCY_PRESETS, getTodayStr, addDays, genId } from './utils.js';

export const STORAGE_KEY = 'simple_accounting_data_v1';

function createDefaultCategories() {
  const expenseRaw = [
    { id: 'exp_food', name: '餐飲', icon: '🍜' },
    { id: 'exp_transport', name: '交通', icon: '🚇' },
    { id: 'exp_shopping', name: '購物', icon: '🛍️' },
    { id: 'exp_fun', name: '娛樂', icon: '🎮' },
    { id: 'exp_home', name: '居家', icon: '🏠' },
    { id: 'exp_medical', name: '醫療', icon: '💊' },
    { id: 'exp_invest', name: '投資', icon: '📈' },
    { id: 'exp_other', name: '其他', icon: '📦' }
  ];

  const incomeRaw = [
    { id: 'inc_salary', name: '薪資', icon: '💼' },
    { id: 'inc_bonus', name: '獎金', icon: '🎁' },
    { id: 'inc_dividend', name: '股息', icon: '💰' },
    { id: 'inc_other', name: '其他', icon: '✨' }
  ];

  return {
    expense: expenseRaw.map((c, i) => ({
      ...c,
      color: STICKER_COLORS[i % STICKER_COLORS.length],
      isCustom: false
    })),
    income: incomeRaw.map((c, i) => ({
      ...c,
      color: STICKER_COLORS[(i + 4) % STICKER_COLORS.length],
      isCustom: false
    }))
  };
}

function createDefaultState() {
  return {
    version: 1,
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
        icon: '🥪'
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
        id: 'tpl_mrt',
        name: '捷運通勤',
        type: 'expense',
        categoryId: 'exp_transport',
        amount: 30,
        icon: '🚇'
      }
    ],
    transactions: [],
    gasSync: {
      webAppUrl: '',
      lastCategorySyncAt: null,
      lastCategorySyncYear: null,
      lastUploadAt: null
    },
    syncQueue: []
  };
}

class Store {
  constructor() {
    this.state = this.load();
    this.listeners = new Set();
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      return this.normalize(parsed);
    } catch (err) {
      console.warn('讀取 localStorage 失敗，使用預設資料：', err);
      return createDefaultState();
    }
  }

  normalize(data) {
    const def = createDefaultState();
    const rawLedgers = Array.isArray(data?.ledgers) && data.ledgers.length > 0 ? data.ledgers : def.ledgers;
    const ledgers = rawLedgers.map((lg) => (
      lg.id === 'ledger_daily_twd' && lg.name === '116 日常帳本'
        ? { ...lg, name: '日常台幣帳本' }
        : lg
    ));

    const state = {
      version: 1,
      theme: data?.theme === 'dark' ? 'dark' : 'light',
      activeLedgerId: data?.activeLedgerId || def.activeLedgerId,
      ledgers,
      categories: {
        expense: Array.isArray(data?.categories?.expense) && data.categories.expense.length > 0
          ? data.categories.expense
          : def.categories.expense,
        income: Array.isArray(data?.categories?.income) && data.categories.income.length > 0
          ? data.categories.income
          : def.categories.income
      },
      templates: Array.isArray(data?.templates) ? data.templates : def.templates,
      transactions: Array.isArray(data?.transactions) ? data.transactions : [],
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
    return state;
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state));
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
      this.save();
    }
  }

  setTheme(theme) {
    this.state.theme = theme === 'dark' ? 'dark' : 'light';
    this.save();
  }

  toggleTheme() {
    this.setTheme(this.state.theme === 'dark' ? 'light' : 'dark');
  }

  getCategory(type, categoryId) {
    const list = this.state.categories[type] || [];
    return list.find((c) => c.id === categoryId) || list[0] || {
      id: 'unknown',
      name: '其他',
      icon: '📦',
      color: STICKER_COLORS[0]
    };
  }

  addCategory(type, { name, icon, color }) {
    const list = this.state.categories[type];
    if (!list) return null;
    const cat = {
      id: genId(type === 'income' ? 'inc' : 'exp'),
      name: name.trim(),
      icon: icon || '⭐',
      color: color || STICKER_COLORS[list.length % STICKER_COLORS.length],
      isCustom: true
    };
    list.push(cat);
    this.save();
    return cat;
  }

  addTransaction({ ledgerId, type, amount, categoryId, date, note }) {
    const tx = {
      id: genId('tx'),
      ledgerId: ledgerId || this.state.activeLedgerId,
      type: type === 'income' ? 'income' : 'expense',
      amount: Math.max(0, Number(amount) || 0),
      categoryId,
      date: date || getTodayStr(),
      note: (note || '').trim(),
      createdAt: Date.now()
    };
    this.state.transactions.unshift(tx);
    this._enqueueTxId(tx.id);
    this.save();
    return tx;
  }

  updateTransaction(id, patch) {
    const idx = this.state.transactions.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    this.state.transactions[idx] = {
      ...this.state.transactions[idx],
      ...patch,
      amount: patch.amount !== undefined ? Math.max(0, Number(patch.amount) || 0) : this.state.transactions[idx].amount
    };
    this._enqueueTxId(id);
    this.save();
    return this.state.transactions[idx];
  }

  deleteTransaction(id) {
    const idx = this.state.transactions.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    const [removed] = this.state.transactions.splice(idx, 1);
    this.state.syncQueue = this.state.syncQueue.filter((q) => q.txId !== id);
    this.save();
    return removed;
  }

  restoreTransaction(tx) {
    if (!tx) return;
    if (!this.state.transactions.some((t) => t.id === tx.id)) {
      this.state.transactions.unshift(tx);
      this._enqueueTxId(tx.id);
      this.save();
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
    this.save();
  }

  setGasWebAppUrl(url) {
    this.state.gasSync.webAppUrl = String(url || '').trim();
    this.save();
  }

  updateGasSyncMeta(patch) {
    this.state.gasSync = {
      ...this.state.gasSync,
      ...patch
    };
    this.save();
  }

  /**
   * 依試算表「摘要」讀取到的支出類別名稱清單，自動更新 App 支出分類貼紙按鈕
   */
  syncExpenseCategoriesFromSheet(names) {
    const existing = this.state.categories.expense || [];
    const byName = new Map(existing.map((c) => [c.name, c]));
    const fallbackEmojis = ['🏷️', '📌', '🧾', '⭐', '🎯', '🧩', '🔔', '🗂️'];

    const guessEmoji = (name, idx) => {
      if (/餐|食|吃|飯|飲|咖啡|茶|早餐|午餐|晚餐/.test(name)) return '🍜';
      if (/交通|車|油|捷運|高鐵|計程車|停車|通勤/.test(name)) return '🚇';
      if (/購|買|衣|鞋|百貨|網購|生活|日用/.test(name)) return '🛍️';
      if (/娛|玩|電影|遊戲|聚餐|唱歌|旅遊|旅行/.test(name)) return '🎮';
      if (/住|房|租|水電|瓦斯|管理費|居家|家電/.test(name)) return '🏠';
      if (/醫|藥|健|診|牙|看病|保健/.test(name)) return '💊';
      if (/投|股|基金|理財|儲蓄/.test(name)) return '📈';
      if (/保|險/.test(name)) return '🛡️';
      if (/電信|手機|網路|電話|訂閱/.test(name)) return '📱';
      if (/學|書|課|進修|教育/.test(name)) return '📚';
      if (/寵|貓|狗|毛/.test(name)) return '🐶';
      if (/禮|孝|紅包|人情|交際/.test(name)) return '🎁';
      if (/稅|捐|雜|其他/.test(name)) return '📦';
      return fallbackEmojis[idx % fallbackEmojis.length];
    };

    const nextList = names.map((rawName, idx) => {
      const name = String(rawName).trim();
      const prev = byName.get(name);
      if (prev) {
        return {
          ...prev,
          color: STICKER_COLORS[idx % STICKER_COLORS.length]
        };
      }
      return {
        id: genId('exp_gas'),
        name,
        icon: guessEmoji(name, idx),
        color: STICKER_COLORS[idx % STICKER_COLORS.length],
        isCustom: false,
        fromSheet: true
      };
    });

    this.state.categories.expense = nextList;
    this.save();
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
    this.save();
    return tpl;
  }

  deleteTemplate(id) {
    this.state.templates = this.state.templates.filter((t) => t.id !== id);
    this.save();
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
    this.save();
    return ledger;
  }

  updateLedger(id, patch) {
    const idx = this.state.ledgers.findIndex((l) => l.id === id);
    if (idx === -1) return null;
    this.state.ledgers[idx] = {
      ...this.state.ledgers[idx],
      ...patch
    };
    this.save();
    return this.state.ledgers[idx];
  }

  deleteLedger(id) {
    if (id === 'ledger_daily_twd' || this.state.ledgers.length <= 1) return false;
    this.state.ledgers = this.state.ledgers.filter((l) => l.id !== id);
    this.state.transactions = this.state.transactions.filter((t) => t.ledgerId !== id);
    if (this.state.activeLedgerId === id) {
      this.state.activeLedgerId = this.state.ledgers[0].id;
    }
    this.save();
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
    this.state = this.normalize(parsed);
    this.save();
  }

  /**
   * 載入 15 筆測試假資料（涵蓋連續 6 天連勝紀錄、日常收支與日本旅遊 JPY 帳本）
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
      // 日常台幣帳本（11 筆，橫跨連續 6 天形成連勝火焰）
      { ledgerId: dailyId, type: 'income', amount: 52000, categoryId: 'inc_salary', date: addDays(today, -5), note: '本月薪資入帳' },
      { ledgerId: dailyId, type: 'expense', amount: 145, categoryId: 'exp_food', date: addDays(today, -5), note: '招牌牛肉麵' },
      { ledgerId: dailyId, type: 'expense', amount: 1200, categoryId: 'exp_transport', date: addDays(today, -4), note: 'TPASS 通勤月票' },
      { ledgerId: dailyId, type: 'expense', amount: 890, categoryId: 'exp_shopping', date: addDays(today, -3), note: '美漫風格帆布袋' },
      { ledgerId: dailyId, type: 'expense', amount: 350, categoryId: 'exp_fun', date: addDays(today, -3), note: '週末早場電影票' },
      { ledgerId: dailyId, type: 'expense', amount: 1680, categoryId: 'exp_home', date: addDays(today, -2), note: '電費與日用品補貨' },
      { ledgerId: dailyId, type: 'expense', amount: 200, categoryId: 'exp_medical', date: addDays(today, -2), note: '牙科定期洗牙掛號' },
      { ledgerId: dailyId, type: 'income', amount: 2800, categoryId: 'inc_dividend', date: addDays(today, -1), note: 'ETF 季度配息' },
      { ledgerId: dailyId, type: 'expense', amount: 3000, categoryId: 'exp_invest', date: addDays(today, -1), note: '定期定額扣款' },
      { ledgerId: dailyId, type: 'expense', amount: 125, categoryId: 'exp_food', date: today, note: '雞腿便當＋無糖綠' },
      { ledgerId: dailyId, type: 'expense', amount: 85, categoryId: 'exp_food', date: today, note: '手沖美式咖啡' },

      // 東京自由行外幣帳本（4 筆 JPY，共 15 筆）
      { ledgerId: travelId, type: 'expense', amount: 1450, categoryId: 'exp_food', date: addDays(today, -2), note: '一蘭拉麵＋替玉' },
      { ledgerId: travelId, type: 'expense', amount: 3200, categoryId: 'exp_transport', date: addDays(today, -2), note: 'Skyliner 機場快線' },
      { ledgerId: travelId, type: 'expense', amount: 12800, categoryId: 'exp_shopping', date: addDays(today, -1), note: '澀谷藥妝與伴手禮' },
      { ledgerId: travelId, type: 'expense', amount: 6500, categoryId: 'exp_fun', date: today, note: '晴空塔觀景台門票' }
    ];

    const now = Date.now();
    const created = demoTxs.map((tx, idx) => ({
      ...tx,
      id: genId(`demo${idx}`),
      createdAt: now - (15 - idx) * 60000
    }));

    this.state.transactions = [...created.reverse(), ...this.state.transactions];
    this.save();
    return created.length;
  }
}

export const store = new Store();
