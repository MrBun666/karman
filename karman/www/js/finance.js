// Финансовая логика: балансы, статистика, календарь, кредиты, цели, советы
import * as U from './util.js';

export const cat = (S, id) => S.categories.find(c => c.id === id);
export const acc = (S, id) => S.accounts.find(a => a.id === id);
export const catName = (S, id) => cat(S, id)?.name || 'Без категории';

export function catByName(S, name, type) {
  if (!name) return null;
  const n = String(name).toLowerCase().trim();
  const pool = S.categories.filter(c => !type || c.type === type);
  return pool.find(c => c.name.toLowerCase() === n)
    || pool.find(c => c.name.toLowerCase().includes(n) || n.includes(c.name.toLowerCase()))
    || (n.split(/\s+/)[0].length >= 4 ? pool.find(c => c.name.toLowerCase().split(/\s+/)[0] === n.split(/\s+/)[0]) : null)
    || null;
}

// ---------- Магазины и категории ----------
export function normalizeMerchant(s) {
  if (!s) return '';
  let t = ' ' + String(s).toLowerCase().replace(/ё/g, 'е').replace(/["«»'`*№#]/g, ' ') + ' ';
  for (let i = 0; i < 2; i++) t = t.replace(/\s(тоо|ип|ао|too|ip|llp|jsc|ооо|кх)\s/g, ' ');
  t = t.replace(/\d{3,}/g, ' ').replace(/[.,;:()\-_/\\|+]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.split(' ').filter(Boolean).slice(0, 3).join(' ');
}

const EXPENSE_KW = {
  subs: ['netflix', 'spotify', 'youtube', 'apple.com', 'icloud', 'yandex plus', 'яндекс плюс', 'kinopoisk', 'кинопоиск', 'ivi', 'chatgpt', 'openai', 'anthropic', 'claude.ai', 'google one', 'megogo', 'okko', 'подписк'],
  cafe: ['glovo', 'wolt', 'яндекс еда', 'yandex eda', 'yandex.eda', 'kfc', 'burger', 'бургер', 'mcdonald', 'макдональдс', 'starbucks', 'coffee', 'кофе', 'кафе', 'cafe', 'ресторан', 'restaurant', 'pizza', 'пицц', 'sushi', 'суши', 'doner', 'донер', 'шаурм', 'chocofood', 'dodo', 'додо', 'bahandi', 'салам бро', 'hardee', 'lanzhou', 'столов'],
  food: ['magnum', 'магнум', 'small', 'смолл', 'galmart', 'галмарт', 'anvar', 'анвар', 'metro', 'dina', 'toimart', 'ramstore', 'interfood', 'супермаркет', 'продукт', 'market', 'маркет', 'хлеб', 'arbuz', 'airba fresh', 'gross', 'astykzhan', 'карфур', 'carrefour', 'мясо', 'овощ', 'базар'],
  transport: ['yandex go', 'яндекс go', 'yandex.go', 'яндекс такси', 'такси', 'taxi', 'indrive', 'indriver', 'onay', 'автобус', 'метро ', 'uber', 'bolt', 'жд билет', 'temir zholy', 'air astana', 'scat', 'fly arystan', 'авиабилет'],
  car: ['бензин', 'азс', 'helios', 'sinooil', 'sinoil', 'газпром', 'kazmunaigas', 'кмг', 'compass', 'royal petrol', 'tabys', 'парковк', 'parking', 'автомойк', 'шиномонтаж', 'автозапчаст', 'страховк', 'qazaq oil', 'petrol'],
  home: ['коммун', 'алсеко', 'alseco', 'ерц', 'энергосбыт', 'свет ', 'водоканал', 'тепло', 'газ ', 'квартплат', 'аренда', 'оси ', 'кск', 'кооператив'],
  comm: ['beeline', 'билайн', 'kcell', 'activ', 'актив', 'tele2', 'altel', 'алтел', 'казахтелеком', 'kazakhtelecom', 'интернет', 'megaline', 'izi', 'мобильная связь'],
  health: ['аптек', 'apteka', 'europharma', 'sadyhan', 'садыхан', 'биосфер', 'клиник', 'clinic', 'invivo', 'олимп', 'olymp', 'стоматолог', 'лаборатор', 'медицин', 'мед центр', 'doctor', 'врач'],
  clothes: ['lc waikiki', 'zara', 'h&m', 'defacto', 'colin', 'adidas', 'nike', 'обувь', 'одежд', 'sportmaster', 'спортмастер', 'puma', 'mango', 'bershka'],
  household: ['fix price', 'фикс прайс', 'sulpak', 'сулпак', 'technodom', 'технодом', 'мечта', 'mechta', 'леруа', 'leroy', 'ikea', 'хозтовар', 'химия', 'kaspi магазин', 'wildberries', 'ozon'],
  fun: ['кино', 'kinopark', 'chaplin', 'cinema', 'steam', 'playstation', 'боулинг', 'театр', 'концерт', 'ticketon', 'kassir'],
  edu: ['курс', 'school', 'школ', 'универ', 'обучен', 'книг', 'marwin', 'меломан', 'репетитор', 'учеб'],
  beauty: ['салон', 'барбер', 'barber', 'парикмах', 'маникюр', 'cosmetic', 'косметик', 'золотое яблоко', 'gold apple', 'спа ', 'spa '],
  kids: ['детск', 'игрушк', 'памперс', 'подгуз', 'садик', 'детсад'],
  gifts: ['подар', 'цветы', 'flowers', 'букет'],
  credit: ['рассрочк', 'кредит', 'погашени', 'kaspi red', 'микрозайм', 'займ'],
};
const INCOME_KW = {
  salary: ['зарплат', 'заработн', 'salary', 'аванс', 'зп ', ' зп', 'оклад', 'премия'],
  side: ['подработ', 'фриланс', 'заказ', 'халтур'],
  cashback: ['кэшбэк', 'кешбэк', 'cashback', 'бонус', 'возврат'],
  p2p_in: ['перевод от', 'перевел', 'перевела'],
};

export function ruleFor(S, text) {
  const key = normalizeMerchant(text);
  if (key && S.rules[key] && cat(S, S.rules[key])) return S.rules[key];
  return null;
}

export function guessCategory(S, text, type = 'expense') {
  const r = ruleFor(S, text);
  if (r && cat(S, r)?.type === type) return r;
  const t = ' ' + String(text || '').toLowerCase().replace(/ё/g, 'е') + ' ';
  for (const [k, v] of Object.entries(S.rules)) if (k.length >= 4 && t.includes(k) && cat(S, v)?.type === type) return v;
  const dict = type === 'income' ? INCOME_KW : EXPENSE_KW;
  for (const [id, words] of Object.entries(dict)) if (cat(S, id) && words.some(w => t.includes(w))) return id;
  return type === 'income' ? 'other_inc' : 'other_exp';
}

// Быстрый ввод: «такси 2000 нал», «+150к зарплата каспи», «вчера кофе 1500»
export function parseQuick(S, text) {
  let s = ' ' + text.trim().toLowerCase() + ' ';
  let type = /^\s*\+/.test(s) || /(зарплат|зп|аванс|доход|получил|пришло|премия|кэшбэк)/.test(s) ? 'income' : 'expense';
  const m = s.match(/[+\-]?\s*(\d[\d\s]*(?:[.,]\d+)?)\s*(к|k|тыс)?(?=\s|₸|тг|$)/i);
  if (!m) return null;
  let amount = U.parseAmount(m[1]) * (m[2] ? 1000 : 1);
  if (!(amount > 0)) return null;
  s = s.replace(m[0], ' ');
  let accountId = S.settings.defaultAccount;
  const accMatch = [[/(^|\s)(нал|наличк\S*|наличн\S*|кэш|cash)(?=\s)/, 'cash'], [/(^|\s)(каспи|kaspi|карт\S*|gold|голд)(?=\s)/, 'kaspi']];
  for (const [re, id] of accMatch) if (re.test(s) && acc(S, id)) { accountId = id; s = s.replace(re, ' '); }
  for (const a of S.accounts) { const n = a.name.toLowerCase(); if (n.length > 2 && s.includes(' ' + n + ' ')) { accountId = a.id; s = s.replace(n, ' '); } }
  let date = U.today();
  if (/(^|\s)позавчера(?=\s)/.test(s)) { date = U.addDays(date, -2); s = s.replace('позавчера', ' '); }
  else if (/(^|\s)вчера(?=\s)/.test(s)) { date = U.addDays(date, -1); s = s.replace('вчера', ' '); }
  s = s.replace(/₸|тг|тенге|\+|−|-/g, ' ').replace(/\s+/g, ' ').trim();
  const note = s ? U.cap(s) : '';
  return { type, amount, accountId, date, note, categoryId: guessCategory(S, note, type) };
}

// ---------- Балансы ----------
function affects(tx, id) { return tx.accountId === id || (tx.type === 'transfer' && tx.toAccountId === id); }
export function txDelta(tx, id) {
  if (tx.type === 'expense') return tx.accountId === id ? -tx.amount : 0;
  if (tx.type === 'income') return tx.accountId === id ? tx.amount : 0;
  // toAmount — сколько пришло на счёт в другой валюте (перевод $ ↔ ₸)
  if (tx.type === 'transfer') return (tx.accountId === id ? -tx.amount : 0) + (tx.toAccountId === id ? (tx.toAmount ?? tx.amount) : 0);
  return 0;
}
// Остаток = зафиксированный остаток («якорь») + всё, что было после него.
// Поэтому импорт старых выписок не ломает текущий баланс.
export function accountBalance(S, a) {
  const an = a.anchor || { amount: 0, date: '2000-01-01', ts: 0 };
  let b = an.amount;
  for (const tx of S.transactions) {
    if (!affects(tx, a.id)) continue;
    if (tx.date < an.date) continue;
    if (tx.date === an.date && ((tx.created || 0) <= an.ts || tx.source === 'kaspi')) continue;
    b += txDelta(tx, a.id);
  }
  return b;
}
// ---------- Валюты ----------
export const CURRENCIES = { KZT: '₸', USD: '$', EUR: '€', RUB: '₽', KGS: 'сом', UZS: 'сўм', CNY: '¥', GBP: '£', TRY: '₺', AED: 'AED' };
export const accCur = a => a?.currency || 'KZT';
// Основная валюта: в ней считаются итоги, бюджеты, цели, календарь, кредиты
export const base = S => S?.settings?.baseCurrency || 'KZT';
export const curSym = c => CURRENCIES[c] || c;
const kztPer = (S, c) => c === 'KZT' ? 1 : (S.rates?.kzt?.[c] || 0);
// Сколько единиц основной валюты за 1 единицу cur (свой курс счёта важнее общего)
export function rate(S, cur, a = null) {
  const b = base(S);
  if (!cur || cur === b) return 1;
  if (a?.fx > 0) return a.fx;
  const k = kztPer(S, cur), kb = kztPer(S, b);
  return k && kb ? k / kb : 0;
}
export const accRate = (S, a) => rate(S, accCur(a), a);
// Сумма операции в основной валюте (курс на день операции, если он сохранён для этой же основной валюты)
export function txKzt(S, tx, amount = tx.amount) {
  const a = acc(S, tx.accountId);
  if (accCur(a) === base(S)) return amount;
  const fx = tx.fx && (tx.fxBase || 'KZT') === base(S) ? tx.fx : accRate(S, a);
  return amount * fx;
}
export const txBase = txKzt;
// Сумма в основной валюте → в валюте счёта (операции из календаря, долгов, ИИ)
export const toAccAmount = (S, accId, amount) => { const r = accRate(S, acc(S, accId)); return r && r !== 1 ? Math.round(amount / r * 100) / 100 : amount; };
export const fmtCur = (n, cur) => (!cur || cur === 'KZT') && U.curSym() === '₸' ? U.money(n) : U.moneySym(n, curSym(cur || 'KZT'));
export const accKzt = (S, a) => accountBalance(S, a) * accRate(S, a);
export const accBase = accKzt;

// ---------- Виды счетов ----------
// kind: card | cash | deposit (копилка, депозит) | family (операции семьи — не влияют на мой баланс)
export const isDeposit = a => a?.kind === 'deposit';
export const isFamily = a => a?.kind === 'family';
export const depositAccounts = S => S.accounts.filter(a => isDeposit(a) && !a.hidden);
export const depositAcc = S => depositAccounts(S)[0] || null;
const own = a => !a.hidden && !isFamily(a);
// Деньги, которые можно тратить: карты и наличные без копилки
export const spendableBalance = S => U.sum(S.accounts.filter(a => own(a) && !isDeposit(a)), a => accKzt(S, a));
export const savingsBalance = S => U.sum(depositAccounts(S), a => accKzt(S, a));
export const totalBalance = S => U.sum(S.accounts.filter(own), a => accKzt(S, a));
// Проценты за месяц и прогноз копилки на n месяцев (ежемесячная капитализация + пополнения)
export function depositForecast(S, months = 12, monthly = null) {
  const list = depositAccounts(S).map(a => ({ a, bal: accKzt(S, a), r: (+a.rate || 0) / 100 / 12 }));
  const add = monthly ?? avgDepositTopUp(S);
  const total0 = U.sum(list, x => x.bal);
  const perMonth = U.sum(list, x => x.bal * x.r);
  let bal = list.map(x => x.bal), interest = 0;
  const w = total0 > 0 ? list.map(x => x.bal / total0) : list.map(() => 1 / (list.length || 1));
  for (let m = 0; m < months; m++) {
    bal = bal.map((b, i) => { const inc = b * list[i].r; interest += inc; return b + inc + add * w[i]; });
  }
  return { now: total0, perMonth, monthly: add, months, total: U.sum(bal, b => b), interest, added: add * months };
}
// Сколько в среднем пополняется копилка за месяц (последние 3 месяца)
export function avgDepositTopUp(S) {
  const ym = U.curYm(), from = U.addMonthsYm(ym, -3) + '-01', to = U.dayInYm(U.addMonthsYm(ym, -1), 31);
  const st = rangeStats(S, from, to);
  return Math.max(0, (st.depIn - st.depOut) / 3);
}
export function setBalance(S, id, amount, date = U.today()) {
  const a = acc(S, id);
  if (a) a.anchor = { amount, date, ts: date === U.today() ? Date.now() : 0 };
}

// ---------- Статистика ----------
export function txSplit(S, tx) {
  if (tx.items?.length && tx.items.some(i => i.categoryId)) {
    const total = U.sum(tx.items, i => i.sum) || 1;
    const k = tx.amount / total, out = {};
    for (const it of tx.items) { const c = it.categoryId || tx.categoryId; out[c] = (out[c] || 0) + (it.sum || 0) * k; }
    return out;
  }
  return { [tx.categoryId]: tx.amount };
}

// Статистика за любой период (from..to включительно, даты YYYY-MM-DD)
export function rangeStats(S, from, to, opts = {}) {
  const r = { from, to, income: 0, spending: 0, savings: 0, depIn: 0, depOut: 0, byCat: {}, incByCat: {}, groups: { need: 0, want: 0, save: 0 }, count: 0, byDay: {}, byAcc: {}, top: [], txs: [] };
  const fam = opts.family;
  for (const tx of S.transactions) {
    if (tx.date < from || tx.date > to) continue;
    const a = acc(S, tx.accountId);
    // операции семьи считаем, только когда смотрим семейную статистику
    // opts.family: нет — только мои; 'all' — мои + вся семья; id счёта — только этот член семьи
    if (isFamily(a)) { if (fam !== 'all' && fam !== a.id) continue; }
    else if (fam && fam !== 'all') continue;
    if (tx.type === 'transfer') {
      // в копилку = накопления, из копилки = забрал накопленное
      const to = acc(S, tx.toAccountId);
      if (isDeposit(to) && !isDeposit(a)) { const v = txKzt(S, tx); r.depIn += v; r.savings += v; r.groups.save += v; }
      else if (isDeposit(a) && !isDeposit(to)) { const v = txKzt(S, tx); r.depOut += v; r.savings -= v; }
      continue;
    }
    const c = cat(S, tx.categoryId);
    if (c?.excluded) continue;
    r.txs.push(tx);
    if (tx.type === 'income') { const v = txKzt(S, tx); r.income += v; r.incByCat[tx.categoryId] = (r.incByCat[tx.categoryId] || 0) + v; continue; }
    r.count++;
    let spent = 0;
    // разделённый счёт: друзья вернут свою часть — в траты идёт только моя доля
    const share = tx.sharedOut > 0 && tx.amount > 0 ? Math.max(0, tx.amount - tx.sharedOut) / tx.amount : 1;
    const fx = txKzt(S, tx, 1);
    for (let [cid, v] of Object.entries(txSplit(S, tx))) {
      v *= share * fx;
      const cc = cat(S, cid) || c;
      const g = cc?.group || 'want';
      if (cc?.excluded) continue;
      if (g === 'save') { r.savings += v; r.groups.save += v; continue; }
      r.spending += v; spent += v;
      r.groups[g === 'need' ? 'need' : 'want'] += v;
      r.byCat[cid] = (r.byCat[cid] || 0) + v;
    }
    if (spent) {
      r.byDay[tx.date] = (r.byDay[tx.date] || 0) + spent;
      r.byAcc[tx.accountId] = (r.byAcc[tx.accountId] || 0) + spent;
    }
  }
  r.groups.save = Math.max(0, r.savings);
  r.top = r.txs.filter(t => t.type === 'expense' && cat(S, t.categoryId)?.group !== 'save').sort((a, b) => txKzt(S, b) - txKzt(S, a)).slice(0, 5);
  return r;
}
export function txSpend(S, tx) {
  if (tx.type !== 'expense' || isFamily(acc(S, tx.accountId))) return 0;
  const share = tx.sharedOut > 0 && tx.amount > 0 ? Math.max(0, tx.amount - tx.sharedOut) / tx.amount : 1;
  const fx = txKzt(S, tx, 1);
  let v = 0;
  for (const [cid, x] of Object.entries(txSplit(S, tx))) { const c = cat(S, cid) || cat(S, tx.categoryId); if (!c?.excluded && c?.group !== 'save') v += x * share * fx; }
  return v;
}
export const monthStats = (S, ym, opts) => ({ ...rangeStats(S, ym + '-01', ym + '-31', opts), ym });

// ---------- Периоды для отчётов ----------
export function period(kind, date) {
  if (kind === 'day') return { kind, from: date, to: date, days: 1, prev: U.addDays(date, -1), next: U.addDays(date, 1), label: U.fmtDateRel(date) };
  if (kind === 'week') {
    const dow = (U.parseYmd(date).getDay() + 6) % 7;
    const from = U.addDays(date, -dow), to = U.addDays(from, 6);
    const f = U.parseYmd(from), t = U.parseYmd(to);
    const label = f.getMonth() === t.getMonth() ? `${f.getDate()}–${t.getDate()} ${U.MONTHS_GEN[t.getMonth()]}` : `${f.getDate()} ${U.MONTHS_SHORT[f.getMonth()]} – ${t.getDate()} ${U.MONTHS_SHORT[t.getMonth()]}`;
    return { kind, from, to, days: 7, prev: U.addDays(from, -7), next: U.addDays(from, 7), label };
  }
  const ym = date.slice(0, 7), to = U.dayInYm(ym, 31);
  return { kind: 'month', from: ym + '-01', to, days: +to.slice(8), prev: U.addMonthsYm(ym, -1) + '-01', next: U.addMonthsYm(ym, 1) + '-01', label: U.fmtMonth(ym) };
}

const pct = (a, b) => b > 0 ? Math.round((a / b - 1) * 100) : null;

// Отчёт: цифры текущего и прошлого периода + выводы простыми словами
export function report(S, kind, date) {
  const p = period(kind, date);
  const st = rangeStats(S, p.from, p.to);
  const pp = period(kind, p.prev);
  const prev = rangeStats(S, pp.from, pp.to);
  const t = U.today();
  const current = t >= p.from && t <= p.to;
  const ds = dayStats(S, p.from, p.to);
  // сколько дней периода реально учитывалось (до начала учёта и будущие дни не считаем)
  const elapsed = Math.max(1, ds.days.filter(x => x.tracked).length);
  const withPrev = { day: 'вчерашним днём', week: 'прошлой неделей', month: 'прошлым месяцем' }[kind];
  // сравниваем, только если в прошлом периоде достаточно данных (иначе выйдут «+3000%»)
  const change = prev.count >= (kind === 'day' ? 1 : 3) ? pct(st.spending, prev.spending) : null;
  const ins = [];

  if (!st.count && !st.income) {
    const tr = ds.days.filter(x => x.tracked);
    if (!tr.length) ins.push(`Учёт начат с ${U.fmtDate(ds.start)} — за этот период данных нет.`);
    else if (kind === 'day') ins.push(p.from === t ? 'Сегодня пока ни одной траты 👍' : '🎉 День без трат — так держать!');
    else ins.push(`Ни одной траты за ${tr.length} ${U.plural(tr.length, 'день', 'дня', 'дней')} — все дни без трат 🎉`);
  } else {
    if (change != null && prev.spending > 0 && !(current && kind !== 'day')) {
      if (change >= 15) {
        const growth = Object.entries(st.byCat).map(([c, v]) => [c, v - (prev.byCat[c] || 0)]).sort((a, b) => b[1] - a[1])[0];
        ins.push(`Траты ${change >= 100 ? `выросли в ${(st.spending / prev.spending).toFixed(1).replace('.0', '').replace('.', ',')} раза` : `выросли на ${change}%`} по сравнению с ${withPrev}${growth && growth[1] > 0 ? ` — больше всего из-за «${catName(S, growth[0])}» (+${U.money(growth[1])})` : ''}.`);
      } else if (change <= -10) ins.push(`Молодец: потрачено на ${-change}% меньше, чем ${kind === 'day' ? 'вчера' : 'в ' + (kind === 'week' ? 'прошлую неделю' : 'прошлом месяце')} — экономия ${U.money(prev.spending - st.spending)}.`);
      else ins.push(`Траты примерно на уровне ${kind === 'day' ? 'вчерашних' : kind === 'week' ? 'прошлой недели' : 'прошлого месяца'}.`);
    }
    const topCat = Object.entries(st.byCat).sort((a, b) => b[1] - a[1])[0];
    if (topCat && st.spending > 0) ins.push(`Больше всего ушло на «${catName(S, topCat[0])}»: ${U.money(topCat[1])} (${Math.round(topCat[1] / st.spending * 100)}% трат).`);
    if (kind !== 'day') {
      if (ds.zeroDays > 0) ins.push(`Дней без трат: ${ds.zeroDays} из ${ds.trackedDays}${ds.zeroDays >= ds.trackedDays / 3 ? ' — отличный результат!' : '.'}`);
      else if (ds.trackedDays >= 3) ins.push(`Ни одного дня без трат за ${ds.trackedDays} ${U.plural(ds.trackedDays, 'день', 'дня', 'дней')}. Попробуй хотя бы один день в неделю ничего не покупать.`);
      if (ds.max && ds.activeDays > 1) ins.push(`Самый затратный день — ${U.fmtDate(ds.max.date)}: ${U.money(ds.max.spent)}.`);
      if (ds.activeDays && ds.zeroDays) ins.push(`В среднем ${U.money(ds.avgDay)} в день с учётом дней без трат; в дни, когда тратил, — ${U.money(ds.avgActive)}.`);
      const cafeN = st.txs.filter(x => x.categoryId === 'cafe').length;
      if (cafeN >= 3) ins.push(`Кафе и доставка: ${cafeN} ${U.plural(cafeN, 'раз', 'раза', 'раз')} на ${U.money(st.byCat.cafe || 0)}.`);
    }
    if (current && kind !== 'day' && elapsed < p.days && st.spending > 0) {
      const forecast = st.spending / elapsed * ds.days.filter(x => !x.before).length;
      ins.push(`Прогноз до конца ${kind === 'week' ? 'недели' : 'месяца'}: около ${U.money(forecast)}${prev.spending ? ` (${kind === 'week' ? 'прошлая неделя' : 'прошлый месяц'} — ${U.money(prev.spending)})` : ''}.`);
    }
    if (st.income > 0) {
      const left = st.income - st.spending - st.savings;
      const sv = st.savings >= 0 ? `отложено ${Math.round(st.savings / st.income * 100)}% дохода` : `из копилки взято ${U.money(-st.savings)}`;
      ins.push(left >= 0 ? `Остаток периода: +${U.money(left)}, ${sv}.` : `Потрачено и отложено больше, чем пришло, на ${U.money(-left)}.`);
    }
  }

  // Дневной лимит (только для отчёта за сегодня)
  let limit = null;
  if (kind === 'day' && p.from === t) {
    const s = safeToSpend(S);
    const spentToday = st.spending;
    limit = { limit: (s.bal + spentToday - s.due - s.goals) / s.days, spent: spentToday };
    limit.left = limit.limit - spentToday;
  }

  // Платежи из календаря за период
  const occ = occurrencesBetween(S, p.from, p.to).filter(o => o.ev.type === 'expense');
  const pays = { total: U.sum(occ, o => o.ev.amount), paid: U.sum(occ.filter(o => o.paidTx), o => o.ev.amount), open: occ.filter(isOpen), count: occ.length };

  return { p, st, prev, change, current, elapsed, insights: ins, limit, pays, ds, avgDay: ds.avgDay };
}

export function reportText(S, r) {
  const kindName = { day: 'день', week: 'неделю', month: 'месяц' }[r.p.kind];
  const L = [`📊 Отчёт за ${kindName}: ${r.p.label}`];
  L.push(`Расход: ${U.money(r.st.spending)}${r.change != null ? ` (${r.change > 0 ? '+' : ''}${r.change}% к прошлому периоду)` : ''}`);
  if (r.st.income) L.push(`Доход: +${U.money(r.st.income)}`);
  if (r.st.savings) L.push(`Отложено: ${U.money(r.st.savings)}`);
  const cats = Object.entries(r.st.byCat).sort((a, b) => b[1] - a[1]).slice(0, 8);
  if (cats.length) { L.push('', 'По категориям:'); for (const [c, v] of cats) L.push(`• ${catName(S, c)} — ${U.money(v)}`); }
  if (r.st.top.length && r.p.kind !== 'day') { L.push('', 'Крупные траты:'); for (const x of r.st.top) L.push(`• ${x.note || x.merchant || catName(S, x.categoryId)} — ${U.money(x.amount)} (${U.fmtDate(x.date)})`); }
  if (r.insights.length) { L.push('', ...r.insights.map(s => '— ' + s)); }
  return L.join('\n');
}

// Среднее за последние n полных месяцев, где были данные
export function avgMonthly(S, n = 3) {
  const ym = U.curYm();
  const months = [];
  // месяц, в котором учёт начался позже 7-го числа, неполный — он занизил бы среднее
  const start = trackingStart(S);
  for (let i = 1; i <= 12 && months.length < n; i++) {
    const m = U.addMonthsYm(ym, -i);
    if (U.dayInYm(m, 31) < start || start > m + '-07') break;
    const st = monthStats(S, m);
    if (st.count || st.income) months.push(st);
  }
  if (!months.length) return null;
  const k = months.length, byCat = {};
  for (const m of months) for (const [c, v] of Object.entries(m.byCat)) byCat[c] = (byCat[c] || 0) + v / k;
  return {
    months: k,
    income: U.sum(months, m => m.income) / k,
    spending: U.sum(months, m => m.spending) / k,
    savings: U.sum(months, m => m.savings) / k,
    need: U.sum(months, m => m.groups.need) / k,
    want: U.sum(months, m => m.groups.want) / k,
    byCat,
  };
}

export function hoursOfWork(S, amount) {
  const inc = S.settings.monthlyIncome || avgMonthly(S)?.income;
  if (!inc || inc < 10000) return null;
  return amount / (inc / 176);
}

// ---------- Календарь ----------
// ev: {id,title,amount,type,categoryId,accountId,date,recurring,months,endYm,paid:{ym:txId},skipped:{ym:true}}
export function eventOcc(ev, ym) {
  const start = ev.date.slice(0, 7);
  const diff = U.ymDiff(start, ym);
  if (diff < 0) return null;
  if (!ev.recurring && diff !== 0) return null;
  if (ev.recurring && ev.months && diff >= ev.months) return null;
  if (ev.endYm && ym > ev.endYm) return null;
  return {
    ev, ym, date: U.dayInYm(ym, +ev.date.slice(8, 10)),
    paidTx: ev.paid?.[ym] || null, skipped: !!ev.skipped?.[ym], index: diff + 1,
  };
}
export function occurrencesBetween(S, from, to) {
  const out = [];
  let ym = from.slice(0, 7);
  const end = to.slice(0, 7);
  while (ym <= end) {
    for (const ev of S.events) { const o = eventOcc(ev, ym); if (o && o.date >= from && o.date <= to) out.push(o); }
    ym = U.addMonthsYm(ym, 1);
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (a.ev.type === 'income' ? -1 : 1));
}
export const monthOccurrences = (S, ym) => occurrencesBetween(S, ym + '-01', U.dayInYm(ym, 31));
export const isOpen = o => !o.paidTx && !o.skipped;
export const upcoming = (S, days = 7) => occurrencesBetween(S, U.today(), U.addDays(U.today(), days)).filter(isOpen);
export const overdue = S => occurrencesBetween(S, U.addDays(U.today(), -92), U.addDays(U.today(), -1)).filter(isOpen);

export function recurrenceText(ev) {
  const day = +ev.date.slice(8, 10);
  if (!ev.recurring) return `разово, ${U.fmtDate(ev.date)}`;
  let s = `каждый месяц, ${day}-го`;
  if (ev.months) s += `, ${ev.months} ${U.plural(ev.months, 'раз', 'раза', 'раз')} (до ${U.fmtMonthGen(U.addMonthsYm(ev.date.slice(0, 7), ev.months - 1))})`;
  if (ev.endYm) s += `, до ${U.fmtMonthGen(ev.endYm)}`;
  return s;
}

export function nextIncome(S) {
  const t = U.today();
  const occ = occurrencesBetween(S, t, U.addDays(t, 62)).filter(o => o.ev.type === 'income' && isOpen(o));
  if (occ.length) return occ[0].date;
  const pd = S.settings.payday;
  if (pd) {
    let ym = U.curYm(), d = U.dayInYm(ym, pd);
    if (d <= t) d = U.dayInYm(U.addMonthsYm(ym, 1), pd);
    return d;
  }
  return U.addMonthsYm(U.curYm(), 1) + '-01';
}

export function goalPlan(g) {
  const remaining = Math.max(0, (g.target || 0) - (g.saved || 0));
  const done = remaining <= 0;
  const r = { remaining, done, progress: g.target ? U.clamp((g.saved || 0) / g.target, 0, 1) : 0 };
  if (done) return r;
  if (g.deadline) {
    const daysLeft = U.daysBetween(U.today(), g.deadline);
    r.daysLeft = daysLeft; r.late = daysLeft < 0;
    const d = Math.max(1, daysLeft);
    r.perMonth = remaining / Math.max(1, d / 30.44);
    r.perWeek = remaining / Math.max(1, d / 7);
    r.perDay = remaining / d;
  }
  if (g.monthly > 0) {
    r.months = Math.ceil(remaining / g.monthly);
    r.etaYm = U.addMonthsYm(U.curYm(), r.months);
    if (!r.perMonth) r.perMonth = g.monthly;
  }
  return r;
}

export function safeToSpend(S) {
  const t = U.today();
  const until = nextIncome(S);
  const days = Math.max(1, U.daysBetween(t, until));
  const due = U.sum([...overdue(S), ...occurrencesBetween(S, t, U.addDays(until, -1))]
    .filter(o => o.ev.type === 'expense' && isOpen(o)), o => o.ev.amount);
  const goals = Math.round(U.sum(S.goals.filter(g => !goalPlan(g).done), g => goalPlan(g).perMonth || 0) * Math.min(1, days / 30));
  // копилку не трогаем: «можно тратить» считается только по картам и наличным
  const bal = spendableBalance(S);
  return { perDay: (bal - due - goals) / days, until, days, due, goals, bal, saved: savingsBalance(S) };
}

// Поиск регулярных платежей в истории (подписки, связь, аренда переводом и т.п.)
export function detectRecurring(S) {
  const since = U.addMonthsYm(U.curYm(), -4);
  const groups = {};
  for (const tx of S.transactions) {
    if (tx.type !== 'expense' || tx.date.slice(0, 7) < since || tx.eventId) continue;
    const key = normalizeMerchant(tx.merchant || tx.note);
    if (!key || key.length < 3) continue;
    (groups[key] ||= []).push(tx);
  }
  const evKeys = S.events.map(e => normalizeMerchant(e.title));
  const out = [];
  for (const [key, list] of Object.entries(groups)) {
    if (S.dismissed['rec:' + key]) continue;
    const months = new Set(list.map(t => t.date.slice(0, 7)));
    if (months.size < 2 || list.length > months.size * 1.5) continue;
    const med = U.median(list.map(t => t.amount));
    if (med < 500 || !list.every(t => Math.abs(t.amount - med) <= med * 0.15)) continue;
    const days = list.map(t => +t.date.slice(8, 10));
    const md = U.median(days);
    if (days.some(d => Math.abs(d - md) > 6)) continue;
    if (evKeys.some(k => k && (k.includes(key) || key.includes(k)))) continue;
    const cats = {};
    for (const t of list) cats[t.categoryId] = (cats[t.categoryId] || 0) + 1;
    const categoryId = Object.entries(cats).sort((a, b) => b[1] - a[1])[0][0];
    out.push({ key, title: U.cap(list[list.length - 1].note || list[list.length - 1].merchant || key), amount: Math.round(med), day: Math.round(md), categoryId, accountId: list[list.length - 1].accountId, months: months.size });
  }
  return out.sort((a, b) => b.amount - a.amount);
}

// ---------- Кредиты ----------
// strategy: 'none' — только минимальные платежи; 'avalanche' — сначала самая высокая ставка; 'snowball' — сначала самый маленький долг
export function simulateDebts(debts, extra = 0, strategy = 'avalanche') {
  const ds = debts.filter(d => d.balance > 0).map(d => ({ id: d.id, name: d.name, bal: +d.balance, rate: +d.rate || 0, min: +d.minPayment || 0, month: null, interest: 0 }));
  if (!ds.length) return { months: 0, interest: 0, order: [], stuck: false };
  const budget = U.sum(ds, d => d.min) + (strategy === 'none' ? 0 : extra);
  let month = 0, interest = 0;
  while (ds.some(d => d.bal > 0.5) && month < 600) {
    month++;
    const active = ds.filter(d => d.bal > 0.5);
    for (const d of active) { const i = d.bal * d.rate / 1200; d.bal += i; d.interest += i; interest += i; }
    let avail = budget;
    for (const d of active) { const p = Math.min(d.min, d.bal); d.bal -= p; avail -= p; }
    if (strategy !== 'none') {
      const order = ds.filter(d => d.bal > 0.5).sort(strategy === 'avalanche' ? (a, b) => b.rate - a.rate || a.bal - b.bal : (a, b) => a.bal - b.bal || b.rate - a.rate);
      for (const d of order) { if (avail <= 0) break; const p = Math.min(avail, d.bal); d.bal -= p; avail -= p; }
    }
    for (const d of ds) if (d.bal <= 0.5 && d.month == null) d.month = month;
  }
  return {
    months: month, interest, stuck: month >= 600,
    order: [...ds].sort((a, b) => (a.month ?? 999) - (b.month ?? 999)).map(d => ({ id: d.id, name: d.name, month: d.month, interest: d.interest })),
  };
}
export const debtMonths = d => simulateDebts([d], 0, 'none').months;

// ---------- Советы ----------
export function tips(S) {
  const out = [];
  const ym = U.curYm();
  const st = monthStats(S, ym);
  const avg = avgMonthly(S, 3);
  const dayOfMonth = +U.today().slice(8, 10);
  const bal = spendableBalance(S);

  if (st.income > 0 && st.spending > st.income) {
    out.push({ lvl: 'bad', icon: '⚠️', title: 'Расходы больше доходов', text: `В этом месяце потрачено ${U.money(st.spending)} при доходе ${U.money(st.income)}. Посмотри, что можно отложить до следующего месяца.` });
  }

  const due30 = U.sum(upcoming(S, 30).filter(o => o.ev.type === 'expense'), o => o.ev.amount) + U.sum(overdue(S).filter(o => o.ev.type === 'expense'), o => o.ev.amount);
  const inc30 = U.sum(upcoming(S, 30).filter(o => o.ev.type === 'income'), o => o.ev.amount);
  if (due30 > bal + inc30 && due30 > 0) {
    out.push({ lvl: 'bad', icon: '📅', title: 'Не хватает на платежи', text: `В ближайшие 30 дней платежей на ${U.money(due30)}, а денег с учётом поступлений — ${U.money(bal + inc30)}. Начни с самых важных: кредиты и коммуналка.` });
  }

  const sts = safeToSpend(S);
  if (S.transactions.length && sts.perDay < 0) {
    out.push({ lvl: 'bad', icon: '🧯', title: 'До зарплаты в минусе', text: `После обязательных платежей не хватает ${U.money(-sts.perDay * sts.days)}. Сократи необязательные траты до ${U.fmtDate(sts.until)}.` });
  }

  const overdueList = overdue(S).filter(o => o.ev.type === 'expense');
  if (overdueList.length) {
    out.push({ lvl: 'warn', icon: '⏰', title: `Просрочено платежей: ${overdueList.length}`, text: overdueList.slice(0, 3).map(o => `${o.ev.title} (${U.fmtDate(o.date)})`).join(', ') + '. Если уже оплатил — отметь в календаре.' });
  }

  if (avg) {
    for (const [cid, v] of Object.entries(st.byCat)) {
      const a = avg.byCat[cid] || 0;
      if (a > 5000 && v > a * 1.3) {
        const c = cat(S, cid);
        out.push({ lvl: 'warn', icon: c?.icon || '📈', title: `${c?.name || 'Категория'}: больше обычного`, text: `Уже ${U.money(v)} — на ${Math.round((v / a - 1) * 100)}% больше, чем в среднем за месяц (${U.money(a)}).` });
      }
    }
    if (avg.income > 0) {
      const wantPct = avg.want / avg.income * 100, savePct = avg.savings / avg.income * 100, needPct = avg.need / avg.income * 100;
      if (wantPct > 35) out.push({ lvl: 'warn', icon: '🛍️', title: 'Много трат «на желания»', text: `В среднем ${Math.round(wantPct)}% дохода уходит на необязательное (ориентир — до 30%). Минус 10% здесь — это ${U.money(avg.want * 0.1)} в месяц на цели.` });
      if (needPct > 60) out.push({ lvl: 'info', icon: '🏠', title: 'Обязательные траты съедают бюджет', text: `${Math.round(needPct)}% дохода — обязательные расходы (ориентир — 50%). Проверь тарифы связи, подписки, рефинансирование кредитов.` });
      if (savePct < 10) out.push({ lvl: 'info', icon: '🐷', title: 'Откладывай хотя бы 10%', text: `Сейчас откладывается ${Math.round(savePct)}% дохода. 10% — это ${U.money(avg.income * 0.1)} в месяц. Лучше переводить в день зарплаты, а не «что останется».` });
    }
    const cafe = avg.byCat.cafe || 0;
    if (avg.income > 0 && cafe > avg.income * 0.12) out.push({ lvl: 'info', icon: '🍔', title: 'Кафе и доставка', text: `${U.money(cafe)} в месяц — это ${U.money(cafe * 12)} в год (${Math.round(cafe / avg.income * 100)}% дохода). Замени половину заказов домашней едой: продукты обойдутся в разы дешевле доставки.` });
  }

  const fund = S.goals.find(g => /подушк|резерв|запас|на черный/i.test(g.name));
  // нет полных месяцев — оцениваем месяц по уже прошедшим дням текущего
  const spend = avg?.spending || (dayOfMonth >= 7 ? st.spending / dayOfMonth * 30.4 : 0);
  if (!fund && spend > 0) {
    out.push({ lvl: 'info', icon: '🛟', title: 'Заведи подушку безопасности', text: `Запас на 3–6 месяцев жизни: ${U.money(spend * 3)}–${U.money(spend * 6)}. Спасает от новых кредитов, если что-то случится.`, action: { label: 'Создать цель', a: 'goal-fund' } });
  }

  const sb = subscriptions(S);
  const subsSum = sb.monthly + U.sum(sb.found, r => r.amount);
  if (subsSum > 0) out.push({ lvl: 'info', icon: '🔁', title: 'Подписки', text: `${U.money(subsSum)} в месяц = ${U.money(subsSum * 12)} в год. Отмени те, которыми не пользовался последний месяц.`, action: { label: 'Открыть', a: 'go', to: 'subs' } });

  const paidDebts = S.debts.filter(d => d.balance > 0);
  if (paidDebts.length && paidDebts.some(d => d.rate > 0)) {
    const minSum = U.sum(paidDebts, d => d.minPayment);
    const extra = Math.max(5000, Math.round(minSum * 0.1 / 1000) * 1000);
    const base = simulateDebts(paidDebts, 0, 'none'), av = simulateDebts(paidDebts, extra, 'avalanche');
    if (!base.stuck && base.interest - av.interest > 1000) {
      out.push({ lvl: 'info', icon: '🏦', title: 'Как быстрее закрыть кредиты', text: `+${U.money(extra)} в месяц к платежам по методу «лавина» — кредиты закроются на ${base.months - av.months} мес. раньше, переплата меньше на ${U.money(base.interest - av.interest)}.`, action: { label: 'Открыть план', a: 'go', to: 'debts' } });
    }
    if (base.stuck) out.push({ lvl: 'bad', icon: '🚨', title: 'Долг не уменьшается', text: 'Минимальный платёж меньше начисляемых процентов — долг растёт. Нужно платить больше или рефинансировать.' });
  }

  if (dayOfMonth >= 25 && st.income > st.spending + st.savings && st.income > 0) {
    const left = st.income - st.spending - st.savings;
    out.push({ lvl: 'good', icon: '🎉', title: 'Месяц в плюсе', text: `Осталось ${U.money(left)}. Переведи часть на цель или досрочно в кредит — так деньги не «растворятся».` });
  }

  if (!out.length) out.push({ lvl: 'good', icon: '✅', title: 'Всё под контролем', text: 'Тревожных сигналов нет. Продолжай вносить траты — чем больше данных, тем точнее советы.' });
  const order = { bad: 0, warn: 1, info: 2, good: 3 };
  return out.sort((a, b) => order[a.lvl] - order[b.lvl]);
}

// ---------- Чеки и цены ----------
export const productKey = n => String(n || '').toLowerCase().replace(/ё/g, 'е').replace(/[«»"'.,;:()*]/g, ' ').replace(/\s+/g, ' ').trim();
export const storeName = tx => String(tx.receiptStore || tx.merchant || tx.note || 'Без названия').trim();
export const storeKey = tx => normalizeMerchant(storeName(tx)) || 'без названия';
export const receipts = S => S.transactions.filter(t => t.items?.length)
  .sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
const avgOf = a => a.length ? U.sum(a) / a.length : 0;

// По каждому товару: цены по магазинам, где дешевле, сколько переплачено
export function priceIndex(S) {
  const map = {};
  for (const tx of receipts(S)) {
    for (const it of tx.items) {
      const key = productKey(it.name);
      if (!key) continue;
      const qty = +it.qty > 0 ? +it.qty : 1;
      const unit = +it.price > 0 ? +it.price : (+it.sum || 0) / qty;
      if (!(unit > 0)) continue;
      (map[key] ||= { key, name: it.name, entries: [] }).entries.push({
        date: tx.date, price: unit, qty, sum: +it.sum || unit * qty, store: storeName(tx), storeKey: storeKey(tx), txId: tx.id,
      });
    }
  }
  return Object.values(map).map(x => {
    x.entries.sort((a, b) => a.date.localeCompare(b.date));
    const byStore = {};
    for (const e of x.entries) {
      const st = byStore[e.storeKey] ||= { key: e.storeKey, name: e.store, prices: [], qty: 0 };
      st.prices.push(e.price); st.qty += e.qty; st.name = e.store; st.last = e;
    }
    const stores = Object.values(byStore)
      .map(st => ({ ...st, min: Math.min(...st.prices), avg: avgOf(st.prices), lastPrice: st.last.price, count: st.prices.length }))
      .sort((a, b) => a.avg - b.avg);
    const prices = x.entries.map(e => e.price);
    const first = x.entries[0], last = x.entries[x.entries.length - 1];
    const cheapest = stores[0];
    const paid = U.sum(x.entries, e => e.price * e.qty);
    const atCheapest = U.sum(x.entries, e => e.qty) * cheapest.avg;
    return {
      key: x.key, name: last && x.entries.length ? x.name : x.name, entries: x.entries, stores, cheapest,
      count: x.entries.length, first, last, min: Math.min(...prices), max: Math.max(...prices), avg: avgOf(prices),
      overpay: stores.length > 1 ? Math.max(0, paid - atCheapest) : 0,
      change: first.price ? (last.price / first.price - 1) * 100 : 0,
    };
  }).sort((a, b) => b.count - a.count || b.last.date.localeCompare(a.last.date));
}

// Рейтинг магазинов: насколько в среднем дороже самого дешёвого (по товарам, купленным в 2+ магазинах)
export function storeIndex(S, idx = priceIndex(S)) {
  const st = {};
  for (const tx of [...receipts(S)].reverse()) {
    const k = storeKey(tx);
    const o = st[k] ||= { key: k, name: storeName(tx), visits: 0, spent: 0, ratios: [], cheapest: 0, compared: 0 };
    o.visits++; o.spent += tx.amount; o.name = storeName(tx); o.lastDate = tx.date;
  }
  for (const p of idx) {
    if (p.stores.length < 2) continue;
    const best = p.stores[0].avg;
    p.stores.forEach((s, i) => {
      const o = st[s.key];
      if (!o) return;
      o.ratios.push(s.avg / best); o.compared++;
      if (i === 0) o.cheapest++;
    });
  }
  return Object.values(st)
    .map(o => ({ ...o, index: o.ratios.length ? avgOf(o.ratios) : null }))
    .sort((a, b) => (a.index ?? 99) - (b.index ?? 99) || b.spent - a.spent);
}

// ---------- Долги людям (мне должны / я должен) ----------
// d: {id, name, dir: 'they_owe'|'i_owe', amount, date, due, note, payments:[{date, amount, txId}], closed}
export const personPaid = d => U.sum(d.payments || [], p => p.amount);
export const personLeft = d => Math.max(0, (d.amount || 0) - personPaid(d));
export const personOpen = d => !d.closed && personLeft(d) > 0.5;
export function peopleTotals(S) {
  const open = (S.people || []).filter(personOpen);
  const they = open.filter(d => d.dir === 'they_owe'), me = open.filter(d => d.dir === 'i_owe');
  const t = U.today();
  return {
    owedToMe: U.sum(they, personLeft), iOwe: U.sum(me, personLeft),
    theyCount: new Set(they.map(d => d.name.toLowerCase())).size, meCount: new Set(me.map(d => d.name.toLowerCase())).size,
    overdue: open.filter(d => d.due && d.due < t),
  };
}
// Сводка по человеку (у одного человека может быть несколько записей)
export function peopleByName(S, dir) {
  const map = {};
  for (const d of (S.people || []).filter(x => x.dir === dir)) {
    const k = d.name.trim().toLowerCase();
    const o = map[k] ||= { key: k, name: d.name.trim(), left: 0, total: 0, items: [], due: null, overdue: false };
    o.items.push(d);
    if (personOpen(d)) {
      o.left += personLeft(d);
      if (d.due && (!o.due || d.due < o.due)) o.due = d.due;
    }
    o.total += d.amount;
  }
  const t = U.today();
  return Object.values(map).map(o => ({ ...o, overdue: !!o.due && o.due < t, open: o.left > 0.5 }))
    .sort((a, b) => (b.open - a.open) || (b.overdue - a.overdue) || b.left - a.left);
}

// ---------- Бюджеты (лимиты по категориям на месяц) ----------
export function budgetStatus(S, ym = U.curYm()) {
  const st = monthStats(S, ym);
  const [y, m] = ym.split('-').map(Number);
  const dim = U.daysInMonth(y, m);
  const day = ym === U.curYm() ? +U.today().slice(8) : dim;
  return Object.entries(S.budgets || {}).filter(([c, lim]) => lim > 0 && cat(S, c)).map(([c, limit]) => {
    const spent = st.byCat[c] || 0;
    const pct = spent / limit;
    const forecast = day < dim && day >= 5 ? spent / day * dim : spent;
    return { catId: c, limit, spent, left: limit - spent, pct, forecast, over: spent > limit, warn: pct >= 0.8 || forecast > limit * 1.05 };
  }).sort((a, b) => b.pct - a.pct);
}

// ---------- Чистый капитал ----------
export function netWorth(S) {
  const spend = spendableBalance(S), deposits = savingsBalance(S);
  const accounts = spend + deposits;
  const goals = U.sum(S.goals || [], g => g.saved || 0);
  const pt = peopleTotals(S);
  const loans = U.sum((S.debts || []).filter(d => d.balance > 0), d => d.balance);
  return { accounts, spend, deposits, goals, owedToMe: pt.owedToMe, iOwe: pt.iOwe, loans, total: accounts + pt.owedToMe - pt.iOwe - loans };
}

// ---------- Центр уведомлений: что требует внимания прямо сейчас ----------
export function alerts(S) {
  const out = [], t = U.today();
  for (const o of overdue(S)) {
    out.push({ key: `ov:${o.ev.id}:${o.ym}`, lvl: 'bad', icon: '⏰', title: o.ev.type === 'income' ? `Не отмечено поступление: ${o.ev.title}` : `Просрочен платёж: ${o.ev.title}`, text: `${U.money(o.ev.amount)} · ${U.fmtDate(o.date)}. Если уже ${o.ev.type === 'income' ? 'пришло' : 'оплатил'} — отметь в календаре.`, route: 'cal' });
  }
  for (const o of occurrencesBetween(S, t, U.addDays(t, 1)).filter(isOpen)) {
    out.push({ key: `up:${o.ev.id}:${o.ym}`, lvl: 'warn', icon: o.ev.type === 'income' ? '💰' : '📅', title: `${o.date === t ? 'Сегодня' : 'Завтра'}: ${o.ev.title}`, text: `${o.ev.type === 'income' ? 'Поступление' : 'Платёж'} ${U.money(o.ev.amount)}`, route: 'cal' });
  }
  for (const d of (S.people || []).filter(personOpen)) {
    if (!d.due || d.due > U.addDays(t, 1)) continue;
    const late = d.due < t;
    out.push({ key: `pp:${d.id}:${d.due}:${late ? 'l' : 's'}`, lvl: late ? 'bad' : 'warn', icon: '🤝',
      title: d.dir === 'they_owe' ? `${d.name} ${late ? 'не вернул(а) долг' : 'должен(на) вернуть ' + (d.due === t ? 'сегодня' : 'завтра')}` : `${late ? 'Просрочен' : d.due === t ? 'Сегодня' : 'Завтра'} возврат долга: ${d.name}`,
      text: `${U.money(personLeft(d))}${late ? ` · срок был ${U.fmtDate(d.due)}` : ''}`, route: 'people' });
  }
  const ym = U.curYm();
  for (const b of budgetStatus(S, ym)) {
    if (!(b.pct >= 0.8)) continue;
    const c = cat(S, b.catId);
    out.push({ key: `bg:${b.catId}:${ym}:${b.over ? 100 : 80}`, lvl: b.over ? 'bad' : 'warn', icon: c?.icon || '📊', title: b.over ? `Бюджет превышен: ${c?.name}` : `Бюджет почти исчерпан: ${c?.name}`, text: `${U.money(b.spent)} из ${U.money(b.limit)} (${Math.round(b.pct * 100)}%)`, route: 'stats' });
  }
  const sts = safeToSpend(S);
  if (S.transactions.length && sts.perDay < 0) out.push({ key: `neg:${t}`, lvl: 'bad', icon: '🧯', title: 'До зарплаты не хватает денег', text: `Не хватает ${U.money(-sts.perDay * sts.days)} с учётом обязательных платежей.`, route: 'home' });
  for (const g of S.goals || []) {
    if (goalPlan(g).done) out.push({ key: `goal:${g.id}`, lvl: 'good', icon: '🎉', title: `Цель достигнута: ${g.name}`, text: `Накоплено ${U.money(g.saved)}`, route: 'goals' });
  }
  // серия дней без трат (считаем только завершённые дни)
  if (S.transactions.length) {
    const sk = noSpendStreak(S);
    const ms = [30, 14, 7, 3].find(m => sk.pastDays >= m);
    if (ms) out.push({ key: `ns:${U.addDays(t, -sk.pastDays)}:${ms}`, lvl: 'good', icon: '🔥', title: `${sk.pastDays} ${U.plural(sk.pastDays, 'день', 'дня', 'дней')} подряд без трат!`, text: 'Отличная серия — деньги остаются в кармане.', route: 'stats' });
  }
  return out;
}


// ---------- Подписки ----------
export const SUB_RE = /(подписк|yandex|яндекс плюс|кинопоиск|netflix|spotify|apple|icloud|google one|youtube|chatgpt|openai|telegram premium|ivi|okko|start|kion|megogo|steam|playstation|xbox|boosty|patreon|vk музыка|boom)/i;
export const isSubscription = (S, ev) => ev.type === 'expense' && ev.recurring && (ev.sub || ev.categoryId === 'subs' || SUB_RE.test(ev.title || ''));
export function subscriptions(S) {
  const t = U.today();
  const list = S.events.filter(ev => isSubscription(S, ev)).map(ev => {
    const next = occurrencesBetween(S, t, U.addDays(t, 40)).find(o => o.ev.id === ev.id && isOpen(o));
    const monthly = ev.every === 'year' ? ev.amount / 12 : ev.amount;
    return { ev, monthly, yearly: monthly * 12, next: next?.date || null };
  }).sort((a, b) => b.monthly - a.monthly);
  // похожие на подписку списания из истории, которых нет в календаре
  const found = detectRecurring(S).filter(x => x.categoryId === 'subs' || SUB_RE.test(x.title));
  return { list, found, monthly: U.sum(list, x => x.monthly), yearly: U.sum(list, x => x.yearly) };
}

// ---------- Копилка на сдачу (округление трат) ----------
export function roundUpPending(S) {
  const step = +S.settings.roundUp || 0;
  if (!step) return { step: 0, total: 0, count: 0 };
  const since = S.settings.roundUpSince || 0;
  let total = 0, count = 0;
  for (const tx of S.transactions) {
    if (tx.type !== 'expense' || (tx.created || 0) <= since || isFamily(acc(S, tx.accountId))) continue;
    if (cat(S, tx.categoryId)?.excluded || cat(S, tx.categoryId)?.group === 'save') continue;
    const v = txKzt(S, tx);
    const d = Math.ceil(v / step) * step - v;
    if (d > 0.5) { total += d; count++; }
  }
  return { step, total: Math.round(total), count };
}

// ---------- Челленджи экономии ----------
export const CHALLENGES = [
  { kind: 'nocat', cat: 'cafe', days: 7, icon: '☕', title: 'Неделя без кафе и доставки', text: 'Ни одной траты в «Кафе и доставка» 7 дней. Готовим дома.' },
  { kind: 'nocat', cat: 'transport', days: 7, icon: '🚶', title: 'Неделя без такси', text: 'Автобус, пешком, с друзьями — только не такси.', match: /такси|taxi|yandex go|яндекс го|indrive|uber|bolt/i },
  { kind: 'nocat', cat: 'clothes', days: 30, icon: '👕', title: 'Месяц без новой одежды', text: '30 дней не покупать одежду и обувь.' },
  { kind: 'nocat', cat: 'fun', days: 14, icon: '🎮', title: '2 недели без развлечений за деньги', text: 'Бесплатные прогулки, парки, книги.' },
  { kind: 'daily', limit: 5000, days: 7, icon: '🎯', title: 'Не больше 5 000 ₸ в день', text: 'Неделя, когда каждый день укладываешься в лимит (без обязательных платежей).' },
  { kind: 'nospend', target: 8, days: 30, icon: '🧘', title: '8 дней без трат за месяц', text: 'Дни, когда не потратил ни тенге на необязательное.' },
];
function chTxs(S, ch, from, to) {
  return S.transactions.filter(t => t.type === 'expense' && t.date >= from && t.date <= to && !isFamily(acc(S, t.accountId)) && !cat(S, t.categoryId)?.excluded);
}
export function challengeStatus(S, ch) {
  const t = U.today();
  const end = U.addDays(ch.start, ch.days - 1);
  const to = t < end ? t : end;
  const passed = Math.max(0, Math.min(ch.days, U.daysBetween(ch.start, to) + 1));
  const finished = t > end;
  const r = { end, passed, left: Math.max(0, ch.days - passed), progress: passed / ch.days, failed: false, done: false, saved: 0, note: '' };
  const tpl = CHALLENGES.find(x => x.kind === ch.kind && (x.cat || '') === (ch.cat || '') && (x.limit || 0) === (ch.limit || 0)) || {};
  const list = chTxs(S, ch, ch.start, to);
  if (ch.kind === 'nocat') {
    const re = tpl.match;
    const isHit = x => re ? re.test(`${x.note || ''} ${x.merchant || ''}`) : x.categoryId === ch.cat;
    const hits = list.filter(isHit);
    if (hits.length) { r.failed = true; r.note = `Сорвался ${U.fmtDate(hits[0].date)}: ${hits[0].note || hits[0].merchant || catName(S, hits[0].categoryId)}`; }
    // сколько обычно уходит на это за такой же срок (по последним 90 дням до старта)
    const before = chTxs(S, ch, U.addDays(ch.start, -90), U.addDays(ch.start, -1)).filter(isHit);
    r.saved = U.sum(before, x => txKzt(S, x)) / 90 * passed;
  } else if (ch.kind === 'daily') {
    let ok = 0, lastBad = null;
    for (let i = 0; i < passed; i++) {
      const d = U.addDays(ch.start, i);
      const sp = U.sum(list.filter(x => x.date === d && cat(S, x.categoryId)?.group === 'want'), x => txKzt(S, x));
      if (sp <= ch.limit) ok++; else lastBad = d;
    }
    r.ok = ok;
    if (lastBad) { r.failed = true; r.note = `${U.fmtDate(lastBad)} вышел за лимит`; }
    r.progress = ok / ch.days;
  } else if (ch.kind === 'nospend') {
    let ok = 0;
    for (let i = 0; i < passed; i++) {
      const d = U.addDays(ch.start, i);
      if (d === t) continue; // сегодняшний день ещё не закончился
      if (!list.some(x => x.date === d && cat(S, x.categoryId)?.group === 'want')) ok++;
    }
    r.ok = ok; r.progress = Math.min(1, ok / ch.target);
    if (ok >= ch.target) r.done = true;
    else if (finished) r.failed = true;
    r.note = `${ok} из ${ch.target} дней без трат`;
    return r;
  }
  if (finished && !r.failed) r.done = true;
  return r;
}

// ---------- Дни без трат и ритм трат ----------
// С какого дня ведётся учёт: дни раньше не считаются «днями без трат»
export function trackingStart(S) {
  let min = null;
  for (const t of S.transactions) {
    if (isFamily(acc(S, t.accountId))) continue;
    if (!min || t.date < min) min = t.date;
  }
  const ob = S.settings.startDate;
  if (ob && S.settings.startManual) return ob;
  if (ob && (!min || ob < min)) min = ob;
  return min || U.today();
}
// Подробно по каждому дню периода. Траты — как в статистике: без переводов, накоплений и долгов
export function dayStats(S, from, to) {
  const t = U.today(), start = trackingStart(S);
  const st = rangeStats(S, from, to);
  const days = [];
  for (let d = from; d <= to; d = U.addDays(d, 1)) {
    const spent = st.byDay[d] || 0;
    const tracked = d >= start && d <= t;
    days.push({ date: d, spent, tracked, future: d > t, today: d === t, zero: tracked && spent < 0.5, before: d < start });
  }
  const tracked = days.filter(x => x.tracked);
  // сегодняшний день ещё не закончился — в «дни без трат» его не записываем, пока он не прошёл
  const done = tracked.filter(x => !x.today || x.spent >= 0.5);
  const zero = done.filter(x => x.zero);
  const active = tracked.filter(x => x.spent >= 0.5);
  const max = active.reduce((m, x) => (!m || x.spent > m.spent ? x : m), null);
  const total = U.sum(tracked, x => x.spent);
  return {
    days, st, start,
    trackedDays: done.length || tracked.length,
    zeroDays: zero.length, activeDays: active.length,
    avgDay: total / Math.max(1, done.length || tracked.length),
    avgActive: active.length ? total / active.length : 0,
    max,
  };
}
// Серии дней без трат: текущая (включая сегодня, если пока ничего не потрачено) и лучшая
export function noSpendStreak(S) {
  const t = U.today(), start = trackingStart(S);
  const from = U.addDays(t, -365) > start ? U.addDays(t, -365) : start;
  const st = rangeStats(S, from, t);
  let best = 0, run = 0;
  for (let d = from; d <= t; d = U.addDays(d, 1)) {
    if ((st.byDay[d] || 0) < 0.5) { run++; if (d !== t) best = Math.max(best, run); } else run = 0;
  }
  const todayClean = (st.byDay[t] || 0) < 0.5;
  // текущая: дни подряд без трат, заканчивая вчера (+ сегодня, если пока чисто)
  let cur = 0;
  for (let d = U.addDays(t, -1); d >= start && (st.byDay[d] || 0) < 0.5; d = U.addDays(d, -1)) cur++;
  const current = cur + (todayClean ? 1 : 0);
  return { current, pastDays: cur, best: Math.max(best, current), todayClean, start };
}
// Средние траты по дням недели (Пн..Вс) за последние n дней учёта
export function weekdayPattern(S, n = 90) {
  const t = U.today(), start = trackingStart(S);
  const to = U.addDays(t, -1);
  let from = U.addDays(t, -n);
  if (from < start) from = start;
  const sum = [0, 0, 0, 0, 0, 0, 0], cnt = [0, 0, 0, 0, 0, 0, 0];
  if (from > to) return { avg: sum, days: 0 };
  const st = rangeStats(S, from, to);
  let days = 0;
  for (let d = from; d <= to; d = U.addDays(d, 1)) {
    const w = (U.parseYmd(d).getDay() + 6) % 7;
    sum[w] += st.byDay[d] || 0; cnt[w]++; days++;
  }
  return { avg: sum.map((s, i) => cnt[i] ? s / cnt[i] : 0), days };
}
// Где чаще всего тратишь (по магазинам/получателям)
export function topMerchants(S, from, to, n = 6) {
  const st = rangeStats(S, from, to);
  const g = {};
  for (const tx of st.txs) {
    if (tx.type !== 'expense' || cat(S, tx.categoryId)?.group === 'save') continue;
    const name = storeName(tx) || catName(S, tx.categoryId);
    const k = normalizeMerchant(name) || name;
    const x = (g[k] ||= { name: U.cap(String(name)), sum: 0, count: 0, catId: tx.categoryId });
    x.sum += txKzt(S, tx); x.count++;
  }
  return Object.values(g).sort((a, b) => b.sum - a.sum).slice(0, n);
}
// Обычные траты по категориям за такой же отрезок месяца (среднее прошлых 3 месяцев, с поправкой на прошедшие дни)
export function usualByCat(S, ym) {
  const avg = avgMonthly(S, 3);
  if (!avg || avg.months < 1) return null;
  const [y, m] = ym.split('-').map(Number);
  const dim = U.daysInMonth(y, m);
  const k = ym === U.curYm() ? (+U.today().slice(8)) / dim : 1;
  const out = {};
  for (const [c, v] of Object.entries(avg.byCat)) out[c] = v * k;
  return { byCat: out, spending: avg.spending * k, k, months: avg.months };
}


// ---------- Раскладка выписки по счетам, календарю, кредитам и долгам ----------
const words = s => String(s || '').toLowerCase().replace(/[^a-zа-яё0-9 ]/gi, ' ').split(/\s+/).filter(w => w.length >= 3 && !/^(kaspi|оплата|платеж|платёж|перевод|покупка|покупки|переводы|платежи|ип|тоо|ооо)$/.test(w));
const nameMatch = (a, b) => { const A = words(a), B = words(b); return A.some(w => B.some(x => x.startsWith(w.slice(0, 5)) || w.startsWith(x.slice(0, 5)))); };
const createdYmd = x => x?.created ? U.ymd(new Date(x.created)) : '2000-01-01';
// Для каждой новой операции: куда она ещё «ложится». t._route = [{ kind, label, ... }]
export function routeImport(S, txs) {
  const used = new Set();
  for (const t of txs) {
    t._route = [];
    if (t._dup) continue;
    const ta = acc(S, t.accountId), to = acc(S, t.toAccountId);
    if (t.type === 'transfer') {
      if (isDeposit(to)) t._route.push({ kind: 'info', label: `🐷 в копилку «${to.name}»` });
      else if (isDeposit(ta)) t._route.push({ kind: 'info', label: `🐷 из копилки «${ta.name}»` });
      else if (to && accCur(to) !== accCur(ta)) t._route.push({ kind: 'info', label: `💱 на счёт «${to.name}»: ${fmtCur(t.toAmount, accCur(to))}` });
      else if (to) t._route.push({ kind: 'info', label: `↪ на «${to.name}»` });
      continue;
    }
    const v = txKzt(S, t);
    // 1) платёж или поступление из календаря (подписки, коммуналка, кредит, зарплата)
    const occ = occurrencesBetween(S, U.addDays(t.date, -7), U.addDays(t.date, 7))
      .filter(o => isOpen(o) && o.ev.type === t.type && !used.has(o.ev.id + o.ym) && Math.abs(o.ev.amount - v) <= Math.max(50, o.ev.amount * 0.03));
    const score = o => (nameMatch(o.ev.title, `${t.merchant} ${t.note}`) ? 4 : 0) + (o.ev.categoryId === t.categoryId ? 2 : 0) + (Math.abs(o.ev.amount - v) < 1 ? 1 : 0) - Math.abs(U.daysBetween(o.date, t.date)) / 10;
    const best = occ.filter(o => score(o) >= 1 || occ.length === 1).sort((a, b) => score(b) - score(a))[0];
    if (best) {
      used.add(best.ev.id + best.ym);
      t._route.push({ kind: 'event', id: best.ev.id, ym: best.ym, label: `📅 ${t.type === 'income' ? 'поступление' : 'платёж'} «${best.ev.title}» за ${U.fmtMonth(best.ym).toLowerCase()} — отмечу` });
      const d = best.ev.debtId && S.debts.find(x => x.id === best.ev.debtId);
      if (d) t._route.push({ kind: 'info', label: `🏦 уменьшу остаток «${d.name}»` });
      continue;
    }
    // 2) кредит без календаря
    if (t.type === 'expense' && (t.categoryId === 'credit' || /кредит|рассрочк|kaspi red|погашени|займ/i.test(`${t.merchant} ${t.op}`))) {
      const open = S.debts.filter(d => d.balance > 0 && t.date >= createdYmd(d));
      const d = open.find(x => nameMatch(x.name, `${t.merchant} ${t.note}`)) || (open.length === 1 ? open[0] : null);
      if (d) { t._route.push({ kind: 'debt', id: d.id, label: `🏦 платёж по «${d.name}» — уменьшу остаток` }); continue; }
    }
    // 3) долг другу / от друга
    if (/p2p_out|p2p_in|other_inc|other_exp/.test(t.categoryId || '')) {
      const dir = t.type === 'expense' ? 'i_owe' : 'they_owe';
      const p = (S.people || []).find(x => x.dir === dir && personOpen(x) && t.date >= x.date && v <= personLeft(x) + 1 && nameMatch(x.name, `${t.merchant} ${t.note}`));
      if (p && !used.has('p' + p.id)) { used.add('p' + p.id); t._route.push({ kind: 'person', id: p.id, label: `🤝 ${dir === 'i_owe' ? 'возврат долга' : 'вернул(а) долг'}: ${p.name}` }); continue; }
    }
    if (t.categoryId === 'subs') t._route.push({ kind: 'info', label: '🔁 подписка' });
    else if (t.categoryId === 'interest') t._route.push({ kind: 'info', label: '📈 проценты по депозиту' });
  }
  return txs;
}
