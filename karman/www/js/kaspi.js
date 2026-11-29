// Импорт из Kaspi: PDF-выписка и текст уведомлений
import * as U from './util.js';
import * as F from './finance.js';

const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
let pdfjsP = null;

function loadPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (!pdfjsP) {
    pdfjsP = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = PDFJS + 'pdf.min.js';
      s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; res(window.pdfjsLib); };
      s.onerror = () => { pdfjsP = null; rej(new Error('Не удалось загрузить модуль чтения PDF. При первом импорте нужен интернет.')); };
      document.head.append(s);
    });
  }
  return pdfjsP;
}

// Достаём текст PDF построчно (склеиваем кусочки с одинаковой высотой)
export async function pdfLines(file) {
  const lib = await loadPdfJs();
  const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const lines = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const tc = await page.getTextContent();
    const rows = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim()) continue;
      const x = it.transform[4], y = it.transform[5];
      let row = rows.find(r => Math.abs(r.y - y) < 3);
      if (!row) { row = { y, items: [] }; rows.push(row); }
      row.items.push({ x, s: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) lines.push(r.items.sort((a, b) => a.x - b.x).map(i => i.s).join(' ').replace(/\s+/g, ' ').trim());
  }
  return lines;
}

const toYmd = s => { const [d, m, y] = s.split('.'); return `${y.length === 2 ? '20' + y : y}-${m}-${d}`; };
const OPS = ['Покупки', 'Покупка', 'Пополнения', 'Пополнение', 'Переводы', 'Перевод', 'Снятия', 'Снятие', 'Платежи', 'Платеж', 'Платёж', 'Разное', 'Возврат', 'Оплата', 'Погашение'];
// Строка выписки Kaspi Gold: «21.11.26 - 2 500,00 ₸ Покупка Magnum»
const ROW = /^(\d{2}\.\d{2}\.\d{2,4})\s+([+\-−–])\s*([\d\s ]*\d[.,]\d{2})\s*₸?\s*(.*)$/;

// Чья выписка: карта (Kaspi Gold) или депозит — по заголовку первых строк
export function statementKind(lines) {
  // смотрим только шапку — до первой строки с операцией (в операциях бывает «С Kaspi Gold»)
  const first = lines.findIndex(l => ROW.test(l.replace(/\u00a0/g, ' ').trim()));
  const head = lines.slice(0, first < 0 ? 40 : Math.min(first, 40)).join(' ').toLowerCase();
  if (/(выписка|справка)[^.]{0,40}kaspi\s*gold/.test(head)) return 'card';
  if (/(выписка|справка)[^.]{0,60}(депозит|вклад)|kaspi\s*депозит|номер депозита|депозит\s*№|сберегательн|накопительн/.test(head)) return 'deposit';
  return 'card';
}

export function parseKaspiLines(lines) {
  const rows = [];
  let balance = null;
  const kind = statementKind(lines);
  for (const raw of lines) {
    const line = raw.replace(/ /g, ' ').trim();
    const b = line.match(/(?:Доступно|Остаток|Баланс|Сумма (?:депозита|вклада)|Сумма на депозите)\s*(?:на)?\s*(\d{2}\.\d{2}\.\d{2,4})\s*:?\s*([+\-−]?\s*[\d\s]*\d[.,]\d{2})/i);
    if (b) balance = { date: toYmd(b[1]), amount: U.parseAmount(b[2]) };
    const m = line.match(ROW);
    if (!m) continue;
    const rest = m[4].trim();
    const op = OPS.find(o => rest.toLowerCase().startsWith(o.toLowerCase())) || rest.split(' ')[0] || '';
    rows.push({ date: toYmd(m[1]), sign: m[2] === '+' ? 1 : -1, amount: U.parseAmount(m[3]), op, details: rest.slice(op.length).trim() });
  }
  return { rows, balance, kind };
}

