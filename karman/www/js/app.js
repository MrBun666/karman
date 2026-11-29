// Интерфейс приложения
import { S, loadState, save, saveNow, replaceState } from './state.js';
import * as U from './util.js';
import * as F from './finance.js';
import * as K from './kaspi.js';
import * as AI from './ai.js';
import { LESSONS } from './lessons.js';
import * as N from './native.js';

const APP = self.APP_NAME || 'Карман';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = U.esc, money = U.money;
const ui = { repKind: 'week', repDate: U.today(), txMonth: U.curYm(), calMonth: U.curYm(), calDay: U.today(), statsMonth: U.curYm(), txFilter: 'all', txSearch: '', chatBusy: false, debtExtra: null, priceQ: '', priceTab: 'receipts', peopleTab: 'they_owe', showSav: false };
let swReg = null, updating = false, hiddenAt = 0, locked = false;

// ============ Общие элементы ============
function toast(text, action) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) el.querySelector('button').onclick = () => { action.fn(); el.remove(); };
  $('#toast-root').append(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, action ? 6000 : 2800);
}

const sheets = [];
let ignorePops = 0;
function sheet(html, { title = '', onMount, full = false, cls = '' } = {}) {
  const w = document.createElement('div');
  w.className = 'sheet-wrap';
  w.innerHTML = `<div class="sheet-bg"></div><div class="sheet ${full ? 'full' : ''} ${cls}"><div class="sheet-head"><div class="sheet-handle"></div>${title ? `<h3>${esc(title)}</h3>` : '<span></span>'}<button class="sheet-x" type="button" aria-label="Закрыть">✕</button></div><div class="sheet-body">${html}</div></div>`;
  document.body.append(w);
  document.body.classList.add('noscroll');
  const close = (fromNav = false) => {
    const i = sheets.indexOf(close);
    if (i < 0) return;
    sheets.splice(i, 1);
    w.classList.remove('open');
    setTimeout(() => w.remove(), 220);
    if (!sheets.length) document.body.classList.remove('noscroll');
    // «назад» в истории откладываем: если сразу откроется следующее окно (вопрос → форма), оно займёт этот шаг
    if (!fromNav) { pendingBack++; setTimeout(flushBack, 0); }
  };
  w.querySelector('.sheet-bg').onclick = () => close();
  w.querySelector('.sheet-x').onclick = () => close();
  sheets.push(close);
  if (pendingBack > 0) pendingBack--; else history.pushState({ sheet: true }, '');
  requestAnimationFrame(() => w.classList.add('open'));
  onMount?.(w.querySelector('.sheet-body'), close);
  return close;
}
let pendingBack = 0;
function flushBack() {
  while (pendingBack > 0) { pendingBack--; ignorePops++; history.back(); }
}
window.addEventListener('popstate', () => {
  if (ignorePops > 0) { ignorePops--; return; }
  if (sheets.length) sheets[sheets.length - 1](true);
});
const closeAllSheets = () => [...sheets].reverse().forEach(c => c(true));

function ask(title, text, ok = 'Да', danger = false) {
  return new Promise(res => {
    let done = false;
    const close = sheet(`<p class="muted">${text}</p><div class="actions"><button class="btn ghost grow" data-no type="button">Отмена</button><button class="btn ${danger ? 'danger' : 'primary'} grow" data-yes type="button">${esc(ok)}</button></div>`, {
      title, onMount(r, c) {
        r.querySelector('[data-yes]').onclick = () => { done = true; c(); res(true); };
        r.querySelector('[data-no]').onclick = () => { done = true; c(); res(false); };
      },
    });
    const obs = setInterval(() => { if (!sheets.includes(close)) { clearInterval(obs); if (!done) res(false); } }, 300);
  });
}

function loading(text) {
  const w = document.createElement('div');
  w.className = 'loading';
  w.innerHTML = `<div class="loading-box"><div class="spinner"></div><div class="lt">${esc(text)}</div></div>`;
  document.body.append(w);
  return { close: () => w.remove(), set: t => { w.querySelector('.lt').textContent = t; } };
}

function pickFile(accept) {
  return new Promise(res => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept;
    i.onchange = () => res(i.files[0] || null);
    i.click();
  });
}

function md(t) {
  const inline = s => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  let html = '', list = null;
  for (const raw of esc(t).split('\n')) {
    const l = raw.trim();
    const li = l.match(/^([-•*]|\d+[.)])\s+(.*)/);
    if (li) {
      const tag = /\d/.test(li[1]) ? 'ol' : 'ul';
      if (list !== tag) { if (list) html += `</${list}>`; html += `<${tag}>`; list = tag; }
      html += `<li>${inline(li[2])}</li>`; continue;
    }
    if (list) { html += `</${list}>`; list = null; }
    if (!l) continue;
    const h = l.match(/^#{1,4}\s+(.*)/);
    html += h ? `<p><b>${inline(h[1])}</b></p>` : `<p>${inline(l)}</p>`;
  }
  if (list) html += `</${list}>`;
  return html;
}

const kfmt = n => {
  const a = Math.abs(n), sg = n < 0 ? '−' : '';
  const r1 = x => (Math.round(x * 10) / 10).toString().replace('.', ',');
  return sg + (a >= 1e6 ? r1(a / 1e6) + 'м' : a >= 10000 ? Math.round(a / 1000) + 'к' : a >= 1000 ? r1(a / 1000) + 'к' : Math.round(a));
};
const fv = (f, n) => f.elements[n]?.value ?? '';
const fc = (f, n) => !!f.elements[n]?.checked;
const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

function catChips(type, selected, name = 'cat') {
  return `<div class="catgrid">${S.categories.filter(c => c.type === type && (!c.hidden || c.id === selected)).map(c => `<label class="catchip"><input type="radio" name="${name}" value="${c.id}" ${c.id === selected ? 'checked' : ''}><span><i>${c.icon}</i>${esc(c.name)}</span></label>`).join('')}</div>`;
}
function accChips(name, selected, except) {
  return `<div class="chips">${S.accounts.filter(a => a.id !== except && !F.isFamily(a) && (!a.hidden || a.id === selected)).map(a => `<label class="pill"><input type="radio" name="${name}" value="${a.id}" ${a.id === selected ? 'checked' : ''}><span>${a.icon} ${esc(a.name)}</span></label>`).join('')}</div>`;
}
function catSelect(type, selected, attrs = '') {
  return `<select ${attrs}>${S.categories.filter(c => c.type === type).map(c => `<option value="${c.id}" ${c.id === selected ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('')}</select>`;
}
const monthSwitch = (key) => `<div class="mswitch"><button data-a="month" data-k="${key}" data-d="-1" aria-label="Предыдущий месяц">‹</button><b>${U.fmtMonth(ui[key])}</b><button data-a="month" data-k="${key}" data-d="1" aria-label="Следующий месяц">›</button></div>`;
const bar = (p, cls = '') => `<div class="bar ${cls}"><i style="width:${Math.round(U.clamp(p, 0, 1) * 100)}%"></i></div>`;

function txTitle(t) { return t.note || t.merchant || (t.type === 'transfer' ? 'Перевод между счетами' : F.catName(S, t.categoryId)); }
// Сумма счёта в его валюте + «≈ в основной», если валюты разные
function accAmt(a, amount) {
  const c = F.accCur(a);
  if (c === F.base(S)) return money(amount);
  const r = F.accRate(S, a);
  return `${F.fmtCur(amount, c)}${r ? `<span class="eq">≈ ${money(amount * r)}</span>` : ''}`;
}
function txRow(t) {
  const c = F.cat(S, t.categoryId), a = F.acc(S, t.accountId);
  const isT = t.type === 'transfer';
  const sub = isT ? `${a?.name || ''} → ${F.acc(S, t.toAccountId)?.name || ''}` : `${c?.name || 'Без категории'} · ${a?.name || ''}`;
  return `<div class="tx" data-a="tx-edit" data-id="${t.id}">
    <div class="ic">${isT ? '🔄' : (c?.icon || '•')}</div>
    <div class="grow min0"><div class="t1">${esc(txTitle(t))}</div><div class="sub">${esc(sub)}${t.items?.length ? ` · 🧾 ${t.items.length}` : ''}</div></div>
    <div class="amt ${t.type === 'income' ? 'pos' : isT ? 'muted' : ''}">${t.type === 'income' ? '+' : isT ? '' : '−'}${F.fmtCur(t.amount, F.accCur(a))}${isT && t.toAmount != null && F.accCur(F.acc(S, t.toAccountId)) !== F.accCur(a) ? `<div class="small muted">→ ${F.fmtCur(t.toAmount, F.accCur(F.acc(S, t.toAccountId)))}</div>` : F.accCur(a) !== F.base(S) && !isT ? `<span class="eq">≈ ${money(F.txKzt(S, t))}</span>` : ''}</div></div>`;
}
function occRow(o, withDate = true) {
  const ev = o.ev, c = F.cat(S, ev.categoryId);
  const paid = !!o.paidTx, late = !paid && !o.skipped && o.date < U.today();
  const inc = ev.type === 'income';
  return `<div class="occ ${paid ? 'paid' : ''} ${late ? 'late' : ''} ${o.skipped ? 'skipped' : ''}" data-a="occ" data-id="${ev.id}" data-ym="${o.ym}">
    <div class="ic">${c?.icon || '📌'}</div>
    <div class="grow min0"><div class="t1">${esc(ev.title)}${ev.recurring ? ' <span class="rep" title="На постоянку">🔁</span>' : ''}</div>
    <div class="sub">${withDate ? U.fmtDateRel(o.date) : ''}${ev.months ? `${withDate ? ' · ' : ''}${o.index}/${ev.months}` : ''}${late ? ' · просрочено' : ''}${paid ? ' · оплачено' : ''}${o.skipped ? ' · пропуск' : ''}</div></div>
    <div class="amt ${inc ? 'pos' : ''}">${inc ? '+' : ''}${money(ev.amount)}</div>
    ${!paid && !o.skipped ? `<button class="btn-mini" data-a="occ-pay" data-id="${ev.id}" data-ym="${o.ym}">${inc ? 'Пришло' : 'Оплачено'}</button>` : paid ? '<span class="okmark">✓</span>' : ''}
  </div>`;
}

// ============ Экраны ============
const ROUTES = {
  home: { title: APP, tab: 'home', render: vHome },
  tx: { title: 'Операции', tab: 'tx', render: vTx },
  cal: { title: 'Календарь', tab: 'cal', render: vCal },
  chat: { title: 'ИИ-помощник', tab: 'chat', render: vChat },
  more: { title: 'Ещё', tab: 'more', render: vMore },
  goals: { title: 'Цели', tab: 'more', back: 'more', render: vGoals },
  debts: { title: 'Кредиты', tab: 'more', back: 'more', render: vDebts },
  stats: { title: 'Аналитика', tab: 'more', back: 'more', render: vStats },
  reports: { title: 'Отчёты', tab: 'more', back: 'home', render: vReports },
  prices: { title: 'Чеки и цены', tab: 'more', back: 'more', render: vPrices },
  learn: { title: 'Финграмотность', tab: 'more', back: 'more', render: vLearn },
  import: { title: 'Импорт', tab: 'more', back: 'more', render: vImport },
  settings: { title: 'Настройки', tab: 'more', back: 'more', render: vSettings },
  people: { title: 'Долги', tab: 'more', back: 'more', render: vPeople },
  inbox: { title: 'Уведомления', tab: 'home', back: 'home', render: vInbox },
  savings: { title: 'Копилка', tab: 'more', back: 'more', render: vSavings },
  subs: { title: 'Подписки', tab: 'more', back: 'more', render: vSubs },
  challenges: { title: 'Челленджи', tab: 'more', back: 'more', render: vChallenges },
  family: { title: 'Семья', tab: 'more', back: 'more', render: vFamily },
};
const route = () => (location.hash.slice(1).split('?')[0]) || 'home';

function render(scrollTop = false) {
  if (S) U.setCurSym(F.curSym(F.base(S)));
  const r = ROUTES[route()] || ROUTES.home;
  const res = r.render();
  const v = $('#view');
  v.className = 'view view-' + route();
  v.innerHTML = res.html;
  const right = (route() !== 'inbox' ? bellHtml() : '') + (res.right || '');
  $('#topbar').innerHTML = `${r.back ? `<a class="back" href="#${r.back}" aria-label="Назад">‹</a>` : ''}<h1>${esc(res.title || r.title)}</h1><div class="tb-right">${right}</div>`;
  $$('#tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === r.tab));
  res.mount?.(v);
  if (scrollTop) window.scrollTo(0, 0);
}
const refresh = () => render(false);
function commit(msg, action) { save(); scheduleSync(); refresh(); if (msg) toast(msg, action); }

// ----- Главная -----
function vHome() {
  const bal = F.spendableBalance(S), sts = F.safeToSpend(S), st = F.monthStats(S, U.curYm());
  const deps = F.depositAccounts(S), depFc = deps.length ? F.depositForecast(S, 1) : null;
  const over = F.overdue(S), up = F.upcoming(S, 7);
  const sugg = F.detectRecurring(S).slice(0, 2);
  const tips = F.tips(S).slice(0, 2);
  const hour = new Date().getHours();
  const hi = hour < 5 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  const topCats = Object.entries(st.byCat).sort((a, b) => b[1] - a[1]).slice(0, 4);
  const maxCat = topCats[0]?.[1] || 1;
  const needBackup = S.transactions.length > 10 && (!S.settings.lastBackup || U.daysBetween(S.settings.lastBackup, U.today()) > 14);
  const goals = S.goals.filter(g => !F.goalPlan(g).done).slice(0, 2);
  const today = F.rangeStats(S, U.today(), U.today());
  const streak = today.spending < 0.5 && S.transactions.length ? F.noSpendStreak(S) : { current: 0 };

  const html = `
  <section class="hero">
    <div class="muted small">${hi}${S.settings.name ? ', ' + esc(S.settings.name) : ''} · ${U.fmtDateRel(U.today())}</div>
    <div class="big ${bal < 0 ? 'neg' : ''}">${money(bal)}</div>
    <div class="acc-list">${S.accounts.filter(a => !a.hidden && !F.isFamily(a) && !F.isDeposit(a)).map(a => `<button class="acc-chip" data-a="acc-edit" data-id="${a.id}"><span>${a.icon}</span><span class="grow">${esc(a.name)}</span><b class="right">${accAmt(a, F.accountBalance(S, a))}</b></button>`).join('')}
    ${deps.length ? `<div class="acc-chip piggy"><span data-a="go" data-to="savings">🐷</span><span class="grow" data-a="go" data-to="savings">Копилка${depFc.perMonth >= 1 && ui.showSav ? ` <span class="small muted">+${money(depFc.perMonth)}/мес</span>` : ''}</span><b data-a="go" data-to="savings">${sv(depFc.now)}</b>${eyeBtn('mini')}</div>` : ''}</div>
  </section>

  ${payPromptHtml()}
  ${sts.mode === 'pay' ? payCardHtml(sts.plan, today, streak) : `<section class="card sts">
    <div class="row"><div class="grow"><div class="muted small">Можно тратить в день</div><div class="big2 ${sts.perDay < 0 ? 'neg' : 'pos'}">${money(sts.perDay)}</div></div>
    <div class="right small muted">до ${U.fmtDate(sts.until)}<br>${sts.days} ${U.plural(sts.days, 'день', 'дня', 'дней')}</div></div>
    <div class="small muted mt6">${money(sts.bal + (sts.spentToday || 0))} на счетах утром − ${money(sts.due)} платежей${sts.goals ? ` − ${money(sts.goals)} на цели` : ''}${sts.saved ? ' · копилку не считаю' : ''}</div>
    ${todayLimitHtml(sts.perDay, sts.spentToday || 0)}
    <div class="row mt6 small"><span>${today.spending >= 0.5 ? `Сегодня потрачено <b>${money(today.spending)}</b>` : `<span class="pos">🌱 Сегодня пока без трат</span>${streak.current >= 2 ? ` · 🔥 ${streak.current} ${U.plural(streak.current, 'день', 'дня', 'дней')} подряд` : ''}`}</span><a href="#reports" data-a="rep-open" data-k="day">Отчёт за день ›</a></div>
  </section>`}
  ${eveningSaveHtml(sts)}
  ${periodCard()}
  ${gameBarHtml()}
  ${homeChallengeCard()}
  ${homePeopleCard()}
  ${homeBudgetCard()}

  <section class="quick q8">
    <button data-a="add" data-type="expense"><i>➖</i>Расход</button>
    <button data-a="add" data-type="income"><i>➕</i>Доход</button>
    <button data-a="voice"><i>🎤</i>Голосом</button>
    <button data-a="receipt-menu"><i>🧾</i>Чек</button>
    <button data-a="rep-open" data-k="day"><i>📈</i>Отчёты</button>
    <button data-a="go" data-to="stats"><i>📊</i>Аналитика</button>
    <button data-a="go" data-to="savings"><i>🐷</i>Копилка</button>
    <button data-a="import-pdf"><i>📄</i>Выписка</button>
  </section>

  ${over.length || up.length ? `<section class="card"><div class="card-h"><h2>Платежи</h2><a href="#cal">Календарь ›</a></div>
    ${over.map(o => occRow(o)).join('')}${up.map(o => occRow(o)).join('')}</section>` : `<section class="card empty-mini"><div>📅 Добавь регулярные платежи — коммуналку, связь, кредиты. Приложение будет напоминать каждый месяц.</div><button class="btn small" data-a="ev-add">+ Платёж</button></section>`}

  ${sugg.map(s => `<section class="card suggest"><div class="row"><div class="ic">🔁</div><div class="grow"><b>Похоже на регулярный платёж</b><div class="small muted">${esc(s.title)} · ~${money(s.amount)} около ${s.day}-го, ${s.months} мес. подряд</div></div></div>
    <div class="actions"><button class="btn ghost small" data-a="sugg-hide" data-key="${esc(s.key)}">Скрыть</button><button class="btn primary small" data-a="sugg-add" data-key="${esc(s.key)}">В календарь на постоянку</button></div></section>`).join('')}

  <section class="card">
    <div class="card-h"><h2>${U.cap(U.MONTHS[+U.curYm().slice(5) - 1])}</h2><a href="#stats">Аналитика ›</a></div>
    <div class="trio"><div><span class="muted small">Доход</span><b class="pos">${money(st.income)}</b></div><div><span class="muted small">Расход</span><b>${money(st.spending)}</b></div><div><span class="muted small">Отложено</span><b>${money(st.savings)}</b></div></div>
    ${topCats.length ? `<div class="catbars">${topCats.map(([c, v]) => `<div class="cb"><span>${F.cat(S, c)?.icon || '•'} ${esc(F.catName(S, c))}</span><b>${money(v)}</b>${bar(v / maxCat)}</div>`).join('')}</div>` : '<p class="muted small">Пока нет трат в этом месяце.</p>'}
    <div class="rep-links"><span class="small muted">Отчёт:</span><button class="pill" data-a="rep-open" data-k="day">День</button><button class="pill" data-a="rep-open" data-k="week">Неделя</button><button class="pill" data-a="rep-open" data-k="month">Месяц</button></div>
  </section>

  <section class="card"><div class="card-h"><h2>Советы</h2><a href="#stats">Все ›</a></div>${tips.map(tipHtml).join('')}</section>

  ${goals.length ? `<section class="card"><div class="card-h"><h2>Цели</h2><a href="#goals">Все ›</a></div>${goals.map(g => { const p = F.goalPlan(g); return `<div class="goal-mini" data-a="goal-open" data-id="${g.id}"><div class="row"><span>${g.icon || '🎯'} ${esc(g.name)}</span><span class="small muted">${money(g.saved)} из ${money(g.target)}</span></div>${bar(p.progress, 'accent')}</div>`; }).join('')}</section>` : ''}

  ${needBackup ? `<section class="card warnbox"><div>💾 Данные хранятся только на этом телефоне. Сделай резервную копию — на случай потери или смены телефона.</div><button class="btn small" data-a="backup-export">Сохранить копию</button></section>` : ''}
  ${!S.transactions.length ? `<section class="card intro"><h2>С чего начать</h2><ol><li>Загрузи выписку Kaspi (кнопка «Kaspi» выше).</li><li>Записывай наличные: «такси 2000 нал» на вкладке «Операции».</li><li>Фотографируй чеки — ИИ разложит покупки по категориям.</li><li>Добавь платежи в календарь «на постоянку».</li><li>Задай вопрос ИИ-помощнику во вкладке «Чат».</li></ol></section>` : ''}
  `;
  return { html, right: `<button class="icon-btn" data-a="go" data-to="settings" aria-label="Настройки">⚙️</button>` };
}

function tipHtml(t, i) {
  return `<div class="tip lvl-${t.lvl}"><div class="ic">${t.icon}</div><div class="grow"><b>${esc(t.title)}</b><div class="small">${esc(t.text)}</div>${t.action ? `<button class="btn small mt6" data-a="${t.action.a}" ${t.action.to ? `data-to="${t.action.to}"` : ''}>${esc(t.action.label)}</button>` : ''}</div></div>`;
}

// ----- Операции -----
function txFiltered() {
  const f = ui.txFilter;
  let list = S.transactions.filter(t => t.date.startsWith(ui.txMonth) && (!F.isFamily(F.acc(S, t.accountId)) || f === 'acc:' + t.accountId));
  if (['expense', 'income', 'transfer'].includes(f)) list = list.filter(t => t.type === f);
  else if (f.startsWith('acc:')) { const id = f.slice(4); list = list.filter(t => t.accountId === id || t.toAccountId === id); }
  if (ui.txSearch) {
    const q = ui.txSearch.toLowerCase();
    list = list.filter(t => `${t.note} ${t.merchant} ${F.catName(S, t.categoryId)} ${(t.items || []).map(i => i.name).join(' ')} ${t.amount}`.toLowerCase().includes(q));
  }
  return list.sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
}
function txListHtml() {
  const list = txFiltered();
  if (!list.length) return `<div class="empty">${ui.txSearch ? 'Ничего не найдено' : 'Операций за этот месяц нет.<br>Добавь расход кнопкой «+» или загрузи выписку Kaspi.'}</div>`;
  const byDay = {};
  for (const t of list) (byDay[t.date] ||= []).push(t);
  const inc = U.sum(list.filter(t => t.type === 'income' && !F.cat(S, t.categoryId)?.excluded), t => F.txKzt(S, t));
  const exp = U.sum(list, t => F.txSpend(S, t));
  return `<div class="tx-sum small muted">${list.length} ${U.plural(list.length, 'операция', 'операции', 'операций')} · <span class="pos">+${money(inc)}</span> · траты −${money(exp)}</div>` +
    Object.entries(byDay).map(([d, arr]) => {
      const dayExp = U.sum(arr.filter(t => t.type === 'expense'), t => t.amount);
      return `<div class="day-h"><span>${U.fmtDateRel(d)}</span><span>${dayExp ? '−' + money(dayExp) : ''}</span></div><div class="card list">${arr.map(txRow).join('')}</div>`;
    }).join('');
}
function vTx() {
  const filters = [['all', 'Все'], ['expense', 'Расходы'], ['income', 'Доходы'], ['transfer', 'Переводы'], ...S.accounts.filter(a => !a.hidden && !F.isFamily(a)).map(a => ['acc:' + a.id, a.icon + ' ' + a.name])];
  const html = `
    ${monthSwitch('txMonth')}
    <form class="quickin" id="quickf" autocomplete="off">
      <input name="q" placeholder="Быстро: такси 2000 нал · +150к зарплата" enterkeyhint="done">
      <button type="button" class="btn" data-a="voice" aria-label="Голосом">🎤</button>
      <button class="btn primary" aria-label="Записать">↵</button>
    </form>
    <div class="search"><input id="txsearch" type="search" placeholder="🔍 Поиск по операциям" value="${esc(ui.txSearch)}"></div>
    <div class="chips scroll">${filters.map(([v, l]) => `<button class="pill ${ui.txFilter === v ? 'on' : ''}" data-a="tx-filter" data-f="${v}">${esc(l)}</button>`).join('')}</div>
    <div id="txlist">${txListHtml()}</div>
    <button class="fab" data-a="add-menu" aria-label="Добавить">+</button>`;
  return {
    html, mount(v) {
      $('#quickf', v).onsubmit = e => {
        e.preventDefault();
        const text = fv(e.target, 'q').trim();
        if (!text) return;
        const p = F.parseQuick(S, text);
        if (!p) { toast('Не нашёл сумму. Пример: «кофе 1500 нал»'); return; }
        const tx = { id: U.uid(), ...p, source: 'manual', created: Date.now() };
        S.transactions.push(tx);
        ui.txMonth = tx.date.slice(0, 7);
        commit(`${p.type === 'income' ? '➕' : '➖'} ${money(p.amount)} · ${F.catName(S, p.categoryId)} · ${F.acc(S, p.accountId)?.name}`, { label: 'Изменить', fn: () => openTxForm(S.transactions.find(t => t.id === tx.id)) });
        setTimeout(() => $('#quickf input')?.focus(), 50);
      };
      $('#txsearch', v).oninput = e => { ui.txSearch = e.target.value; $('#txlist').innerHTML = txListHtml(); };
    },
  };
}

// ----- Календарь -----
function vCal() {
  const ym = ui.calMonth;
  const [y, m] = ym.split('-').map(Number);
  if (!ui.calDay.startsWith(ym)) ui.calDay = ym === U.curYm() ? U.today() : ym + '-01';
  const occ = F.monthOccurrences(S, ym);
  const byDay = {};
  for (const o of occ) (byDay[o.date] ||= []).push(o);
  const first = (new Date(y, m - 1, 1).getDay() + 6) % 7, dim = U.daysInMonth(y, m), t = U.today();
  let cells = '';
  for (let i = 0; i < first; i++) cells += '<div class="day empty"></div>';
  for (let d = 1; d <= dim; d++) {
    const date = `${ym}-${U.pad(d)}`, list = byDay[date] || [];
    const open = list.filter(o => F.isOpen(o) && o.ev.type === 'expense');
    const dots = list.slice(0, 3).map(o => `<i class="dot ${o.paidTx ? 'paid' : o.skipped ? 'skip' : o.ev.type === 'income' ? 'inc' : date < t ? 'late' : 'exp'}"></i>`).join('');
    cells += `<button class="day ${date === ui.calDay ? 'sel' : ''} ${date === t ? 'today' : ''} ${list.length ? 'has' : ''}" data-a="cal-day" data-d="${date}"><span class="dn">${d}</span>${open.length ? `<span class="da">${kfmt(U.sum(open, o => o.ev.amount))}</span>` : ''}<span class="dots">${dots}</span></button>`;
  }
  const dayList = byDay[ui.calDay] || [];
  const exp = occ.filter(o => o.ev.type === 'expense'), inc = occ.filter(o => o.ev.type === 'income');
  const expAll = U.sum(exp, o => o.ev.amount), expPaid = U.sum(exp.filter(o => o.paidTx), o => o.ev.amount);
  const html = `
    ${monthSwitch('calMonth')}
    <div class="card cal">
      <div class="wd">${U.WD_SHORT.map(d => `<span>${d}</span>`).join('')}</div>
      <div class="grid">${cells}</div>
      <div class="legend small muted"><span><i class="dot exp"></i>платёж</span><span><i class="dot inc"></i>поступление</span><span><i class="dot paid"></i>оплачено</span><span><i class="dot late"></i>просрочено</span></div>
    </div>
    <div class="card">
      <div class="card-h"><h2>${U.fmtDateRel(ui.calDay)}</h2><button class="btn small" data-a="ev-add" data-d="${ui.calDay}">+ На этот день</button></div>
      ${dayList.length ? dayList.map(o => occRow(o, false)).join('') : '<p class="muted small">Нет платежей на этот день.</p>'}
    </div>
    <div class="card">
      <div class="card-h"><h2>Весь месяц</h2></div>
      <div class="trio"><div><span class="muted small">Платежи</span><b>${money(expAll)}</b></div><div><span class="muted small">Оплачено</span><b class="pos">${money(expPaid)}</b></div><div><span class="muted small">Осталось</span><b>${money(expAll - expPaid)}</b></div></div>
      ${expAll ? bar(expPaid / expAll, 'accent') : ''}
      ${inc.length ? `<div class="small muted mt6">Поступления: ${money(U.sum(inc, o => o.ev.amount))}</div>` : ''}
      <div class="mt6">${occ.length ? occ.map(o => occRow(o)).join('') : '<p class="muted small">В этом месяце платежей нет. Добавь регулярные платежи с галочкой «На постоянку» — они появятся во всех следующих месяцах.</p>'}</div>
    </div>
    <div class="row gap"><button class="btn primary grow" data-a="ev-add">+ Платёж или поступление</button><button class="btn grow" data-a="chat-ask" data-q="Добавь в календарь: ">🤖 Через ИИ</button></div>`;
  return { html };
}

// ----- Чат -----
const CHAT_SUGGEST = [
  'Где я трачу больше всего и что можно сократить?',
  'Как мне быстрее закрыть кредиты?',
  'Составь план, как накопить 1 000 000 ₸ за год',
  'Каждое 10 число плачу за интернет 6000 — добавь в календарь',
  'Хватит ли мне денег до зарплаты?',
  'Найди мои подписки и регулярные платежи',
];
function msgHtml(m, i) {
  if (m.role === 'user') return `<div class="msg user"><div class="bubble">${esc(m.content).replace(/\n/g, '<br>')}</div></div>`;
  return `<div class="msg ai ${m.error ? 'err' : ''}"><div class="bubble">${md(m.content)}${(m.actions || []).map((a, j) => `<div class="action ${a.undone ? 'undone' : ''}"><span>${a.undone ? '↩️ Отменено: ' : '✅ '}${esc(a.label)}</span>${a.undone ? '' : `<button data-a="chat-undo" data-i="${i}" data-j="${j}">Отменить</button>`}</div>`).join('')}</div></div>`;
}
function vChat() {
  const noKey = !AI.hasKey(S);
  const html = `
    <div class="chat" id="chat">
      ${noKey ? `<div class="card warnbox"><b>Нужен ключ ИИ</b><p class="small">ИИ-помощник работает через бесплатный Google Gemini. Получи ключ на aistudio.google.com → Get API key и вставь его в настройках. Ключ хранится только на этом телефоне.</p><button class="btn primary small" data-a="go" data-to="settings">Открыть настройки</button></div>` : ''}
      ${!S.chat.length ? `<div class="msg ai"><div class="bubble"><p>Привет! Я вижу твои операции, календарь, цели и кредиты. Могу:</p><ul><li>разобрать расходы и подсказать, где сэкономить;</li><li>составить план погашения кредита или накопления;</li><li>сам поставить платежи в календарь — разовые или «на постоянку».</li></ul></div></div>
        <div class="chips wrap">${CHAT_SUGGEST.map(q => `<button class="pill" data-a="chat-ask" data-q="${esc(q)}" data-send="1">${esc(q)}</button>`).join('')}</div>` : ''}
      ${S.chat.map(msgHtml).join('')}
      ${ui.chatBusy ? '<div class="msg ai"><div class="bubble typing"><i></i><i></i><i></i></div></div>' : ''}
    </div>
    <form class="chat-input" id="chatf"><textarea name="q" rows="1" placeholder="Спроси или попроси добавить платёж…" ${ui.chatBusy ? 'disabled' : ''}>${esc(ui.chatDraft || '')}</textarea><button class="send" ${ui.chatBusy ? 'disabled' : ''} aria-label="Отправить">➤</button></form>`;
  return {
    html,
    right: S.chat.length ? `<button class="icon-btn" data-a="chat-clear" aria-label="Очистить">🗑️</button>` : '',
    mount(v) {
      const f = $('#chatf', v), ta = f.elements.q;
      const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; };
      ta.oninput = () => { ui.chatDraft = ta.value; fit(); };
      fit();
      f.onsubmit = e => { e.preventDefault(); const q = ta.value.trim(); if (q) { ui.chatDraft = ''; sendChat(q); } };
      ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer:fine)').matches) { e.preventDefault(); f.requestSubmit(); } };
      requestAnimationFrame(() => window.scrollTo(0, document.body.scrollHeight));
    },
  };
}
async function sendChat(text) {
  if (ui.chatBusy) return;
  if (!AI.hasKey(S)) { toast('Сначала добавь ключ ИИ в настройках'); location.hash = '#settings'; return; }
  const hist = S.chat.filter(m => !m.error);
  S.chat.push({ role: 'user', content: text, ts: Date.now() });
  ui.chatBusy = true; save();
  if (route() === 'chat') refresh();
  try {
    const r = await AI.chat(S, text, hist);
    S.chat.push({ role: 'assistant', content: r.text, actions: r.actions, ts: Date.now() });
  } catch (e) {
    S.chat.push({ role: 'assistant', content: '⚠️ ' + (e.message === 'NO_KEY' ? 'Добавь API-ключ в настройках.' : e.message), error: true, ts: Date.now() });
  }
  ui.chatBusy = false;
  scheduleSync();
  if (S.chat.length > 200) S.chat = S.chat.slice(-200);
  save();
  if (route() === 'chat') refresh(); else toast('Ответ ИИ готов', { label: 'Открыть', fn: () => { location.hash = '#chat'; } });
}

// ----- Ещё -----
function vMore() {
  const items = [
    ['savings', '🐷', 'Копилка', 'Депозиты и проценты'], ['goals', '🎯', 'Цели', 'Накопления и план'], ['people', '🤝', 'Долги', 'Кто кому должен'],
    ['subs', '🔁', 'Подписки', 'Сколько уходит в год'], ['challenges', '🏆', 'Челленджи', 'Экономить играючи'], ['family', '👪', 'Семья', 'Общий бюджет'], ['debts', '🏦', 'Кредиты', 'Как закрыть быстрее'], ['inbox', '🔔', 'Уведомления', 'Всё важное'],
    ['reports', '📈', 'Отчёты', 'День, неделя, месяц'], ['stats', '📊', 'Аналитика', 'Куда уходят деньги'], ['prices', '🧾', 'Чеки и цены', 'Где что дешевле'],
    ['import', '📥', 'Импорт', 'Kaspi, чеки, текст'], ['learn', '📚', 'Финграмотность', 'Короткие уроки'],
    ['settings', '⚙️', 'Настройки', 'Счета, ИИ, PIN'],
  ];
  return {
    html: `<div class="tiles">${items.map(([r, i, t, s]) => `<a class="tile" href="#${r}"><i>${i}</i><b>${t}</b><span>${s}</span></a>`).join('')}
      <button class="tile" data-a="backup-export"><i>💾</i><b>Резервная копия</b><span>${S.settings.lastBackup ? 'последняя ' + U.fmtDate(S.settings.lastBackup) : 'ещё не делали'}</span></button></div>
      <p class="small muted center mt12">${esc(APP)} v${esc(self.APP_VERSION)} · данные хранятся только на этом телефоне</p>`,
  };
}

// ----- Отчёты -----
// Карточка «Итоги прошлой недели/месяца» на главной (первые дни нового периода)
function periodCard() {
  const t = U.today(), d = +t.slice(8), dow = (U.parseYmd(t).getDay() + 6) % 7;
  let kind = null, date = null, key = null;
  if (d <= 5) { date = U.addMonthsYm(U.curYm(), -1) + '-01'; kind = 'month'; key = 'mo:' + date.slice(0, 7); }
  if ((!kind || S.dismissed[key]) && dow <= 2) { date = U.addDays(t, -7); kind = 'week'; key = 'wk:' + F.period('week', date).from; }
  if (!kind || S.dismissed[key]) return '';
  const r = F.report(S, kind, date);
  if (!r.st.count) return '';
  return `<section class="card period-card"><div class="row"><div class="ic">📊</div><div class="grow"><b>Итоги ${kind === 'week' ? 'недели' : 'месяца'}: ${esc(r.p.label)}</b>
    <div class="small muted">Потрачено ${money(r.st.spending)}${r.change != null ? ` · <span class="${r.change > 0 ? 'neg' : 'pos'}">${r.change > 0 ? '▲' : '▼'} ${Math.abs(r.change)}%</span>` : ''}${r.st.income ? ` · доход ${money(r.st.income)}` : ''}</div></div></div>
    <div class="actions"><button class="btn ghost small" data-a="period-hide" data-key="${key}">Скрыть</button><button class="btn primary small grow" data-a="rep-open" data-k="${kind}" data-d="${date}">Открыть отчёт</button></div></section>`;
}

function dayBarsSvg(r) {
  const days = [];
  for (let d = r.p.from; d <= r.p.to; d = U.addDays(d, 1)) days.push(d);
  const W = 320, H = 150, pb = 20, top = 12, n = days.length, step = W / n;
  const bw = Math.max(4, Math.min(26, step - (n > 10 ? 3 : 10)));
  const vals = days.map(d => r.st.byDay[d] || 0);
  const mx = Math.max(1, ...vals);
  const y = v => H - pb - (v / mx) * (H - pb - top);
  const t = U.today();
  const info = Object.fromEntries((r.ds?.days || []).map(x => [x.date, x]));
  const bars = days.map((d, i) => {
    const v = vals[i], x = i * step + (step - bw) / 2, cx = i * step + step / 2;
    const di = info[d] || {};
    const lbl = r.p.kind === 'week' ? U.WD_SHORT[i] : ([1, 5, 10, 15, 20, 25, 30].includes(i + 1) ? String(i + 1) : '');
    let mark = '';
    if (v > 0) mark = `<rect x="${x.toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${Math.max(2, H - pb - y(v)).toFixed(1)}" rx="3" class="s1 ${d === t ? 'today' : ''}" data-a="rep-open" data-k="day" data-d="${d}"><title>${U.fmtDate(d)}: ${money(v)}</title></rect>`;
    // день без трат — зелёная точка с галочкой на линии (его тоже можно открыть)
    else if (di.zero) mark = `<g class="zero ${d === t ? 'now' : ''}" data-a="rep-open" data-k="day" data-d="${d}"><rect x="${(cx - step / 2).toFixed(1)}" y="${top}" width="${step.toFixed(1)}" height="${H - pb - top}" class="hit"/><circle cx="${cx.toFixed(1)}" cy="${H - pb - 7}" r="${Math.min(6, Math.max(3.5, bw / 2))}"/>${bw >= 9 ? `<text x="${cx.toFixed(1)}" y="${H - pb - 4.5}" text-anchor="middle">✓</text>` : ''}<title>${U.fmtDate(d)}: ${d === t ? 'пока без трат' : 'день без трат'}</title></g>`;
    else if (di.before) mark = `<line x1="${(cx - 3).toFixed(1)}" x2="${(cx + 3).toFixed(1)}" y1="${H - pb - 3}" y2="${H - pb - 3}" class="nodata"><title>${U.fmtDate(d)}: учёт ещё не вёлся</title></line>`;
    return `${mark}${lbl ? `<text x="${cx.toFixed(1)}" y="${H - 5}" text-anchor="middle" class="ax ${d === t ? 'now' : ''}">${lbl}</text>` : ''}`;
  }).join('');
  const avg = r.avgDay;
  const ay = y(avg);
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Траты по дням, зелёные точки — дни без трат">
    <line x1="0" x2="${W}" y1="${H - pb}" y2="${H - pb}" class="base"/>${bars}
    ${avg > 0 ? `<line x1="0" x2="${W}" y1="${ay.toFixed(1)}" y2="${ay.toFixed(1)}" class="avgline"/><text x="${W - 2}" y="${(ay - 4).toFixed(1)}" text-anchor="end" class="ax avgtext">среднее ${kfmt(avg)}</text>` : ''}
  </svg>`;
}

// День без трат: поздравление и серия
function noSpendBanner(d, st) {
  if (st.spending >= 0.5) return '';
  const start = F.trackingStart(S), t = U.today();
  if (d < start || d > t) return '';
  const sk = F.noSpendStreak(S);
  const inStreak = d >= U.addDays(t, -(sk.current - (sk.todayClean ? 1 : 0))) && sk.current >= 2;
  return `<div class="card nospend"><div class="ns-ic">${d === t ? '🌱' : '🎉'}</div><div class="grow"><b>${d === t ? 'Сегодня пока без трат' : 'День без трат!'}</b>
    <div class="small">${d === t ? 'Если так и останется — запишу в дни без трат.' : 'Ни одной покупки — деньги остались в кармане.'}${inStreak ? ` Серия: <b>${sk.current} ${U.plural(sk.current, 'день', 'дня', 'дней')} подряд</b>.` : ''}</div>
    ${st.income ? `<div class="small muted">Пришло: ${money(st.income)}</div>` : ''}</div></div>`;
}

function vReports() {
  const r = F.report(S, ui.repKind, ui.repDate);
  const { p, st, prev } = r;
  const kinds = [['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц']];
  const canNext = p.next <= U.today();
  const prevName = { day: 'Вчера', week: 'Прошлая неделя', month: 'Прошлый месяц' }[p.kind];
  const toName = { day: 'ко вчерашнему дню', week: 'к прошлой неделе', month: 'к прошлому месяцу' }[p.kind];
  const showChange = r.change != null && !(r.current && p.kind !== 'day') && !(p.kind === 'day' && st.spending < 0.5);
  const cats = Object.entries(st.byCat).sort((a, b) => b[1] - a[1]);
  const maxC = cats[0]?.[1] || 1;
  const accs = Object.entries(st.byAcc).sort((a, b) => b[1] - a[1]);
  const lim = r.limit;
  const html = `
    <div class="seg rep-seg">${kinds.map(([k, l]) => `<button class="${ui.repKind === k ? 'on' : ''}" data-a="rep-kind" data-k="${k}">${l}</button>`).join('')}</div>
    <div class="mswitch"><button data-a="rep-nav" data-d="-1" aria-label="Назад">‹</button><b>${esc(p.label)}</b><button data-a="rep-nav" data-d="1" ${canNext ? '' : 'disabled'} aria-label="Вперёд">›</button></div>

    ${p.kind === 'day' ? noSpendBanner(p.from, st) : ''}
    <div class="card">
      <div class="muted small">Потрачено</div>
      <div class="big2">${money(st.spending)}</div>
      <div class="small mt6">${showChange ? `<span class="${r.change > 0 ? 'neg' : 'pos'}">${r.change > 0 ? '▲' : '▼'} ${Math.abs(r.change)}%</span> ${toName} (${money(prev.spending)})` : prev.spending ? `<span class="muted">${prevName}: ${money(prev.spending)}</span>` : ''}</div>
      <div class="trio mt12"><div><span class="muted small">Доход</span><b class="pos">${money(st.income)}</b></div><div><span class="muted small">${st.savings < 0 ? 'Из копилки' : 'Отложено'}</span><b>${money(Math.abs(st.savings))}</b></div>
        <div><span class="muted small">${p.kind === 'day' ? 'Операций' : 'В среднем/день'}</span><b>${p.kind === 'day' ? st.txs.length : money(r.avgDay)}</b></div></div>
      ${p.kind !== 'day' && r.ds.zeroDays ? '<div class="small muted mt6">Среднее в день считается по всем дням, включая дни без трат.</div>' : ''}
      ${lim ? `<div class="limit mt12"><div class="row small"><span>Лимит на сегодня <b>${money(lim.limit)}</b></span><span class="${lim.left < 0 ? 'neg' : 'pos'}">${lim.left < 0 ? 'перерасход ' + money(-lim.left) : 'осталось ' + money(lim.left)}</span></div>${bar(lim.limit > 0 ? lim.spent / lim.limit : 1, lim.left < 0 ? 'over' : 'accent')}</div>` : ''}
    </div>

    ${p.kind !== 'day' && r.ds.days.some(x => x.tracked) ? `<div class="card"><div class="card-h"><h2>Траты по дням</h2><span class="small muted">нажми на день</span></div>${dayBarsSvg(r)}
      <div class="trio mt6 small"><div><span class="muted">Без трат</span><b class="pos">${r.ds.zeroDays} ${U.plural(r.ds.zeroDays, 'день', 'дня', 'дней')}</b></div><div><span class="muted">С тратами</span><b>${r.ds.activeDays}</b></div><div><span class="muted">В день, когда тратил</span><b>${money(r.ds.avgActive)}</b></div></div>
      <div class="legend small mt6"><span><i class="sw s1"></i>траты</span><span><i class="sw zero"></i>день без трат</span>${r.ds.days.some(x => x.before) ? '<span><i class="sw nodata"></i>до начала учёта</span>' : ''}</div></div>` : ''}

    <div class="card"><div class="card-h"><h2>Выводы</h2></div><ul class="insights">${r.insights.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>

    ${cats.length ? `<div class="card"><div class="card-h"><h2>По категориям</h2></div>${cats.map(([c, v]) => {
      const pv = prev.byCat[c] || 0;
      return `<div class="cb2" data-a="rep-cat" data-id="${c}"><div class="row"><span>${F.cat(S, c)?.icon || '•'} ${esc(F.catName(S, c))}</span><span><b>${money(v)}</b> <span class="muted small">${Math.round(v / (st.spending || 1) * 100)}%</span></span></div>${bar(v / maxC, 'series')}${!r.current || p.kind === 'day' ? `<div class="small muted">${prevName.toLowerCase()}: ${pv ? money(pv) : 'не было'}</div>` : ''}</div>`;
    }).join('')}</div>` : ''}

    ${p.kind === 'day' ? (st.txs.length ? `<div class="card list">${[...st.txs].sort((a, b) => (b.created || 0) - (a.created || 0)).map(txRow).join('')}</div>` : '')
      : st.top.length ? `<div class="card list"><div class="card-h list-h"><h2>Крупные траты</h2></div>${st.top.map(txRow).join('')}</div>` : ''}

    ${accs.length > 1 ? `<div class="card"><div class="card-h"><h2>Откуда тратил</h2></div>${accs.map(([a, v]) => `<div class="cb2"><div class="row"><span>${F.acc(S, a)?.icon || ''} ${esc(F.acc(S, a)?.name || a)}</span><b>${money(v)}</b></div>${bar(v / (st.spending || 1), 'series')}</div>`).join('')}</div>` : ''}

    ${r.pays.count ? `<div class="card"><div class="card-h"><h2>Платежи по календарю</h2></div><div class="small">Оплачено ${money(r.pays.paid)} из ${money(r.pays.total)}</div>${bar(r.pays.total ? r.pays.paid / r.pays.total : 0, 'accent')}
      ${r.pays.open.length ? `<div class="mt6">${r.pays.open.map(o => occRow(o)).join('')}</div>` : '<p class="small pos">Все платежи периода оплачены ✓</p>'}</div>` : ''}

    <div class="row gap"><button class="btn grow" data-a="rep-share">📤 Поделиться</button><button class="btn primary grow" data-a="rep-ai">🤖 Разбор от ИИ</button></div>`;
  return { html };
}

// ----- Цели -----
function vGoals() {
  const avg = F.avgMonthly(S);
  const html = `
    ${S.goals.length ? S.goals.map(g => {
      const p = F.goalPlan(g);
      return `<div class="card goal" data-a="goal-open" data-id="${g.id}">
        <div class="row"><div class="gi">${g.icon || '🎯'}</div><div class="grow"><b>${esc(g.name)}</b><div class="small muted">${money(g.saved)} из ${money(g.target)} · ${Math.round(p.progress * 100)}%</div></div></div>
        ${bar(p.progress, 'accent')}
        <div class="small muted mt6">${p.done ? '🎉 Цель достигнута!' : p.late ? '⏰ Срок прошёл — обнови дату' : p.perMonth ? `Нужно ${money(p.perMonth)} в месяц (${money(p.perWeek || p.perMonth / 4.35)} в неделю)${g.deadline ? ` до ${U.fmtDate(g.deadline)}` : ''}${p.etaYm ? ` · накопишь к ${U.fmtMonthGen(p.etaYm).replace(/^(\S+)/, "началу $1")}` : ''}` : 'Укажи срок или сумму в месяц — посчитаю план'}</div>
      </div>`;
    }).join('') : `<div class="empty">Целей пока нет.<br>Начни с подушки безопасности — это главная цель.</div>`}
    <div class="row gap"><button class="btn primary grow" data-a="goal-add">+ Новая цель</button>${!S.goals.some(g => /подушк/i.test(g.name)) ? '<button class="btn grow" data-a="goal-fund">🛟 Подушка</button>' : ''}</div>
    ${avg ? `<p class="small muted mt12">Средние расходы: ${money(avg.spending)}/мес. Подушка на 3–6 месяцев: ${money(avg.spending * 3)}–${money(avg.spending * 6)}.</p>` : ''}`;
  return { html };
}

// ----- Кредиты -----
function debtCompareHtml() {
  const ds = S.debts.filter(d => d.balance > 0);
  if (!ds.length) return '';
  const extra = ui.debtExtra;
  const none = F.simulateDebts(ds, 0, 'none'), av = F.simulateDebts(ds, extra, 'avalanche'), sn = F.simulateDebts(ds, extra, 'snowball');
  const row = (name, r, best) => `<tr class="${best ? 'best' : ''}"><td>${name}</td><td>${r.stuck ? '∞' : `${r.months} мес.`}<div class="small muted">${r.stuck ? 'долг растёт' : U.fmtMonth(U.addMonthsYm(U.curYm(), r.months))}</div></td><td>${r.stuck ? '—' : money(r.interest)}</td></tr>`;
  const bestAv = av.interest <= sn.interest;
  return `<table class="tbl"><thead><tr><th>Способ</th><th>Срок</th><th>Переплата</th></tr></thead><tbody>
    ${row('Только минимальные', none, false)}${row('❄️ Лавина', av, bestAv)}${row('⛄ Снежный ком', sn, !bestAv)}</tbody></table>
    ${!none.stuck ? `<p class="small">Если добавлять <b>${money(extra)}</b> в месяц, кредиты закроются на <b>${none.months - av.months} мес.</b> раньше, а переплата уменьшится на <b>${money(none.interest - av.interest)}</b>.</p>` : '<p class="small neg">Минимальные платежи не покрывают проценты — долг растёт. Увеличь платёж.</p>'}
    <p class="small muted">Порядок погашения по лавине: ${av.order.map((o, i) => `${i + 1}. ${esc(o.name)} (${o.month ?? '∞'} мес.)`).join(' → ')}</p>`;
}
function vDebts() {
  const ds = S.debts;
  const minSum = U.sum(ds.filter(d => d.balance > 0), d => d.minPayment);
  if (ui.debtExtra == null) ui.debtExtra = Math.max(5000, Math.round(minSum * 0.1 / 1000) * 1000);
  const max = Math.max(100000, Math.ceil(minSum * 2 / 10000) * 10000);
  const dl = F.debtLoad(S);
  const html = `
    ${dl.pay && dl.income ? `<div class="card"><div class="row"><span>Долговая нагрузка</span><b class="${dl.ratio >= 0.5 ? 'neg' : dl.ratio >= 0.3 ? 'warn' : 'pos'}">${Math.round(dl.ratio * 100)}% дохода</b></div>${bar(Math.min(1, dl.ratio / 0.5), dl.ratio >= 0.5 ? 'over' : dl.ratio >= 0.3 ? 'warnbar' : 'accent')}
      <div class="small muted mt6">Платежи ${money(dl.pay)} в месяц при доходе ${money(dl.income)}. Комфортно — до 30%. С 24.11.2025 в Казахстане банки не выдают кредит, если платежи больше 50% дохода.</div></div>` : ''}
    ${ds.length ? `<div class="card list">${ds.map(d => {
      const months = F.debtMonths(d), hasEv = S.events.some(e => e.debtId === d.id);
      return `<div class="tx" data-a="debt-edit" data-id="${d.id}"><div class="ic">🏦</div><div class="grow min0"><div class="t1">${esc(d.name)}</div><div class="sub">${d.rate}% · платёж ${money(d.minPayment)} · ${months >= 600 ? 'не гасится' : `закроется через ${months} мес.`}${hasEv ? ' · 📅' : ''}</div></div><div class="amt">${money(d.balance)}</div></div>`;
    }).join('')}</div>
    <div class="card"><div class="card-h"><h2>План погашения</h2></div>
      <label class="field"><span class="lbl">Готов платить сверх минимума: <b id="extraV">${money(ui.debtExtra)}</b> в месяц</span><input type="range" id="extra" min="0" max="${max}" step="1000" value="${ui.debtExtra}"></label>
      <div id="dcmp">${debtCompareHtml()}</div>
    </div>
    <div class="row gap"><button class="btn primary grow" data-a="debt-add">+ Кредит</button><button class="btn grow" data-a="debts-to-cal">📅 Платежи в календарь</button></div>
    <details class="card explain"><summary>Лавина или снежный ком?</summary><p class="small"><b>Лавина</b> — лишние деньги идут в кредит с самой высокой ставкой. Меньше всего переплата.</p><p class="small"><b>Снежный ком</b> — сначала гасишь самый маленький долг. Переплата чуть больше, зато первый кредит закрывается быстро, и это мотивирует.</p><p class="small">В обоих случаях по остальным кредитам платишь минимум, а когда кредит закрыт, его платёж переходит на следующий.</p></details>`
    : `<div class="empty">Кредитов нет — отлично! 🎉<br>Если есть кредит, рассрочка или Kaspi Red — добавь, и я посчитаю, как закрыть быстрее.</div><button class="btn primary block" data-a="debt-add">+ Добавить кредит</button>`}`;
  return {
    html, mount(v) {
      const r = $('#extra', v);
      if (r) r.oninput = () => { ui.debtExtra = +r.value; $('#extraV').textContent = money(ui.debtExtra); $('#dcmp').innerHTML = debtCompareHtml(); };
    },
  };
}

// ----- Аналитика -----
function vStats() {
  const ym = ui.statsMonth, st = F.monthStats(S, ym);
  const cats = Object.entries(st.byCat).sort((a, b) => b[1] - a[1]);
  const tot = st.spending || 1, maxC = cats[0]?.[1] || 1;
  const base = st.income || F.avgMonthly(S)?.income || 0;
  const g = st.groups;
  const gTot = g.need + g.want + g.save || 1;
  // 6 месяцев
  const nw = F.netWorth(S);
  const startYm = F.trackingStart(S).slice(0, 7);
  // полгода — только месяцы, когда уже шёл учёт (пустые месяцы до установки не рисуем)
  const months = []; for (let i = 5; i >= 0; i--) { const m = U.addMonthsYm(ym, -i); if (m >= startYm) months.push(F.monthStats(S, m)); }
  const ds = F.dayStats(S, ym + '-01', U.dayInYm(ym, 31));
  const usual = F.usualByCat(S, ym);
  const isCur = ym === U.curYm();
  const fc = isCur && ds.trackedDays >= 5 ? F.forecastMonth(S, ym) : null;
  const forecast = fc?.expected || null;
  const mx = Math.max(1, ...months.map(m => Math.max(m.income, m.spending)));
  const W = 320, H = 150, pb = 22, bw = 16, step = W / Math.max(months.length, 1);
  const bars = months.map((m, i) => {
    const x = i * step + step / 2;
    const hi = (m.income / mx) * (H - pb - 8), hs = (m.spending / mx) * (H - pb - 8);
    return `<g><rect x="${x - bw - 1}" y="${H - pb - hi}" width="${bw}" height="${Math.max(0, hi)}" rx="3" class="s1"><title>${U.fmtMonth(m.ym)}: доход ${money(m.income)}</title></rect>
      <rect x="${x + 1}" y="${H - pb - hs}" width="${bw}" height="${Math.max(0, hs)}" rx="3" class="s2"><title>${U.fmtMonth(m.ym)}: расход ${money(m.spending)}</title></rect>
      <text x="${x}" y="${H - 6}" text-anchor="middle" class="ax">${U.fmtMonthShort(m.ym)}</text></g>`;
  }).join('');
  const recurring = F.detectRecurring(S);
  const html = `
    ${monthSwitch('statsMonth')}
    ${budgetCardHtml(ym)}
    <div class="card"><div class="card-h"><h2>Чистый капитал</h2><span class="small muted">на сегодня</span></div>
      <div class="row"><div class="big2 grow ${nw.total < 0 && ui.showSav ? 'neg' : ''}">${nw.deposits ? sv(nw.total) : money(nw.total)}</div>${nw.deposits ? eyeBtn() : ''}</div>
      <div class="small muted mt6">Всё, что у тебя есть, минус все долги.</div>
      <div class="row li small"><span>💳 Карты и наличные</span><b>${money(nw.spend)}</b></div>
      ${nw.deposits ? `<div class="row li small" data-a="go" data-to="savings"><span>🐷 Копилка и депозиты</span><b>${sv(nw.deposits)}</b></div>` : ''}
      ${nw.owedToMe ? `<div class="row li small"><span>🤝 Тебе должны</span><b class="pos">+${money(nw.owedToMe)}</b></div>` : ''}
      ${nw.iOwe ? `<div class="row li small"><span>🫴 Ты должен людям</span><b class="neg">−${money(nw.iOwe)}</b></div>` : ''}
      ${nw.loans ? `<div class="row li small"><span>🏦 Кредиты</span><b class="neg">−${money(nw.loans)}</b></div>` : ''}
    </div>
    <div class="card"><div class="trio"><div><span class="muted small">Доход</span><b class="pos">${money(st.income)}</b></div><div><span class="muted small">Расход</span><b>${money(st.spending)}</b></div><div><span class="muted small">${st.savings < 0 ? 'Из копилки' : 'Отложено'}</span><b>${money(Math.abs(st.savings))}</b></div></div>
    ${st.income ? `<div class="small muted mt6">Остаток месяца: <b class="${st.income - st.spending - st.savings < 0 ? 'neg' : 'pos'}">${money(st.income - st.spending - st.savings)}</b> · ${st.savings >= 0 ? `норма сбережений ${Math.round(st.savings / st.income * 100)}%` : 'в этом месяце из копилки взято больше, чем отложено'}</div>` : ''}
    ${forecast ? `<div class="small mt6">Прогноз расходов на месяц: <b>${money(forecast)}</b> <span class="muted">(скорее всего от ${money(fc.low)} до ${money(fc.high)})</span>${usual?.months ? ` <span class="muted">· обычно ${money(usual.spending / usual.k)}</span>` : ''}</div>
      <div class="small muted">Уже ${money(fc.spent)} + платежи календаря ${money(fc.bills)} + обычные траты до конца месяца ~${money(fc.variable)}</div>` : ''}</div>

    ${flowHtml(ym)}
    ${incomeHtml(st)}
    ${monthRhythmHtml(ym, ds)}

    <div class="card"><div class="card-h"><h2>Куда ушли деньги</h2></div>
      ${cats.length ? cats.map(([c, v]) => `<div class="cb2" data-a="cat-tx" data-id="${c}"><div class="row"><span>${F.cat(S, c)?.icon || '•'} ${esc(F.catName(S, c))}</span><span><b>${money(v)}</b> <span class="muted small">${Math.round(v / tot * 100)}%</span></span></div>${bar(v / maxC, 'series')}${usualLine(usual, c, v)}</div>`).join('') : '<p class="muted small">Нет расходов за этот месяц.</p>'}
      ${usual ? `<p class="small muted">«Обычно» — среднее за ${usual.months} ${U.plural(usual.months, 'прошлый месяц', 'прошлых месяца', 'прошлых месяцев')}${isCur ? ' на это же число' : ''}.</p>` : ''}
    </div>

    <div class="card"><div class="card-h"><h2>Правило 50/30/20</h2></div>
      <div class="stack">${[['need', 's1'], ['want', 's2'], ['save', 's3']].map(([k, c]) => g[k] ? `<i class="${c}" style="flex:${g[k]}"></i>` : '').join('')}</div>
      <div class="legend3">
        <div><i class="sw s1"></i>Обязательное <b>${base ? Math.round(g.need / base * 100) + '%' : Math.round(g.need / gTot * 100) + '%'}</b> <span class="muted">цель ≤50%</span><span class="r">${money(g.need)}</span></div>
        <div><i class="sw s2"></i>Желания <b>${base ? Math.round(g.want / base * 100) + '%' : Math.round(g.want / gTot * 100) + '%'}</b> <span class="muted">цель ≤30%</span><span class="r">${money(g.want)}</span></div>
        <div><i class="sw s3"></i>Накопления <b>${base ? Math.round(g.save / base * 100) + '%' : Math.round(g.save / gTot * 100) + '%'}</b> <span class="muted">цель ≥20%</span><span class="r">${money(g.save)}</span></div>
      </div>
      <p class="small muted">${base ? 'Проценты — от дохода месяца.' : 'Дохода за месяц нет — проценты от всех трат.'} Группу категории можно поменять в настройках.</p>
    </div>

    ${months.length ? `<div class="card"><div class="card-h"><h2>${months.length >= 6 ? 'Полгода' : 'По месяцам'}</h2><div class="legend small"><span><i class="sw s1"></i>доход</span><span><i class="sw s2"></i>расход</span></div></div>
      <svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="Доходы и расходы за 6 месяцев"><line x1="0" x2="${W}" y1="${H - pb}" y2="${H - pb}" class="base"/>${bars}</svg>
      <table class="tbl small"><thead><tr><th>Месяц</th><th>Доход</th><th>Расход</th><th>Итог</th></tr></thead><tbody>${months.map(m => `<tr><td>${U.fmtMonthShort(m.ym)}</td><td>${U.num(m.income)}</td><td>${U.num(m.spending)}</td><td class="${m.income - m.spending < 0 ? 'neg' : ''}">${U.num(m.income - m.spending)}</td></tr>`).join('')}</tbody></table>
      <p class="small muted">«Итог» = доход − расходы (без переводов в копилку и долгов).</p>
    </div>` : ''}

    ${weekdayHtml()}
    ${merchantsHtml(ym)}

    ${recurring.length ? `<div class="card"><div class="card-h"><h2>Регулярные траты</h2></div>${recurring.map(r => `<div class="row li"><span>${F.cat(S, r.categoryId)?.icon || '🔁'} ${esc(r.title)}</span><span>${money(r.amount)}/мес <button class="btn-mini" data-a="sugg-add" data-key="${esc(r.key)}">В календарь</button></span></div>`).join('')}<p class="small muted">Это ${money(U.sum(recurring, r => r.amount) * 12)} в год.</p></div>` : ''}

    <div class="card"><div class="card-h"><h2>Советы</h2></div>${F.tips(S).map(tipHtml).join('')}</div>`;
  return { html };
}

// Куда ушёл доход месяца
function flowHtml(ym) {
  const f = F.incomeFlow(S, ym);
  if (!f.income) return '';
  const parts = [['s1', '📅 Обязательные платежи', f.mandatory], ['s1', '🏦 Кредиты', f.credit], ['s3', '🐷 В копилку', f.savings], ['s2', '👤 Переводы людям', f.people], ['s2', '🤝 Дал в долг', f.lent], ['h3', '🛍 Потратил на себя', f.self]];
  const tot = Math.max(f.income, U.sum(parts, p => p[2]));
  return `<div class="card"><div class="card-h"><h2>Куда ушёл доход</h2><b class="pos">${money(f.income)}</b></div>
    <div class="stack">${parts.filter(p => p[2] > 0).map(([c, , v]) => `<i class="${c}" style="flex:${v / tot}"></i>`).join('')}${f.left > 0 ? `<i class="rest" style="flex:${f.left / tot}"></i>` : ''}</div>
    ${parts.filter(p => p[2] >= 0.5).map(([, n, v]) => `<div class="row li small"><span>${n}</span><span><b>${money(v)}</b> <span class="muted">${Math.round(v / f.income * 100)}%</span></span></div>`).join('')}
    <div class="row li"><span>${f.left >= 0 ? '✅ Не потрачено из дохода' : '⚠️ Ушло больше, чем пришло'}</span><b class="${f.left >= 0 ? 'pos' : 'neg'}">${money(Math.abs(f.left))}</b></div>
    ${f.main ? `<div class="row li"><span>🙋 Себе осталось · на ${esc(f.main.name)} ${f.current ? 'сейчас' : 'на конец месяца'}</span><b>${money(f.mainEnd)}</b></div>` : ''}
    <p class="small muted">«Обязательные» — операции, отмеченные в календаре (аренда, коммуналка, связь…). Добавь их туда на постоянку, чтобы картина была точной.</p></div>`;
}
// Откуда доход: по категориям + крупные поступления с кнопкой «Не доход»
function incomeHtml(st) {
  if (!st.income) return '';
  const cats = Object.entries(st.incByCat).sort((a, b) => b[1] - a[1]);
  const big = st.txs.filter(t => t.type === 'income').sort((a, b) => F.txKzt(S, b) - F.txKzt(S, a)).slice(0, 6);
  const mx = cats[0]?.[1] || 1;
  return `<div class="card"><div class="card-h"><h2>Откуда доход</h2><b class="pos">${money(st.income)}</b></div>
    ${cats.map(([c, v]) => `<div class="cb2"><div class="row"><span>${F.cat(S, c)?.icon || '•'} ${esc(F.catName(S, c))}</span><b>${money(v)}</b></div>${bar(v / mx, 'accent')}</div>`).join('')}
    <div class="small muted mt12">Крупные поступления:</div>
    ${big.map(t => `<div class="row li inc-row"><span class="min0" data-a="tx-edit" data-id="${t.id}"><b>${esc(txTitle(t))}</b><span class="small muted"> · ${U.fmtDate(t.date)} · ${esc(F.catName(S, t.categoryId))}</span></span><span class="right"><b class="pos">+${money(F.txKzt(S, t))}</b><button class="btn-mini" data-a="not-income" data-id="${t.id}">Не доход</button></span></div>`).join('')}
    <p class="small muted">Перевод себе с другой карты или депозита, выданный кредит, возврат долга — это не доход. Нажми «Не доход», и сумма перестанет раздувать доходы.</p></div>`;
}
function usualLine(usual, c, v) {
  if (!usual) return '';
  const u = usual.byCat[c] || 0;
  if (u < 500 && v < 500) return '';
  if (!u) return '<div class="small muted">раньше трат не было</div>';
  const d = Math.round((v / u - 1) * 100);
  if (Math.abs(d) < 10) return `<div class="small muted">как обычно (${money(u)})</div>`;
  return `<div class="small ${d > 0 ? 'neg' : 'pos'}">${d > 0 ? '▲' : '▼'} ${Math.abs(d)}% ${d > 0 ? 'больше' : 'меньше'} обычного <span class="muted">(${money(u)})</span></div>`;
}
// Календарь месяца: каждый день — сколько потрачено, дни без трат зелёные
function monthRhythmHtml(ym, ds) {
  const tracked = ds.days.filter(x => x.tracked);
  if (!tracked.length) return '';
  const sk = F.noSpendStreak(S);
  // цвет по месту дня среди дней с тратами: четверть самых «дешёвых» — светлые, четверть самых дорогих — яркие
  const sorted = ds.days.filter(x => x.spent >= 0.5).map(x => x.spent).sort((a, b) => a - b);
  const lvl = v => {
    if (v < 0.5) return 0;
    if (sorted.length < 4) return 2;
    const below = sorted.filter(x => x < v).length;
    return 1 + Math.min(3, Math.floor(below / sorted.length * 4));
  };
  const lead = (U.parseYmd(ym + '-01').getDay() + 6) % 7;
  const cells = [...Array(lead).fill('<i></i>'), ...ds.days.map(x => {
    const n = +x.date.slice(8);
    const cls = x.future ? 'fut' : x.before ? 'nod' : x.zero ? (x.today ? 'zero now' : 'zero') : 'h' + lvl(x.spent);
    const tip = x.future ? '' : x.before ? 'учёт ещё не вёлся' : x.zero ? (x.today ? 'пока без трат' : 'без трат') : money(x.spent);
    return `<button class="hm ${cls} ${x.today ? 'today' : ''}" ${x.future || x.before ? 'disabled' : `data-a="rep-open" data-k="day" data-d="${x.date}"`} title="${U.fmtDate(x.date)}: ${tip}"><span>${n}</span>${x.zero && !x.today ? '<em>✓</em>' : ''}</button>`;
  })].join('');
  return `<div class="card"><div class="card-h"><h2>Ритм месяца</h2><span class="small muted">нажми на день</span></div>
    <div class="hm-wd">${U.WD_SHORT.map(w => `<span>${w}</span>`).join('')}</div>
    <div class="hm-grid">${cells}</div>
    <div class="legend small mt6"><span><i class="sw zero"></i>без трат</span><span><i class="sw h1"></i><i class="sw h2"></i><i class="sw h3"></i><i class="sw h4"></i>меньше → больше</span></div>
    <div class="trio mt12"><div><span class="muted small">Дней без трат</span><b class="pos">${ds.zeroDays} <span class="small muted">из ${ds.trackedDays}</span></b></div>
      <div><span class="muted small">В среднем в день</span><b>${money(ds.avgDay)}</b></div>
      <div><span class="muted small">Когда тратил</span><b>${money(ds.avgActive)}</b></div></div>
    <div class="small mt6">${sk.current >= 1 ? `🔥 Серия без трат: <b>${sk.current} ${U.plural(sk.current, 'день', 'дня', 'дней')}</b>${sk.todayClean ? ' (с учётом сегодня)' : ''} · ` : ''}лучшая серия: <b>${sk.best} ${U.plural(sk.best, 'день', 'дня', 'дней')}</b></div>
    ${ds.start > ym + '-01' && ds.start <= U.dayInYm(ym, 31) ? `<div class="small muted mt6">Учёт начат ${U.fmtDate(ds.start)} — дни до этого не считаются.</div>` : ''}</div>`;
}
// Средние траты по дням недели
function weekdayHtml() {
  const w = F.weekdayPattern(S, 90);
  if (w.days < 14) return '';
  const mx = Math.max(1, ...w.avg);
  const top = w.avg.indexOf(Math.max(...w.avg)), low = w.avg.indexOf(Math.min(...w.avg));
  const names = ['понедельникам', 'вторникам', 'средам', 'четвергам', 'пятницам', 'субботам', 'воскресеньям'];
  return `<div class="card"><div class="card-h"><h2>По дням недели</h2><span class="small muted">среднее за ${w.days} дн.</span></div>
    <div class="wdbars">${w.avg.map((v, i) => `<div class="wkd ${i === top ? 'top' : ''}"><b>${kfmt(v)}</b><i style="height:${Math.round(v / mx * 70) + 2}px"></i><span>${U.WD_SHORT[i]}</span></div>`).join('')}</div>
    <p class="small muted mt6">Больше всего тратишь по ${names[top]} (${money(w.avg[top])}), меньше всего — по ${names[low]} (${money(w.avg[low])}). Дни без трат тоже входят в среднее.</p></div>`;
}
// Где чаще всего тратишь за месяц
function merchantsHtml(ym) {
  const list = F.topMerchants(S, ym + '-01', U.dayInYm(ym, 31), 6);
  if (list.length < 2) return '';
  return `<div class="card"><div class="card-h"><h2>Где тратишь больше всего</h2></div>${list.map(x => `<div class="row li"><span>${F.cat(S, x.catId)?.icon || '•'} ${esc(x.name)} <span class="small muted">· ${x.count} ${U.plural(x.count, 'раз', 'раза', 'раз')}${x.count > 1 ? `, в среднем ${money(x.sum / x.count)}` : ''}</span></span><b>${money(x.sum)}</b></div>`).join('')}</div>`;
}