// Превращаем строку выписки в операцию приложения
export function mapRow(S, r, accountId = 'kaspi') {
  const d = r.details || '';
  const low = (r.op + ' ' + d).toLowerCase();
  const tx = {
    id: U.uid(), date: r.date, amount: Math.abs(r.amount), accountId, source: 'kaspi',
    merchant: d || r.op, note: '', op: r.op, created: Date.now(),
    hash: `${r.date}|${r.sign * Math.abs(r.amount)}|${F.normalizeMerchant(d)}`,
  };
  const self = F.acc(S, accountId);
  if (F.isDeposit(self)) {
    // выписка самого депозита: проценты — доход, пополнение — с карты в копилку, снятие — из копилки на карту
    const card = /наличн/i.test(low) && F.acc(S, 'cash') ? 'cash' : (F.acc(S, 'kaspi') ? 'kaspi' : S.accounts.find(a => !F.isDeposit(a) && !F.isFamily(a))?.id);
    if (r.sign > 0 && /вознагражд|капитализ|начислен|процент|доход/i.test(low)) {
      Object.assign(tx, { type: 'income', categoryId: 'interest', merchant: 'Проценты по депозиту', depositDir: 'interest' });
    } else if (r.sign < 0 && /налог|комисси|штраф/i.test(low)) {
      Object.assign(tx, { type: 'expense', categoryId: 'other_exp' });
    } else if (r.sign > 0) {
      Object.assign(tx, { type: 'transfer', categoryId: null, accountId: card, toAccountId: self.id, depositDir: 'in', merchant: 'В копилку' + (d ? ' · ' + d : '') });
    } else {
      Object.assign(tx, { type: 'transfer', categoryId: null, accountId: self.id, toAccountId: card, depositDir: 'out', merchant: 'Из копилки' + (d ? ' · ' + d : '') });
    }
    return tx;
  }
  // покупка/продажа валюты — перевод на валютный счёт (если он есть и известен курс)
  const fxM = low.match(/(покупк|обмен|конверт|продаж)\S*\s+(?:\S+\s+)?(?:валют|usd|доллар|eur|евро|rub|рубл)|валютн\S* сч|(usd|eur|rub)\b/i);
  if (fxM && self && !F.isDeposit(self)) {
    const want = /usd|доллар|\$/i.test(low) ? 'USD' : /eur|евро|€/i.test(low) ? 'EUR' : /rub|рубл|₽/i.test(low) ? 'RUB' : null;
    const cur = F.accCur(self);
    const fxAcc = S.accounts.find(a => !F.isFamily(a) && !a.hidden && F.accCur(a) !== cur && (!want || F.accCur(a) === want));
    const r1 = F.accRate(S, self), r2 = fxAcc ? F.accRate(S, fxAcc) : 0;
    if (fxAcc && r1 && r2) {
      const other = Math.round(Math.abs(r.amount) * r1 / r2 * 100) / 100;
      if (r.sign < 0) Object.assign(tx, { type: 'transfer', categoryId: null, toAccountId: fxAcc.id, toAmount: other, merchant: `Покупка валюты → ${fxAcc.name}` });
      else Object.assign(tx, { type: 'transfer', categoryId: null, accountId: fxAcc.id, amount: other, toAccountId: accountId, toAmount: Math.abs(r.amount), merchant: `Продажа валюты ← ${fxAcc.name}` });
      return tx;
    }
  }
  const deposit = /депозит|копилк/i.test(d + ' ' + r.op);
  const dep = deposit ? F.depositAcc(S) : null;
  if (dep && /вознагражд|начислен|процент/i.test(low) && r.sign > 0) {
    // проценты по депозиту — доход, зачисляется на сам депозит
    tx.type = 'income'; tx.categoryId = 'interest'; tx.accountId = dep.id; tx.merchant = 'Проценты по депозиту'; tx.depositDir = 'interest';
  } else if (dep && dep.id !== accountId) {
    // есть счёт-копилка: пополнение депозита — перевод в копилку, снятие — перевод обратно
    tx.type = 'transfer'; tx.categoryId = null;
    // «Пополнение депозита» — деньги ушли с карты, хотя слово «пополнение» обычно означает приход
    const into = /(пополнени\S*|перевод\S*|зачислени\S*)\s+(\S+\s+){0,2}(на\s+)?(kaspi\s+)?(депозит|копилк)|на\s+(kaspi\s+)?(депозит|копилк)|в\s+копилку/i.test(low);
    const outOf = /(с|из)\s+(kaspi\s+)?(депозит|копилк)|сняти\S*\s+(с\s+)?(депозит|копилк)/i.test(low);
    if (outOf ? false : into || r.sign < 0) { tx.toAccountId = dep.id; tx.depositDir = 'in'; tx.merchant = 'В копилку: ' + dep.name; }
    else { tx.accountId = dep.id; tx.toAccountId = accountId; tx.depositDir = 'out'; tx.merchant = 'Из копилки: ' + dep.name; }
  } else if (/сняти/i.test(r.op) && r.sign < 0 && F.acc(S, 'cash')) {
    tx.type = 'transfer'; tx.toAccountId = 'cash'; tx.categoryId = null; tx.merchant = 'Снятие наличных' + (d ? ' · ' + d : '');
  } else if (r.sign > 0) {
    tx.type = 'income';
    if (deposit) tx.categoryId = 'own_in';
    else if (/возврат|кэшбэк|кешбэк|cashback|бонус/i.test(low)) tx.categoryId = 'cashback';
    else if (F.ruleFor(S, d) && F.cat(S, F.ruleFor(S, d))?.type === 'income') tx.categoryId = F.ruleFor(S, d);
    else if (/перевод/i.test(r.op)) tx.categoryId = F.guessCategory(S, d, 'income') === 'other_inc' ? 'p2p_in' : F.guessCategory(S, d, 'income');
    else tx.categoryId = F.guessCategory(S, low, 'income');
  } else {
    tx.type = 'expense';
    const rule = F.ruleFor(S, d);
    if (rule && F.cat(S, rule)?.type === 'expense') tx.categoryId = rule;
    else if (deposit) tx.categoryId = 'savings';
    else if (/kaspi red|рассрочк|кредит|погашени/i.test(low)) tx.categoryId = 'credit';
    else if (F.SUB_RE.test(d)) tx.categoryId = 'subs';
    else if (/перевод/i.test(r.op)) tx.categoryId = 'p2p_out';
    else tx.categoryId = F.guessCategory(S, d || low, 'expense');
  }
  return tx;
}