// ----- Чеки и цены -----
function vPrices() {
  const tabs = [['receipts', 'Чеки'], ['products', 'Товары'], ['stores', 'Где дешевле']];
  const html = `
    <div class="seg rep-seg">${tabs.map(([k, l]) => `<button class="${ui.priceTab === k ? 'on' : ''}" data-a="price-tab" data-k="${k}">${l}</button>`).join('')}</div>
    ${ui.priceTab !== 'stores' ? `<div class="search"><input id="pq" type="search" placeholder="${ui.priceTab === 'receipts' ? '🔍 Магазин или товар' : '🔍 Найти товар: молоко, хлеб…'}" value="${esc(ui.priceQ)}"></div>` : ''}
    <div id="plist">${priceTabHtml()}</div>`;
  return {
    html, mount(v) {
      const q = $('#pq', v);
      if (q) q.oninput = e => { ui.priceQ = e.target.value; $('#plist').innerHTML = priceTabHtml(); };
    },
  };
}
function priceTabHtml() {
  const q = F.productKey(ui.priceQ);
  if (ui.priceTab === 'receipts') {
    let list = F.receipts(S);
    const total = list.length;
    if (q) list = list.filter(t => F.productKey(F.storeName(t)).includes(q) || t.items.some(i => F.productKey(i.name).includes(q)));
    const monthSum = U.sum(F.receipts(S).filter(t => t.date.startsWith(U.curYm())), t => t.amount);
    return `<div class="row gap"><button class="btn primary grow" data-a="receipt-qr">🔳 QR-код</button><button class="btn grow" data-a="receipt">📷 Фото</button><button class="btn grow" data-a="receipt-new">✍️ Вручную</button></div>
      ${total ? `<p class="small muted">Чеков: ${total} · в этом месяце на ${money(monthSum)}</p>` : ''}
      ${!total ? '<div class="empty">Чеков пока нет. Сфотографируй чек — ИИ разберёт товары и цены. Потом здесь появится, где что дешевле.</div>'
      : !list.length ? '<div class="empty">Не найдено</div>'
      : `<div class="card list">${list.slice(0, 200).map(t => `<div class="tx" data-a="receipt-edit" data-id="${t.id}"><div class="ic">🧾</div><div class="grow min0"><div class="t1">${esc(F.storeName(t))}</div><div class="sub">${U.fmtDateRel(t.date)} · ${t.items.length} поз. · ${esc(t.items.slice(0, 3).map(i => i.name).join(', '))}</div></div><div class="amt">${money(t.amount)}</div></div>`).join('')}</div>`}`;
  }
  const idx = F.priceIndex(S);
  if (!idx.length) return '<div class="empty">Сфотографируй несколько чеков из разных магазинов — здесь появится, где и какие продукты дешевле.</div>';
  if (ui.priceTab === 'products') {
    const list = q ? idx.filter(x => x.key.includes(q)) : idx;
    if (!list.length) return '<div class="empty">Не найдено</div>';
    return `<p class="small muted">Нажми на товар — увидишь цены во всех магазинах.</p><div class="card list">${list.slice(0, 200).map(x => {
      const ch = x.count > 1 && Math.abs(x.change) >= 1 ? `<div class="small ${x.change > 0 ? 'neg' : 'pos'}">${x.change > 0 ? '▲' : '▼'}${Math.abs(Math.round(x.change))}%</div>` : '';
      const where = x.stores.length > 1 ? `дешевле в ${esc(x.cheapest.name)} — ${money(x.cheapest.avg)}` : esc(x.last.store);
      return `<div class="tx" data-a="price-open" data-k="${esc(x.key)}"><div class="grow min0"><div class="t1">${esc(x.name)}</div><div class="sub">${x.count}× · ${where}</div></div><div class="amt">${money(x.last.price)}${ch}</div></div>`;
    }).join('')}</div>`;
  }
  // Где дешевле
  const stores = F.storeIndex(S, idx);
  const ranked = stores.filter(st => st.index != null);
  const saves = idx.filter(x => x.overpay >= 50).sort((a, b) => b.overpay - a.overpay);
  const totalSave = U.sum(saves, x => x.overpay);
  const maxIdx = Math.max(1.0001, ...ranked.map(st => st.index));
  return `
    ${ranked.length ? `<div class="card"><div class="card-h"><h2>Рейтинг магазинов</h2></div>
      <p class="small muted">Сравниваются одинаковые товары, купленные в разных магазинах. 0% — самый дешёвый вариант.</p>
      ${ranked.map((st, i) => { const pct = Math.round((st.index - 1) * 100); return `<div class="cb2"><div class="row"><span>${i === 0 ? '🏆 ' : ''}${esc(st.name)}</span><span><b class="${pct === 0 ? 'pos' : ''}">${pct === 0 ? 'дешевле всех' : '+' + pct + '%'}</b></span></div>${bar((st.index - 1) / (maxIdx - 1 || 1), 'series')}<div class="small muted">сравнено товаров: ${st.compared} · самый дешёвый по ${st.cheapest} · визитов ${st.visits} · ${money(st.spent)}</div></div>`; }).join('')}</div>`
      : `<div class="card"><p class="small muted">Чтобы сравнить магазины, нужны одинаковые товары из разных магазинов. Фотографируй чеки и там, и там — сравнение появится само. Если один товар называется по-разному, переименуй его в «Товарах», и записи объединятся.</p></div>`}
    ${saves.length ? `<div class="card"><div class="card-h"><h2>Где можно сэкономить</h2></div>
      <p class="small">Если бы эти товары покупал там, где дешевле, сэкономил бы <b class="pos">${money(totalSave)}</b>.</p>
      ${saves.slice(0, 15).map(x => { const dear = x.stores[x.stores.length - 1]; const diff = Math.round((1 - x.cheapest.avg / dear.avg) * 100); return `<div class="row li" data-a="price-open" data-k="${esc(x.key)}"><span class="min0"><b>${esc(x.name)}</b><br><span class="small muted">в ${esc(x.cheapest.name)} ${money(x.cheapest.avg)}, в ${esc(dear.name)} ${money(dear.avg)} (−${diff}%)</span></span><b class="pos">${money(x.overpay)}</b></div>`; }).join('')}</div>` : ''}
    ${stores.length ? `<div class="card"><div class="card-h"><h2>Траты по магазинам (по чекам)</h2></div>${[...stores].sort((a, b) => b.spent - a.spent).map(st => `<div class="row li"><span>${esc(st.name)} <span class="small muted">· ${st.visits} ${U.plural(st.visits, 'чек', 'чека', 'чеков')}</span></span><b>${money(st.spent)}</b></div>`).join('')}</div>` : ''}`;
}

function openProduct(key) {
  const x = F.priceIndex(S).find(p => p.key === key);
  if (!x) return;
  const best = x.cheapest.avg;
  const html = `
    <div class="trio"><div><span class="muted small">Последняя</span><b>${money(x.last.price)}</b></div><div><span class="muted small">Мин</span><b class="pos">${money(x.min)}</b></div><div><span class="muted small">Макс</span><b>${money(x.max)}</b></div></div>
    ${x.count > 1 && Math.abs(x.change) >= 1 ? `<p class="small mt6">С ${U.fmtDate(x.first.date)} цена ${x.change > 0 ? 'выросла' : 'снизилась'} на <b class="${x.change > 0 ? 'neg' : 'pos'}">${Math.abs(Math.round(x.change))}%</b>.</p>` : ''}
    <div class="field mt12"><span class="lbl">Цены по магазинам (за штуку/единицу)</span>
      <table class="tbl small"><thead><tr><th>Магазин</th><th>Средняя</th><th>Мин</th><th>Раз</th></tr></thead><tbody>
      ${x.stores.map((st, i) => `<tr class="${i === 0 && x.stores.length > 1 ? 'best' : ''}"><td>${i === 0 && x.stores.length > 1 ? '🏆 ' : ''}${esc(st.name)}</td><td>${money(st.avg)}${i > 0 ? `<div class="small neg">+${Math.round((st.avg / best - 1) * 100)}%</div>` : ''}</td><td>${money(st.min)}</td><td>${st.count}</td></tr>`).join('')}
      </tbody></table></div>
    ${x.overpay >= 1 ? `<p class="small">Переплата по сравнению с покупкой в ${esc(x.cheapest.name)}: <b class="neg">${money(x.overpay)}</b>.</p>` : ''}
    <div class="field"><span class="lbl">История покупок</span>${[...x.entries].reverse().map(e => `<div class="row li small" data-a="receipt-edit" data-id="${e.txId}"><span>${U.fmtDate(e.date)} · ${esc(e.store)}${e.qty !== 1 ? ` · ${e.qty} шт.` : ''}</span><b>${money(e.price)}</b></div>`).join('')}</div>
    <button class="btn ghost block mt12" data-m="rename">✏️ Переименовать товар (объединить с другим)</button>`;
  sheet(html, {
    title: x.name, onMount(r, close) {
      $('[data-m=rename]', r).onclick = () => { close(); setTimeout(() => renameProduct(x), 60); };
    },
  });
}
function renameProduct(x) {
  const names = F.priceIndex(S).filter(p => p.key !== x.key).map(p => p.name).slice(0, 300);
  sheet(`<form class="form" id="rnf"><label class="field"><span class="lbl">Новое название для всех покупок «${esc(x.name)}»</span><input name="n" list="prodnames" value="${esc(x.name)}" autocomplete="off"></label>
    <datalist id="prodnames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <p class="small muted">Если выбрать название другого товара, их цены объединятся — так удобно, когда один товар в разных магазинах записан по-разному.</p>
    <button class="btn primary block">Сохранить</button></form>`, {
    title: 'Переименовать', onMount(r, close) {
      const f = $('#rnf', r);
      f.onsubmit = e => {
        e.preventDefault();
        const n = fv(f, 'n').trim();
        if (!n) return;
        let k = 0;
        for (const t of S.transactions) for (const it of t.items || []) if (F.productKey(it.name) === x.key) { it.name = n; k++; }
        close(); commit(`Переименовано: ${k}`);
      };
    },
  });
}

// Редактор чека: магазин, дата, позиции (добавить/изменить/удалить), удаление чека
function openReceiptEditor(txId = null, preset = {}) {
  const tx = txId ? S.transactions.find(t => t.id === txId) : null;
  if (txId && !tx) return;
  const fromBank = !!tx && tx.source !== 'receipt' && tx.source !== 'manual';
  const items = (tx?.items || []).map(i => ({ ...i }));
  if (!items.length) items.push({ name: '', qty: 1, price: '', sum: '', categoryId: 'food' });
  const st = { store: tx ? F.storeName(tx) : (preset.store || ''), date: tx?.date || preset.date || U.today(), accountId: tx?.accountId || S.settings.defaultAccount };
  const rowHtml = (it, i) => `<div class="ritem" data-i="${i}">
      <div class="row"><input class="rname" data-f="name" value="${esc(it.name)}" placeholder="Название товара"><button type="button" class="rdel" data-del="${i}" aria-label="Удалить позицию">✕</button></div>
      <div class="rnums"><input data-f="qty" inputmode="decimal" value="${it.qty ?? 1}" aria-label="Количество"><span>×</span><input data-f="price" inputmode="decimal" value="${it.price ?? ''}" placeholder="цена" aria-label="Цена"><span>=</span><input data-f="sum" inputmode="decimal" value="${it.sum ?? ''}" placeholder="сумма" aria-label="Сумма"></div>
      ${catSelect('expense', it.categoryId, 'data-f="categoryId" class="mini"')}
    </div>`;
  const html = `<form class="form" id="ref" autocomplete="off">
    <div class="row2"><label class="field"><span class="lbl">Магазин</span><input name="store" value="${esc(st.store)}" placeholder="Magnum, Small…"></label>
    <label class="field"><span class="lbl">Дата</span><input type="date" name="date" value="${st.date}" ${fromBank ? 'disabled' : ''}></label></div>
    ${fromBank ? `<p class="small muted">Чек прикреплён к операции из банка на ${money(tx.amount)} — сумма и дата берутся из банка.</p>` : `<div class="field"><span class="lbl">Оплата</span>${accChips('acc', st.accountId)}</div>`}
    <div class="field"><span class="lbl">Позиции</span><div id="ritems">${items.map(rowHtml).join('')}</div>
      <button type="button" class="btn ghost small mt6" id="radd">+ Позиция</button></div>
    <div class="row li"><span>Сумма позиций</span><b id="rsum"></b></div>
    ${fromBank ? '' : `<label class="field"><span class="lbl">Итого по чеку, ${U.curSym()}</span><input name="total" inputmode="decimal" value="${tx?.amount ?? preset.total ?? ''}" placeholder="пусто — сумма позиций"></label>`}
    <p class="small warn" id="rwarn" hidden></p>
    <div class="actions">${tx ? '<button type="button" class="btn ghost danger" data-delr>Удалить</button>' : ''}<button class="btn primary grow">Сохранить</button></div>
  </form>`;
  sheet(html, {
    title: tx ? '🧾 Чек' : '🧾 Новый чек', full: true, onMount(r, close) {
      const f = $('#ref', r), box = $('#ritems', r);
      const read = () => $$('.ritem', box).map(row => {
        const g = k => row.querySelector(`[data-f="${k}"]`).value;
        return { name: g('name').trim(), qty: U.parseAmount(g('qty')) || 1, price: U.parseAmount(g('price')), sum: U.parseAmount(g('sum')), categoryId: g('categoryId') };
      });
      const totals = () => {
        const list = read().filter(i => i.name && i.sum > 0);
        const sm = U.sum(list, i => i.sum);
        $('#rsum', r).textContent = money(sm);
        const target = fromBank ? tx.amount : U.parseAmount(fv(f, 'total'));
        const w = $('#rwarn', r);
        w.hidden = !(target > 0 && Math.abs(target - sm) > 1);
        w.textContent = `Сумма позиций ${money(sm)} не совпадает с итогом ${money(target)} — проверь.`;
      };
      box.addEventListener('input', e => {
        const row = e.target.closest('.ritem');
        if (!row) return;
        const q = row.querySelector('[data-f=qty]'), pr = row.querySelector('[data-f=price]'), su = row.querySelector('[data-f=sum]');
        const qty = U.parseAmount(q.value) || 1;
        if (e.target === q || e.target === pr) { const p = U.parseAmount(pr.value); if (p > 0) su.value = Math.round(p * qty * 100) / 100; }
        else if (e.target === su) { const sm = U.parseAmount(su.value); if (sm > 0) pr.value = Math.round(sm / qty * 100) / 100; }
        totals();
      });
      box.addEventListener('click', e => {
        const d = e.target.closest('[data-del]');
        if (!d) return;
        d.closest('.ritem').remove();
        totals();
      });
      $('#radd', r).onclick = () => {
        box.insertAdjacentHTML('beforeend', rowHtml({ name: '', qty: 1, price: '', sum: '', categoryId: read().at(-1)?.categoryId || 'food' }, Date.now()));
        box.lastElementChild.querySelector('.rname').focus();
      };
      f.elements.total?.addEventListener('input', totals);
      totals();
      $('[data-delr]', r)?.addEventListener('click', () => deleteReceipt(tx, close));
      f.onsubmit = e => {
        e.preventDefault();
        const list = read().filter(i => i.name && i.sum > 0).map(i => ({ ...i, price: i.price > 0 ? i.price : Math.round(i.sum / i.qty * 100) / 100 }));
        if (!list.length) { toast('Добавь хотя бы одну позицию с названием и суммой'); return; }
        const store = fv(f, 'store').trim() || 'Без названия';
        const byCat = {};
        list.forEach(i => { byCat[i.categoryId] = (byCat[i.categoryId] || 0) + i.sum; });
        const mainCat = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0][0];
        if (tx) {
          tx.items = list; tx.receiptStore = store; tx.categoryId = mainCat;
          if (!fromBank) {
            Object.assign(tx, { date: fv(f, 'date') || tx.date, accountId: fv(f, 'acc') || tx.accountId, amount: U.parseAmount(fv(f, 'total')) || U.sum(list, i => i.sum), note: store, merchant: store });
          }
        } else {
          S.transactions.push({ id: U.uid(), type: 'expense', amount: U.parseAmount(fv(f, 'total')) || U.sum(list, i => i.sum), categoryId: mainCat, accountId: fv(f, 'acc') || S.settings.defaultAccount, date: fv(f, 'date') || U.today(), note: store, merchant: store, receiptStore: store, items: list, receiptLink: preset.link || null, source: 'receipt', created: Date.now() });
        }
        close(); commit('Чек сохранён');
      };
    },
  });
}

function deleteReceipt(tx, closeEditor) {
  const fromBank = tx.source !== 'receipt' && tx.source !== 'manual';
  if (!fromBank) {
    ask('Удалить чек?', `Чек «${esc(F.storeName(tx))}» на ${money(tx.amount)} и эта трата удалятся.`, 'Удалить', true).then(ok => {
      if (!ok) return;
      deleteTx(tx.id); closeEditor(); commit('Чек удалён');
    });
    return;
  }
  sheet(`<p class="small">Этот чек прикреплён к операции из банка на ${money(tx.amount)}.</p>
    <div class="menu"><button data-m="items"><i>🧾</i>Удалить только чек — операция останется</button><button data-m="all"><i>🗑️</i>Удалить операцию вместе с чеком</button></div>`, {
    title: 'Удалить чек?', onMount(r, close) {
      $$('[data-m]', r).forEach(b => b.onclick = () => {
        if (b.dataset.m === 'items') { delete tx.items; delete tx.receiptStore; delete tx.receiptLink; }
        else deleteTx(tx.id);
        close(); closeEditor(); commit(b.dataset.m === 'items' ? 'Чек удалён, операция осталась' : 'Удалено');
      });
    },
  });
}

// ----- Уроки -----
function vLearn() {
  const avg = F.avgMonthly(S, 3);
  const inc = S.settings.monthlyIncome || avg?.income || 0;
  const mine = avg ? `<div class="card"><h2>Твои цифры</h2>
      <div class="row li small"><span>Средние расходы в месяц</span><b>${money(avg.spending)}</b></div>
      <div class="row li small"><span>Подушка на 3–6 месяцев</span><b>${money(avg.spending * 3)} – ${money(avg.spending * 6)}</b></div>
      ${inc ? `<div class="row li small"><span>10% дохода на накопления</span><b>${money(inc * 0.1)}/мес</b></div>
      <div class="row li small"><span>Час твоей работы</span><b>≈ ${money(inc / 176)}</b></div>` : ''}
      <p class="small muted">Посчитано по ${avg.months} ${U.plural(avg.months, 'полному месяцу', 'полным месяцам', 'полным месяцам')} учёта.</p></div>` : '';
  const html = `${mine}
    <h2 class="sec">Калькуляторы</h2>
    <details class="card calc" open><summary>📈 Вклад: сколько будет</summary><form class="form" id="c-dep" autocomplete="off">
      <div class="row2"><label class="field"><span class="lbl">Сейчас, ${U.curSym()}</span><input name="a" inputmode="decimal" value="100000"></label><label class="field"><span class="lbl">Пополнять в месяц, ${U.curSym()}</span><input name="m" inputmode="decimal" value="20000"></label></div>
      <div class="row2"><label class="field"><span class="lbl">Ставка, % годовых</span><input name="r" inputmode="decimal" value="14"></label><label class="field"><span class="lbl">Срок, месяцев</span><input name="n" inputmode="numeric" value="12"></label></div>
      <label class="field"><span class="lbl">Инфляция, % в год (в РК — 9,2% на октябрь 2026)</span><input name="i" inputmode="decimal" value="9.2"></label>
      <div class="calc-out" id="o-dep"></div></form></details>
    <details class="card calc"><summary>🏦 Кредит: платёж и переплата</summary><form class="form" id="c-loan" autocomplete="off">
      <div class="row2"><label class="field"><span class="lbl">Сумма, ${U.curSym()}</span><input name="a" inputmode="decimal" value="1000000"></label><label class="field"><span class="lbl">Ставка (ГЭСВ), %</span><input name="r" inputmode="decimal" value="24"></label></div>
      <label class="field"><span class="lbl">Срок, месяцев</span><input name="n" inputmode="numeric" value="24"></label>
      <div class="calc-out" id="o-loan"></div></form></details>
    <details class="card calc"><summary>🎯 Цель: сколько откладывать</summary><form class="form" id="c-goal" autocomplete="off">
      <div class="row2"><label class="field"><span class="lbl">Нужно, ${U.curSym()}</span><input name="a" inputmode="decimal" value="500000"></label><label class="field"><span class="lbl">Уже есть, ${U.curSym()}</span><input name="h" inputmode="decimal" value="0"></label></div>
      <div class="row2"><label class="field"><span class="lbl">За сколько месяцев</span><input name="n" inputmode="numeric" value="10"></label><label class="field"><span class="lbl">Ставка депозита, %</span><input name="r" inputmode="decimal" value="0"></label></div>
      <div class="calc-out" id="o-goal"></div></form></details>
    <h2 class="sec">Уроки</h2>
    ${LESSONS.map(l => `<details class="card lesson"><summary><span>${l.icon}</span> ${esc(l.title)}</summary><div class="lbody">${md(l.body)}</div></details>`).join('')}
    <button class="btn block mt12" data-a="chat-ask" data-q="Объясни простыми словами: ">🤖 Спросить ИИ про финансы</button>
    <p class="small muted mt6">Калькуляторы считают примерно: ежемесячная капитализация и аннуитетный платёж. Точные условия — в договоре банка.</p>`;
  return {
    html, mount(v) {
      const num = (f, n) => U.parseAmount(fv(f, n)) || 0;
      const calc = {
        dep: f => {
          const a = num(f, 'a'), m = num(f, 'm'), r = num(f, 'r') / 1200, n = Math.min(600, Math.round(num(f, 'n')));
          let b = a, put = a;
          for (let i = 0; i < n; i++) { b = b * (1 + r) + m; put += m; }
          const inf = num(f, 'i') / 100, years = n / 12;
          const real = b / Math.pow(1 + inf, years);
          const effRate = (Math.pow(1 + r, 12) - 1) * 100, realRate = ((1 + effRate / 100) / (1 + inf) - 1) * 100;
          return `<div class="big2 pos">${money(b)}</div><div class="row li small"><span>Вложишь</span><b>${money(put)}</b></div><div class="row li small"><span>Проценты</span><b class="pos">+${money(b - put)}</b></div>
            <div class="row li small"><span>Эффективная ставка (с капитализацией)</span><b>${effRate.toFixed(1).replace('.', ',')}%</b></div>
            <div class="row li small"><span>В сегодняшних деньгах (за вычетом инфляции)</span><b>${money(real)}</b></div>
            <div class="small ${realRate >= 0 ? 'pos' : 'neg'}">Реальная доходность: ${realRate >= 0 ? '+' : ''}${realRate.toFixed(1).replace('.', ',')}% в год${realRate < 0 ? ' — вклад не защищает от инфляции' : ''}. ${effRate > 0 ? ` По правилу 72 сумма удвоится примерно за ${String(Math.round(72 / effRate * 10) / 10).replace('.', ',')} ${U.plural(Math.round(72 / effRate), 'год', 'года', 'лет')}.` : ''}</div>`;
        },
        loan: f => {
          const a = num(f, 'a'), r = num(f, 'r') / 1200, n = Math.max(1, Math.round(num(f, 'n')));
          const pay = r ? a * r / (1 - Math.pow(1 + r, -n)) : a / n;
          const h = F.hoursOfWork(S, pay);
          return `<div class="big2">${money(pay)}<span class="small muted"> в месяц</span></div><div class="row li small"><span>Всего отдашь</span><b>${money(pay * n)}</b></div><div class="row li small"><span>Переплата</span><b class="neg">+${money(pay * n - a)}</b></div>${inc ? `<div class="small ${pay > inc * 0.4 ? 'neg' : 'muted'}">Это ${Math.round(pay / inc * 100)}% дохода${pay > inc * 0.4 ? ' — слишком большая нагрузка (ориентир до 30–40%)' : ''}${h ? ` · ≈ ${Math.round(h)} ч работы` : ''}.</div>` : ''}`;
        },
        goal: f => {
          const a = num(f, 'a'), h = num(f, 'h'), n = Math.max(1, Math.round(num(f, 'n'))), r = num(f, 'r') / 1200;
          const grow = h * Math.pow(1 + r, n);
          const need = Math.max(0, a - grow);
          const per = r ? need * r / (Math.pow(1 + r, n) - 1) : need / n;
          return need <= 0 ? '<div class="pos"><b>Уже хватает 🎉</b></div>' : `<div class="big2">${money(per)}<span class="small muted"> в месяц</span></div><div class="small muted">≈ ${money(per / 4.35)} в неделю${inc ? ` · ${Math.round(per / inc * 100)}% дохода` : ''}</div>`;
        },
      };
      for (const k of Object.keys(calc)) {
        const f = $('#c-' + k, v), o = $('#o-' + k, v);
        const run = () => { o.innerHTML = calc[k](f); };
        f.oninput = run; f.onsubmit = e => e.preventDefault(); run();
      }
    },
  };
}

// ----- Импорт -----
function vImport() {
  const html = `
    <div class="card"><h2>📄 Выписка Kaspi (PDF)</h2>
      <p class="small muted">В приложении Kaspi: <b>Мой Банк → Kaspi Gold → Выписка</b>, выбери период и нажми «Отправить». Сохрани файл или сразу выбери «${esc(APP)}» в списке «Поделиться» (Android).</p>
      <button class="btn primary block" data-a="import-pdf">Выбрать PDF</button>
      <p class="small muted mt6">Импортируются все операции: покупки, переводы, пополнения, снятия. Повторный импорт той же выписки не создаст дублей.</p></div>
    <div class="card"><h2>🐷 Выписка депозита (PDF)</h2>
      <p class="small muted">В Kaspi: <b>Мой Банк → Kaspi Депозит → Выписка</b>. Пополнения запишутся переводом в копилку, вознаграждение — доходом «Проценты». Если тот же перевод уже есть из выписки Kaspi Gold или уведомления, второй раз он не добавится.</p>
      <button class="btn block" data-a="import-pdf">Выбрать PDF депозита</button></div>
    <div class="card"><h2>🧾 Чек из магазина</h2>
      <p class="small muted">Сфотографируй чек целиком — ИИ прочитает товары и цены и разложит по категориям. Если покупка уже есть из Kaspi, чек прикрепится к ней.</p>
      <div class="row gap"><button class="btn primary grow" data-a="receipt-qr">🔳 По QR-коду</button><button class="btn grow" data-a="receipt">📷 По фото</button></div>
      <p class="small muted mt6">По QR-коду товары берутся прямо с сайта оператора фискальных данных — точнее, чем по фото.</p></div>
    <div class="card"><h2>📋 Текст уведомлений или SMS</h2>
      <p class="small muted">Скопируй текст пушей Kaspi (можно несколько сразу) и вставь — операции распознаются.</p>
      <button class="btn block" data-a="paste">Вставить текст</button></div>
    <div class="card"><h2>💾 Резервная копия</h2>
      <p class="small muted">Перенос на новый телефон или восстановление.</p>
      <div class="row gap"><button class="btn grow" data-a="backup-export">Сохранить</button><button class="btn grow" data-a="backup-import">Восстановить</button></div></div>`;
  return { html };
}

// ----- Настройки -----
function vSettings() {
  const st = S.settings;
  const html = `
    <form class="card form" id="setf">
      <h2>Профиль</h2>
      <label class="field"><span class="lbl">Имя</span><input name="name" value="${esc(st.name)}" placeholder="Как к тебе обращаться"></label>
      <div class="row2">
        <div class="field"><span class="lbl">Зарплата и аванс</span><button type="button" class="btn block" data-a="pay-setup">${F.payEvents(S).length ? F.payEvents(S).sort((a, b) => a.pay.localeCompare(b.pay)).reverse().map(e => `${e.pay === 'advance' ? '💵' : '💼'} ${+e.date.slice(8)}-го`).join(' · ') : 'Указать'}</button></div>
        <label class="field"><span class="lbl">Доход в месяц</span><input name="monthlyIncome" inputmode="decimal" value="${st.monthlyIncome || ''}" placeholder="для «часов работы»"></label>
      </div>
      <label class="field"><span class="lbl">Счёт для быстрого ввода</span>${accChips('defaultAccount', st.defaultAccount)}</label>
      <div class="row li"><span>💱 Основная валюта<div class="small muted">В ней итоги, бюджеты, цели, календарь. Счета в других валютах показываются в своей валюте и рядом — в основной.</div></span><button type="button" class="btn small" data-a="base-cur">${F.base(S)} ${F.curSym(F.base(S))}</button></div>
      <h2 class="mt12">ИИ-помощник</h2>
      <p class="small pos">✓ ИИ уже подключён — бесплатный Google Gemini, ничего вводить не нужно.</p>
      <label class="field"><span class="lbl">Модель ИИ</span><select name="model">${AI.MODELS.map(m => `<option value="${m.id}" ${m.id === st.model ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}<option value="__custom" ${!AI.FREE_IDS.includes(st.model) ? 'selected' : ''}>Своя модель…</option></select></label>
      <label class="field" id="custw" ${AI.FREE_IDS.includes(st.model) ? 'hidden' : ''}><span class="lbl">ID своей модели</span><input name="customModel" autocomplete="off" autocapitalize="off" spellcheck="false" value="${AI.FREE_IDS.includes(st.model) ? '' : esc(st.model)}" placeholder="например gemini-3.1-pro-preview"></label>
      <details class="small"><summary class="muted">Хочу модель мощнее</summary><p class="muted">Выбери «Своя модель…» и впиши её ID (например, <b>gemini-3.1-pro-preview</b>). Мощные модели обычно платные: для них вставь ниже свой ключ с подключённой оплатой. Ключ <b>sk-ant-…</b> переключит приложение на Claude (ID вроде claude-opus-5-5). Если своя модель не ответит, приложение само вернётся к бесплатной.</p>
      <label class="field"><span class="lbl">Свой ключ ИИ (необязательно)</span><input name="apiKey" type="password" autocomplete="off" value="${esc(st.apiKey)}" placeholder="пусто — используется встроенный бесплатный"></label></details>
      <p class="small muted">Бесплатный ключ Gemini: aistudio.google.com → Get API key. Если лимит выбранной модели закончится, приложение само переключится на запасную. Ключ хранится только на телефоне и не попадает в резервную копию.</p>
      <div class="row gap"><button class="btn primary grow">Сохранить</button><button type="button" class="btn grow" data-a="ai-test">Проверить ИИ</button></div>
    </form>

    <div class="card"><div class="card-h"><h2>Счета</h2><button class="btn small" data-a="acc-add">+ Счёт</button></div>
      ${S.accounts.filter(a => !F.isFamily(a)).map(a => `<div class="row li" data-a="acc-edit" data-id="${a.id}"><span>${a.icon} ${esc(a.name)}${F.isDeposit(a) ? ` <span class="muted small">· копилка${a.rate ? ' ' + a.rate + '%' : ''}</span>` : ''}${a.hidden ? ' <span class="muted small">(скрыт)</span>' : ''}</span><b class="right">${F.isDeposit(a) && !ui.showSav ? '•••• ' + F.curSym(F.accCur(a)) : accAmt(a, F.accountBalance(S, a))}</b></div>`).join('')}
      ${S.accounts.some(F.isDeposit) ? `<div class="right">${eyeBtn()}</div>` : ''}
      ${ratesLine()}
      <p class="small muted">Нажми на счёт, чтобы указать точный остаток, если он разошёлся с банком.</p></div>

    <div class="card"><div class="card-h"><h2>Категории</h2><button class="btn small" data-a="cat-add">+ Категория</button></div>
      <div class="chips wrap">${S.categories.map(c => `<button class="pill ${c.hidden ? 'dim' : ''}" data-a="cat-edit" data-id="${c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}</div></div>

    ${N.isNative ? autoCardHtml() : `<div class="card"><h2>⚡ Автоматический учёт</h2><p class="small muted">Запись трат из уведомлений банков, напоминания о платежах и виджет работают в Android-версии (APK). Голосовой ввод работает и здесь, если браузер его поддерживает.</p></div>`}

    <div class="card"><h2>Безопасность и вид</h2>
      <div class="row li"><span>🔒 PIN-код при входе</span>${st.pinHash ? '<button class="btn small" data-a="pin-remove">Убрать</button>' : '<button class="btn small" data-a="pin-set">Включить</button>'}</div>
      ${st.pinHash ? bioCardHtml() : ''}
      <div class="row li"><span>🎨 Тема</span><span class="chips">${[['auto', 'Авто'], ['dark', 'Тёмная'], ['light', 'Светлая']].map(([v, l]) => `<button class="pill ${st.theme === v ? 'on' : ''}" data-a="theme" data-v="${v}">${l}</button>`).join('')}</span></div></div>

    ${driveCardHtml()}
    <div class="card"><h2>Данные</h2>
      <div class="row li"><span>📅 Учёт веду с <b>${U.fmtDate(F.trackingStart(S))}</b></span><button class="btn-mini" data-a="start-date">Изменить</button></div>
      <div class="row gap"><button class="btn grow" data-a="backup-export">💾 Сохранить копию</button><button class="btn grow" data-a="backup-import">📂 Восстановить</button></div>
      <button class="btn block" data-a="csv-export">📊 Выгрузить операции в Excel (CSV)</button>
      <p class="small muted">Операций: ${S.transactions.length} · платежей в календаре: ${S.events.length}${st.lastBackup ? ` · копия от ${U.fmtDate(st.lastBackup)}` : ''}</p>
      <button class="btn ghost danger block" data-a="wipe">Удалить все данные</button></div>

    <div class="card"><h2>О приложении</h2>
      <div class="row li"><span>Версия</span><b>${esc(self.APP_VERSION)}</b></div>
      <button class="btn block" data-a="check-update">Проверить обновления</button>
      ${N.isNative && self.APP_REPO ? `<button class="btn ghost block mt6" data-a="open-releases">Открыть страницу релизов</button><p class="small muted">Сборка ${esc(self.APP_BUILD)} · ${esc(self.APP_REPO)}</p>` : ''}</div>`;
  return {
    html, mount(v) {
      $('#autocard', v)?.addEventListener('change', e => {
        const el = e.target;
        if (el.dataset.app) N.setApp(el.dataset.app, el.checked);
        else if (el.dataset.opt) S.settings[el.dataset.opt] = el.checked;
        else if (el.dataset.optTime != null && /^\d{2}:\d{2}$/.test(el.value)) S.settings.eveningTime = el.value;
        else return;
        save(); scheduleSync(); toast('Сохранено');
      });
      const setf = $('#setf', v);
      setf.elements.model.onchange = () => { $('#custw', v).hidden = setf.elements.model.value !== '__custom'; if (!$('#custw', v).hidden) setf.elements.customModel.focus(); };
      $('#setf', v).onsubmit = e => {
        e.preventDefault();
        const f = e.target;
        Object.assign(S.settings, {
          name: fv(f, 'name').trim(),
          monthlyIncome: U.parseAmount(fv(f, 'monthlyIncome')) || null,
          defaultAccount: fv(f, 'defaultAccount') || S.settings.defaultAccount,
          apiKey: fv(f, 'apiKey').trim(), model: readModel(f),
        });
        commit('Сохранено');
      };
    },
  };
}

function readModel(f) {
  if (fv(f, 'model') !== '__custom') return fv(f, 'model');
  const id = fv(f, 'customModel').trim().replace(/^models\//, '');
  if (/^[a-z0-9][a-z0-9._-]{2,80}$/i.test(id)) return id;
  if (id) toast('Странный ID модели — оставил бесплатную');
  return AI.FREE_IDS[0];
}

// ============ Потяни вниз — обновить всё ============
// Отметить в календаре платежи и зарплату по уже записанным операциям (за 45 дней)
function relinkRecent() {
  const from = U.addDays(U.today(), -45);
  const list = S.transactions.filter(t => t.date >= from && t.type !== 'transfer' && !t.eventId && t.source !== 'calendar' && !F.isFamily(F.acc(S, t.accountId)));
  F.routeImport(S, list);
  let n = 0;
  for (const t of list) { for (const r of t._route || []) if (r.kind === 'event' && applyRoute(t, r)) n++; delete t._route; }
  return n;
}
let refreshing = false;
async function refreshAll() {
  if (refreshing) return;
  refreshing = true;
  const before = S.transactions.length;
  try {
    if (N.isNative) { processPushQueue(); await handleNativeShared(); syncDriveStatus(); }
    const linked = relinkRecent();
    await Promise.race([updateRates(S.accounts.some(a => F.accCur(a) !== F.base(S)), true), new Promise(r => setTimeout(r, 5000))]);
    lastUpdateCheck = 0;
    if (N.isNative) checkApkUpdate(); else swReg?.update().catch(() => { });
    save(); syncNative(); pushSnapshot(true);
    refresh();
    const added = S.transactions.length - before;
    toast(added || linked ? `Обновлено: ${added ? `новых операций ${added}` : ''}${added && linked ? ', ' : ''}${linked ? `отмечено в календаре ${linked}` : ''}` : 'Всё актуально ✓');
  } catch (e) { toast('Не удалось обновить: ' + e.message); }
  finally { refreshing = false; }
}
function setupPullToRefresh() {
  const ind = document.createElement('div');
  ind.id = 'ptr';
  ind.innerHTML = '<div class="ptr-c"><span class="ptr-i">↓</span></div>';
  document.body.append(ind);
  const TH = 70, MAX = 110;
  let y0 = null, dy = 0, active = false;
  const set = (h, state) => {
    ind.style.transform = `translate(-50%, ${Math.min(h, MAX) - 50}px)`;
    ind.style.opacity = Math.min(1, h / 40);
    ind.className = state || '';
    const ic = $('.ptr-i', ind);
    ic.textContent = state === 'ptr-loading' ? '↻' : '↓';
    ic.style.transform = state ? '' : `rotate(${Math.min(180, h / TH * 180)}deg)`;
  };
  const reset = () => { ind.style.transition = 'transform .2s, opacity .2s'; set(0); setTimeout(() => { ind.style.transition = ''; }, 220); };
  document.addEventListener('touchstart', e => {
    if (refreshing || sheets.length || window.scrollY > 0 || e.touches.length > 1 || document.querySelector('.lock')) { y0 = null; return; }
    if (e.target.closest('input, textarea, select, .chart, .hm-grid, .chips.scroll')) { y0 = null; return; }
    y0 = e.touches[0].clientY; dy = 0; active = false;
  }, { passive: true });
  document.addEventListener('touchmove', e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    if (dy <= 0 || window.scrollY > 0) { if (active) reset(); active = false; return; }
    active = true;
    e.preventDefault(); // не даём странице «ехать», пока тянем
    const h = dy * 0.5;
    set(h, h >= TH ? 'ptr-ready' : '');
  }, { passive: false });
  document.addEventListener('touchend', async () => {
    if (y0 == null || !active) { y0 = null; return; }
    const h = dy * 0.5;
    y0 = null; active = false;
    if (h < TH) { reset(); return; }
    ind.style.transition = 'transform .2s'; set(TH, 'ptr-loading');
    const t0 = Date.now();
    await refreshAll();
    await new Promise(r => setTimeout(r, Math.max(0, 600 - (Date.now() - t0))));
    reset();
  });
  window.__karmanRefresh = refreshAll;
}

// Лимит на сегодня: сколько потрачено из дневного лимита
function todayLimitHtml(perDay, spent) {
  if (!(perDay > 0)) return '';
  const left = perDay - spent;
  return `<div class="mt6"><div class="row small"><span>Сегодня ${spent >= 0.5 ? `потрачено ${money(spent)} из ${money(perDay)}` : 'ещё ничего не потрачено'}</span><b class="${left < 0 ? 'neg' : 'pos'}">${left < 0 ? 'перерасход ' + money(-left) : 'осталось ' + money(left)}</b></div>${bar(spent / perDay, left < 0 ? 'over' : 'accent')}
    <div class="small muted">Не потратишь — остаток перейдёт на следующие дни и лимит вырастет.</div></div>`;
}
// Вечером: уложился в лимит — предложить отложить сэкономленное
function eveningSaveHtml(sts) {
  const t = U.today();
  if (new Date().getHours() < 19 || S.dismissed['eve:' + t] || !(sts.perDay > 0)) return '';
  const left = Math.floor((sts.perDay - (sts.spentToday || 0)) / 100) * 100;
  if (left < 500) return '';
  const half = Math.floor(left / 2 / 100) * 100;
  return `<section class="card tip lvl-good"><div class="ic">🌙</div><div class="grow"><b>Сегодня ты уложился: осталось ${money(left)}</b>
    <div class="small">Остаток перейдёт на следующие дни — завтра лимит будет больше. Или отложи часть в копилку, чтобы деньги точно не «растворились».</div>
    <div class="row gap mt6"><button class="btn primary small" data-a="eve-save" data-v="${left}">Отложить ${money(left)}</button>${half >= 500 ? `<button class="btn small" data-a="eve-save" data-v="${half}">Половину</button>` : ''}<button class="btn ghost small" data-a="eve-skip">Пусть переходит</button></div></div></section>`;
}
// Уровень, опыт, серия без лишних трат
function gameBarHtml() {
  if (S.transactions.length < 3) return '';
  const r = F.rewards(S);
  return `<section class="card gamebar" data-a="go" data-to="challenges"><div class="row"><div class="lvl">${r.level + 1}</div><div class="grow"><b>${esc(r.levelName)}</b> <span class="small muted">· ${r.xp} XP${r.next ? ` · до «${esc(r.next)}» ${r.toNext}` : ''}</span>${bar(r.levelProgress, 'accent')}</div>
    <div class="right small"><b>🔥 ${r.streak.current}</b><br><span class="muted">${r.streak.freezes ? '❄️'.repeat(r.streak.freezes) : 'без лишних'}</span></div></div></section>`;
}

// ============ Зарплата и аванс ============
const payWord = x => x?.kind === 'advance' ? 'аванс' : 'зарплату';
function payCardHtml(p, today, streak) {
  const seg = [['s1', p.mandatory - (p.unpaid || 0) + p.credit], ['s3', p.savings], ['s2', p.people + p.lent], ['h3', p.spentSelf]];
  const tot = Math.max(1, U.sum(seg, x => Math.max(0, x[1])));
  const ln = (icon, name, v, extra = '') => v >= 0.5 ? `<div class="row li small"><span>${icon} ${name}${extra}</span><b>${money(v)}</b></div>` : '';
  const nx = p.next, mn = p.main?.name || 'основном счёте';
  const paid = p.mandatory - p.unpaid;
  return `<section class="card sts pay">
    <div class="small muted">${p.received ? `С ${p.last?.kind === 'advance' ? 'аванса' : 'зарплаты'} ${U.fmtDate(p.start)} пришло` : `Ждём ${payWord(p.last)} ${U.fmtDate(p.start)} · ~`}</div>
    <div class="big2 pos">${money(p.received || p.expected)}</div>
    <div class="small muted">Куда ушло с ${U.fmtDate(p.start)}:</div>
    <div class="stack mt6">${seg.filter(x => x[1] > 0).map(([c, v]) => `<i class="${c}" style="flex:${v / tot}"></i>`).join('')}</div>
    ${ln('📅', 'Обязательные платежи', paid)}
    ${ln('🏦', 'Кредиты', p.credit)}
    ${ln('🐷', 'В копилку', p.savings)}
    ${ln('👤', 'Переводы людям', p.people)}
    ${ln('🤝', 'Дал в долг', p.lent)}
    ${ln('🛍', 'Потратил на себя', p.spentSelf)}
    <div class="row li"><span>🙋 <b>Себе осталось</b> <span class="small muted">· на ${esc(mn)}</span></span><b class="${p.mainBal < 0 ? 'neg' : ''}">${money(p.mainBal)}</b></div>
    ${p.unpaid >= 0.5 ? `<div class="row li small"><span>📅 Ещё оплатить до ${nx?.kind === 'advance' ? 'аванса' : 'зарплаты'}: ${p.toPay.slice(0, 3).map(o => `${esc(o.ev.title)} ${U.fmtDate(o.date)}`).join(', ')}${p.toPay.length > 3 ? '…' : ''}</span><b class="neg">−${money(p.unpaid)}</b></div>` : ''}
    <div class="row mt12"><div class="grow"><div class="muted small">Можно тратить в день</div><div class="big2 ${p.perDay < 0 ? 'neg' : 'pos'}">${money(p.perDay)}</div>
      <div class="small muted">${money(p.free + p.spentToday)} на ${p.days} ${U.plural(p.days, 'день', 'дня', 'дней')}, считая с утра</div></div>
      <div class="right small">${nx ? `<b>${nx.kind === 'advance' ? '💵 Аванс' : '💼 Зарплата'}</b><br>${U.fmtDate(nx.date)}<br><span class="muted">через ${p.days} ${U.plural(p.days, 'день', 'дня', 'дней')}</span><br><span class="muted">~${money(nx.amount)}</span>` : `до ${U.fmtDate(p.nextDate)}`}</div></div>
    ${todayLimitHtml(p.perDay, p.spentToday)}
    ${p.free < 0 ? `<div class="small neg mt6">На ${esc(mn)} не хватает на обязательные платежи до выплаты: −${money(-p.free)}.</div>` : ''}
    <div class="small muted mt6">Было на ${esc(mn)} перед ${p.last?.kind === 'advance' ? 'авансом' : 'зарплатой'}: ${money(p.before)} → сейчас ${money(p.mainBal)}</div>
    <div class="row mt6 small"><span>${today.spending >= 0.5 ? `Сегодня потрачено <b>${money(today.spending)}</b>` : `<span class="pos">🌱 Сегодня пока без трат</span>${streak.current >= 2 ? ` · 🔥 ${streak.current} ${U.plural(streak.current, 'день', 'дня', 'дней')} подряд` : ''}`}</span><a href="#settings" data-a="pay-setup">Зарплата ›</a></div>
  </section>`;
}
const spendableNow = () => F.spendableBalance(S);
// Нашли зарплату в истории, но она не настроена — предлагаем сохранить
function payPromptHtml() {
  if (F.payEvents(S).length || S.dismissed['paysetup']) return '';
  const d = F.detectPay(S);
  if (!d) return S.transactions.length > 20 ? `<section class="card tip lvl-info"><div class="ic">💼</div><div class="grow"><b>Укажи дни зарплаты и аванса</b><div class="small">Буду считать от них: сколько пришло, куда ушло и сколько осталось себе до следующей выплаты.</div>
    <div class="row gap mt6"><button class="btn primary small" data-a="pay-setup">Указать</button><button class="btn ghost small" data-a="pay-dismiss">Не сейчас</button></div></div></section>` : '';
  return `<section class="card tip lvl-good"><div class="ic">💼</div><div class="grow"><b>Нашёл твою зарплату</b>
    <div class="small">Зарплата приходит около <b>${d.salary.day}-го</b> (~${money(d.salary.amount)})${d.advance ? `, аванс — около <b>${d.advance.day}-го</b> (~${money(d.advance.amount)})` : ''}. Покажу, куда уходят деньги с каждой выплаты, а «можно тратить» буду считать от остатка на ${esc(F.mainAccount(S)?.name || 'Kaspi Gold')} до следующей выплаты.</div>
    <div class="row gap mt6"><button class="btn primary small" data-a="pay-accept">Да, сохранить</button><button class="btn small" data-a="pay-setup">Изменить</button><button class="btn ghost small" data-a="pay-dismiss">✕</button></div></div></section>`;
}
function openPaySetup() {
  const sal = F.payEvents(S).find(e => e.pay === 'salary'), adv = F.payEvents(S).find(e => e.pay === 'advance');
  const d = F.detectPay(S);
  const v = { sd: sal ? +sal.date.slice(8) : d?.salary.day || S.settings.payday || '', sa: sal?.amount || d?.salary.amount || '', ad: adv ? +adv.date.slice(8) : d?.advance?.day || '', aa: adv?.amount || d?.advance?.amount || '' };
  const html = `<form class="form" id="payf" autocomplete="off">
    ${d && !sal ? `<p class="small pos">По истории: зарплата ~${d.salary.day}-го, ${money(d.salary.amount)}${d.advance ? `; аванс ~${d.advance.day}-го, ${money(d.advance.amount)}` : ''}.</p>` : ''}
    <div class="row2"><label class="field"><span class="lbl">💼 Зарплата: число</span><input name="sd" inputmode="numeric" value="${v.sd}" placeholder="5"></label>
    <label class="field"><span class="lbl">Сумма, ${U.curSym()}</span><input name="sa" inputmode="decimal" value="${v.sa}" placeholder="350000"></label></div>
    <div class="row2"><label class="field"><span class="lbl">💵 Аванс: число</span><input name="ad" inputmode="numeric" value="${v.ad}" placeholder="нет"></label>
    <label class="field"><span class="lbl">Сумма, ${U.curSym()}</span><input name="aa" inputmode="decimal" value="${v.aa}" placeholder="—"></label></div>
    <div class="field"><span class="lbl">Где лежат деньги «себе» (основной счёт)</span>${accChips('main', F.mainAccount(S)?.id, null)}</div>
    <label class="check"><input type="checkbox" name="mode" ${S.settings.payMode !== 'balance' ? 'checked' : ''}><span>Считать «можно тратить» от зарплаты: остаток на основном счёте минус платежи календаря до следующей выплаты (иначе — от всех карт и наличных)</span></label>
    <p class="small muted">Зарплата и аванс появятся в календаре. Когда деньги придут (уведомление Kaspi или выписка), приложение отметит это само.</p>
    <div class="actions">${sal ? '<button type="button" class="btn ghost danger" data-del>Убрать</button>' : ''}<button class="btn primary grow">Сохранить</button></div></form>`;
  sheet(html, {
    title: 'Зарплата и аванс', onMount(r, close) {
      const f = $('#payf', r);
      $('[data-del]', r)?.addEventListener('click', () => { S.events = S.events.filter(e => !e.pay); S.dismissed['paysetup'] = true; close(); commit('Зарплата убрана из календаря'); });
      f.onsubmit = e => {
        e.preventDefault();
        const sd = parseInt(fv(f, 'sd')), sa = U.parseAmount(fv(f, 'sa')), ad = parseInt(fv(f, 'ad')), aa = U.parseAmount(fv(f, 'aa'));
        if (!(sd >= 1 && sd <= 31) || !(sa > 0)) { toast('Укажи число и сумму зарплаты'); return; }
        const n = savePaySchedule({ salary: { day: sd, amount: sa }, advance: ad >= 1 && ad <= 31 && aa > 0 ? { day: ad, amount: aa } : null });
        S.settings.payMode = fc(f, 'mode') ? 'pay' : 'balance';
        S.settings.mainAccount = fv(f, 'main') || S.settings.mainAccount;
        close(); commit(`Сохранено${n ? `. Отмечено прошлых выплат: ${n}` : ''}`);
      };
    },
  });
}
// Зарплата и аванс — регулярные поступления в календаре (pay: 'salary' | 'advance')
function savePaySchedule({ salary, advance }) {
  const t = U.today(), ym = U.curYm();
  const upsert = (kind, cfg, title) => {
    let ev = S.events.find(e => e.pay === kind);
    if (!cfg) { if (ev) S.events = S.events.filter(e => e !== ev); return null; }
    // начинаем с прошлого месяца, чтобы отметить уже пришедшие выплаты
    const date = U.dayInYm(U.addMonthsYm(ym, -1), cfg.day);
    if (!ev) { ev = { id: U.uid(), type: 'income', categoryId: 'salary', accountId: 'kaspi', recurring: true, months: null, paid: {}, skipped: {}, note: '', created: Date.now(), pay: kind }; S.events.push(ev); }
    Object.assign(ev, { title, amount: cfg.amount, date: ev.date && ev.date < date ? ev.date.slice(0, 8) + String(Math.min(cfg.day, 28)).padStart(2, '0') : date });
    ev.date = U.dayInYm(ev.date.slice(0, 7), cfg.day);
    return ev;
  };
  const evs = [upsert('salary', salary, 'Зарплата'), upsert('advance', advance, 'Аванс')].filter(Boolean);
  S.settings.payday = salary.day;
  // отмечаем уже пришедшие выплаты: поступление ±5 дней от даты, сумма ±35%
  let n = 0;
  const used = new Set(S.events.flatMap(e => Object.values(e.paid || {})));
  for (const o of F.occurrencesBetween(S, U.addMonthsYm(ym, -1) + '-01', t).filter(o => o.ev.pay && F.isOpen(o))) {
    const tx = S.transactions.filter(x => x.type === 'income' && !used.has(x.id) && !F.cat(S, x.categoryId)?.excluded && Math.abs(U.daysBetween(x.date, o.date)) <= 5 && Math.abs(F.txKzt(S, x) - o.ev.amount) <= o.ev.amount * 0.35)
      .sort((a, b) => Math.abs(U.daysBetween(a.date, o.date)) - Math.abs(U.daysBetween(b.date, o.date)))[0];
    if (tx) { o.ev.paid[o.ym] = tx.id; tx.eventId = o.ev.id; if (/other_inc|p2p_in/.test(tx.categoryId)) tx.categoryId = 'salary'; used.add(tx.id); n++; }
  }
  return n;
}

// ============ Копилка и депозиты ============
// Накопления скрыты при каждом открытии приложения — показываются по кнопке 👁
const sv = (n, o) => ui.showSav ? money(n, o) : '•••• ' + U.curSym();
const eyeBtn = (cls = '') => `<button class="eye ${cls}" data-a="sav-toggle" aria-label="${ui.showSav ? 'Скрыть накопления' : 'Показать накопления'}">${ui.showSav ? '🙈 Скрыть' : '👁 Показать'}</button>`;
// Когда появляется копилка: старые «На депозит» (трата «Накопления») и «С депозита» становятся переводами
function linkDepositHistory(dep) {
  let n = 0;
  for (const t of S.transactions) {
    const a = F.acc(S, t.accountId);
    if (!a || F.isDeposit(a) || F.isFamily(a) || t.type === 'transfer') continue;
    if (!/депозит|копилк/i.test(`${t.merchant || ''} ${t.note || ''} ${t.op || ''}`)) continue;
    if (t.type === 'expense' && t.categoryId === 'savings') { Object.assign(t, { type: 'transfer', toAccountId: dep.id, categoryId: null }); n++; }
    else if (t.type === 'income' && t.categoryId === 'own_in') { Object.assign(t, { type: 'transfer', toAccountId: t.accountId, accountId: dep.id, categoryId: null }); n++; }
  }
  return n;
}
const spendAcc = () => (S.accounts.find(a => a.id === 'kaspi' && !a.hidden) || S.accounts.find(a => !a.hidden && !F.isDeposit(a) && !F.isFamily(a)))?.id;
function vSavings() {
  const deps = F.depositAccounts(S);
  const fc = F.depositForecast(S, 12);
  const st = F.monthStats(S, U.curYm());
  const ru = F.roundUpPending(S);
  const goalsSaved = U.sum(S.goals, g => g.saved || 0);
  const net = st.depIn - st.depOut;
  const html = `
    <div class="card piggy-hero"><div class="row"><div class="muted small grow">В копилке</div>${eyeBtn()}</div><div class="big">${sv(fc.now)}</div>
      ${fc.perMonth >= 1 ? `<div class="pos">+${sv(fc.perMonth)} в месяц процентами</div>` : deps.length ? '<div class="small muted">Укажи ставку у депозита — посчитаю проценты</div>' : ''}
      <div class="small muted mt6">В этом месяце ${net >= 0 ? 'отложено' : 'забрано'} <b>${sv(Math.abs(net))}</b>${st.incByCat.interest ? ` · проценты пришли ${sv(st.incByCat.interest)}` : ''}</div>
      <button class="btn small mt6" data-a="dep-import">📄 Загрузить выписку депозита</button></div>
    ${deps.length ? `<div class="card list">${deps.map(a => { const b = F.accKzt(S, a); return `<div class="dep"><div class="tx" data-a="acc-edit" data-id="${a.id}"><div class="ic">${a.icon}</div><div class="grow min0"><div class="t1">${esc(a.name)}</div><div class="sub">${a.rate ? `${a.rate}% годовых · +${sv(b * a.rate / 1200)}/мес` : 'ставка не указана — нажми, чтобы указать'}${F.accCur(a) !== 'KZT' && ui.showSav ? ' · ' + F.fmtCur(F.accountBalance(S, a), F.accCur(a)) : ''}</div></div><div class="amt">${sv(b)}</div></div>
      <div class="row gap"><button class="btn small grow" data-a="dep-move" data-id="${a.id}" data-dir="in">＋ Пополнить</button><button class="btn ghost small grow" data-a="dep-move" data-id="${a.id}" data-dir="out">Снять</button></div></div>`; }).join('')}</div>
      <button class="btn ghost block" data-a="dep-add">+ Ещё копилка или депозит</button>`
    : `<div class="card"><h2>Добавь свой депозит</h2><p class="small">Kaspi Депозит, депозит в другом банке, конверт с наличными — всё, что откладываешь. Тогда:</p>
      <ul class="small"><li>пополнения считаются <b>накоплениями</b>, а не тратами;</li><li>«Можно тратить в день» не учитывает эти деньги;</li><li>я посчитаю проценты и покажу, сколько будет через год;</li><li>уведомления Kaspi о пополнении депозита запишутся сами.</li></ul>
      <button class="btn primary block" data-a="dep-add">🐷 Добавить депозит</button></div>`}
    ${deps.length ? `<div class="card form"><h2>Через 12 месяцев</h2>
      <label class="field"><span class="lbl">Пополнять каждый месяц, ${U.curSym()}</span><input id="dfm" inputmode="decimal" value="${Math.round(fc.monthly) || ''}" placeholder="0"></label>
      <div id="dfout">${forecastHtml(fc)}</div></div>` : ''}
    <div class="card"><h2>🪙 Копилка на сдачу</h2>
      <p class="small muted">Каждая трата мысленно округляется вверх, разница копится. Например, купил на 1 730 ₸ — при округлении до 100 в копилку идёт 70 ₸. Раз в неделю переведи накопленное на депозит.</p>
      <div class="chips">${[[0, 'Выкл'], [100, 'до 100'], [500, 'до 500'], [1000, 'до 1 000']].map(([v, l]) => `<button class="pill ${(+S.settings.roundUp || 0) === v ? 'on' : ''}" data-a="roundup-set" data-v="${v}">${l}</button>`).join('')}</div>
      ${ru.step ? `<div class="row mt12"><div class="grow"><div class="big2">${money(ru.total)}</div><div class="small muted">накопилось с ${ru.count} ${U.plural(ru.count, 'траты', 'трат', 'трат')}</div></div>${ru.total >= 1 ? '<button class="btn primary small" data-a="roundup-done">Перевёл в копилку</button>' : ''}</div>
        ${ru.total >= 1 ? '<p class="small muted">Переведи эту сумму в Kaspi на депозит, потом нажми кнопку — запишу перевод.</p>' : ''}` : ''}
    </div>
    ${goalsSaved ? `<div class="card" data-a="go" data-to="goals"><div class="row"><span>🎯 Отложено на цели</span><b>${sv(goalsSaved)}</b></div><div class="small muted">Цели — это план, а деньги лежат на счетах и в копилке.</div></div>` : ''}
    <div class="card"><h2>Почему депозит, а не карта</h2><ul class="small">
      <li>Проценты начисляются на проценты (капитализация): чем дольше лежат деньги, тем быстрее растут.</li>
      <li>Деньги на депозите не «под рукой» — меньше соблазна потратить.</li>
      <li>Сначала подушка безопасности на 3–6 месяцев расходов, потом цели.</li>
      <li>Ставку, условия снятия и гарантию фонда депозитов уточняй в своём банке — они меняются.</li></ul></div>`;
  return {
    html, mount() {
      const inp = $('#dfm');
      if (inp) inp.oninput = () => { $('#dfout').innerHTML = forecastHtml(F.depositForecast(S, 12, U.parseAmount(inp.value) || 0)); };
    },
  };
}
function forecastHtml(fc) {
  return `<div class="big2 pos">${sv(fc.total)}</div>
    <div class="row li small"><span>Сейчас</span><b>${sv(fc.now)}</b></div>
    <div class="row li small"><span>Пополнишь за год</span><b>+${money(fc.added)}</b></div>
    <div class="row li small"><span>Проценты за год</span><b class="pos">+${sv(fc.interest)}</b></div>`;
}

// ============ Подписки ============
function vSubs() {
  const sb = F.subscriptions(S);
  const h = F.hoursOfWork(S, sb.yearly);
  const html = `
    <div class="card"><div class="muted small">Подписки в месяц</div><div class="big">${money(sb.monthly)}</div>
      <div class="small">За год: <b>${money(sb.yearly)}</b>${h ? ` — это ≈ ${Math.round(h)} ч твоей работы` : ''}</div></div>
    ${sb.list.length ? `<div class="card list">${sb.list.map(x => `<div class="tx" data-a="sub-open" data-id="${x.ev.id}"><div class="ic">🔁</div><div class="grow min0"><div class="t1">${esc(x.ev.title)}</div><div class="sub">${x.next ? `спишется ${U.fmtDateRel(x.next)}` : F.recurrenceText(x.ev)} · ${money(x.yearly)} в год</div></div><div class="amt">${money(x.monthly)}</div></div>`).join('')}</div>`
      : '<div class="empty">Подписок пока нет.<br>Добавь их, чтобы видеть, сколько уходит в год, и получать напоминание за день до списания.</div>'}
    ${sb.found.length ? `<div class="card"><h2>Похоже на подписки</h2>${sb.found.map(x => `<div class="suggest"><div class="grow"><b>${esc(x.title)}</b><div class="small muted">~${money(x.amount)} около ${x.day}-го числа</div></div><button class="btn-mini" data-a="sub-found" data-key="${esc(x.key)}">Добавить</button></div>`).join('')}</div>` : ''}
    <button class="btn primary block" data-a="sub-add">+ Подписка</button>
    <div class="card mt12"><h2>Как платить меньше</h2><ul class="small">
      <li>Раз в месяц пройдись по списку: чем не пользовался 30 дней — отключай.</li>
      <li>Семейные тарифы обычно дешевле, чем несколько личных.</li>
      <li>Годовая оплата часто выгоднее помесячной — если точно будешь пользоваться весь год.</li>
      <li>Пробный период? Сразу добавь подписку сюда с датой окончания — напомню накануне.</li></ul></div>`;
  return { html };
}

// ============ Челленджи ============
function homeChallengeCard() {
  const ch = (S.challenges || []).find(c => !c.closed);
  if (!ch) return '';
  const st = F.challengeStatus(S, ch);
  return `<section class="card ch-mini" data-a="go" data-to="challenges"><div class="row"><span>${ch.icon} <b>${esc(ch.title)}</b></span><span class="small ${st.failed ? 'neg' : st.done ? 'pos' : 'muted'}">${st.failed ? 'сорвался' : st.done ? '🏆 готово' : `осталось ${st.left} дн.`}</span></div>${bar(st.progress, st.failed ? 'over' : 'accent')}</section>`;
}
function vChallenges() {
  const active = (S.challenges || []).filter(c => !c.closed);
  const won = (S.challenges || []).filter(c => c.closed && c.won).length;
  const r = F.rewards(S);
  const sk = r.streak;
  const tplCard = (c, i) => `<div class="tx"><div class="ic">${c.icon}</div><div class="grow min0"><div class="t1">${esc(c.title)}</div><div class="sub">${esc(c.text)}</div></div><button class="btn-mini" data-a="ch-start" data-i="${i}" ${active.some(a => a.title === c.title) ? 'disabled' : ''}>Начать</button></div>`;
  const html = `
    <div class="card gamehead"><div class="row"><div class="lvl big">${r.level + 1}</div><div class="grow"><div class="small muted">Уровень</div><b>${esc(r.levelName)}</b><div class="small muted">${r.xp} XP${r.next ? ` · до «${esc(r.next)}» ещё ${r.toNext} XP` : ' · максимальный уровень'}</div></div></div>${bar(r.levelProgress, 'accent')}
      <div class="trio mt12"><div><span class="muted small">Серия без лишних трат</span><b>🔥 ${sk.current} ${U.plural(sk.current, 'день', 'дня', 'дней')}</b></div><div><span class="muted small">Заморозки</span><b>${sk.freezes ? '❄️'.repeat(sk.freezes) : '—'}</b></div><div><span class="muted small">Лучшая серия</span><b>${sk.best}</b></div></div>
      <p class="small muted">«Без лишних трат» — день без покупок на желания (кафе, развлечения, одежда…). Каждые 7 дней подряд дают ❄️ заморозку (до 2): один «сорвавшийся» день не обнулит серию.${sk.used.length ? ` Заморозки уже спасали серию ${sk.used.length} раз.` : ''}</p>
      <p class="small muted">Опыт: день без трат +10, день без лишних трат +4, взнос в копилку +5, выполненный челлендж +50…300.</p></div>
    <div class="card"><div class="card-h"><h2>Награды</h2><span class="small muted">${r.badges.filter(b => b.ok).length} из ${r.badges.length}</span></div>
      <div class="badges">${r.badges.map(b => `<div class="bdg ${b.ok ? 'ok' : ''}" title="${esc(b.title)}"><i>${b.icon}</i><span>${esc(b.title)}</span></div>`).join('')}</div></div>
    ${active.map(ch => {
      const st = F.challengeStatus(S, ch);
      const dep = ch.kind === 'save52' || ch.kind === 'envelopes';
      return `<div class="card ch ${st.failed ? 'failed' : st.done ? 'won' : ''}"><div class="row"><div class="gi">${ch.icon}</div><div class="grow"><b>${esc(ch.title)}</b><div class="small muted">${dep ? `с ${U.fmtDate(ch.start)} · отложено ${money(st.saved)} из ${money(st.goal)}` : `${U.fmtDate(ch.start)} – ${U.fmtDate(st.end)}`}</div></div></div>
        ${bar(st.progress, st.failed ? 'over' : 'accent')}
        <div class="small mt6">${st.done ? '🏆 <b>Выполнено!</b>' : st.failed ? `<span class="neg">${esc(st.note)}</span> <span class="muted">— это нормально, начни заново.</span>` : st.note || `День ${st.passed} из ${ch.days}${st.ok != null ? ` · в лимите ${st.ok}` : ''}`}${!dep && st.saved >= 100 ? ` · сэкономлено ≈ ${money(st.saved)}` : ''}</div>
        <div class="row gap mt6">
          ${dep && !st.done ? (ch.kind === 'save52' ? (st.dueNow ? `<button class="btn primary small grow" data-a="ch-mark" data-id="${ch.id}">Отложил ${money(st.weekAmount)} за неделю ${st.week}</button>` : '<span class="small pos grow">✓ На этой неделе отложено</span>') : (st.dueNow ? `<button class="btn primary small grow" data-a="ch-draw" data-id="${ch.id}">✉️ Вытянуть конверт</button>` : '<span class="small pos grow">✓ Сегодня конверт уже отложен</span>')) : ''}
          ${st.done ? `<button class="btn primary small grow" data-a="ch-close" data-id="${ch.id}" data-won="1">Забрать награду 🏆</button>` : st.failed ? `<button class="btn small grow" data-a="ch-restart" data-id="${ch.id}">Начать заново</button>` : ''}
          ${!dep && (st.done || st.passed >= 3) && st.saved >= 500 ? `<button class="btn small" data-a="ch-save" data-id="${ch.id}" data-v="${Math.round(st.saved / 100) * 100}">🐷 Отложить ${money(Math.round(st.saved / 100) * 100)}</button>` : ''}
          <button class="btn ghost small" data-a="ch-close" data-id="${ch.id}">${st.done ? 'Скрыть' : dep ? 'Остановить' : 'Сдаться'}</button></div></div>`;
    }).join('')}
    ${won ? `<p class="center small">🏆 Выполнено челленджей: <b>${won}</b></p>` : ''}
    <h2 class="sec">Тратить меньше — проверяется само по тратам</h2>
    <div class="card list">${F.CHALLENGES.map((c, i) => c.deposit ? '' : tplCard(c, i)).join('')}</div>
    <h2 class="sec">Копить — отмечаешь, когда отложил</h2>
    <div class="card list">${F.CHALLENGES.map((c, i) => c.deposit ? tplCard(c, i) : '').join('')}</div>
    <p class="small muted">Сэкономленное в челлендже лучше сразу отложить в копилку — иначе оно незаметно потратится. Лучший день для старта — понедельник или 1-е число.</p>`;
  return { html };
}

// Взнос накопительного челленджа: отметка + перевод в копилку
function challengeDeposit(ch, key, amount) {
  (ch.marks ||= {})[key] = { date: U.today(), amount };
  const dep = F.depositAcc(S), from = (F.mainAccount(S) || {}).id || spendAcc();
  if (dep) S.transactions.push({ id: U.uid(), type: 'transfer', amount: F.toAccAmount(S, from, amount), accountId: from, toAccountId: dep.id, date: U.today(), note: `${ch.title}`, source: 'manual', created: Date.now() });
  commit(`✓ +${money(amount)} в копилку · +5 XP${dep ? '' : '. Добавь копилку — буду записывать переводы'}`);
}

// ============ Семья ============
function vFamily() {
  const members = S.accounts.filter(F.isFamily);
  const ym = U.curYm();
  const mine = F.monthStats(S, ym);
  const all = F.monthStats(S, ym, { family: 'all' });
  const per = members.map(a => ({ a, st: F.monthStats(S, ym, { family: a.id }) }));
  const top = Object.entries(all.byCat).sort((x, y) => y[1] - x[1]).slice(0, 6);
  const mx = top[0]?.[1] || 1;
  const me = S.settings.familyName || S.settings.name || 'Я';
  const html = `
    <div class="card form"><h2>Как это работает</h2><ol class="small">
      <li>У каждого в семье стоит свой «Карман».</li>
      <li>Раз в неделю нажми «Отправить мои операции» и отправь файл в семейный чат (WhatsApp, Telegram).</li>
      <li>Второй человек открывает файл через «Загрузить операции семьи». Повторы не задваиваются, изменения обновляются.</li></ol>
      <label class="field"><span class="lbl">Как тебя подписать в семье</span><input id="famname" value="${esc(S.settings.familyName || S.settings.name || '')}" placeholder="Например: Ерлан"></label>
      <div class="row gap"><button class="btn primary grow" data-a="fam-send">📤 Отправить мои операции</button><button class="btn grow" data-a="fam-import">📥 Загрузить операции семьи</button></div>
      ${S.family?.lastSent ? `<p class="small muted">Последняя отправка: ${U.fmtDateRel(U.ymd(new Date(S.family.lastSent)))}</p>` : ''}</div>
    ${members.length ? `
    <div class="card"><div class="card-h"><h2>Семья за ${U.fmtMonth(ym).toLowerCase()}</h2></div>
      <div class="big2">${money(all.spending)}</div><div class="small muted">общие траты · доход ${money(all.income)}</div>
      <div class="row li small"><span>👤 ${esc(me)}</span><b>${money(mine.spending)}</b></div>
      ${per.map(({ a, st }) => `<div class="row li small"><span>${a.icon} ${esc(a.member || a.name)} <span class="muted">· обновлено ${a.lastImport ? U.fmtDateRel(U.ymd(new Date(a.lastImport))) : '—'}</span></span><b>${money(st.spending)}</b></div>`).join('')}
      <div class="catbars mt12">${top.map(([c, v]) => `<div class="cb"><span>${F.cat(S, c)?.icon || '•'} ${esc(F.catName(S, c))}</span><b>${money(v)}</b>${bar(v / mx)}</div>`).join('')}</div></div>
    <div class="card"><h2>Участники</h2>${members.map(a => `<div class="row li"><span>${a.icon} ${esc(a.member || a.name)} <span class="small muted">· ${S.transactions.filter(t => t.accountId === a.id).length} операций</span></span><span class="chips"><a class="btn-mini" href="#tx" data-a="fam-show" data-id="${a.id}">Операции</a><button class="btn-mini" data-a="fam-remove" data-id="${a.id}">✕</button></span></div>`).join('')}
      <p class="small muted">Операции семьи не меняют твой баланс и «Можно тратить» — они видны только здесь.</p></div>` : ''}`;
  return {
    html, mount() {
      const i = $('#famname');
      if (i) i.onchange = () => { S.settings.familyName = i.value.trim(); save(); };
    },
  };
}
async function familySend() {
  const me = (S.settings.familyName || S.settings.name || '').trim();
  if (!me) { toast('Сначала напиши, как тебя подписать'); $('#famname')?.focus(); return; }
  const from = U.addDays(U.today(), -120);
  const txs = S.transactions.filter(t => t.date >= from && t.type !== 'transfer' && !F.isFamily(F.acc(S, t.accountId)) && !F.cat(S, t.categoryId)?.excluded)
    .map(t => { const c = F.cat(S, t.categoryId); return { id: t.id, type: t.type, amount: Math.round(F.txKzt(S, t) * 100) / 100, shared: t.sharedOut || 0, categoryId: t.categoryId, catName: c?.name, catIcon: c?.icon, catGroup: c?.group, date: t.date, note: txTitle(t) }; });
  const payload = JSON.stringify({ app: 'kalta-family', v: 1, from: me, device: S.settings.deviceId, sent: Date.now(), range: [from, U.today()], txs });
  const name = `karman-family-${U.today()}.json`;
  S.family.lastSent = Date.now(); save();
  if (N.isNative) { if (!N.shareFile(name, 'application/json', N.textToB64(payload))) toast('Не удалось подготовить файл'); return; }
  const file = new File([payload], name, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'Операции для семьи' });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); }
  } catch (e) { if (e.name !== 'AbortError') toast(e.message); }
}
function familyMerge(j) {
  if (j.app !== 'kalta-family' || !Array.isArray(j.txs)) throw new Error('Это не файл «Семья» из Кармана');
  if (j.device === S.settings.deviceId) throw new Error('Это твой собственный файл — его нужно открыть на телефоне другого члена семьи');
  const id = 'fam_' + j.device;
  let a = F.acc(S, id);
  if (!a) { a = { id, kind: 'family', icon: '👪', name: j.from, member: j.from, anchor: { amount: 0, date: '2000-01-01', ts: 0 } }; S.accounts.push(a); }
  a.member = j.from; a.name = j.from; a.lastImport = Date.now();
  const seen = new Set();
  let added = 0, updated = 0;
  for (const x of j.txs) {
    const tid = `f_${j.device}_${x.id}`;
    seen.add(tid);
    let catId = F.cat(S, x.categoryId) ? x.categoryId : F.catByName(S, x.catName, x.type)?.id;
    if (!catId && x.catName) { catId = 'fc_' + U.uid(); S.categories.push({ id: catId, name: x.catName, icon: x.catIcon || '📌', type: x.type, group: x.catGroup || 'want' }); }
    const obj = { id: tid, type: x.type, amount: x.amount, sharedOut: x.shared || undefined, categoryId: catId || (x.type === 'income' ? 'other_inc' : 'other_exp'), accountId: id, date: x.date, note: x.note, source: 'family', created: Date.now() };
    const old = S.transactions.findIndex(t => t.id === tid);
    if (old >= 0) { S.transactions[old] = { ...S.transactions[old], ...obj, created: S.transactions[old].created }; updated++; }
    else { S.transactions.push(obj); added++; }
  }
  // удалённые у него операции в этом периоде — убираем и у себя
  const [from, to] = j.range || [];
  const before = S.transactions.length;
  if (from) S.transactions = S.transactions.filter(t => t.accountId !== id || t.date < from || t.date > to || seen.has(t.id));
  return { name: j.from, added, updated, removed: before - S.transactions.length };
}
async function familyImport(file) {
  file ||= await pickFile('application/json,.json');
  if (!file) return;
  try {
    const r = familyMerge(JSON.parse(await file.text()));
    logEvent({ icon: '👪', title: `Операции семьи: ${r.name}`, text: `Новых ${r.added}, обновлено ${r.updated}${r.removed ? `, удалено ${r.removed}` : ''}`, route: 'family' });
    commit(`${r.name}: новых ${r.added}, обновлено ${r.updated}`);
    if (route() !== 'family') location.hash = '#family';
  } catch (e) { toast(e.message); }
}