// Помечаем дубли: точное совпадение с уже импортированным или похожая ручная операция
export function markDuplicates(S, txs) {
  const hashes = new Set(S.transactions.map(t => t.hash).filter(Boolean));
  const pair = t => [t.accountId, t.toAccountId].sort().join('|');
  const seen = [];
  for (const t of txs) {
    if (hashes.has(t.hash)) { t._dup = 'exact'; continue; }
    if (t.type === 'transfer') {
      // один и тот же перевод мог прийти из выписки карты, выписки депозита или уведомления
      const same = x => x.type === 'transfer' && pair(x) === pair(t) && Math.abs((x.amount || 0) - t.amount) < 1 && Math.abs(U.daysBetween(x.date, t.date)) <= 1;
      if (S.transactions.some(same) || seen.some(same)) { t._dup = 'exact'; continue; }
      seen.push(t);
      continue;
    }
    if (t.depositDir === 'interest' && S.transactions.some(x => x.categoryId === 'interest' && x.accountId === t.accountId && Math.abs(x.amount - t.amount) < 1 && Math.abs(U.daysBetween(x.date, t.date)) <= 1)) { t._dup = 'exact'; continue; }
    const near = S.transactions.find(x => x.source !== 'kaspi' && x.type === t.type && x.accountId === t.accountId && Math.abs(x.amount - t.amount) < 1 && Math.abs(U.daysBetween(x.date, t.date)) <= 1);
    if (near) t._dup = 'near';
  }
  return txs;
}