// ============ Смена основной валюты ============
async function changeBase(to) {
  const from = F.base(S);
  if (to === from) return;
  // курс нужен, чтобы пересчитать суммы: from → to
  if (!S.rates?.kzt?.[to === 'KZT' ? from : to] && !(from === 'KZT' && to === 'KZT')) await updateRates(true);
  const kzt = c => c === 'KZT' ? 1 : S.rates?.kzt?.[c] || 0;
  const k = kzt(from) && kzt(to) ? kzt(from) / kzt(to) : 0; // 1 единица старой = k новой
  let convert = false;
  if (k && await ask(`Основная валюта: ${to}`, `Пересчитать суммы бюджетов, целей, календаря, кредитов, долгов и дохода из ${from} в ${to} по курсу 1 ${F.curSym(from)} = ${String(Math.round(k * 10000) / 10000).replace('.', ',')} ${F.curSym(to)}?<br><br>«Нет» — числа останутся как есть, поменяется только валюта.`, 'Пересчитать')) convert = true;
  if (convert) {
    const c = v => v ? Math.round(v * k * 100) / 100 : v;
    for (const e of S.events) e.amount = c(e.amount);
    for (const key of Object.keys(S.budgets)) S.budgets[key] = c(S.budgets[key]);
    for (const g of S.goals) { g.target = c(g.target); g.saved = c(g.saved); g.monthly = c(g.monthly); }
    for (const d of S.debts) { d.balance = c(d.balance); d.minPayment = c(d.minPayment); }
    for (const p of S.people || []) { p.amount = c(p.amount); for (const x of p.payments || []) x.amount = c(x.amount); }
    S.settings.monthlyIncome = c(S.settings.monthlyIncome);
  }
  // свой курс у валютных счетов был «в старой валюте за 1 единицу»
  for (const a of S.accounts) if (a.fx) { if (k) a.fx = Math.round(a.fx * k * 10000) / 10000; else delete a.fx; }
  S.settings.baseCurrency = to;
  U.setCurSym(F.curSym(to));
  commit(`Основная валюта: ${to}${convert ? ', суммы пересчитаны' : ''}`);
  updateRates();
}

// ============ Курсы валют ============
async function updateRates(force = false, silent = false) {
  const need = S.accounts.some(a => !F.isFamily(a) && F.accCur(a) !== F.base(S) && !a.fx);
  if (!force && (!need || S.rates?.date === U.today())) return;
  const tries = [
    async () => { const j = await (await fetch('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/kzt.json')).json(); return k => j.kzt[k.toLowerCase()]; },
    async () => { const j = await (await fetch('https://open.er-api.com/v6/latest/KZT')).json(); return k => j.rates[k]; },
  ];
  for (const t of tries) {
    try {
      const get = await t();
      const kzt = {};
      for (const c of Object.keys(F.CURRENCIES)) { const v = +get(c); if (c !== 'KZT' && v > 0) kzt[c] = Math.round(1 / v * 10000) / 10000; }
      if (!kzt.USD) continue;
      S.rates = { date: U.today(), kzt };
      save(); refresh();
      if (force && !silent) toast(`Курсы обновлены: 1 $ = ${U.num(kzt.USD)} ₸`);
      return;
    } catch { /* следующий источник */ }
  }
  if (force && !silent) toast('Не удалось загрузить курсы — проверь интернет или укажи курс в счёте вручную');
}
function ratesLine() {
  const curs = [...new Set(S.accounts.filter(a => !F.isFamily(a)).map(F.accCur).filter(c => c !== F.base(S)))];
  if (!curs.length) return '';
  const fr = v => v >= 10 ? U.num(v) : String(Math.round(v * 10000) / 10000).replace('.', ',');
  return `<div class="row li small"><span>💱 ${curs.map(c => `1 ${F.curSym(c)} = ${F.rate(S, c) ? fr(F.rate(S, c)) + ' ' + U.curSym() : 'нет курса'}`).join(' · ')}${S.rates?.date ? ` <span class="muted">· ${U.fmtDate(S.rates.date)}</span>` : ''}</span><button class="btn-mini" data-a="rates-update">Обновить</button></div>`;
}

// ============ Google Диск ============
function backupPayload() {
  const data = JSON.parse(JSON.stringify(S));
  data.settings.apiKey = ''; data.settings.pinHash = null; data.chat = [];
  return JSON.stringify({ app: 'kalta', version: self.APP_VERSION, exported: new Date().toISOString(), state: data });
}
let lastSnap = 0;
function pushSnapshot(force = false) {
  if (!N.has('saveSnapshot') || !S) return;
  if (!force && Date.now() - lastSnap < 120000) return;
  lastSnap = Date.now();
  N.saveSnapshot(backupPayload());
}
function driveInfo() { return N.driveStatus() || {}; }
function driveCardHtml() {
  if (!N.has('driveConnect')) return '';
  const d = driveInfo();
  if (!d.connected) return `<div class="card"><h2>☁️ Google Диск</h2><p class="small">Раз в неделю копия всех данных сама сохраняется в твой Google Диск (один файл, перезаписывается). Сменишь телефон — восстановишь всё за минуту.</p>
    <button class="btn primary block" data-a="drive-connect">Подключить Google Диск</button>
    <p class="small muted">Приложение видит только свой файл копии — остальные файлы на Диске ему недоступны.</p></div>`;
  return `<div class="card"><h2>☁️ Google Диск</h2>
    <div class="row li small"><span>Аккаунт</span><b>${esc(d.email || 'подключён')}</b></div>
    <div class="row li small"><span>Последняя копия</span><b class="${d.lastOk && Date.now() - d.lastOk < 8 * 864e5 ? 'pos' : 'warn'}">${d.lastOk ? new Date(d.lastOk).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'ещё не было'}</b></div>
    ${d.lastError && (!d.lastOk || d.lastTry > d.lastOk) ? `<p class="small neg">Ошибка: ${esc(d.lastError)}</p>` : ''}
    <p class="small muted">Автоматически раз в неделю, файл «Карман — резервная копия.json» перезаписывается.</p>
    <div class="row gap"><button class="btn grow" data-a="drive-now">⬆️ Сохранить сейчас</button><button class="btn grow" data-a="drive-restore">⬇️ Восстановить</button></div>
    <button class="btn ghost small mt6" data-a="drive-off">Отключить</button></div>`;
}
function syncDriveStatus() {
  const d = driveInfo();
  if (!d.connected || !d.lastOk) return;
  const prev = S.settings.drive?.lastOk || 0;
  if (d.lastOk > prev) {
    if (prev) logEvent({ icon: '☁️', title: 'Копия сохранена в Google Диск', text: new Date(d.lastOk).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }), route: 'settings' });
    S.settings.drive = { email: d.email, lastOk: d.lastOk };
    S.settings.lastBackup = U.ymd(new Date(d.lastOk));
    save();
  }
}
// при запуске: если копии больше недели — делаем сразу (фоновая задача Android могла не успеть)
function driveAuto() {
  const d = driveInfo();
  if (!d.connected || (d.lastOk && Date.now() - d.lastOk < 7 * 864e5) || (d.lastTry && Date.now() - d.lastTry < 6 * 3600e3)) return;
  pushSnapshot(true);
  N.driveBackupNow(true);
}
async function onDrive(o) {
  if (!S) return;
  if (o.action === 'restore' && o.ok) {
    try {
      const j = JSON.parse(N.driveTakeRestore() || '{}');
      if (j.app !== 'kalta' || !j.state) throw new Error('Файл на Диске повреждён');
      if (!(await ask('Восстановить из Google Диска?', `Копия от ${esc(new Date(j.exported).toLocaleString('ru-RU'))}: ${j.state.transactions?.length || 0} операций. Текущие данные на телефоне заменятся.`, 'Восстановить', true))) return;
      const keep = { apiKey: S.settings.apiKey, pinHash: S.settings.pinHash, biometric: S.settings.biometric };
      await replaceState(j.state);
      Object.assign(S.settings, keep, { onboarded: true });
      commit('Данные восстановлены из Google Диска');
    } catch (e) { toast(e.message); }
    return;
  }
  if (!o.ok) { if (!o.silent) toast(o.error || 'Google Диск: ошибка'); refresh(); return; }
  syncDriveStatus();
  if (o.action === 'connect') { logEvent({ icon: '☁️', title: 'Google Диск подключён', text: o.email || '', route: 'settings' }); commit('Google Диск подключён, первая копия сохранена ✓'); return; }
  if (!o.silent) toast(o.action === 'backup' ? 'Копия сохранена в Google Диск ✓' : 'Готово');
  refresh();
}

// ============ Отпечаток пальца ============
let bioResolve = null;
function bioCardHtml() {
  if (!N.bioAvailable()) return '';
  return `<div class="row li"><span>👆 Вход по отпечатку пальца</span>${S.settings.biometric ? '<button class="btn small" data-a="bio-off">Выключить</button>' : '<button class="btn small" data-a="bio-on">Включить</button>'}</div>`;
}

// ============ Колокольчик ============
function logEvent(e) {
  S.inbox.unshift({ id: U.uid(), ts: Date.now(), read: false, ...e });
  if (S.inbox.length > 100) S.inbox.length = 100;
}
// Все «живые» уведомления: из расчётов + служебные (копия, доступ к уведомлениям)
function allAlerts() {
  const list = F.alerts(S);
  const t = U.today();
  if (S.transactions.length > 10 && !(N.isNative && driveInfo().connected) && (!S.settings.lastBackup || U.daysBetween(S.settings.lastBackup, t) > 14)) {
    list.push({ key: 'bk:' + (S.settings.lastBackup || 'none'), lvl: 'info', icon: '💾', title: 'Пора сделать резервную копию', text: 'Данные хранятся только на телефоне. Сохрани копию в Telegram или на Google Диск.', action: 'backup-export' });
  }
  for (const ch of (S.challenges || []).filter(c => !c.closed)) {
    const st = F.challengeStatus(S, ch);
    if (st.done) list.push({ key: 'chw:' + ch.id, lvl: 'good', icon: '🏆', title: `Челлендж выполнен: ${ch.title}`, text: st.saved >= 100 ? `Сэкономлено ≈ ${money(st.saved)}. Так держать!` : 'Так держать!', route: 'challenges' });
    else if (st.failed) list.push({ key: 'chf:' + ch.id, lvl: 'info', icon: ch.icon, title: `Челлендж сорвался: ${ch.title}`, text: `${st.note}. Можно начать заново.`, route: 'challenges' });
  }
  const dr = N.isNative ? driveInfo() : {};
  if (dr.connected && dr.lastError && (!dr.lastOk || dr.lastTry > dr.lastOk) && dr.lastTry > Date.now() - 3 * 864e5) list.push({ key: 'drv:' + dr.lastTry, lvl: 'warn', icon: '☁️', title: 'Копия в Google Диск не сохранилась', text: dr.lastError, route: 'settings' });
  if (N.isNative && !N.hasAccess()) list.push({ key: 'acc', lvl: 'info', icon: '⚡', title: 'Автоматический учёт выключен', text: 'Разреши доступ к уведомлениям — траты из Kaspi будут записываться сами.', action: 'auto-access' });
  return list.filter(a => !S.dismissed['al:' + a.key]);
}
function unseenCount() {
  return allAlerts().filter(a => !S.inboxSeen[a.key]).length + S.inbox.filter(e => !e.read).length;
}
function bellHtml() {
  const n = unseenCount();
  return `<button class="icon-btn bell" data-a="go" data-to="inbox" aria-label="Уведомления${n ? ': ' + n : ''}">🔔${n ? `<b class="badge">${n > 9 ? '9+' : n}</b>` : ''}</button>`;
}
function vInbox() {
  const al = allAlerts();
  const order = { bad: 0, warn: 1, info: 2, good: 3 };
  al.sort((a, b) => order[a.lvl] - order[b.lvl]);
  const groups = {};
  for (const e of S.inbox) {
    const d = U.ymd(new Date(e.ts));
    (groups[d] ||= []).push(e);
  }
  const html = `
    ${al.length ? `<div class="card"><div class="card-h"><h2>Требует внимания</h2></div>${al.map(a => `<div class="note lvl-${a.lvl} ${S.inboxSeen[a.key] ? '' : 'new'}">
        <div class="ic">${a.icon}</div><div class="grow min0" ${a.action ? `data-a="${a.action}"` : `data-a="go" data-to="${a.route || 'home'}"`}><b>${esc(a.title)}</b><div class="small muted">${esc(a.text)}</div></div>
        <button class="x" data-a="al-hide" data-key="${esc(a.key)}" aria-label="Скрыть">✕</button></div>`).join('')}</div>`
      : '<div class="card empty-mini"><div>✨ Всё спокойно: просрочек, долгов и превышений бюджета нет.</div></div>'}
    <div class="card"><div class="card-h"><h2>События</h2>${S.inbox.length ? '<button class="btn ghost small" data-a="inbox-clear">Очистить</button>' : ''}</div>
      ${S.inbox.length ? Object.entries(groups).map(([d, list]) => `<div class="day-h"><span>${U.fmtDateRel(d)}</span></div>${list.map(e => `<div class="note ${e.read ? '' : 'new'}" data-a="inbox-go" data-id="${e.id}" data-to="${e.route || 'home'}"><div class="ic">${e.icon || '🔔'}</div><div class="grow min0"><b>${esc(e.title)}</b><div class="small muted">${esc(e.text || '')}</div></div><span class="small muted">${new Date(e.ts).toTimeString().slice(0, 5)}</span></div>`).join('')}`).join('')
        : '<p class="small muted">Здесь появятся записанные из уведомлений траты, импорт выписок и новые версии приложения.</p>'}
    </div>`;
  return {
    html, mount() {
      // открыл колокольчик — всё просмотрено (подсветка остаётся до следующего входа)
      let changed = false;
      for (const a of al) if (!S.inboxSeen[a.key]) { S.inboxSeen[a.key] = true; changed = true; }
      for (const e of S.inbox) if (!e.read) { e.read = true; changed = true; }
      if (changed) save();
    },
  };
}

// ============ Долги людям ============
const DEBT_CATS = ['lend_out', 'repay_out', 'lend_back', 'borrow_in'];
function homePeopleCard() {
  const pt = F.peopleTotals(S);
  if (!pt.owedToMe && !pt.iOwe) return '';
  return `<section class="card people-mini" data-a="go" data-to="people"><div class="row"><div class="ic">🤝</div><div class="grow">
    ${pt.owedToMe ? `<div>Тебе должны <b class="pos">${money(pt.owedToMe)}</b> <span class="small muted">· ${pt.theyCount} ${U.plural(pt.theyCount, 'человек', 'человека', 'человек')}</span></div>` : ''}
    ${pt.iOwe ? `<div>Ты должен <b class="neg">${money(pt.iOwe)}</b></div>` : ''}
    ${pt.overdue.length ? `<div class="small neg">Просрочено: ${pt.overdue.length}</div>` : ''}</div><span class="muted">›</span></div></section>`;
}
function vPeople() {
  const pt = F.peopleTotals(S);
  const dir = ui.peopleTab;
  const list = F.peopleByName(S, dir);
  const open = list.filter(p => p.open), closed = list.filter(p => !p.open);
  const card = p => `<div class="tx" data-a="person-open" data-dir="${dir}" data-key="${esc(p.key)}"><div class="ic avatar">${esc(p.name.slice(0, 1).toUpperCase())}</div>
    <div class="grow min0"><div class="t1">${esc(p.name)}</div><div class="sub">${p.open ? (p.due ? (p.overdue ? `<span class="neg">просрочено с ${U.fmtDate(p.due)}</span>` : `вернуть до ${U.fmtDate(p.due)}`) : 'без срока') : 'всё вернул(а) ✓'}${p.items.length > 1 ? ` · ${p.items.length} записи` : ''}</div></div>
    <div class="amt ${dir === 'they_owe' ? 'pos' : 'neg'}">${p.open ? money(p.left) : ''}</div></div>`;
  const html = `
    <div class="trio2">
      <button class="sumtile ${dir === 'they_owe' ? 'on' : ''}" data-a="people-tab" data-k="they_owe"><span class="small muted">Мне должны</span><b class="pos">${money(pt.owedToMe)}</b></button>
      <button class="sumtile ${dir === 'i_owe' ? 'on' : ''}" data-a="people-tab" data-k="i_owe"><span class="small muted">Я должен</span><b class="neg">${money(pt.iOwe)}</b></button>
    </div>
    ${open.length ? `<div class="card list">${open.map(card).join('')}</div>` : `<div class="empty">${dir === 'they_owe' ? 'Никто тебе не должен.<br>Дал кому-то в долг или оплатил за друзей — запиши, чтобы не забыть.' : 'Ты никому не должен 👍'}</div>`}
    <button class="btn primary block" data-a="person-add" data-dir="${dir}">${dir === 'they_owe' ? '+ Дал в долг' : '+ Взял в долг'}</button>
    ${closed.length ? `<details class="card"><summary>Закрытые (${closed.length})</summary><div class="list mt6">${closed.map(card).join('')}</div></details>` : ''}
    <p class="small muted mt12">Подсказка: в любой операции есть кнопки «🤝 Это дал в долг» и «👥 Разделить счёт» — например, если заплатил за всех в кафе.</p>`;
  return { html };
}

function openPerson(dir, key) {
  const p = F.peopleByName(S, dir).find(x => x.key === key);
  if (!p) return;
  const items = [...p.items].sort((a, b) => (F.personOpen(b) - F.personOpen(a)) || b.date.localeCompare(a.date));
  const html = `
    <div class="center"><div class="gi big avatar">${esc(p.name.slice(0, 1).toUpperCase())}</div>
      <div class="big2 ${dir === 'they_owe' ? 'pos' : 'neg'}">${money(p.left)}</div><div class="muted small">${dir === 'they_owe' ? 'должен(на) тебе' : 'ты должен'}${p.due ? ` · срок ${U.fmtDate(p.due)}` : ''}</div></div>
    ${p.open && dir === 'they_owe' ? '<button class="btn primary block mt12" data-m="remind">💬 Напомнить о долге</button>' : ''}
    <div class="field mt12"><span class="lbl">Записи</span>
    ${items.map(d => `<div class="pdebt ${F.personOpen(d) ? '' : 'done'}">
      <div class="row"><b>${money(d.amount)}</b><span class="small muted">${U.fmtDate(d.date)}${d.due ? ` → до ${U.fmtDate(d.due)}` : ''}</span></div>
      ${d.note ? `<div class="small">${esc(d.note)}</div>` : ''}
      ${(d.payments || []).length ? `<div class="small muted">Вернули: ${d.payments.map(x => `${money(x.amount)} (${U.fmtDate(x.date)})`).join(', ')}</div>` : ''}
      <div class="row small mt6"><span>${F.personOpen(d) ? `Осталось <b>${money(F.personLeft(d))}</b>` : '<span class="pos">Закрыт ✓</span>'}</span>
        <span class="chips">${F.personOpen(d) ? `<button class="btn-mini" data-pay="${d.id}">${dir === 'they_owe' ? 'Вернули' : 'Вернул'}</button>` : ''}<button class="btn-mini" data-edit="${d.id}">✏️</button></span></div>
    </div>`).join('')}</div>
    <button class="btn ghost block mt6" data-m="more">+ Ещё долг: ${esc(p.name)}</button>`;
  sheet(html, {
    title: p.name, onMount(r, close) {
      const later = fn => { close(); setTimeout(fn, 60); };
      $('[data-m=remind]', r)?.addEventListener('click', () => remindPerson(p));
      $('[data-m=more]', r).onclick = () => later(() => openPersonDebtForm(null, { dir, name: p.name }));
      $$('[data-pay]', r).forEach(b => b.onclick = () => later(() => openRepay(b.dataset.pay)));
      $$('[data-edit]', r).forEach(b => b.onclick = () => later(() => openPersonDebtForm(S.people.find(x => x.id === b.dataset.edit))));
    },
  });
}

// «Перевод Айгерим Б.» → «Айгерим Б.»
function cleanPersonName(s) {
  return String(s).replace(/^(перевод(ы)?|p2p|исходящий|входящий)\s*(клиенту|по номеру( телефона)?|на карту)?\s*[:\-–]?\s*/i, '').replace(/^(от|в|на|для)\s+/i, '').trim();
}
async function remindPerson(p) {
  const open = [...p.items].filter(F.personOpen).sort((a, b) => a.date.localeCompare(b.date));
  const why = open.length === 1 ? `, которые ${open[0].splitTxId ? 'я заплатил(а) за тебя' : 'ты брал(а)'} ${U.fmtDate(open[0].date)}` : open.length ? ` (с ${U.fmtDate(open[0].date)})` : '';
  const text = `Привет, ${p.name}! Напоминаю про долг ${money(p.left)}${why}. Когда сможешь вернуть? 🙂`;
  if (N.isNative) { N.shareText('Напоминание о долге', text); return; }
  try {
    if (navigator.share) await navigator.share({ text });
    else { await navigator.clipboard.writeText(text); toast('Текст напоминания скопирован — отправь его в WhatsApp или Telegram'); }
  } catch (e) { if (e.name !== 'AbortError') toast('Не удалось поделиться'); }
}