// Текст уведомлений/SMS (можно вставить сразу несколько строк)
const MONEY_RE = /([+\-−]?\s*\d[\d\s ]*(?:[.,]\d{1,2})?)\s*(?:₸|тг|kzt|тенге)\.?/gi;
const BAL_RE = /(доступно|доступный|баланс|остаток|қолжетімді|қалдық|available|balance)[^\d+\-−]{0,12}$/i;
// Название без сумм и хвоста «Доступно …» (в уведомлениях Kaspi бывает остаток карты без слова «Доступно»)
export function cleanDetails(s) {
  return String(s || '').split(/(Доступно|Доступный|Баланс|Остаток|Қолжетімді|Available|Balance)/i)[0]
    .replace(MONEY_RE, ' ').replace(/\s+/g, ' ').replace(/^[\s.,:;—-]+|[\s.,:;—-]+$/g, '').replace(/^kaspi(\.kz)?\.?\s+/i, '').replace(/^(от|в|на)\s+/i, '').trim();
}

// Текст уведомлений/SMS (можно вставить сразу несколько строк)
export function parsePushText(S, text) {
  const out = [];
  const lines = String(text).split(/\n+/).map(l => l.replace(/ /g, ' ').trim()).filter(Boolean);
  for (const line of lines) {
    // сумма операции — первая сумма, перед которой нет слов «Доступно/Остаток/Баланс» (иначе это остаток карты)
    const all = [...line.matchAll(MONEY_RE)].filter(x => !BAL_RE.test(line.slice(Math.max(0, x.index - 25), x.index)));
    const m = all.find(x => /^\s*[+\-−]/.test(x[1])) || all[0];
    if (!m) continue;
    const amount = Math.abs(U.parseAmount(m[1]));
    if (!(amount > 0)) continue;
    const plus = /^\s*\+/.test(m[1]) || (!/^\s*[\-−]/.test(m[1]) && /(пополнени|получил|поступ|зачисл|перевел[аи]? вам|вам перевел|возврат|кэшбэк|зарплат|перевод[^.]{0,40}\sот\s)/i.test(line));
    const opM = line.match(/(Покупк[аи]|Перевод[ы]?|Пополнени[ея]|Снятие|Платеж|Платёж|Оплата|Возврат)/i);
    const op = opM ? U.cap(opM[1].toLowerCase()) : (plus ? 'Пополнение' : 'Покупка');
    let details = cleanDetails(line.slice(m.index + m[0].length));
    if (!details) {
      // текст до суммы: «Перевод на карту …» оставляем целиком, иначе убираем слово операции
      const pre = cleanDetails(line.slice(0, m.index));
      const rest = pre.replace(opM?.[0] || '', '').trim();
      details = /^(на|в|по|с)\s/i.test(rest) || !rest ? pre : cleanDetails(rest);
    }
    const dm = line.match(/(\d{2}\.\d{2}\.\d{2,4})/);
    out.push(mapRow(S, { date: dm ? toYmd(dm[1]) : U.today(), sign: plus ? 1 : -1, amount, op, details }));
  }
  return out;
}

// Уведомление банка, пойманное Android-приложением: {pkg, app, title, text, ts}
const OPERATION_RE = /(покупк|оплат|перевод|перевел|пополнен|сняти|плат[её]ж|списан|зачислен|поступ|возврат|получен|отправлен|вознагражд|начислен)/i;
const PROMO_RE = /(скидк|акци|розыгрыш|предлож|одобрен|доступен кредит|лимит до|выиграй|успей|подарок|промокод)/i;
export function parseNotification(S, it) {
  const full = `${it.title || ''}\n${it.text || ''}`;
  if (!OPERATION_RE.test(full) || PROMO_RE.test(full)) return null;
  const line = `${it.title || ''}. ${it.text || ''}`.replace(/\s*\n+\s*/g, ' ');
  const tx = parsePushText(S, line)[0];
  if (!tx) return null;
  if (it.ts) {
    const d = new Date(it.ts);
    tx.date = U.ymd(d);
    tx.time = `${U.pad(d.getHours())}:${U.pad(d.getMinutes())}`;
  }
  tx.hash = `${tx.date}|${tx.type === 'income' ? '' : '-'}${tx.amount}|${F.normalizeMerchant(tx.merchant)}`;
  return tx;
}