function openPersonDebtForm(d = null, preset = {}) {
  const isNew = !d;
  const x = d ? { ...d } : { dir: 'they_owe', name: '', amount: '', date: U.today(), due: '', note: '', ...preset };
  const names = [...new Set((S.people || []).map(p => p.name.trim()))];
  const linked = isNew && preset.linkTx;
  const html = `<form class="form" id="pdf" autocomplete="off">
    <div class="seg">${[['they_owe', 'Дал в долг'], ['i_owe', 'Взял в долг']].map(([v, l]) => `<label><input type="radio" name="dir" value="${v}" ${x.dir === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <label class="field"><span class="lbl">Кто</span><input name="name" list="pnames" value="${esc(x.name)}" placeholder="Имя" required></label>
    <datalist id="pnames">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <div class="amount-in"><input name="amount" inputmode="decimal" value="${x.amount || ''}" placeholder="0"><span>${U.curSym()}</span></div>
    <div class="row2"><label class="field"><span class="lbl">Когда</span><input type="date" name="date" value="${x.date}"></label>
    <label class="field"><span class="lbl">Вернуть до (необязательно)</span><input type="date" name="due" value="${x.due || ''}"></label></div>
    <label class="field"><span class="lbl">Заметка</span><input name="note" value="${esc(x.note || '')}" placeholder="за что, как договорились"></label>
    ${linked ? '<p class="small muted">Операция уже есть в истории — она будет помечена как долг.</p>'
      : isNew ? `<label class="check"><input type="checkbox" name="move" checked><span>Деньги прошли через мой счёт (записать движение денег)</span></label>
    <div class="field" id="pacc"><span class="lbl">Счёт</span>${accChips('acc', S.settings.defaultAccount)}</div>` : ''}
    <p class="small muted">Долги людям не считаются тратами и доходами — они только двигают деньги по счетам.</p>
    <div class="actions">${!isNew ? '<button type="button" class="btn ghost danger" data-del>Удалить</button>' : ''}<button class="btn primary grow">Сохранить</button></div></form>`;
  sheet(html, {
    title: isNew ? 'Новый долг' : 'Долг', onMount(r, close) {
      const f = $('#pdf', r);
      if (f.elements.move) f.elements.move.onchange = () => { $('#pacc', r).hidden = !f.elements.move.checked; };
      if (isNew && !x.name) setTimeout(() => f.elements.name.focus(), 250);
      $('[data-del]', r)?.addEventListener('click', async () => {
        if (!(await ask('Удалить долг?', `${esc(d.name)}, ${money(d.amount)}. Связанные записи движения денег тоже удалятся.`, 'Удалить', true))) return;
        removePersonDebt(d); close(); commit('Удалено');
      });
      f.onsubmit = e => {
        e.preventDefault();
        const amount = U.parseAmount(fv(f, 'amount'));
        const name = fv(f, 'name').trim();
        if (!name) { toast('Введи имя'); return; }
        if (!(amount > 0)) { toast('Введи сумму'); return; }
        const dir = fv(f, 'dir');
        const data = { dir, name, amount, date: fv(f, 'date') || U.today(), due: fv(f, 'due') || null, note: fv(f, 'note').trim() };
        if (isNew) {
          const debt = { id: U.uid(), payments: [], closed: false, created: Date.now(), ...data };
          if (linked) {
            const t = S.transactions.find(y => y.id === preset.linkTx);
            if (t) { t.categoryId = dir === 'they_owe' ? 'lend_out' : 'borrow_in'; t.debtId = debt.id; debt.txId = t.id; }
          } else if (fc(f, 'move')) {
            const t = { id: U.uid(), type: dir === 'they_owe' ? 'expense' : 'income', amount: F.toAccAmount(S, fv(f, 'acc') || S.settings.defaultAccount, amount), categoryId: dir === 'they_owe' ? 'lend_out' : 'borrow_in', accountId: fv(f, 'acc') || S.settings.defaultAccount, date: data.date, note: (dir === 'they_owe' ? 'В долг: ' : 'Взял в долг: ') + name, source: 'manual', debtId: debt.id, created: Date.now() };
            S.transactions.push(t); debt.txId = t.id;
          }
          S.people.push(debt);
        } else {
          Object.assign(d, data);
          d.closed = F.personLeft(d) <= 0.5;
          const t = d.txId && S.transactions.find(y => y.id === d.txId);
          if (t && !t.splitOf) { t.amount = amount; t.date = data.date; t.type = dir === 'they_owe' ? 'expense' : 'income'; t.categoryId = dir === 'they_owe' ? 'lend_out' : 'borrow_in'; }
        }
        ui.peopleTab = dir;
        close(); commit(isNew ? 'Долг записан' : 'Сохранено');
      };
    },
  });
}

function removePersonDebt(d) {
  if (d.splitTxId) { const t = S.transactions.find(y => y.id === d.splitTxId); if (t) t.sharedOut = Math.max(0, (t.sharedOut || 0) - d.amount) || undefined; }
  const linked = new Set([d.txId, ...(d.payments || []).map(p => p.txId)].filter(Boolean));
  for (const id of linked) {
    const t = S.transactions.find(y => y.id === id);
    if (!t) continue;
    if (t.source === 'manual' && t.debtId === d.id) deleteTx(id);
    else { delete t.debtId; if (DEBT_CATS.includes(t.categoryId)) t.categoryId = F.guessCategory(S, t.merchant || t.note, t.type); }
  }
  S.people = S.people.filter(y => y.id !== d.id);
}

function openRepay(id) {
  const d = S.people.find(x => x.id === id);
  if (!d) return;
  const left = F.personLeft(d);
  const html = `<form class="form" id="rpf">
    <p class="small muted">${d.dir === 'they_owe' ? `${esc(d.name)} возвращает` : `Ты возвращаешь ${esc(d.name)}`} · осталось ${money(left)}</p>
    <div class="amount-in"><input name="amount" inputmode="decimal" value="${Math.round(left * 100) / 100}"><span>${U.curSym()}</span></div>
    <label class="field"><span class="lbl">Дата</span><input type="date" name="date" value="${U.today()}"></label>
    <label class="check"><input type="checkbox" name="move" checked><span>Записать движение денег по счёту</span></label>
    <div class="field" id="racc"><span class="lbl">Счёт</span>${accChips('acc', 'kaspi')}</div>
    <button class="btn primary block">${d.dir === 'they_owe' ? 'Деньги вернули' : 'Я вернул'}</button></form>`;
  sheet(html, {
    title: d.name, onMount(r, close) {
      const f = $('#rpf', r);
      f.elements.move.onchange = () => { $('#racc', r).hidden = !f.elements.move.checked; };
      f.onsubmit = e => {
        e.preventDefault();
        const amount = U.parseAmount(fv(f, 'amount'));
        if (!(amount > 0)) { toast('Введи сумму'); return; }
        const pay = { id: U.uid(), date: fv(f, 'date') || U.today(), amount };
        if (fc(f, 'move')) {
          const t = { id: U.uid(), type: d.dir === 'they_owe' ? 'income' : 'expense', amount: F.toAccAmount(S, fv(f, 'acc') || 'kaspi', amount), categoryId: d.dir === 'they_owe' ? 'lend_back' : 'repay_out', accountId: fv(f, 'acc') || 'kaspi', date: pay.date, note: (d.dir === 'they_owe' ? 'Вернул(а) долг: ' : 'Вернул долг: ') + d.name, source: 'manual', debtId: d.id, created: Date.now() };
          S.transactions.push(t); pay.txId = t.id;
        }
        (d.payments ||= []).push(pay);
        d.closed = F.personLeft(d) <= 0.5;
        close(); commit(d.closed ? '🎉 Долг закрыт полностью' : `Записано, осталось ${money(F.personLeft(d))}`);
      };
    },
  });
}

// Разделить счёт: друзья должны свою часть, в траты идёт только моя доля
function openSplit(txId) {
  const t = S.transactions.find(x => x.id === txId);
  if (!t) return;
  const already = t.sharedOut || 0;
  const html = `<form class="form" id="spf" autocomplete="off">
    <p class="small">${esc(txTitle(t))} · <b>${money(t.amount)}</b>${already ? ` · уже разделено ${money(already)}` : ''}</p>
    <label class="field"><span class="lbl">С кем делим (имена через запятую)</span><input name="names" placeholder="Айгерим, Ерлан" list="pnames2"></label>
    <datalist id="pnames2">${[...new Set((S.people || []).map(p => p.name))].map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <label class="check"><input type="checkbox" name="me" checked><span>Я тоже плачу свою часть</span></label>
    <label class="field"><span class="lbl">Вернуть до (необязательно)</span><input type="date" name="due"></label>
    <div class="card2 small" id="spprev">Впиши имена — посчитаю, кто сколько должен.</div>
    <button class="btn primary block">Разделить</button></form>`;
  sheet(html, {
    title: '👥 Разделить счёт', onMount(r, close) {
      const f = $('#spf', r);
      const calc = () => {
        const names = fv(f, 'names').split(/[,;\n]+/).map(n => n.trim()).filter(Boolean);
        const parts = names.length + (fc(f, 'me') ? 1 : 0);
        const share = parts ? Math.round((t.amount - already) / parts) : 0;
        return { names, share };
      };
      const prev = () => { const { names, share } = calc(); $('#spprev', r).innerHTML = names.length ? `Каждый должен тебе <b>${money(share)}</b>: ${names.map(esc).join(', ')}.${fc(f, 'me') ? ` Твоя доля — ${money(t.amount - already - share * names.length)}.` : ''}` : 'Впиши имена — посчитаю, кто сколько должен.'; };
      f.oninput = prev; f.onchange = prev;
      setTimeout(() => f.elements.names.focus(), 250);
      f.onsubmit = e => {
        e.preventDefault();
        const { names, share } = calc();
        if (!names.length || !(share > 0)) { toast('Впиши хотя бы одно имя'); return; }
        for (const name of names) S.people.push({ id: U.uid(), dir: 'they_owe', name, amount: share, date: t.date, due: fv(f, 'due') || null, note: `Доля за «${txTitle(t)}»`, payments: [], closed: false, splitTxId: t.id, created: Date.now() });
        t.sharedOut = (t.sharedOut || 0) + share * names.length;
        ui.peopleTab = 'they_owe';
        close(); commit(`Записал: ${names.length} ${U.plural(names.length, 'человек должен', 'человека должны', 'человек должны')} по ${money(share)}`, { label: 'Долги', fn: () => { location.hash = '#people'; } });
      };
    },
  });
}

// ============ Бюджеты ============
function budgetBars(list) {
  return list.map(b => { const c = F.cat(S, b.catId); return `<div class="cb2"><div class="row"><span>${c?.icon || ''} ${esc(c?.name || '')}</span><span><b class="${b.over ? 'neg' : ''}">${money(b.spent)}</b> <span class="small muted">из ${money(b.limit)}</span></span></div>${bar(b.pct, b.over ? 'over' : b.warn ? 'warnbar' : 'accent')}<div class="small muted">${b.over ? `<span class="neg">превышен на ${money(-b.left)}</span>` : `осталось ${money(b.left)}`}${!b.over && b.forecast > b.limit ? ` · <span class="warn">прогноз ${money(b.forecast)}</span>` : ''}</div></div>`; }).join('');
}
function budgetCardHtml(ym) {
  const list = F.budgetStatus(S, ym);
  if (!list.length) return `<div class="card"><div class="card-h"><h2>Бюджеты на месяц</h2></div><p class="small muted">Поставь лимиты на категории — например, 60 000 ₸ на продукты и 20 000 ₸ на кафе. Приложение предупредит, когда потрачено 80% и 100%.</p><button class="btn primary small" data-a="budgets">Задать лимиты</button></div>`;
  const tl = U.sum(list, b => b.limit), ts = U.sum(list, b => b.spent);
  return `<div class="card"><div class="card-h"><h2>Бюджеты на месяц</h2><button class="btn ghost small" data-a="budgets">Настроить</button></div>
    <div class="small muted">Всего ${money(ts)} из ${money(tl)}</div>${budgetBars(list)}</div>`;
}
function homeBudgetCard() {
  const list = F.budgetStatus(S).slice(0, 3);
  if (!list.length) return '';
  return `<section class="card"><div class="card-h"><h2>Бюджеты</h2><a href="#stats">Все ›</a></div>${budgetBars(list)}</section>`;
}
function budgetNudge(catId) {
  const b = F.budgetStatus(S).find(x => x.catId === catId);
  if (!b || b.pct < 0.8) return;
  const c = F.cat(S, catId);
  setTimeout(() => toast(b.over ? `⚠️ ${c.name}: бюджет превышен (${money(b.spent)} из ${money(b.limit)})` : `${c.icon} ${c.name}: потрачено ${Math.round(b.pct * 100)}% бюджета`), 1200);
}
function openBudgets() {
  const avg = F.avgMonthly(S, 3);
  const cats = S.categories.filter(c => c.type === 'expense' && !c.excluded && !c.hidden && c.group !== 'save');
  const sug = c => avg?.byCat[c.id] ? Math.ceil(avg.byCat[c.id] / 1000) * 1000 : '';
  const html = `<form class="form" id="bgf">
    <p class="small muted">Лимит на месяц для каждой категории. Пусто — без лимита.${avg ? ' Серым — сколько ты тратишь в среднем.' : ''}</p>
    ${avg ? '<button type="button" class="btn ghost small" id="bgfill">Заполнить по средним тратам</button>' : ''}
    <div class="bglist">${cats.map(c => `<label class="row bgrow"><span>${c.icon} ${esc(c.name)}</span><input data-cat="${c.id}" inputmode="decimal" value="${S.budgets[c.id] || ''}" placeholder="${sug(c) ? U.num(sug(c)) : '—'}" data-sug="${sug(c)}"></label>`).join('')}</div>
    <button class="btn primary block">Сохранить</button></form>`;
  sheet(html, {
    title: 'Бюджеты на месяц', full: true, onMount(r, close) {
      $('#bgfill', r)?.addEventListener('click', () => $$('[data-cat]', r).forEach(i => { if (!i.value && i.dataset.sug) i.value = i.dataset.sug; }));
      $('#bgf', r).onsubmit = e => {
        e.preventDefault();
        const b = {};
        $$('[data-cat]', r).forEach(i => { const v = U.parseAmount(i.value); if (v > 0) b[i.dataset.cat] = v; });
        S.budgets = b;
        close(); commit(Object.keys(b).length ? `Лимиты сохранены: ${Object.keys(b).length}` : 'Лимиты убраны');
      };
    },
  });
}

// ============ Выгрузка в Excel (CSV) ============
async function exportCsv() {
  const q = v => { const t = String(v ?? ''); return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const typeName = { expense: 'Расход', income: 'Доход', transfer: 'Перевод' };
  const rows = [['Дата', 'Тип', 'Сумма', 'Категория', 'Счёт', 'Куда (перевод)', 'Описание', 'Позиции чека']];
  for (const t of [...S.transactions].sort((a, b) => b.date.localeCompare(a.date))) {
    rows.push([t.date, typeName[t.type] || t.type, String(t.type === 'expense' ? -t.amount : t.amount).replace('.', ','), t.type === 'transfer' ? '' : F.catName(S, t.categoryId), F.acc(S, t.accountId)?.name || '', t.type === 'transfer' ? (F.acc(S, t.toAccountId)?.name || '') : '', txTitle(t), (t.items || []).map(i => `${i.name} ${i.qty}×${i.price}`).join(' | ')]);
  }
  const csv = '﻿' + rows.map(r => r.map(q).join(';')).join('\r\n');
  const name = `karman-operations-${U.today()}.csv`;
  if (N.isNative) { if (!N.shareFile(name, 'text/csv', N.textToB64(csv))) toast('Не удалось подготовить файл'); return; }
  const blob = new Blob([csv], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`Выгружено операций: ${rows.length - 1}`);
}

// ============ Формы ============
function openTxForm(tx = null, preset = {}) {
  const isNew = !tx;
  const t = tx ? { ...tx } : { type: 'expense', amount: '', categoryId: null, accountId: S.settings.defaultAccount, toAccountId: null, date: U.today(), note: '', ...preset };
  const otherAcc = S.accounts.find(a => a.id !== t.accountId && !F.isFamily(a) && !a.hidden)?.id;
  let pickedCat = !!t.categoryId;
  const html = `<form class="form" id="txf" autocomplete="off">
    <div class="seg">${[['expense', 'Расход'], ['income', 'Доход'], ['transfer', 'Перевод']].map(([v, l]) => `<label><input type="radio" name="type" value="${v}" ${t.type === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <div class="amount-in"><input name="amount" inputmode="decimal" placeholder="0" value="${t.amount ? String(t.amount) : ''}"><span>${U.curSym()}</span></div>
    <div class="small muted center" id="hours"></div>
    <label class="field"><span class="lbl">Где / что</span><input name="note" value="${esc(t.note || t.merchant || '')}" placeholder="Magnum, такси домой, зарплата…"></label>
    <div id="catwrap"></div>
    <div class="field"><span class="lbl" id="acclbl">Счёт</span>${accChips('acc', t.accountId)}</div>
    <div class="field" id="towrap"><span class="lbl">Куда</span>${accChips('to', t.toAccountId || otherAcc)}</div>
    <label class="field" id="toamtw" hidden><span class="lbl" id="toamtl">Зачислено</span><input name="toAmount" inputmode="decimal" value="${t.toAmount ?? ''}"></label>
    <label class="field"><span class="lbl">Дата</span><input type="date" name="date" value="${t.date}"></label>
    ${!isNew && ['expense', 'income'].includes(t.type) && !DEBT_CATS.includes(t.categoryId) && !t.debtId ? `<div class="row gap">${t.type === 'expense' ? '<button type="button" class="btn grow small" data-split>👥 Разделить счёт</button>' : ''}<button type="button" class="btn grow small" data-as-debt>🤝 Это ${t.type === 'expense' ? 'дал в долг' : 'взял в долг'}</button></div>` : ''}
    ${t.sharedOut ? `<p class="small muted">Счёт разделён: друзья вернут ${money(t.sharedOut)}, в траты идёт твоя доля ${money(t.amount - t.sharedOut)}.</p>` : ''}
    ${t.items?.length ? `<button type="button" class="btn block" data-open-receipt>🧾 Открыть чек: ${esc(F.storeName(t))}, ${t.items.length} поз. — изменить или удалить</button>` : ''}
    ${t.receiptLink ? `<a class="small" href="${esc(t.receiptLink)}" target="_blank" rel="noopener">🔗 Чек в ОФД</a>` : ''}
    ${t.source === 'kaspi' && t.merchant ? `<div class="small muted">Из выписки Kaspi: ${esc(t.op || '')} · ${esc(t.merchant)}</div>` : ''}
    <div class="actions">${!isNew ? '<button type="button" class="btn ghost danger" data-del>Удалить</button>' : ''}<button class="btn primary grow">Сохранить</button></div>
  </form>`;
  sheet(html, {
    title: isNew ? 'Новая операция' : 'Операция',
    onMount(root, close) {
      const f = $('#txf', root);
      const type = () => fv(f, 'type');
      const drawCats = () => {
        const ty = type();
        const sel = fv(f, 'cat') || t.categoryId;
        const valid = F.cat(S, sel)?.type === ty ? sel : (ty === 'income' ? F.guessCategory(S, fv(f, 'note'), 'income') : F.guessCategory(S, fv(f, 'note'), 'expense'));
        $('#catwrap', root).innerHTML = ty === 'transfer' ? '' : `<div class="field"><span class="lbl">Категория</span>${catChips(ty, valid)}</div>`;
        $('#towrap', root).hidden = ty !== 'transfer';
        $('#acclbl', root).textContent = ty === 'transfer' ? 'Откуда' : 'Счёт';
        $$('input[name=cat]', root).forEach(i => i.onchange = () => { pickedCat = true; });
      };
      const hours = () => {
        const a = U.parseAmount(fv(f, 'amount'));
        const h = type() === 'expense' && a > 0 ? F.hoursOfWork(S, a) : null;
        $('#hours', root).textContent = h ? `≈ ${h < 1 ? Math.round(h * 60) + ' мин' : h.toFixed(h < 10 ? 1 : 0).replace('.', ',') + ' ч'} твоей работы` : '';
      };
      // валюта счёта и перевод между разными валютами
      let toTouched = t.toAmount != null;
      const curUi = () => {
        const a1 = F.acc(S, fv(f, 'acc')), a2 = F.acc(S, fv(f, 'to'));
        const c1 = F.accCur(a1), c2 = F.accCur(a2);
        $('.amount-in span', root).textContent = F.CURRENCIES[c1] || c1;
        const diff = type() === 'transfer' && a2 && c1 !== c2;
        $('#toamtw', root).hidden = !diff;
        if (diff) {
          $('#toamtl', root).textContent = `Зачислено на «${a2.name}», ${F.CURRENCIES[c2] || c2}`;
          const r1 = F.accRate(S, a1), r2 = F.accRate(S, a2), amt = U.parseAmount(fv(f, 'amount'));
          if (!toTouched && r1 && r2 && amt > 0) f.elements.toAmount.value = Math.round(amt * r1 / r2 * 100) / 100;
        }
      };
      f.elements.toAmount.oninput = () => { toTouched = true; };
      $$('input[name=acc], input[name=to]', root).forEach(i => i.addEventListener('change', () => { toTouched = false; curUi(); }));
      drawCats(); hours(); curUi();
      $$('input[name=type]', root).forEach(i => i.onchange = () => { pickedCat = false; drawCats(); hours(); curUi(); });
      f.elements.amount.oninput = () => { hours(); curUi(); };
      f.elements.note.oninput = () => {
        if (pickedCat || type() === 'transfer') return;
        const g = F.guessCategory(S, fv(f, 'note'), type());
        const r = $(`input[name=cat][value="${g}"]`, root);
        if (r) r.checked = true;
      };
      if (isNew) setTimeout(() => f.elements.amount.focus(), 250);
      $('[data-open-receipt]', root)?.addEventListener('click', () => { close(); setTimeout(() => openReceiptEditor(tx.id), 60); });
      $('[data-split]', root)?.addEventListener('click', () => { close(); setTimeout(() => openSplit(tx.id), 60); });
      $('[data-as-debt]', root)?.addEventListener('click', () => { close(); setTimeout(() => openPersonDebtForm(null, { dir: tx.type === 'expense' ? 'they_owe' : 'i_owe', name: cleanPersonName(tx.merchant || tx.note || ''), amount: tx.amount, date: tx.date, linkTx: tx.id }), 60); });
      $('[data-del]', root)?.addEventListener('click', async () => {
        if (!(await ask('Удалить операцию?', esc(txTitle(tx)) + ' · ' + money(tx.amount), 'Удалить', true))) return;
        deleteTx(tx.id); close(); commit('Удалено');
      });
      f.onsubmit = e => {
        e.preventDefault();
        const amount = U.parseAmount(fv(f, 'amount'));
        if (!(amount > 0)) { toast('Введи сумму'); return; }
        const ty = type();
        const accountId = fv(f, 'acc');
        const to = fv(f, 'to');
        if (ty === 'transfer' && (!to || to === accountId)) { toast('Выбери другой счёт «Куда»'); return; }
        const note = fv(f, 'note').trim();
        const categoryId = ty === 'transfer' ? null : (fv(f, 'cat') || F.guessCategory(S, note, ty));
        const obj = { ...(tx || { id: U.uid(), created: Date.now(), source: 'manual' }), type: ty, amount, accountId, toAccountId: ty === 'transfer' ? to : null, categoryId, date: fv(f, 'date') || U.today(), note };
        if (obj.items) $$('[data-item]', root).forEach(s => { obj.items[+s.dataset.item].categoryId = s.value; });
        // валютный счёт: запоминаем курс на момент операции, чтобы история не «плыла» вместе с курсом
        const fa = F.acc(S, accountId), ta = F.acc(S, obj.toAccountId);
        if (F.accCur(fa) !== F.base(S)) { const keep = tx?.fx && tx.accountId === accountId && (tx.fxBase || 'KZT') === F.base(S); obj.fx = keep ? tx.fx : F.accRate(S, fa) || undefined; obj.fxBase = F.base(S); } else { delete obj.fx; delete obj.fxBase; }
        if (ty === 'transfer' && ta && F.accCur(ta) !== F.accCur(fa)) {
          const ta2 = U.parseAmount(fv(f, 'toAmount'));
          const r1 = F.accRate(S, fa), r2 = F.accRate(S, ta);
          obj.toAmount = ta2 > 0 ? ta2 : (r1 && r2 ? Math.round(amount * r1 / r2 * 100) / 100 : amount);
        } else delete obj.toAmount;
        if (isNew) S.transactions.push(obj);
        else S.transactions[S.transactions.findIndex(x => x.id === tx.id)] = obj;
        close();
        // Запоминаем категорию для этого магазина
        const key = F.normalizeMerchant(obj.merchant || obj.note);
        let action;
        if (!isNew && tx.categoryId !== categoryId && key && categoryId) {
          S.rules[key] = categoryId;
          const similar = S.transactions.filter(x => x.id !== obj.id && x.type === ty && x.categoryId !== categoryId && F.normalizeMerchant(x.merchant || x.note) === key);
          if (similar.length) action = { label: `Ещё ${similar.length}`, fn: () => { similar.forEach(x => { x.categoryId = categoryId; }); commit(`Обновлено: ${similar.length}`); } };
          ui.txMonth = obj.date.slice(0, 7);
          commit(`Запомнил: «${key}» → ${F.catName(S, categoryId)}`, action);
          return;
        }
        ui.txMonth = obj.date.slice(0, 7);
        commit(isNew ? 'Записано' : 'Сохранено');
        if (obj.type === 'expense') budgetNudge(obj.categoryId);
      };
    },
  });
}

function deleteTx(id) {
  const tx = S.transactions.find(t => t.id === id);
  S.transactions = S.transactions.filter(t => t.id !== id);
  for (const ev of S.events) for (const [ym, tid] of Object.entries(ev.paid || {})) if (tid === id) delete ev.paid[ym];
  return tx;
}

function openAddMenu() {
  sheet(`<div class="menu">
    <button data-m="expense"><i>➖</i>Расход</button><button data-m="income"><i>➕</i>Доход</button>
    <button data-m="transfer"><i>🔄</i>Перевод между счетами</button><button data-m="qr"><i>🔳</i>Чек по QR-коду</button><button data-m="receipt"><i>🧾</i>Чек по фото</button>
    <button data-m="pdf"><i>📄</i>Выписка Kaspi</button><button data-m="paste"><i>📋</i>Вставить текст</button>
    <button data-m="event"><i>📅</i>Платёж в календарь</button></div>`, {
    title: 'Добавить', onMount(r, close) {
      $$('[data-m]', r).forEach(b => b.onclick = () => {
        const m = b.dataset.m; close();
        setTimeout(() => {
          if (['expense', 'income', 'transfer'].includes(m)) openTxForm(null, { type: m });
          else if (m === 'receipt') A.receipt();
          else if (m === 'qr') startQrScan();
          else if (m === 'pdf') A['import-pdf']();
          else if (m === 'paste') openPasteSheet();
          else if (m === 'event') openEventForm();
        }, 50);
      });
    },
  });
}

// ----- Календарь: формы -----
function openEventForm(ev = null, preset = {}) {
  const isNew = !ev;
  const e = ev ? { ...ev } : { title: '', amount: '', type: 'expense', categoryId: null, accountId: 'kaspi', date: U.today(), recurring: false, months: '', note: '', ...preset };
  const html = `<form class="form" id="evf" autocomplete="off">
    <div class="seg">${[['expense', 'Платёж'], ['income', 'Поступление']].map(([v, l]) => `<label><input type="radio" name="type" value="${v}" ${e.type === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <label class="field"><span class="lbl">Название</span><input name="title" value="${esc(e.title)}" placeholder="Коммуналка, интернет, зарплата…" required></label>
    <div class="row2"><label class="field"><span class="lbl">Сумма, ${U.curSym()}</span><input name="amount" inputmode="decimal" value="${e.amount || ''}" placeholder="0"></label>
    <label class="field"><span class="lbl">Дата</span><input type="date" name="date" value="${e.date}"></label></div>
    <label class="toggle"><input type="checkbox" name="recurring" ${e.recurring ? 'checked' : ''}><span class="tg"></span><span><b>🔁 На постоянку</b><br><span class="small muted">повторять каждый месяц в этот день</span></span></label>
    <label class="field" id="monthsw"><span class="lbl">Сколько раз (пусто — бессрочно)</span><input name="months" inputmode="numeric" value="${e.months || ''}" placeholder="например 12 — для кредита или рассрочки"></label>
    <div id="ecat"></div>
    <div class="field"><span class="lbl">Счёт</span>${accChips('acc', e.accountId)}</div>
    <label class="field"><span class="lbl">Заметка</span><input name="note" value="${esc(e.note || '')}" placeholder="лицевой счёт, номер договора…"></label>
    <div class="actions">${!isNew ? '<button type="button" class="btn ghost danger" data-del>Удалить</button>' : ''}<button class="btn primary grow">Сохранить</button></div>
  </form>`;
  sheet(html, {
    title: isNew ? 'Новый платёж' : 'Изменить платёж',
    onMount(root, close) {
      const f = $('#evf', root);
      let picked = !!e.categoryId;
      const drawCat = () => {
        const ty = fv(f, 'type');
        const cur = fv(f, 'cat') || e.categoryId;
        const sel = F.cat(S, cur)?.type === ty ? cur : F.guessCategory(S, fv(f, 'title'), ty);
        $('#ecat', root).innerHTML = `<div class="field"><span class="lbl">Категория</span>${catChips(ty, sel)}</div>`;
        $$('input[name=cat]', root).forEach(i => i.onchange = () => { picked = true; });
      };
      const showMonths = () => { $('#monthsw', root).hidden = !fc(f, 'recurring'); };
      drawCat(); showMonths();
      $$('input[name=type]', root).forEach(i => i.onchange = () => { picked = false; drawCat(); });
      f.elements.recurring.onchange = showMonths;
      f.elements.title.oninput = () => {
        if (picked) return;
        const g = F.guessCategory(S, fv(f, 'title'), fv(f, 'type'));
        const r = $(`input[name=cat][value="${g}"]`, root); if (r) r.checked = true;
        if (/коммун|интернет|связь|аренд|кредит|рассроч|подписк|зарплат|аванс|садик|квартплат/i.test(fv(f, 'title')) && isNew && !f.elements.recurring.dataset.touched) { f.elements.recurring.checked = true; showMonths(); }
      };
      f.elements.recurring.addEventListener('change', () => { f.elements.recurring.dataset.touched = '1'; });
      $('[data-del]', root)?.addEventListener('click', async () => {
        if (!(await ask('Удалить платёж?', `«${esc(ev.title)}» исчезнет из всех месяцев. Уже записанные оплаты останутся в операциях.`, 'Удалить', true))) return;
        S.events = S.events.filter(x => x.id !== ev.id); close(); commit('Платёж удалён');
      });
      f.onsubmit = x => {
        x.preventDefault();
        const amount = U.parseAmount(fv(f, 'amount'));
        const title = fv(f, 'title').trim();
        if (!title) { toast('Введи название'); return; }
        if (!(amount > 0)) { toast('Введи сумму'); return; }
        const recurring = fc(f, 'recurring');
        const months = parseInt(fv(f, 'months'));
        const obj = {
          ...(ev || { id: U.uid(), paid: {}, skipped: {}, created: Date.now(), ...(preset.sub ? { sub: true } : {}) }),
          title, amount, type: fv(f, 'type'), date: fv(f, 'date') || U.today(), recurring,
          months: recurring && months > 0 ? months : null, categoryId: fv(f, 'cat'), accountId: fv(f, 'acc') || 'kaspi', note: fv(f, 'note').trim(),
        };
        if (isNew) S.events.push(obj); else S.events[S.events.findIndex(y => y.id === ev.id)] = obj;
        close();
        ui.calMonth = obj.date.slice(0, 7); ui.calDay = obj.date;
        commit(recurring ? `Добавлено на постоянку: каждое ${+obj.date.slice(8)}-е число` : 'Платёж добавлен');
      };
    },
  });
}

function openOcc(evId, ym) {
  const ev = S.events.find(e => e.id === evId);
  if (!ev) return;
  const o = F.eventOcc(ev, ym);
  const c = F.cat(S, ev.categoryId);
  const paidTx = o?.paidTx ? S.transactions.find(t => t.id === o.paidTx) : null;
  const html = `
    <div class="occ-head"><div class="gi">${c?.icon || '📌'}</div><div><div class="big2">${ev.type === 'income' ? '+' : ''}${money(ev.amount)}</div><div class="muted small">${esc(c?.name || '')} · ${esc(F.acc(S, ev.accountId)?.name || '')}</div></div></div>
    <div class="row li"><span>Дата</span><b>${o ? U.fmtDateRel(o.date) : ''}</b></div>
    <div class="row li"><span>Повтор</span><b>${esc(F.recurrenceText(ev))}</b></div>
    ${ev.months && o ? `<div class="row li"><span>Платёж</span><b>${o.index} из ${ev.months}</b></div>` : ''}
    ${ev.note ? `<div class="row li"><span>Заметка</span><b>${esc(ev.note)}</b></div>` : ''}
    <div class="row li"><span>Статус</span><b>${paidTx ? `✓ ${ev.type === 'income' ? 'получено' : 'оплачено'} ${U.fmtDate(paidTx.date)}, ${money(paidTx.amount)}` : o?.skipped ? 'пропущен' : o && o.date < U.today() ? '⏰ просрочен' : 'ожидается'}</b></div>
    <div class="menu mt12">
      ${o && !o.paidTx && !o.skipped ? `<button data-m="pay"><i>✅</i>${ev.type === 'income' ? 'Деньги пришли' : 'Отметить оплату'}</button><button data-m="skip"><i>⏭️</i>Пропустить в этом месяце</button>` : ''}
      ${o?.paidTx ? '<button data-m="unpay"><i>↩️</i>Отменить отметку</button>' : ''}
      ${o?.skipped ? '<button data-m="unskip"><i>↩️</i>Вернуть в этот месяц</button>' : ''}
      <button data-m="edit"><i>✏️</i>Изменить</button>
      ${ev.recurring && !ev.endYm ? '<button data-m="stop"><i>⏹️</i>Больше не повторять после этого месяца</button>' : ''}
      ${ev.endYm ? '<button data-m="resume"><i>🔁</i>Снова повторять</button>' : ''}
    </div>`;
  sheet(html, {
    title: ev.title, onMount(r, close) {
      $$('[data-m]', r).forEach(b => b.onclick = () => {
        const m = b.dataset.m;
        if (m === 'pay') { close(); setTimeout(() => openPay(evId, ym), 50); return; }
        if (m === 'edit') { close(); setTimeout(() => openEventForm(ev), 50); return; }
        if (m === 'skip') { (ev.skipped ||= {})[ym] = true; close(); commit('Пропущено в этом месяце'); }
        if (m === 'unskip') { delete ev.skipped[ym]; close(); commit('Возвращено'); }
        if (m === 'unpay') { if (paidTx) deleteTx(paidTx.id); delete ev.paid[ym]; close(); commit('Отметка снята, операция удалена'); }
        if (m === 'stop') { ev.endYm = ym; close(); commit('Повтор остановлен'); }
        if (m === 'resume') { delete ev.endYm; close(); commit('Снова повторяется'); }
      });
    },
  });
}

function openPay(evId, ym) {
  const ev = S.events.find(e => e.id === evId);
  const o = F.eventOcc(ev, ym);
  const inc = ev.type === 'income';
  const html = `<form class="form" id="payf">
    <div class="amount-in"><input name="amount" inputmode="decimal" value="${ev.amount}"><span>${U.curSym()}</span></div>
    <div class="field"><span class="lbl">${inc ? 'На счёт' : 'Со счёта'}</span>${accChips('acc', ev.accountId)}</div>
    <label class="field"><span class="lbl">Дата</span><input type="date" name="date" value="${o.date < U.today() || o.date > U.today() ? U.today() : o.date}"></label>
    ${ev.recurring ? '<label class="check"><input type="checkbox" name="upd"> Запомнить эту сумму на следующие месяцы</label>' : ''}
    <button class="btn primary block mt12">${inc ? 'Деньги пришли' : 'Оплачено'}</button></form>`;
  sheet(html, {
    title: ev.title, onMount(r, close) {
      const f = $('#payf', r);
      f.onsubmit = e => {
        e.preventDefault();
        const amount = U.parseAmount(fv(f, 'amount'));
        if (!(amount > 0)) { toast('Введи сумму'); return; }
        markPaid(ev, ym, amount, fv(f, 'acc') || ev.accountId, fv(f, 'date') || U.today());
        if (fc(f, 'upd')) ev.amount = amount;
        close(); commit(inc ? 'Поступление записано' : 'Оплата записана');
      };
    },
  });
}
function markPaid(ev, ym, amount, accountId, date) {
  const tx = { id: U.uid(), type: ev.type, amount: F.toAccAmount(S, accountId, amount), categoryId: ev.categoryId, accountId, date, note: ev.title, source: 'calendar', eventId: ev.id, created: Date.now() };
  S.transactions.push(tx);
  (ev.paid ||= {})[ym] = tx.id;
  if (ev.debtId) reduceLoan(S.debts.find(x => x.id === ev.debtId), amount, date);
  return tx;
}

// ----- Цели -----
function openGoalForm(g = null, preset = {}) {
  const isNew = !g;
  const x = g ? { ...g } : { name: '', target: '', saved: 0, deadline: '', monthly: '', icon: '🎯', ...preset };
  const icons = ['🎯', '🛟', '🚗', '🏠', '✈️', '📱', '💍', '🎓', '👶', '💻', '🏖️', '🎁'];
  const html = `<form class="form" id="gf" autocomplete="off">
    <div class="chips wrap">${icons.map(i => `<label class="pill emoji"><input type="radio" name="icon" value="${i}" ${x.icon === i ? 'checked' : ''}><span>${i}</span></label>`).join('')}</div>
    <label class="field"><span class="lbl">Название</span><input name="name" value="${esc(x.name)}" placeholder="Машина, отпуск, подушка…" required></label>
    <div class="row2"><label class="field"><span class="lbl">Нужно, ${U.curSym()}</span><input name="target" inputmode="decimal" value="${x.target || ''}"></label>
    <label class="field"><span class="lbl">Уже есть, ${U.curSym()}</span><input name="saved" inputmode="decimal" value="${x.saved || ''}"></label></div>
    <div class="row2"><label class="field"><span class="lbl">К какой дате</span><input type="date" name="deadline" value="${x.deadline || ''}"></label>
    <label class="field"><span class="lbl">или ${U.curSym()} в месяц</span><input name="monthly" inputmode="decimal" value="${x.monthly || ''}"></label></div>
    <div class="small muted" id="gcalc"></div>
    <div class="actions">${!isNew ? '<button type="button" class="btn ghost danger" data-del>Удалить</button>' : ''}<button class="btn primary grow">Сохранить</button></div></form>`;
  sheet(html, {
    title: isNew ? 'Новая цель' : 'Изменить цель', onMount(r, close) {
      const f = $('#gf', r);
      const read = () => ({ name: fv(f, 'name').trim(), icon: fv(f, 'icon') || '🎯', target: U.parseAmount(fv(f, 'target')), saved: U.parseAmount(fv(f, 'saved')), deadline: fv(f, 'deadline') || null, monthly: U.parseAmount(fv(f, 'monthly')) || null });
      const calc = () => {
        const p = F.goalPlan(read());
        $('#gcalc', r).textContent = p.done ? '' : p.perMonth ? `≈ ${money(p.perMonth)} в месяц${p.perWeek ? `, ${money(p.perWeek)} в неделю` : ''}${p.etaYm ? `, накопишь к началу ${U.fmtMonthGen(p.etaYm)}` : ''}` : '';
      };
      f.oninput = calc; calc();
      $('[data-del]', r)?.addEventListener('click', async () => { if (await ask('Удалить цель?', esc(g.name), 'Удалить', true)) { S.goals = S.goals.filter(y => y.id !== g.id); close(); commit('Цель удалена'); } });
      f.onsubmit = e => {
        e.preventDefault();
        const d = read();
        if (!d.name || !(d.target > 0)) { toast('Введи название и сумму'); return; }
        if (isNew) S.goals.push({ id: U.uid(), history: [], created: Date.now(), ...d });
        else Object.assign(S.goals.find(y => y.id === g.id), d);
        close(); commit('Цель сохранена');
      };
    },
  });
}
function openGoal(id) {
  const g = S.goals.find(x => x.id === id);
  if (!g) return;
  const p = F.goalPlan(g), avg = F.avgMonthly(S);
  let boost = '';
  if (!p.done && avg?.want > 0) {
    const cut = avg.want * 0.2;
    const per = p.perMonth || g.monthly;
    if (per) {
      const m1 = Math.ceil(p.remaining / per), m2 = Math.ceil(p.remaining / (per + cut));
      if (m1 - m2 > 0) boost = `<div class="tip lvl-info"><div class="ic">⚡</div><div class="grow"><b>Как ускорить</b><div class="small">Если сократить траты «на желания» на 20% (${money(cut)} в месяц) и класть их сюда — цель будет достигнута на ${m1 - m2} мес. раньше.</div></div></div>`;
    } else boost = `<div class="tip lvl-info"><div class="ic">⚡</div><div class="grow"><b>Совет</b><div class="small">Укажи срок или сумму в месяц. Например, 20% от трат «на желания» — это ${money(cut)} в месяц: цель за ${Math.ceil(p.remaining / cut)} мес.</div></div></div>`;
  }
  const html = `<div class="center"><div class="gi big">${g.icon || '🎯'}</div><div class="big2">${money(g.saved)}</div><div class="muted">из ${money(g.target)} · осталось ${money(p.remaining)}</div></div>
    ${bar(p.progress, 'accent')}
    ${p.perMonth && !p.done ? `<div class="trio mt12"><div><span class="muted small">В месяц</span><b>${money(p.perMonth)}</b></div><div><span class="muted small">В неделю</span><b>${money(p.perWeek || p.perMonth / 4.35)}</b></div><div><span class="muted small">${g.deadline ? 'Дней' : 'Месяцев'}</span><b>${g.deadline ? Math.max(0, p.daysLeft) : p.months}</b></div></div>` : ''}
    ${boost}
    ${(g.history || []).length ? `<div class="field mt12"><span class="lbl">История</span>${g.history.slice(-8).reverse().map(h => `<div class="row li small"><span>${U.fmtDate(h.date)}</span><b class="${h.amount < 0 ? 'neg' : 'pos'}">${money(h.amount, { sign: true })}</b></div>`).join('')}</div>` : ''}
    <div class="row gap mt12"><button class="btn primary grow" data-m="add">+ Пополнить</button><button class="btn grow" data-m="take">Снять</button></div>
    <button class="btn ghost block mt6" data-m="edit">Изменить цель</button>`;
  sheet(html, {
    title: g.name, onMount(r, close) {
      $$('[data-m]', r).forEach(b => b.onclick = () => {
        close();
        setTimeout(() => b.dataset.m === 'edit' ? openGoalForm(g) : openGoalMove(g, b.dataset.m === 'add' ? 1 : -1), 50);
      });
    },
  });
}
function openGoalMove(g, sign) {
  const p = F.goalPlan(g);
  const html = `<form class="form" id="gmf"><div class="amount-in"><input name="amount" inputmode="decimal" value="${sign > 0 && p.perMonth ? Math.round(p.perMonth) : ''}" placeholder="0"><span>${U.curSym()}</span></div>
    <label class="check"><input type="checkbox" name="tx" checked> ${sign > 0 ? 'Списать со счёта (перевод в накопления)' : 'Вернуть на счёт'}</label>
    <div class="field"><span class="lbl">Счёт</span>${accChips('acc', 'kaspi')}</div>
    <button class="btn primary block">${sign > 0 ? 'Пополнить' : 'Снять'}</button></form>`;
  sheet(html, {
    title: (sign > 0 ? 'Пополнить: ' : 'Снять: ') + g.name, onMount(r, close) {
      const f = $('#gmf', r);
      setTimeout(() => f.elements.amount.focus(), 250);
      f.onsubmit = e => {
        e.preventDefault();
        const a = U.parseAmount(fv(f, 'amount'));
        if (!(a > 0)) { toast('Введи сумму'); return; }
        g.saved = Math.max(0, (g.saved || 0) + sign * a);
        (g.history ||= []).push({ date: U.today(), amount: sign * a });
        if (fc(f, 'tx')) S.transactions.push({ id: U.uid(), type: sign > 0 ? 'expense' : 'income', amount: a, categoryId: sign > 0 ? 'savings' : 'own_in', accountId: fv(f, 'acc') || 'kaspi', date: U.today(), note: (sign > 0 ? 'На цель: ' : 'С цели: ') + g.name, source: 'goal', created: Date.now() });
        close();
        const pp = F.goalPlan(g);
        commit(pp.done ? '🎉 Цель достигнута!' : `${sign > 0 ? 'Пополнено' : 'Снято'}: ${money(a)}`);
      };
    },
  });
}

// ----- Кредиты -----
function openDebtForm(d = null) {
  const isNew = !d;
  const x = d || { name: '', balance: '', rate: '', minPayment: '', payDay: '' };
  const html = `<form class="form" id="df" autocomplete="off">
    <label class="field"><span class="lbl">Название</span><input name="name" value="${esc(x.name)}" placeholder="Кредит наличными, Kaspi Red, рассрочка на телефон" required></label>
    <div class="row2"><label class="field"><span class="lbl">Остаток долга, ${U.curSym()}</span><input name="balance" inputmode="decimal" value="${x.balance || ''}"></label>
    <label class="field"><span class="lbl">Ставка, % годовых</span><input name="rate" inputmode="decimal" value="${x.rate ?? ''}" placeholder="0 для рассрочки"></label></div>
    <div class="row2"><label class="field"><span class="lbl">Платёж в месяц, ${U.curSym()}</span><input name="minPayment" inputmode="decimal" value="${x.minPayment || ''}"></label>
    <label class="field"><span class="lbl">День платежа</span><input name="payDay" inputmode="numeric" value="${x.payDay || ''}"></label></div>
    <p class="small muted">Ставку бери ГЭСВ из договора — это реальная годовая цена кредита.</p>
    <div class="actions">${!isNew ? '<button type="button" class="btn ghost danger" data-del>Удалить</button>' : ''}<button class="btn primary grow">Сохранить</button></div></form>`;
  sheet(html, {
    title: isNew ? 'Новый кредит' : 'Кредит', onMount(r, close) {
      const f = $('#df', r);
      $('[data-del]', r)?.addEventListener('click', async () => { if (await ask('Удалить кредит?', esc(d.name), 'Удалить', true)) { S.debts = S.debts.filter(y => y.id !== d.id); close(); commit('Удалено'); } });
      f.onsubmit = e => {
        e.preventDefault();
        const pd = parseInt(fv(f, 'payDay'));
        const obj = { name: fv(f, 'name').trim(), balance: U.parseAmount(fv(f, 'balance')), rate: U.parseAmount(fv(f, 'rate')), minPayment: U.parseAmount(fv(f, 'minPayment')), payDay: pd >= 1 && pd <= 31 ? pd : null };
        if (!obj.name || !(obj.balance >= 0) || !(obj.minPayment > 0)) { toast('Заполни название, остаток и платёж'); return; }
        if (isNew) S.debts.push({ id: U.uid(), created: Date.now(), ...obj }); else Object.assign(S.debts.find(y => y.id === d.id), obj);
        ui.debtExtra = null;
        close(); commit('Сохранено');
      };
    },
  });
}
function debtsToCalendar() {
  let n = 0;
  for (const d of S.debts.filter(x => x.balance > 0)) {
    if (S.events.some(e => e.debtId === d.id)) continue;
    const months = F.debtMonths(d);
    const day = d.payDay || +U.today().slice(8);
    let date = U.dayInYm(U.curYm(), day);
    if (date < U.today()) date = U.dayInYm(U.addMonthsYm(U.curYm(), 1), day);
    S.events.push({ id: U.uid(), title: d.name, amount: d.minPayment, type: 'expense', categoryId: 'credit', accountId: 'kaspi', date, recurring: true, months: months < 600 ? months : null, paid: {}, skipped: {}, debtId: d.id, note: 'Платёж по кредиту', created: Date.now() });
    n++;
  }
  commit(n ? `Добавлено в календарь: ${n}. При отметке оплаты остаток долга уменьшается сам.` : 'Все кредиты уже в календаре');
}

// ----- Счета и категории -----
function openAccForm(a = null, preset = {}) {
  const isNew = !a;
  const x = a || { name: '', icon: '💳', kind: 'card', currency: F.base(S), ...preset };
  const bal = a ? F.accountBalance(S, a) : 0;
  const cur = F.accCur(x);
  const html = `<form class="form" id="af" autocomplete="off">
    <div class="seg">${[['card', '💳 Карта'], ['cash', '💵 Наличные'], ['deposit', '🐷 Копилка']].map(([v, l]) => `<label><input type="radio" name="kind" value="${v}" ${(x.kind || 'card') === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <div class="row2"><label class="field" style="max-width:90px"><span class="lbl">Значок</span><input name="icon" value="${esc(x.icon)}" maxlength="4" class="center"></label>
    <label class="field"><span class="lbl">Название</span><input name="name" value="${esc(x.name)}" placeholder="Halyk, Kaspi Депозит, сейф…" required></label></div>
    <div class="row2"><label class="field"><span class="lbl">Остаток (в валюте счёта)</span><input name="bal" inputmode="decimal" value="${Math.round(bal * 100) / 100}"></label>
    <label class="field" style="max-width:120px"><span class="lbl">Валюта</span><select name="currency">${Object.entries(F.CURRENCIES).map(([c, sym]) => `<option value="${c}" ${c === cur ? 'selected' : ''}>${c} ${sym}</option>`).join('')}</select></label></div>
    <div id="fxwrap" ${cur === F.base(S) ? 'hidden' : ''}><label class="field"><span class="lbl">Курс: сколько ${U.curSym()} за 1 единицу (пусто — по курсу из интернета)</span><input name="fx" inputmode="decimal" value="${x.fx || ''}" placeholder="${F.rate(S, cur) ? Math.round(F.rate(S, cur) * 100) / 100 : 'загрузится сам'}"></label></div>
    <div id="depwrap" ${x.kind === 'deposit' ? '' : 'hidden'}>
      <label class="field"><span class="lbl">Ставка, % годовых (для расчёта процентов)</span><input name="rate" inputmode="decimal" value="${x.rate || ''}" placeholder="например, 14"></label>
      <p class="small muted">Пополнения копилки считаются накоплениями, а не тратами. В «Можно тратить» копилка не входит. Уведомления Kaspi «Пополнение депозита» запишутся переводом в копилку сами.</p>
    </div>
    <p class="small muted">Укажи точную сумму из банка — приложение будет считать от неё.</p>
    ${a ? `<label class="check"><input type="checkbox" name="hidden" ${a.hidden ? 'checked' : ''}> Скрыть счёт (не учитывать в балансе)</label>` : ''}
    <div class="actions">${a && !['kaspi', 'cash'].includes(a.id) ? '<button type="button" class="btn ghost danger" data-del>Удалить</button>' : ''}<button class="btn primary grow">Сохранить</button></div></form>`;
  sheet(html, {
    title: isNew ? (x.kind === 'deposit' ? 'Новая копилка' : 'Новый счёт') : a.name, onMount(r, close) {
      const f = $('#af', r);
      $$('input[name=kind]', r).forEach(i => i.onchange = () => {
        const k = fv(f, 'kind');
        $('#depwrap', r).hidden = k !== 'deposit';
        if (isNew && ['💳', '💵', '🐷'].includes(f.elements.icon.value)) f.elements.icon.value = { card: '💳', cash: '💵', deposit: '🐷' }[k];
      });
      f.elements.currency.onchange = () => { $('#fxwrap', r).hidden = f.elements.currency.value === F.base(S); if (f.elements.currency.value !== F.base(S)) updateRates(); };
      $('[data-del]', r)?.addEventListener('click', async () => {
        if (S.transactions.some(t => t.accountId === a.id || t.toAccountId === a.id)) { toast('По счёту есть операции — его можно только скрыть'); return; }
        if (await ask('Удалить счёт?', esc(a.name), 'Удалить', true)) { S.accounts = S.accounts.filter(y => y.id !== a.id); close(); commit('Удалено'); }
      });
      f.onsubmit = e => {
        e.preventDefault();
        const name = fv(f, 'name').trim();
        if (!name) { toast('Введи название'); return; }
        const nb = U.parseAmount(fv(f, 'bal'));
        let obj = a;
        if (isNew) { obj = { id: U.uid(), name, icon: fv(f, 'icon') || '💳', anchor: { amount: 0, date: '2000-01-01', ts: 0 } }; S.accounts.push(obj); }
        obj.name = name; obj.icon = fv(f, 'icon') || obj.icon; if (a) obj.hidden = fc(f, 'hidden');
        obj.kind = fv(f, 'kind') || 'card';
        obj.currency = f.elements.currency.value || F.base(S);
        const fx = U.parseAmount(fv(f, 'fx'));
        if (obj.currency !== F.base(S) && fx > 0) obj.fx = fx; else delete obj.fx;
        const rt = U.parseAmount(fv(f, 'rate'));
        if (obj.kind === 'deposit' && rt > 0) obj.rate = rt; else delete obj.rate;
        if (isNew || Math.abs(nb - bal) >= 0.01) F.setBalance(S, obj.id, nb);
        const linked = obj.kind === 'deposit' && (isNew || a.kind !== 'deposit') && !F.depositAccounts(S).some(d => d.id !== obj.id) ? linkDepositHistory(obj) : 0;
        close(); commit(linked ? `Сохранено. Переводов на депозит из истории: ${linked} — теперь это накопления` : 'Сохранено');
        if (obj.currency !== F.base(S) && !obj.fx) updateRates();
      };
    },
  });
}
function openCatForm(c = null) {
  const isNew = !c;
  const x = c || { name: '', icon: '📌', type: 'expense', group: 'want' };
  const html = `<form class="form" id="cf" autocomplete="off">
    ${isNew ? `<div class="seg">${[['expense', 'Расход'], ['income', 'Доход']].map(([v, l]) => `<label><input type="radio" name="type" value="${v}" ${x.type === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>` : ''}
    <div class="row2"><label class="field" style="max-width:90px"><span class="lbl">Значок</span><input name="icon" value="${esc(x.icon)}" maxlength="4" class="center"></label>
    <label class="field"><span class="lbl">Название</span><input name="name" value="${esc(x.name)}" required></label></div>
    <div class="field" id="grp"><span class="lbl">Группа (для правила 50/30/20)</span><div class="chips">${[['need', 'Обязательное'], ['want', 'Желания'], ['save', 'Накопления']].map(([v, l]) => `<label class="pill"><input type="radio" name="group" value="${v}" ${x.group === v ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div></div>
    <label class="check"><input type="checkbox" name="excluded" ${x.excluded ? 'checked' : ''}> Не учитывать в доходах и расходах (перемещение своих денег)</label>
    ${!isNew ? `<label class="check"><input type="checkbox" name="hidden" ${x.hidden ? 'checked' : ''}> Скрыть из списка выбора</label>` : ''}
    <button class="btn primary block mt12">Сохранить</button></form>`;
  sheet(html, {
    title: isNew ? 'Новая категория' : 'Категория', onMount(r, close) {
      const f = $('#cf', r);
      const sync = () => { $('#grp', r).hidden = (isNew ? fv(f, 'type') : x.type) === 'income'; };
      sync(); $$('input[name=type]', r).forEach(i => i.onchange = sync);
      f.onsubmit = e => {
        e.preventDefault();
        const name = fv(f, 'name').trim();
        if (!name) { toast('Введи название'); return; }
        const type = isNew ? fv(f, 'type') : x.type;
        const obj = isNew ? { id: 'c_' + U.uid(), type } : c;
        Object.assign(obj, { name, icon: fv(f, 'icon') || '📌', group: type === 'income' ? 'income' : (fv(f, 'group') || 'want'), excluded: fc(f, 'excluded'), hidden: fc(f, 'hidden') });
        if (isNew) S.categories.push(obj);
        close(); commit('Сохранено');
      };
    },
  });
}

// ----- Импорт -----
async function importKaspiPdf(file) {
  if (!file) return;
  const l = loading('Читаю выписку…');
  let parsed = { rows: [], balance: null };
  let err = null;
  try { parsed = K.parseKaspiLines(await K.pdfLines(file)); } catch (e) { err = e; console.warn(e); }
  l.close();
  if (!parsed.rows.length) {
    if (!AI.hasKey(S)) { toast(err ? err.message : 'Не удалось найти операции в файле. Добавь ключ ИИ — он распознает любую выписку.'); return; }
    if (!(await ask('Распознать через ИИ?', 'Автоматически разобрать файл не получилось. ИИ прочитает выписку любого формата (займёт до минуты).', 'Распознать'))) return;
    const l2 = loading('ИИ читает выписку…');
    try { parsed = await AI.readStatementPdf(S, file); } catch (e) { l2.close(); toast(e.message); return; }
    l2.close();
  }
  // выписка депозита — операции идут на счёт-копилку (если её нет, создадим)
  let accId = 'kaspi';
  if (parsed.kind === 'deposit') {
    let dep = F.depositAcc(S);
    if (!dep) {
      if (!(await ask('Это выписка депозита', 'Создать в приложении копилку «Kaspi Депозит»? Пополнения будут считаться накоплениями, проценты — доходом.', 'Создать'))) return;
      dep = { id: U.uid(), name: 'Kaspi Депозит', icon: '🐷', kind: 'deposit', anchor: { amount: 0, date: '2000-01-01', ts: 0 } };
      S.accounts.push(dep);
      linkDepositHistory(dep);
    } else if (F.depositAccounts(S).length > 1) {
      dep = await pickAccount('Какой это депозит?', F.depositAccounts(S)) || dep;
    }
    accId = dep.id;
  }
  if (parsed.kind !== 'deposit' && !F.depositAcc(S) && parsed.rows.some(r => /депозит|копилк/i.test(`${r.op} ${r.details}`))) {
    if (await ask('В выписке есть переводы на депозит', 'Создать копилку «Kaspi Депозит»? Тогда эти переводы будут накоплениями, а не тратами.', 'Создать')) {
      const dep = { id: U.uid(), name: 'Kaspi Депозит', icon: '🐷', kind: 'deposit', anchor: { amount: 0, date: '2000-01-01', ts: 0 } };
      S.accounts.push(dep); linkDepositHistory(dep);
    }
  }
  const txs = parsed.rows.filter(r => r.amount > 0 && validDate(r.date)).map(r => K.mapRow(S, r, accId));
  if (!txs.length) { toast('Операций не найдено'); return; }
  openImportPreview(txs, parsed.balance, accId);
}
// Применить раскладку одной операции из выписки
function applyRoute(tx, r) {
  if (r.kind === 'event') {
    const ev = S.events.find(e => e.id === r.id);
    if (!ev || ev.paid?.[r.ym]) return false;
    (ev.paid ||= {})[r.ym] = tx.id;
    tx.eventId = ev.id;
    if (/^(other_exp|other_inc|p2p_out)$/.test(tx.categoryId) && ev.categoryId) tx.categoryId = ev.categoryId;
    if (ev.debtId) reduceLoan(S.debts.find(d => d.id === ev.debtId), F.txKzt(S, tx), tx.date);
    return true;
  }
  if (r.kind === 'debt') return reduceLoan(S.debts.find(d => d.id === r.id), F.txKzt(S, tx), tx.date, tx);
  if (r.kind === 'person') {
    const p = S.people.find(x => x.id === r.id);
    if (!p) return false;
    (p.payments ||= []).push({ id: U.uid(), date: tx.date, amount: F.txKzt(S, tx), txId: tx.id });
    p.closed = F.personLeft(p) <= 0.5;
    tx.categoryId = p.dir === 'i_owe' ? 'repay_out' : 'lend_back';
    tx.debtId = p.id;
    return true;
  }
  return false;
}
// Платёж по кредиту: остаток уменьшается на «тело» (платёж минус проценты за месяц).
// Старые платежи (до того, как кредит внесён в приложение) остаток не трогают — он уже указан на дату внесения.
function reduceLoan(d, amount, date, tx) {
  if (!d) return false;
  if (tx) { tx.loanId = d.id; if (tx.categoryId !== 'credit' && /other/.test(tx.categoryId)) tx.categoryId = 'credit'; }
  const since = d.created ? U.ymd(new Date(d.created)) : '2000-01-01';
  if (date < since) return true;
  const interest = d.balance * (d.rate || 0) / 1200;
  d.balance = Math.max(0, Math.round(d.balance - Math.max(0, amount - interest)));
  d.lastPaid = date;
  return true;
}
function pickAccount(title, list) {
  return new Promise(res => {
    let done = false;
    const close = sheet(`<div class="menu">${list.map(a => `<button data-id="${a.id}"><i>${a.icon}</i>${esc(a.name)}</button>`).join('')}</div>`, {
      title, onMount(r, c) { $$('[data-id]', r).forEach(b => b.onclick = () => { done = true; c(); res(F.acc(S, b.dataset.id)); }); },
    });
    const obs = setInterval(() => { if (!sheets.includes(close)) { clearInterval(obs); if (!done) res(null); } }, 300);
  });
}

function openImportPreview(txs, balance, accId = 'kaspi') {
  K.markDuplicates(S, txs);
  F.routeImport(S, txs);
  txs.sort((a, b) => b.date.localeCompare(a.date));
  txs.forEach(t => { t._on = !t._dup; });
  const kaspi = F.acc(S, accId);
  const canBal = balance && kaspi && balance.date >= (kaspi.anchor?.date || '2000-01-01');
  const isDep = F.isDeposit(kaspi);
  const nIn = txs.filter(t => t.type === 'income' || t.depositDir === 'in').length;
  const rowHtml = (t, i) => `<div class="imp ${t._on ? '' : 'off'}" data-i="${i}">
    <input type="checkbox" data-chk="${i}" ${t._on ? 'checked' : ''} aria-label="Импортировать">
    <div class="grow min0"><div class="row"><span class="t1">${esc(t.merchant || t.op)}</span><b class="${t.type === 'income' ? 'pos' : ''}">${t.type === 'income' ? '+' : t.type === 'transfer' ? '' : '−'}${F.fmtCur(t.amount, F.accCur(F.acc(S, t.accountId)))}</b></div>
    <div class="row small muted"><span>${U.fmtDate(t.date)} · ${esc(t.op || '')}${t._dup ? ` · <span class="dup">${t._dup === 'exact' ? 'уже есть' : 'возможно дубль'}</span>` : ''}</span>
    ${t.type === 'transfer' ? `<span>${esc(F.acc(S, t.accountId)?.name || '')} → ${esc(F.acc(S, t.toAccountId)?.name || '')}</span>` : catSelect(t.type, t.categoryId, `data-cat="${i}" class="mini"`)}</div>
    ${t._route?.length ? `<div class="route small">${t._route.map(x => esc(x.label)).join(' · ')}</div>` : ''}</div></div>`;
  const count = () => txs.filter(t => t._on).length;
  const rk = k => txs.filter(t => !t._dup && t._route?.some(x => x.kind === k || (k === 'dep' && /копилк/.test(x.label)) || (k === 'fx' && /💱/.test(x.label)) || (k === 'subs' && /подписк/.test(x.label)))).length;
  const sum = [['dep', '🐷 копилка'], ['fx', '💱 валютный счёт'], ['event', '📅 платежи календаря'], ['debt', '🏦 кредиты'], ['person', '🤝 долги людям'], ['subs', '🔁 подписки']].map(([k, l]) => [l, rk(k)]).filter(x => x[1]);
  const html = `
    ${sum.length ? `<div class="card2 small"><b>Разложу по местам:</b> ${sum.map(([l, n]) => `${l} — ${n}`).join(' · ')}</div>` : ''}
    <p class="small muted">${isDep ? `Выписка депозита «${esc(kaspi.name)}». ` : ''}Найдено ${txs.length}, из них пополнений ${nIn}. ${txs.filter(t => t._dup).length ? `Дубли сняты: ${txs.filter(t => t._dup).length} (уже есть из другой выписки или уведомления). ` : ''}${isDep ? 'Пополнения записываются переводом с карты в копилку, проценты — доходом.' : 'Проверь категории — если поменяешь у одного магазина, поменяется у всех таких же и запомнится.'}</p>
    ${canBal ? `<label class="check"><input type="checkbox" id="setbal" checked> Обновить остаток «${esc(kaspi.name)}»: <b>${F.fmtCur(balance.amount, F.accCur(kaspi))}</b> на ${U.fmtDate(balance.date)}</label>` : ''}
    <div class="imp-list">${txs.map(rowHtml).join('')}</div>
    <div class="sticky-foot"><button class="btn primary block" id="impgo">Добавить ${count()}</button></div>`;
  sheet(html, {
    title: 'Импорт из Kaspi', full: true, onMount(r, close) {
      const upd = () => { $('#impgo', r).textContent = `Добавить ${count()}`; };
      r.addEventListener('change', e => {
        const el = e.target;
        if (el.dataset.chk != null) { const t = txs[+el.dataset.chk]; t._on = el.checked; el.closest('.imp').classList.toggle('off', !el.checked); upd(); }
        if (el.dataset.cat != null) {
          const t = txs[+el.dataset.cat]; t.categoryId = el.value;
          const key = F.normalizeMerchant(t.merchant);
          if (key) {
            S.rules[key] = el.value;
            txs.forEach((o, j) => { if (j !== +el.dataset.cat && o.type === t.type && F.normalizeMerchant(o.merchant) === key) { o.categoryId = el.value; const s = $(`[data-cat="${j}"]`, r); if (s) s.value = el.value; } });
          }
        }
      });
      $('#impgo', r).onclick = () => {
        const chosen = txs.filter(t => t._on);
        const sel = chosen.map(t => { const { _on, _dup, _route, ...rest } = t; return rest; });
        S.transactions.push(...sel);
        // раскладка: отметить платежи календаря, уменьшить кредиты, закрыть долги
        let linked = 0;
        chosen.forEach((t, i) => { for (const r of t._route || []) if (applyRoute(sel[i], r)) linked++; });
        if (canBal && $('#setbal', r)?.checked) F.setBalance(S, accId, balance.amount, balance.date);
        if (sel.length) ui.txMonth = sel[0].date.slice(0, 7);
        close();
        const rec = F.detectRecurring(S).length;
        logEvent({ icon: isDep ? '🐷' : '📄', title: isDep ? 'Импорт выписки депозита' : 'Импорт выписки', text: `Добавлено операций: ${sel.length}${linked ? `, разложено: ${linked}` : ''}`, route: isDep ? 'savings' : 'tx' });
        commit(`Добавлено операций: ${sel.length}${linked ? `, связано с календарём, кредитами и долгами: ${linked}` : ''}${rec ? `. Найдены регулярные платежи — смотри на главной` : ''}`);
      };
    },
  });
}

function openPasteSheet(text = '') {
  const html = `<form class="form" id="pf"><textarea name="t" rows="7" placeholder="Покупка 3 500 ₸ MAGNUM. Доступно 120 000 ₸&#10;Перевод 10 000 ₸ Айгерим Б.">${esc(text)}</textarea>
    <div class="field"><span class="lbl">Счёт</span>${accChips('acc', 'kaspi')}</div>
    <button class="btn primary block">Распознать</button></form>`;
  sheet(html, {
    title: 'Вставить текст', onMount(r, close) {
      const f = $('#pf', r);
      f.onsubmit = e => {
        e.preventDefault();
        const txs = K.parsePushText(S, fv(f, 't'));
        const accId = fv(f, 'acc') || 'kaspi';
        txs.forEach(t => { t.accountId = accId; t.source = accId === 'kaspi' ? 'kaspi' : 'manual'; if (t.type === 'transfer' && accId !== 'kaspi') { t.type = 'expense'; t.categoryId = 'other_exp'; } });
        if (!txs.length) { toast('Не нашёл сумм с ₸ в тексте'); return; }
        close(); setTimeout(() => openImportPreview(txs, null), 50);
      };
    },
  });
}

async function detectQr(file) {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const det = new window.BarcodeDetector({ formats: ['qr_code'] });
    const codes = await det.detect(await createImageBitmap(file));
    const v = codes[0]?.rawValue;
    return v && /^https?:\/\//.test(v) ? v : null;
  } catch { return null; }
}

async function receiptFlow(file) {
  if (!file) return;
  const qr = await detectQr(file);
  if (!AI.hasKey(S)) {
    sheet(`<p>Чтобы распознавать чеки по фото, нужен ключ ИИ. Бесплатный ключ Gemini можно получить на aistudio.google.com.</p>${qr ? `<p class="small">QR-код чека найден: <a href="${esc(qr)}" target="_blank" rel="noopener">открыть чек в ОФД</a></p>` : ''}<button class="btn primary block" data-a="go" data-to="settings">Добавить ключ</button><button class="btn block mt6" data-a="add" data-type="expense">Ввести вручную</button>`, { title: 'Нужен ключ ИИ' });
    return;
  }
  const l = loading('ИИ читает чек…');
  try { const r = await AI.readReceipt(S, file); l.close(); openReceiptPreview(r, qr); }
  catch (e) { l.close(); toast(e.message); }
}

function openReceiptPreview(r, qr) {
  const items = (r.items || []).map(it => ({ name: it.name, qty: it.qty || 1, price: it.price || (it.sum / (it.qty || 1)), sum: +it.sum || 0, categoryId: F.catByName(S, it.category, 'expense')?.id || F.guessCategory(S, it.name, 'expense') }));
  const itemsSum = U.sum(items, i => i.sum);
  const total = r.total || itemsSum;
  const date = validDate(r.date) && r.date <= U.today() ? r.date : U.today();
  const accountId = r.payment === 'cash' ? 'cash' : 'kaspi';
  const match = S.transactions.find(t => t.type === 'expense' && !t.items?.length && Math.abs(t.amount - total) < 1 && Math.abs(U.daysBetween(t.date, date)) <= 1);
  const html = `<form class="form" id="rf" autocomplete="off">
    <div class="row2"><label class="field"><span class="lbl">Магазин</span><input name="store" value="${esc(r.store || '')}"></label>
    <label class="field"><span class="lbl">Дата</span><input type="date" name="date" value="${date}"></label></div>
    <label class="field"><span class="lbl">Итого, ${U.curSym()}</span><input name="total" inputmode="decimal" value="${total}"></label>
    ${Math.abs(itemsSum - total) > 1 ? `<p class="small warn">Сумма позиций ${money(itemsSum)} не совпадает с итогом — проверь.</p>` : ''}
    ${match ? `<label class="check"><input type="checkbox" name="attach" checked> Это покупка «${esc(txTitle(match))}» от ${U.fmtDate(match.date)} — прикрепить чек к ней</label>` : ''}
    <div class="field" id="raccw"><span class="lbl">Оплата</span>${accChips('acc', accountId)}</div>
    <div class="field"><span class="lbl">Позиции (${items.length})</span><div class="items">${items.map((it, i) => `<div class="item"><div class="grow min0"><div>${esc(it.name)}</div><div class="small muted">${it.qty !== 1 ? `${it.qty} × ${money(it.price)}` : ''}</div></div><b>${money(it.sum)}</b>${catSelect('expense', it.categoryId, `data-item="${i}" class="mini"`)}</div>`).join('')}</div></div>
    ${qr ? `<a class="small" href="${esc(qr)}" target="_blank" rel="noopener">🔗 Проверить чек в ОФД</a>` : ''}
    <button class="btn primary block mt12">Сохранить чек</button></form>`;
  sheet(html, {
    title: '🧾 Чек', full: true, onMount(root, close) {
      const f = $('#rf', root);
      const syncAcc = () => { const w = $('#raccw', root); if (w) w.hidden = fc(f, 'attach'); };
      syncAcc(); if (f.elements.attach) f.elements.attach.onchange = syncAcc;
      f.onsubmit = e => {
        e.preventDefault();
        $$('[data-item]', root).forEach(s => { items[+s.dataset.item].categoryId = s.value; });
        const byCat = {};
        items.forEach(i => { byCat[i.categoryId] = (byCat[i.categoryId] || 0) + i.sum; });
        const mainCat = Object.entries(byCat).sort((a, b) => b[1] - a[1])[0]?.[0] || 'food';
        const store = fv(f, 'store').trim();
        const amount = U.parseAmount(fv(f, 'total')) || itemsSum;
        if (match && fc(f, 'attach')) {
          Object.assign(match, { items, receiptStore: store || F.storeName(match), receiptLink: qr || match.receiptLink, categoryId: mainCat, note: match.note || store });
        } else {
          S.transactions.push({ id: U.uid(), type: 'expense', amount, categoryId: mainCat, accountId: fv(f, 'acc') || accountId, date: fv(f, 'date') || date, note: store, merchant: store, receiptStore: store, items, receiptLink: qr, time: r.time || null, source: 'receipt', created: Date.now() });
        }
        close(); commit('Чек сохранён');
      };
    },
  });
}

// ----- Резервная копия -----
async function backupExport() {
  const data = JSON.parse(JSON.stringify(S));
  data.settings.apiKey = ''; data.settings.pinHash = null;
  const blob = new Blob([JSON.stringify({ app: 'kalta', version: self.APP_VERSION, exported: new Date().toISOString(), state: data })], { type: 'application/json' });
  const name = `karman-backup-${U.today()}.json`;
  if (N.isNative) {
    if (N.shareFile(name, 'application/json', N.textToB64(await blob.text()))) {
      S.settings.lastBackup = U.today();
      commit('Выбери, куда сохранить: Telegram «Избранное», Google Диск…');
    } else toast('Не удалось подготовить файл');
    return;
  }
  const file = new File([blob], name, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: `${APP} — резервная копия` }); }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    S.settings.lastBackup = U.today();
    commit('Копия сохранена. Храни её в Telegram «Избранное» или на Google Диске.');
  } catch (e) { if (e.name !== 'AbortError') toast('Не удалось сохранить: ' + e.message); }
}
async function backupImport() {
  const file = await pickFile('application/json,.json');
  if (!file) return;
  try {
    const j = JSON.parse(await file.text());
    if (j.app !== 'kalta' || !j.state) throw new Error('Это не резервная копия приложения');
    if (!(await ask('Восстановить копию?', `Копия от ${esc(U.fmtDate(j.exported.slice(0, 10)))}: ${j.state.transactions?.length || 0} операций. Текущие данные заменятся.`, 'Восстановить', true))) return;
    const keep = { apiKey: S.settings.apiKey, pinHash: S.settings.pinHash };
    await replaceState(j.state);
    Object.assign(S.settings, keep, { onboarded: true });
    commit('Данные восстановлены');
  } catch (e) { toast(e.message); }
}

// ----- PIN -----
async function lock() {
  if (locked || !S.settings.pinHash) return;
  locked = true;
  return new Promise(res => {
    const w = document.createElement('div');
    w.className = 'lock';
    let pin = '';
    const draw = () => { $('.pins', w).innerHTML = [0, 1, 2, 3].map(i => `<i class="${i < pin.length ? 'on' : ''}"></i>`).join(''); };
    const bio = S.settings.biometric && N.bioAvailable();
    w.innerHTML = `<div class="lock-in"><div class="logo">${esc(APP[0])}</div><div>Введи PIN-код</div><div class="pins"></div><div class="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, bio ? '👆' : '', 0, '⌫'].map(k => k === '' ? '<span></span>' : `<button data-k="${k}">${k}</button>`).join('')}</div><button class="link small" data-forgot>Забыл PIN</button></div>`;
    document.body.append(w); draw();
    const unlock = () => { w.remove(); locked = false; bioResolve = null; res(); };
    if (bio) { bioResolve = ok => { if (ok && locked) unlock(); }; setTimeout(() => { if (locked) N.bioAuth(); }, 300); }
    w.addEventListener('click', async e => {
      if (e.target.closest('[data-forgot]')) { toast('PIN можно сбросить, только удалив данные приложения в настройках браузера. Поэтому делай резервные копии.'); return; }
      const b = e.target.closest('[data-k]'); if (!b) return;
      const k = b.dataset.k;
      if (k === '👆') { bioResolve = ok => { if (ok && locked) unlock(); }; N.bioAuth(); return; }
      if (k === '⌫') pin = pin.slice(0, -1); else if (pin.length < 4) pin += k;
      draw();
      if (pin.length === 4) {
        if (await U.sha256(pin + 'kalta') === S.settings.pinHash) unlock();
        else { w.querySelector('.pins').classList.add('shake'); setTimeout(() => { pin = ''; draw(); w.querySelector('.pins').classList.remove('shake'); }, 450); }
      }
    });
  });
}
function openPinSet() {
  sheet(`<form class="form" id="pinf"><label class="field"><span class="lbl">Новый PIN (4 цифры)</span><input name="a" type="password" inputmode="numeric" maxlength="4" pattern="\\d{4}" required></label>
    <label class="field"><span class="lbl">Повтори</span><input name="b" type="password" inputmode="numeric" maxlength="4" pattern="\\d{4}" required></label>
    <p class="small muted">Если забудешь PIN, данные придётся сбросить. Сделай резервную копию.</p><button class="btn primary block">Включить</button></form>`, {
    title: 'PIN-код', onMount(r, close) {
      const f = $('#pinf', r);
      f.onsubmit = async e => {
        e.preventDefault();
        const a = fv(f, 'a'), b = fv(f, 'b');
        if (!/^\d{4}$/.test(a)) { toast('Нужно 4 цифры'); return; }
        if (a !== b) { toast('PIN не совпадает'); return; }
        S.settings.pinHash = await U.sha256(a + 'kalta');
        close(); commit('PIN включён');
      };
    },
  });
}

// ----- Первый запуск -----
function onboarding() {
  const html = `<div class="center"><div class="logo big">${esc(APP[0])}</div><p><b>${esc(APP)}</b> — твои деньги под контролем: Kaspi, наличные, чеки, календарь платежей и ИИ-советник.</p><p class="small muted">Все данные хранятся только на этом телефоне.</p></div>
    <form class="form" id="obf" autocomplete="off">
      <label class="field"><span class="lbl">Как тебя зовут?</span><input name="name" placeholder="Имя"></label>
      <div class="row2"><label class="field"><span class="lbl">Сейчас на Kaspi Gold, ${U.curSym()}</span><input name="kaspi" inputmode="decimal" placeholder="0"></label>
      <label class="field"><span class="lbl">Наличными, ${U.curSym()}</span><input name="cash" inputmode="decimal" placeholder="0"></label></div>
      <label class="field"><span class="lbl">День зарплаты (если есть)</span><input name="payday" inputmode="numeric" placeholder="например 5"></label>
      <button class="btn primary block">Начать</button>
    </form>`;
  sheet(html, {
    title: 'Добро пожаловать', onMount(r, close) {
      const f = $('#obf', r);
      f.onsubmit = e => {
        e.preventDefault();
        S.settings.name = fv(f, 'name').trim();
        const pd = parseInt(fv(f, 'payday'));
        S.settings.payday = pd >= 1 && pd <= 31 ? pd : null;
        F.setBalance(S, 'kaspi', U.parseAmount(fv(f, 'kaspi')));
        F.setBalance(S, 'cash', U.parseAmount(fv(f, 'cash')));
        S.settings.onboarded = true;
        S.settings.startDate ||= U.today();
        close(); commit('Готово! Добавь первый расход или загрузи выписку Kaspi.');
        if (N.isNative && !N.hasAccess()) { S.settings.autoAsked = true; save(); setTimeout(autoSetupSheet, 400); }
      };
    },
  });
}

// ============ Действия по нажатию ============
const A = {
  go: el => { location.hash = '#' + el.dataset.to; },
  add: el => openTxForm(null, { type: el.dataset.type }),
  'add-menu': () => openAddMenu(),
  'tx-edit': el => { const t = S.transactions.find(x => x.id === el.dataset.id); if (t) openTxForm(t); },
  'tx-filter': el => { ui.txFilter = el.dataset.f; refresh(); },
  receipt: async () => receiptFlow(await pickFile('image/*')),
  'import-pdf': async () => importKaspiPdf(await pickFile('application/pdf,.pdf')),
  paste: () => openPasteSheet(),
  'backup-export': () => backupExport(),
  'backup-import': () => backupImport(),
  month: el => { const k = el.dataset.k; ui[k] = U.addMonthsYm(ui[k], +el.dataset.d); refresh(); },
  'cal-day': el => { ui.calDay = el.dataset.d; refresh(); },
  'ev-add': el => openEventForm(null, el.dataset.d ? { date: el.dataset.d } : {}),
  occ: el => openOcc(el.dataset.id, el.dataset.ym),
  'occ-pay': el => openPay(el.dataset.id, el.dataset.ym),
  'sugg-add': el => {
    const s = F.detectRecurring(S).find(x => x.key === el.dataset.key);
    if (!s) return;
    let date = U.dayInYm(U.curYm(), s.day);
    if (date < U.today()) date = U.dayInYm(U.addMonthsYm(U.curYm(), 1), s.day);
    openEventForm(null, { title: s.title, amount: s.amount, categoryId: s.categoryId, accountId: s.accountId, date, recurring: true });
  },
  'sugg-hide': el => { S.dismissed['rec:' + el.dataset.key] = true; commit('Скрыто'); },
  'rep-open': el => { ui.repKind = el.dataset.k; ui.repDate = el.dataset.d || U.today(); if (route() === 'reports') refresh(); else location.hash = '#reports'; },
  'rep-kind': el => { ui.repKind = el.dataset.k; refresh(); },
  'rep-nav': el => { const p = F.period(ui.repKind, ui.repDate); const d = +el.dataset.d > 0 ? p.next : p.prev; if (d <= U.today()) { ui.repDate = d; refresh(); } },
  'rep-cat': el => { const p = F.period(ui.repKind, ui.repDate); ui.txMonth = p.from.slice(0, 7); ui.txSearch = F.catName(S, el.dataset.id); ui.txFilter = 'all'; location.hash = '#tx'; },
  'rep-share': async () => {
    const text = F.reportText(S, F.report(S, ui.repKind, ui.repDate));
    if (N.isNative) { N.shareText('Отчёт', text); return; }
    try {
      if (navigator.share) await navigator.share({ title: 'Отчёт', text });
      else { await navigator.clipboard.writeText(text); toast('Отчёт скопирован'); }
    } catch (e) { if (e.name !== 'AbortError') { try { await navigator.clipboard.writeText(text); toast('Отчёт скопирован'); } catch { toast('Не удалось поделиться'); } } }
  },
  'rep-ai': () => {
    const text = F.reportText(S, F.report(S, ui.repKind, ui.repDate));
    location.hash = '#chat';
    sendChat(`Сделай разбор этого отчёта: что хорошо, что тревожит, и 3 конкретных шага, что изменить в следующем периоде.\n\n${text}`);
  },
  'period-hide': el => { S.dismissed[el.dataset.key] = true; commit(); },
  'base-cur': () => {
    const cur = F.base(S);
    sheet(`<div class="menu">${Object.entries(F.CURRENCIES).map(([c, sym]) => `<button data-c="${c}" class="${c === cur ? 'on' : ''}"><i>${sym}</i>${c}${c === cur ? ' ✓' : ''}</button>`).join('')}</div>
      <p class="small muted">Суммы в бюджетах, целях, календаре, кредитах и долгах можно пересчитать по курсу.</p>`, {
      title: 'Основная валюта', onMount(r, close) {
        $$('[data-c]', r).forEach(b => b.onclick = async () => { close(); await changeBase(b.dataset.c); });
      },
    });
  },
  'start-date': () => {
    sheet(`<form class="form" id="sdf"><p class="small muted">Дни раньше этой даты не считаются «днями без трат» и не попадают в средние. Обычно это день, с которого ты записываешь все траты (или начало загруженной выписки).</p>
      <label class="field"><span class="lbl">Учёт веду с</span><input type="date" name="d" value="${F.trackingStart(S)}" max="${U.today()}"></label>
      <button class="btn primary block">Сохранить</button></form>`, {
      title: 'Начало учёта', onMount(r, close) {
        $('#sdf', r).onsubmit = e => { e.preventDefault(); const d = fv($('#sdf', r), 'd'); if (!d) return; S.settings.startDate = d; S.settings.startManual = true; close(); commit('Сохранено'); };
      },
    });
  },
  'pay-setup': () => openPaySetup(),
  'pay-dismiss': () => { S.dismissed['paysetup'] = true; commit(); },
  'pay-accept': () => {
    const d = F.detectPay(S);
    if (!d) return;
    const n = savePaySchedule(d);
    S.settings.payMode = 'pay';
    commit(`Сохранено: зарплата ${d.salary.day}-го${d.advance ? `, аванс ${d.advance.day}-го` : ''}${n ? `. Отмечено выплат: ${n}` : ''}`);
  },
  'not-income': el => {
    const t = S.transactions.find(x => x.id === el.dataset.id);
    if (!t) return;
    sheet(`<p class="small">${esc(txTitle(t))} · +${money(F.txKzt(S, t))} · ${U.fmtDate(t.date)}</p><div class="menu">
      <button data-c="own_in"><i>🔄</i>Перевод со своего счёта</button><button data-c="borrow_in"><i>🫴</i>Кредит или взял в долг</button>
      <button data-c="lend_back"><i>🤝</i>Мне вернули долг</button><button data-c="cashback"><i>↩️</i>Возврат за покупку</button></div>
      <p class="small muted">Первые три не считаются доходом. Возврат за покупку остаётся доходом «Кэшбэк и возвраты».</p>`, {
      title: 'Что это за поступление?', onMount(r, close) {
        $$('[data-c]', r).forEach(b => b.onclick = () => {
          t.categoryId = b.dataset.c;
          const key = F.normalizeMerchant(t.merchant || t.note);
          let same = [];
          if (key) { S.rules[key] = t.categoryId; same = S.transactions.filter(x => x !== t && x.type === 'income' && F.normalizeMerchant(x.merchant || x.note) === key && x.categoryId !== t.categoryId); }
          close();
          commit('Сохранено', same.length ? { label: `Ещё ${same.length} таких же`, fn: () => { same.forEach(x => { x.categoryId = t.categoryId; }); commit(`Обновлено: ${same.length}`); } } : undefined);
        });
      },
    });
  },
  'eve-save': el => {
    const v = +el.dataset.v, dep = F.depositAcc(S), from = (F.mainAccount(S) || {}).id || spendAcc();
    S.dismissed['eve:' + U.today()] = true;
    if (!dep) { commit(); toast('Сначала добавь копилку — депозит, куда откладываешь'); openAccForm(null, { kind: 'deposit', icon: '🐷', name: 'Kaspi Депозит' }); return; }
    S.transactions.push({ id: U.uid(), type: 'transfer', amount: F.toAccAmount(S, from, v), accountId: from, toAccountId: dep.id, date: U.today(), note: 'Сэкономил за день', source: 'manual', created: Date.now() });
    commit(`🐷 Отложено ${money(v)}. Переведи столько же в Kaspi на депозит`);
  },
  'eve-skip': () => { S.dismissed['eve:' + U.today()] = true; commit('Остаток перейдёт на следующие дни'); },
  'sav-toggle': () => { ui.showSav = !ui.showSav; refresh(); },
  'dep-import': async () => { const f = await pickFile('application/pdf,.pdf'); if (f) importKaspiPdf(f); },
  'dep-add': () => openAccForm(null, { kind: 'deposit', icon: '🐷', name: 'Kaspi Депозит' }),
  'dep-move': el => {
    const dep = F.acc(S, el.dataset.id), sp = spendAcc();
    if (el.dataset.dir === 'in') openTxForm(null, { type: 'transfer', accountId: sp, toAccountId: dep.id, note: 'В копилку' });
    else openTxForm(null, { type: 'transfer', accountId: dep.id, toAccountId: sp, note: 'Из копилки' });
  },
  'roundup-set': el => { const v = +el.dataset.v; if (v && !+S.settings.roundUp) S.settings.roundUpSince = Date.now(); S.settings.roundUp = v; commit(v ? `Округляю траты до ${U.num(v)} ₸` : 'Копилка на сдачу выключена'); },
  'roundup-done': () => {
    const ru = F.roundUpPending(S), dep = F.depositAcc(S);
    if (dep && ru.total > 0) S.transactions.push({ id: U.uid(), type: 'transfer', amount: ru.total, accountId: spendAcc(), toAccountId: dep.id, date: U.today(), note: 'Копилка на сдачу', source: 'manual', created: Date.now() });
    S.settings.roundUpSince = Date.now();
    commit(dep ? `Записал: ${money(ru.total)} в копилку 🪙` : 'Счётчик обнулён. Добавь депозит — буду записывать перевод в копилку');
  },
  'sub-open': el => openEventForm(S.events.find(e => e.id === el.dataset.id)),
  'sub-add': () => openEventForm(null, { categoryId: 'subs', recurring: true, sub: true }),
  'sub-found': el => {
    const x = F.subscriptions(S).found.find(y => y.key === el.dataset.key);
    if (!x) return;
    let date = U.dayInYm(U.curYm(), x.day);
    if (date < U.today()) date = U.dayInYm(U.addMonthsYm(U.curYm(), 1), x.day);
    openEventForm(null, { title: x.title, amount: x.amount, categoryId: 'subs', accountId: x.accountId, date, recurring: true, sub: true });
  },
  'ch-start': el => {
    const c = F.CHALLENGES[+el.dataset.i];
    const ch = { id: U.uid(), kind: c.kind, cat: c.cat || null, limit: c.limit || null, target: c.target || null, skips: c.skips ?? null, days: c.days, icon: c.icon, title: c.title, start: U.today() };
    if (c.kind === 'weekcap') {
      const base = F.usualWeek(S);
      if (!base) { toast('Нужно хотя бы 2 недели записанных трат, чтобы посчитать обычную неделю'); return; }
      ch.base = base; ch.limit = Math.round(base * c.pct / 100) * 100;
    }
    if (c.kind === 'save52' || c.kind === 'envelopes') { ch.step = c.step; ch.reverse = !!c.reverse; ch.marks = {}; }
    S.challenges.push(ch);
    commit(c.kind === 'weekcap' ? `Старт! Лимит недели: ${money(ch.limit)} (обычно ${money(ch.base)}) 💪` : `Старт: ${c.title}. Удачи! 💪`);
  },
  'ch-restart': el => { const ch = S.challenges.find(c => c.id === el.dataset.id); if (ch) { ch.start = U.today(); delete S.dismissed['al:chf:' + ch.id]; delete S.inboxSeen['chf:' + ch.id]; commit('Начали заново 💪'); } },
  'ch-close': el => {
    const ch = S.challenges.find(c => c.id === el.dataset.id);
    if (!ch) return;
    ch.closed = Date.now(); ch.won = !!el.dataset.won;
    if (ch.won) ch.xp = ch.kind === 'save52' ? 500 : ch.kind === 'envelopes' ? 400 : Math.min(300, Math.max(50, ch.days * 7));
    if (ch.won) logEvent({ icon: '🏆', title: `Челлендж выполнен: ${ch.title}`, text: '', route: 'challenges' });
    commit(ch.won ? '🏆 Победа записана!' : 'Челлендж убран');
  },
  'ch-mark': el => {
    const ch = S.challenges.find(c => c.id === el.dataset.id);
    if (!ch) return;
    const st = F.challengeStatus(S, ch);
    challengeDeposit(ch, 'w' + st.week, st.weekAmount);
  },
  'ch-draw': el => {
    const ch = S.challenges.find(c => c.id === el.dataset.id);
    if (!ch) return;
    const left = []; for (let n = 1; n <= 100; n++) if (!ch.marks?.['e' + n]) left.push(n);
    if (!left.length) return;
    const n = left[Math.floor(Math.random() * left.length)], amount = n * (ch.step || 100);
    sheet(`<div class="center"><div class="envelope">✉️<b>№${n}</b></div><p>Отложи сегодня <b>${money(amount)}</b> в копилку.</p></div>
      <button class="btn primary block" data-m="ok">Отложил ${money(amount)}</button><p class="small muted center">Осталось конвертов: ${left.length - 1}</p>`, {
      title: '100 конвертов', onMount(r, close) { $('[data-m=ok]', r).onclick = () => { close(); challengeDeposit(ch, 'e' + n, amount); }; },
    });
  },
  'ch-save': el => {
    const ch = S.challenges.find(c => c.id === el.dataset.id), v = +el.dataset.v, dep = F.depositAcc(S);
    if (!dep) { toast('Добавь копилку, чтобы откладывать'); openAccForm(null, { kind: 'deposit', icon: '🐷', name: 'Kaspi Депозит' }); return; }
    const from = (F.mainAccount(S) || {}).id || spendAcc();
    S.transactions.push({ id: U.uid(), type: 'transfer', amount: F.toAccAmount(S, from, v), accountId: from, toAccountId: dep.id, date: U.today(), note: `Сэкономил: ${ch?.title || 'челлендж'}`, source: 'manual', created: Date.now() });
    commit(`🐷 Отложено ${money(v)}. Переведи столько же в Kaspi на депозит`);
  },
  'fam-send': () => familySend(),
  'fam-import': () => familyImport(),
  'fam-show': el => { ui.txFilter = 'acc:' + el.dataset.id; ui.txMonth = U.curYm(); location.hash = '#tx'; },
  'fam-remove': async el => {
    const a = F.acc(S, el.dataset.id);
    if (!a || !(await ask('Убрать из семьи?', `${esc(a.member || a.name)}: все загруженные операции удалятся с этого телефона.`, 'Убрать', true))) return;
    S.transactions = S.transactions.filter(t => t.accountId !== a.id);
    S.accounts = S.accounts.filter(x => x.id !== a.id);
    commit('Удалено');
  },
  'rates-update': () => updateRates(true),
  'drive-connect': () => { pushSnapshot(true); if (!N.driveConnect()) toast('Обнови приложение до последней версии'); },
  'drive-now': () => { pushSnapshot(true); N.driveBackupNow(false); toast('Сохраняю в Google Диск…'); },
  'drive-restore': () => { N.driveRestore(); toast('Скачиваю копию…'); },
  'drive-off': async () => { if (await ask('Отключить Google Диск?', 'Автокопии прекратятся. Файл на Диске останется.', 'Отключить')) { N.driveDisconnect(); S.settings.drive = null; commit('Google Диск отключён'); } },
  'bio-on': () => { if (!S.settings.pinHash) { toast('Сначала включи PIN-код — он нужен, если отпечаток не сработает'); openPinSet(); return; } bioResolve = ok => { if (ok) { S.settings.biometric = true; commit('Вход по отпечатку включён 👆'); } }; N.bioAuth(); },
  'bio-off': () => { S.settings.biometric = false; commit('Вход по отпечатку выключен'); },
  'person-add': el => openPersonDebtForm(null, { dir: el.dataset.dir || ui.peopleTab }),
  'person-open': el => openPerson(el.dataset.dir, el.dataset.key),
  'people-tab': el => { ui.peopleTab = el.dataset.k; refresh(); },
  'budgets': () => openBudgets(),
  'csv-export': () => exportCsv(),
  'al-hide': el => { S.dismissed['al:' + el.dataset.key] = true; S.inboxSeen[el.dataset.key] = true; commit(); },
  'inbox-go': el => {
    const e = S.inbox.find(x => x.id === el.dataset.id);
    if (e?.txId && S.transactions.find(t => t.id === e.txId)) { openTxForm(S.transactions.find(t => t.id === e.txId)); return; }
    location.hash = '#' + (el.dataset.to || 'home');
  },
  'inbox-clear': async () => { if (await ask('Очистить события?', 'Журнал событий удалится. Важные напоминания останутся.', 'Очистить')) { S.inbox = []; commit(); } },
  'goal-add': () => openGoalForm(),
  'goal-open': el => openGoal(el.dataset.id),
  'goal-fund': () => { const a = F.avgMonthly(S); openGoalForm(null, { name: 'Подушка безопасности', icon: '🛟', target: a ? Math.round(a.spending * 3 / 10000) * 10000 : '' }); },
  'debt-add': () => openDebtForm(),
  'debt-edit': el => openDebtForm(S.debts.find(d => d.id === el.dataset.id)),
  'debts-to-cal': () => debtsToCalendar(),
  'acc-edit': el => openAccForm(S.accounts.find(a => a.id === el.dataset.id)),
  'acc-add': () => openAccForm(),
  'cat-edit': el => openCatForm(S.categories.find(c => c.id === el.dataset.id)),
  'cat-add': () => openCatForm(),
  'cat-tx': el => { ui.txMonth = ui.statsMonth; ui.txSearch = F.catName(S, el.dataset.id); ui.txFilter = 'all'; location.hash = '#tx'; },
  'chat-ask': el => {
    const q = el.dataset.q;
    if (el.dataset.send) { sendChat(q); return; }
    ui.chatDraft = q;
    if (route() !== 'chat') location.hash = '#chat'; else refresh();
    setTimeout(() => { const ta = $('#chatf textarea'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } }, 100);
  },
  'chat-undo': el => {
    const a = S.chat[+el.dataset.i]?.actions?.[+el.dataset.j];
    if (!a || a.undone) return;
    if (a.kind === 'person') { const d = S.people.find(x => x.id === a.id); if (d) removePersonDebt(d); }
    else if (a.kind === 'budget') { if (a.prev) S.budgets[a.id] = a.prev; else delete S.budgets[a.id]; }
    const key = { event: 'events', tx: 'transactions', goal: 'goals', debt: 'debts' }[a.kind];
    if (key) S[key] = S[key].filter(x => x.id !== a.id);
    a.undone = true; commit('Отменено');
  },
  'chat-clear': async () => { if (await ask('Очистить чат?', 'История переписки удалится. Добавленные ИИ платежи останутся.', 'Очистить', true)) { S.chat = []; commit(); } },
  'price-open': el => openProduct(el.dataset.k),
  'price-tab': el => { ui.priceTab = el.dataset.k; ui.priceQ = ''; refresh(); },
  'receipt-edit': el => { closeAllSheets(); openReceiptEditor(el.dataset.id); },
  'receipt-new': () => openReceiptEditor(null),
  'receipt-qr': () => startQrScan(),
  'receipt-menu': () => sheet(`<div class="menu"><button data-m="qr"><i>🔳</i>Сканировать QR-код чека</button><button data-m="photo"><i>📷</i>Сфотографировать чек</button><button data-m="manual"><i>✍️</i>Ввести вручную</button></div>`, {
    title: 'Добавить чек', onMount(r, close) {
      $$('[data-m]', r).forEach(b => b.onclick = () => { close(); setTimeout(() => ({ qr: startQrScan, photo: () => A.receipt(), manual: () => openReceiptEditor(null) })[b.dataset.m](), 60); });
    },
  }),
  'pin-set': () => openPinSet(),
  'pin-remove': async () => { if (await ask('Убрать PIN?', 'Приложение будет открываться без кода.', 'Убрать')) { S.settings.pinHash = null; S.settings.biometric = false; commit('PIN отключён'); } },
  theme: el => { S.settings.theme = el.dataset.v; applyTheme(); commit(); },
  wipe: async () => {
    if (!(await ask('Удалить ВСЕ данные?', 'Операции, календарь, цели — всё будет стёрто с телефона. Сначала сделай резервную копию!', 'Удалить всё', true))) return;
    if (!(await ask('Точно?', 'Отменить это нельзя.', 'Да, удалить', true))) return;
    const { defaultState } = await import('./state.js');
    await replaceState(defaultState());
    location.hash = '#home'; location.reload();
  },
  'ai-test': async () => {
    const f = $('#setf');
    if (f) { S.settings.apiKey = fv(f, 'apiKey').trim(); S.settings.model = readModel(f); save(); }
    const l = loading('Проверяю…');
    try { const m = await AI.ping(S); l.close(); toast(`✅ ИИ работает · ${m}`); }
    catch (e) { l.close(); toast(e.message === 'NO_KEY' ? 'Введи ключ' : e.message); }
  },
  voice: () => startVoice(),
  'open-releases': () => openReleases(),
  'auto-access': () => N.openAccess(),
  'notif-settings': () => N.openNotifSettings(),
  'check-update': async () => {
    if (N.isNative) { checkApkUpdate(true); return; }
    if (!swReg) { toast('Обновления работают, когда приложение открыто с сайта (https)'); return; }
    const l = loading('Проверяю…');
    try { await swReg.update(); } catch { /* */ }
    setTimeout(() => { l.close(); if (!swReg.waiting && !swReg.installing) toast(`У тебя последняя версия ${self.APP_VERSION}`); }, 1500);
  },
};
function onClick(e) {
  const t = e.target.closest('[data-a]');
  if (!t || t.closest('.lock')) return;
  const fn = A[t.dataset.a];
  if (fn) { e.preventDefault(); e.stopPropagation(); if (t.closest('.sheet') && ['go', 'add', 'auto-access', 'inbox-go'].includes(t.dataset.a)) closeAllSheets(); fn(t, e); }
}

// ============ Тема, обновления, «Поделиться» ============
function applyTheme() {
  const t = S.settings.theme;
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  const dark = t === 'dark' || (t === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  $('meta[name=theme-color]').content = dark ? '#0d1117' : '#f4f6f9';
}

function setupSW() {
  if (N.isNative || !('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.addEventListener('message', e => { if (e.data?.type === 'VERSION') showUpdate(e.data); });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
    swReg = reg;
    const found = w => { if (w && navigator.serviceWorker.controller) w.postMessage('GET_VERSION'); };
    if (reg.waiting) found(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') found(w); });
    });
    setInterval(() => reg.update().catch(() => { }), 30 * 60 * 1000);
  }).catch(e => console.warn('SW', e));
}
function showUpdate({ version, notes }) {
  if ($('.update-banner')) return;
  if (!S.inbox.some(e => e.key === 'upd:' + version)) { logEvent({ key: 'upd:' + version, icon: '🎉', title: `Версия ${version}`, text: (notes || []).join(' · ') || 'Доступно обновление', route: 'settings' }); save(); }
  const b = document.createElement('div');
  b.className = 'update-banner';
  b.innerHTML = `<div class="grow"><b>🎉 Вышла версия ${esc(version)}</b>${(notes || []).length ? `<div class="small">${notes.map(esc).join('<br>')}</div>` : ''}</div><button class="btn primary small">Обновить</button>`;
  b.querySelector('button').onclick = async () => {
    updating = true;
    await saveNow();
    if (swReg?.waiting) swReg.waiting.postMessage('SKIP_WAITING'); else location.reload();
  };
  document.body.append(b);
}

async function handleShared() {
  if (!location.search.includes('shared=1') || !('caches' in window)) return;
  history.replaceState(null, '', location.pathname + location.hash);
  try {
    const c = await caches.open('kalta-share');
    const f = await c.match('./shared-file'), t = await c.match('./shared-text');
    if (f) {
      const blob = await f.blob();
      const name = decodeURIComponent(f.headers.get('x-name') || 'file');
      await c.delete('./shared-file');
      const file = new File([blob], name, { type: blob.type });
      if (/pdf/.test(file.type) || /\.pdf$/i.test(name)) await importKaspiPdf(file);
      else if (file.type.startsWith('image/')) await receiptFlow(file);
    }
    if (t) { const text = await t.text(); await c.delete('./shared-text'); if (!f) openPasteSheet(text); }
  } catch (e) { console.warn(e); }
}

// ============ Чек по QR-коду ============
let pageResolve = null;
function startQrScan() {
  if (!N.isNative) { toast('Сканер QR-кодов работает в Android-версии. Здесь можно сфотографировать чек.'); return; }
  if (!N.scanQr()) toast('Обнови приложение: в этой версии нет сканера QR-кодов');
}
function parseFiscalQr(url) {
  const out = {};
  try {
    const p = new URL(url).searchParams;
    const sm = p.get('s') || p.get('sum');
    if (sm) out.total = U.parseAmount(sm);
    const t = p.get('t') || p.get('date') || '';
    const m = t.match(/^(\d{4})(\d{2})(\d{2})/);
    if (m) out.date = `${m[1]}-${m[2]}-${m[3]}`;
  } catch { /* не URL */ }
  return out;
}
async function onQrScanned(raw, err) {
  if (err) { if (err !== 'cancel') toast('Сканер не запустился: ' + err); return; }
  const url = String(raw || '').trim();
  if (!/^https?:\/\//i.test(url)) { toast('Это не QR-код фискального чека. Попробуй сфотографировать чек.'); return; }
  const meta = parseFiscalQr(url);
  const l = loading('Открываю чек на сайте ОФД…');
  const text = await new Promise(res => {
    pageResolve = res;
    if (!N.loadPageText(url.replace(/^http:\/\//i, 'https://'))) res('');
    setTimeout(() => { if (pageResolve === res) { pageResolve = null; res(''); } }, 26000);
  });
  if (text && text.length > 80 && AI.hasKey(S)) {
    l.set('ИИ разбирает товары…');
    try {
      const r = await AI.readReceiptText(S, text);
      l.close();
      if (r.items?.length) {
        if (!(r.total > 0) && meta.total) r.total = meta.total;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date || '') && meta.date) r.date = meta.date;
        openReceiptPreview(r, url);
        return;
      }
    } catch (e) { l.close(); toast(e.message); }
  } else l.close();
  toast('Не удалось получить товары со страницы чека — заполни позиции вручную или сфотографируй чек.');
  openReceiptEditor(null, { total: meta.total, date: meta.date, link: url });
}

// ============ Android: автоматика ============
let syncTimer = null;
function scheduleSync() {
  if (!N.isNative) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNative, 800);
}
function syncNative() {
  if (!N.isNative || !S) return;
  const s = F.safeToSpend(S), t = F.rangeStats(S, U.today(), U.today());
  N.widget({ title: 'Можно тратить сегодня', perDay: money(s.perDay), neg: s.perDay < 0, sub: `до ${U.fmtDate(s.until)} · ${s.days} ${U.plural(s.days, 'день', 'дня', 'дней')}`, today: `Сегодня −${money(t.spending)}`, save: s.saved ? '🐷 ••••' : '' });
  pushSnapshot();
  N.schedule(buildAlarms());
  N.setOptions({ confirm: S.settings.confirmPush !== false });
}
function buildAlarms() {
  const st = S.settings, out = [], now = Date.now();
  const at = (d, hhmm) => { const [h, m] = hhmm.split(':').map(Number); const x = U.parseYmd(d); x.setHours(h || 0, m || 0, 0, 0); return x.getTime(); };
  if (st.remindPayments !== false) {
    for (const o of F.occurrencesBetween(S, U.today(), U.addDays(U.today(), 35)).filter(F.isOpen)) {
      const inc = o.ev.type === 'income', sum = money(o.ev.amount);
      if (!inc) out.push({ id: N.intId('b' + o.ev.id + o.ym), at: at(U.addDays(o.date, -1), '10:00'), title: 'Завтра платёж', text: `${o.ev.title} — ${sum}`, route: '#cal', channel: 'reminders' });
      out.push({ id: N.intId('d' + o.ev.id + o.ym), at: at(o.date, '10:00'), title: inc ? 'Сегодня поступление' : 'Сегодня платёж', text: inc ? `${o.ev.title} — ${sum}. Отметь в календаре, когда придёт.` : `${o.ev.title} — ${sum}. Не забудь оплатить и отметить.`, route: '#cal', channel: 'reminders' });
    }
  }
  if (st.eveningReminder !== false) {
    for (let i = 0; i < 7; i++) { const d = U.addDays(U.today(), i); out.push({ id: N.intId('e' + d), at: at(d, st.eveningTime || '21:00'), title: 'Итоги дня', text: 'Запиши наличные траты и посмотри, куда ушли деньги сегодня.', route: '#reports-day', channel: 'reports' }); }
  }
  for (const d of (S.people || []).filter(F.personOpen)) {
    if (!d.due || d.due < U.today()) continue;
    const left = money(F.personLeft(d));
    if (d.dir === 'i_owe') out.push({ id: N.intId('pb' + d.id + d.due), at: at(U.addDays(d.due, -1), '10:00'), title: 'Завтра вернуть долг', text: `${d.name} — ${left}`, route: '#people', channel: 'reminders' });
    out.push({ id: N.intId('pd' + d.id + d.due), at: at(d.due, '10:00'), title: d.dir === 'they_owe' ? `Сегодня ${d.name} должен(на) вернуть долг` : 'Сегодня вернуть долг', text: d.dir === 'they_owe' ? `${left}. Можно отправить напоминание из «Долгов».` : `${d.name} — ${left}`, route: '#people', channel: 'reminders' });
  }
  if (st.weeklySummary !== false) {
    for (let i = 0, n = 0; i < 14 && n < 2; i++) {
      const d = U.addDays(U.today(), i);
      if (U.parseYmd(d).getDay() === 0) { out.push({ id: N.intId('w' + d), at: at(d, '20:00'), title: 'Итоги недели готовы', text: 'Сколько ушло за неделю и на что — открой отчёт.', route: '#reports-week', channel: 'reports' }); n++; }
    }
  }
  return out.filter(a => a.at > now).sort((a, b) => a.at - b.at).slice(0, 80);
}

// Счёт для уведомления: Kaspi → Kaspi Gold, другой банк → свой счёт (создаётся сам)
function accountForPkg(it) {
  const s = `${it.pkg} ${it.app}`.toLowerCase();
  if (s.includes('kaspi')) return 'kaspi';
  const sms = /messag|sms|mms/.test(s);
  const name = (sms ? it.title : it.app) || 'Банк';
  let a = sms ? S.accounts.find(x => x.name.toLowerCase() === name.toLowerCase()) : S.accounts.find(x => x.pkg === it.pkg) || S.accounts.find(x => x.name.toLowerCase() === name.toLowerCase());
  if (!a) {
    a = { id: 'acc_' + U.uid(), name, icon: '🏦', anchor: { amount: 0, date: '2000-01-01', ts: 0 } };
    if (!sms) a.pkg = it.pkg;
    S.accounts.push(a);
    setTimeout(() => toast(`Новый счёт «${name}» — укажи его остаток`, { label: 'Указать', fn: () => openAccForm(a) }), 3200);
  }
  return a.id;
}

function processPushQueue() {
  if (!N.isNative || !S) return;
  const items = N.pull();
  if (!items.length) return;
  const added = [];
  for (const it of items) {
    const tx = K.parseNotification(S, it);
    if (!tx) continue;
    const accId = accountForPkg(it);
    Object.assign(tx, { source: 'push', pkg: it.pkg, ts: it.ts, created: Date.now() });
    // копилка: пополнение — с карты в копилку, снятие — из копилки на карту, проценты — на саму копилку
    if (tx.depositDir === 'out') tx.toAccountId = accId;
    else if (tx.depositDir !== 'interest') tx.accountId = accId;
    if (tx.type === 'transfer' && tx.toAccountId === tx.accountId) continue;
    const dup = S.transactions.find(x => x.type === tx.type && Math.abs(x.amount - tx.amount) < 1 &&
      ((x.pkg === it.pkg && x.ts === it.ts) || (x.source === 'kaspi' && x.hash === tx.hash) || (x.source === 'push' && x.ts && Math.abs(x.ts - it.ts) < 15 * 60000 && x.pkg !== it.pkg)));
    if (dup) continue;
    S.transactions.push(tx);
    added.push(tx);
  }
  if (!added.length) return;
  F.routeImport(S, added);
  for (const t of added) { for (const r of t._route || []) applyRoute(t, r); delete t._route; }
  for (const t of added) logEvent({ icon: t.type === 'income' ? '💰' : '📥', title: 'Записал из уведомления', text: `${t.type === 'income' ? '+' : t.type === 'transfer' ? '' : '−'}${money(t.amount)} · ${txTitle(t)}${t.type === 'transfer' ? '' : ' · ' + F.catName(S, t.categoryId)}`, route: 'tx', txId: t.id });
  save(); scheduleSync(); refresh();
  const one = added.length === 1 ? added[0] : null;
  toast(one ? `Записано: ${one.type === 'income' ? '+' : '−'}${money(one.amount)} · ${one.type === 'transfer' ? 'перевод' : F.catName(S, one.categoryId)}` : `Записано из уведомлений: ${added.length}`,
    { label: one ? 'Изменить' : 'Посмотреть', fn: () => { if (one) openTxForm(S.transactions.find(t => t.id === one.id)); else location.hash = '#tx'; } });
}

async function handleNativeShared() {
  const sh = N.takeShared();
  if (!sh) return;
  if (sh.b64) {
    const file = N.b64ToFile(sh.b64, sh.name || 'file', sh.mime);
    if (/pdf/.test(file.type) || /\.pdf$/i.test(file.name)) await importKaspiPdf(file);
    else if (/^image\//.test(file.type) || /\.(jpe?g|png|webp|heic)$/i.test(file.name)) await receiptFlow(file);
    else toast('Такой файл не поддерживается: нужна выписка PDF или фото чека');
  } else if (sh.text) openPasteSheet(sh.text);
}

let lastUpdateCheck = 0;
async function checkApkUpdate(manual = false) {
  if (!N.isNative) return;
  if (!manual && Date.now() - lastUpdateCheck < 6 * 3600 * 1000) return;
  lastUpdateCheck = Date.now();
  if (!self.APP_REPO) { if (manual) toast('Эта сборка сделана не на GitHub — проверить обновления нельзя'); return; }
  const l = manual ? loading('Проверяю…') : null;
  try {
    const r = await fetch(`https://api.github.com/repos/${self.APP_REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (r.status === 404) {
      // приватный репозиторий: GitHub не показывает релизы без входа в аккаунт
      l?.close();
      if (manual) toast('GitHub не отдаёт релизы: репозиторий приватный. Открою страницу релизов в браузере.', { label: 'Открыть', fn: openReleases });
      return;
    }
    if (!r.ok) throw new Error('GitHub ответил ' + r.status);
    const j = await r.json();
    const build = parseInt(String(j.tag_name || '').replace(/\D/g, ''), 10) || 0;
    const apk = (j.assets || []).find(a => /\.apk$/i.test(a.name));
    l?.close();
    if (apk && build > (self.APP_BUILD || 0)) showApkUpdate(j, apk);
    else if (manual) toast(`У тебя последняя версия ${self.APP_VERSION} (сборка ${self.APP_BUILD})`);
  } catch (e) { l?.close(); if (manual) toast('Не удалось проверить: ' + e.message); }
}
function openReleases() {
  if (self.APP_REPO) N.openUrl(`https://github.com/${self.APP_REPO}/releases`);
  else toast('Адрес репозитория неизвестен');
}
function showApkUpdate(rel, apk) {
  if ($('.update-banner')) return;
  const ek = 'upd:' + (rel.tag_name || rel.name);
  if (!S.inbox.some(e => e.key === ek)) { logEvent({ key: ek, icon: '🎉', title: rel.name || 'Новая версия', text: 'Доступно обновление приложения. Нажми «Скачать» в баннере или «Проверить обновление» в настройках.', route: 'settings' }); save(); refresh(); }
  const notes = String(rel.body || '').split('\n').map(x => x.replace(/^[-*]\s*/, '').trim()).filter(Boolean).slice(0, 4);
  const b = document.createElement('div');
  b.className = 'update-banner';
  b.innerHTML = `<div class="grow"><b>🎉 ${esc(rel.name || 'Новая версия')}</b>${notes.length ? `<div class="small">${notes.map(esc).join('<br>')}</div>` : ''}</div><div class="col"><button class="btn primary small">Скачать</button><button class="link small" data-x>Позже</button></div>`;
  b.querySelector('.btn').onclick = async () => {
    await saveNow();
    N.openUrl(apk.browser_download_url);
    toast('Когда файл скачается — открой его и нажми «Обновить». Данные сохранятся.');
    b.remove();
  };
  b.querySelector('[data-x]').onclick = () => b.remove();
  document.body.append(b);
}

function startVoice() {
  if (N.isNative) { N.voice(); return; }
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Голосовой ввод недоступен в этом браузере'); return; }
  const r = new SR();
  r.lang = 'ru-RU'; r.interimResults = false; r.maxAlternatives = 1;
  r.onresult = e => onVoiceText(e.results[0][0].transcript);
  r.onerror = () => toast('Не расслышал, попробуй ещё раз');
  r.start();
  toast('🎤 Говори: «такси две тысячи наличными»');
}
function onVoiceText(text) {
  if (text == null) { toast('Голосовой ввод не сработал. Проверь, что установлено приложение Google.'); return; }
  const p = F.parseQuick(S, U.wordsToNumbers(text));
  if (!p) { toast(`Не нашёл сумму в «${text}». Скажи, например: «обед три тысячи»`); return; }
  const tx = { id: U.uid(), ...p, source: 'voice', created: Date.now() };
  S.transactions.push(tx);
  commit(`🎤 ${p.type === 'income' ? '+' : '−'}${money(p.amount)} · ${p.note || F.catName(S, p.categoryId)} · ${F.acc(S, p.accountId)?.name}`,
    { label: 'Изменить', fn: () => openTxForm(S.transactions.find(t => t.id === tx.id)) });
}

// Ссылки из виджета и уведомлений
const SPECIAL = {
  '#add-expense': { after: () => openTxForm(null, { type: 'expense' }) },
  '#voice': { after: () => startVoice() },
  '#scan-qr': { after: () => startQrScan() },
  '#reports-day': { to: '#reports', before: () => { ui.repKind = 'day'; ui.repDate = U.today(); } },
  '#reports-week': { to: '#reports', before: () => { ui.repKind = 'week'; ui.repDate = U.today(); } },
};
function handleSpecialRoute() {
  const r = SPECIAL[location.hash];
  if (!r) return false;
  r.before?.();
  history.replaceState(null, '', r.to || '#home');
  closeAllSheets();
  render(true);
  if (r.after) setTimeout(r.after, 80);
  return true;
}

function autoCardHtml() {
  const st = S.settings, access = N.hasAccess();
  const apps = N.apps().sort((a, b) => b.count - a.count);
  return `<div class="card" id="autocard"><h2>⚡ Автоматический учёт</h2>
    <div class="row li"><span>Доступ к уведомлениям</span>${access ? '<b class="pos">✓ включён</b>' : '<button class="btn primary small" data-a="auto-access">Включить</button>'}</div>
    <p class="small muted">Читаются только уведомления о деньгах (с суммой в ₸) от отмеченных приложений. Всё обрабатывается на телефоне, в интернет ничего не уходит.</p>
    ${apps.length ? `<div class="field"><span class="lbl">Откуда записывать траты</span>${apps.map(a => `<label class="check"><input type="checkbox" data-app="${esc(a.pkg)}" ${a.allowed ? 'checked' : ''}><span>${esc(a.label)} <span class="muted small">· ${a.count} увед.</span></span></label>`).join('')}
      <p class="small muted">Onay, Yandex Go, Glovo и т.п. лучше не отмечать: их оплата уже приходит уведомлением от банка, иначе трата запишется дважды.</p></div>`
      : `<p class="small muted">${access ? 'Приложения появятся здесь после первого уведомления о деньгах.' : ''}</p>`}
    <label class="check"><input type="checkbox" data-opt="confirmPush" ${st.confirmPush !== false ? 'checked' : ''}><span>Уведомлять «Записал в Карман» после каждой траты</span></label>
    <h2 class="mt12">Напоминания</h2>
    <label class="check"><input type="checkbox" data-opt="remindPayments" ${st.remindPayments !== false ? 'checked' : ''}><span>О платежах из календаря — накануне и в день платежа</span></label>
    <div class="check"><input type="checkbox" data-opt="eveningReminder" ${st.eveningReminder !== false ? 'checked' : ''} aria-label="Вечерний итог дня"><span>Вечерний итог дня в</span><input type="time" class="time-in" data-opt-time value="${esc(st.eveningTime || '21:00')}"></div>
    <label class="check"><input type="checkbox" data-opt="weeklySummary" ${st.weeklySummary !== false ? 'checked' : ''}><span>Итоги недели по воскресеньям в 20:00</span></label>
    <button class="btn ghost small mt6" data-a="notif-settings">Звук и вид уведомлений</button>
  </div>`;
}

function autoSetupSheet() {
  sheet(`<p>Чтобы траты из Kaspi и других банков записывались сами, «Карману» нужен доступ к уведомлениям.</p>
    <ul class="small"><li>Читаются только уведомления о деньгах с суммой в ₸.</li><li>Всё остаётся на телефоне — в интернет ничего не уходит.</li><li>Какие приложения учитывать, можно выбрать в настройках.</li></ul>
    <p class="small muted">На следующем экране найди «Карман» и включи переключатель.</p>
    <button class="btn primary block" data-a="auto-access">Разрешить доступ</button>`, { title: '⚡ Автоматический учёт' });
}

window.__karmanNative = {
  onQr: (value, err) => { if (S) onQrScanned(value, err); },
  onPageText: text => { const r = pageResolve; pageResolve = null; r?.(text || ''); },
  onPush: () => processPushQueue(),
  onVoice: text => { if (S) onVoiceText(text); },
  onShared: () => { if (S) handleNativeShared(); },
  onResume: () => {
    if (!S) return;
    processPushQueue();
    scheduleSync();
    checkApkUpdate();
    syncDriveStatus();
    if (route() === 'settings' || route() === 'home') refresh();
  },
  onPause: () => { if (S) { saveNow().catch(() => { }); syncNative(); pushSnapshot(true); } },
  onDrive: json => { const o = typeof json === 'string' ? JSON.parse(json) : json; onDrive(o); },
  onBio: (ok, msg) => { const r = bioResolve; if (!ok && msg) toast(msg); if (r) r(!!ok); },
};

// ============ Запуск ============
async function boot() {
  await loadState();
  applyTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
  navigator.storage?.persist?.().catch(() => { });
  document.addEventListener('click', onClick);
  setupPullToRefresh();
  window.addEventListener('hashchange', () => { if (handleSpecialRoute()) return; closeAllSheets(); render(true); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { saveNow().catch(() => { }); hiddenAt = Date.now(); if (ui.showSav) { ui.showSav = false; refresh(); } }
    else {
      if (S.settings.pinHash && hiddenAt && Date.now() - hiddenAt > 120000) lock();
      swReg?.update().catch(() => { });
      if (route() === 'home') refresh();
    }
  });
  window.addEventListener('pagehide', () => { saveNow().catch(() => { }); });
  const locking = S.settings.pinHash ? lock() : null; // экран PIN появляется до показа данных
  if ((S.settings.cleanV || 0) < 2) {
    for (const t of S.transactions) for (const k of ['merchant', 'note']) {
      if (t[k] && /\d\s*(₸|тг|kzt)|доступно|остаток|баланс/i.test(t[k])) t[k] = K.cleanDetails(t[k]) || t[k];
    }
    S.settings.cleanV = 2; save();
  }
  if (!handleSpecialRoute()) render(true);
  setupSW();
  updateRates();
  if (locking) await locking;
  await handleShared();
  if (!S.settings.onboarded) onboarding();
  if (N.isNative) {
    processPushQueue();
    await handleNativeShared();
    syncNative();
    checkApkUpdate();
    syncDriveStatus();
    driveAuto();
    if (S.settings.onboarded && !N.hasAccess() && !S.settings.autoAsked) { S.settings.autoAsked = true; save(); autoSetupSheet(); }
  }
}
boot();

// для отладки
window.__kalta = { get S() { return S; }, F, K, U, refresh };
