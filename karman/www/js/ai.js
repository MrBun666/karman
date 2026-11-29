// ИИ: бесплатный Google Gemini (по умолчанию) или Claude (если ключ sk-ant-…).
// Запросы идут прямо с телефона, ключ хранится только на телефоне.
import * as U from './util.js';
import * as F from './finance.js';

// Встроенный бесплатный ключ Gemini попадает в приложение при сборке из секрета
// GitHub AI_API_KEY (файл build-info.js) — ИИ работает сразу после установки.
// В коде репозитория ключа нет, поэтому репозиторий можно сделать публичным.
// Свой ключ в настройках (если введён) заменяет встроенный.
const BUILT_IN_KEY = '';

export const MODELS = [
  { id: 'gemini-3.8-flash', provider: 'gemini', name: 'Gemini 3.8 Flash — самая умная из бесплатных (рекомендую)' },
  { id: 'gemini-3.6-flash', provider: 'gemini', name: 'Gemini 3.6 Flash — бесплатная, запасная' },
  { id: 'gemini-3.5-flash-lite', provider: 'gemini', name: 'Gemini 3.5 Flash-Lite — бесплатная, самая быстрая' },
];
export const FREE_IDS = MODELS.map(m => m.id);

const builtIn = () => String(self.APP_AI_KEY || BUILT_IN_KEY || '').trim();
export const apiKey = S => String(S.settings.apiKey || builtIn()).trim();
export const hasKey = S => !!apiKey(S);
export const hasBuiltInKey = () => !!builtIn();
export const usingOwnKey = S => !!String(S.settings.apiKey || '').trim();
export const provider = S => apiKey(S).startsWith('sk-ant-') ? 'claude' : 'gemini';

// Выбранная модель (в т.ч. своя, вписанная вручную) + бесплатные запасные,
// на которые приложение переключится, если лимит исчерпан или модель недоступна.
function modelChain(S) {
  const chosen = String(S.settings.model || '').trim();
  if (provider(S) === 'claude') return [/^claude/.test(chosen) ? chosen : 'claude-sonnet-5-5'];
  const first = chosen && !/^claude/.test(chosen) ? chosen : FREE_IDS[0];
  return [...new Set([first, ...FREE_IDS])];
}

// ---------- Claude ----------
async function claudeCall(S, body) {
  const key = apiKey(S);
  if (!key) throw new Error('NO_KEY');
  let res;
  try {
    res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: modelChain(S)[0], max_tokens: 2048, ...body }),
    });
  } catch {
    throw new Error('Нет связи с ИИ. Проверь интернет.');
  }
  if (!res.ok) {
    let msg = '';
    try { msg = (await res.json()).error?.message || ''; } catch { /* */ }
    if (res.status === 401) throw new Error('Неверный ключ ИИ. Проверь его в настройках.');
    if (res.status === 429) throw new Error('Слишком много запросов или превышен лимит. Подожди минуту.');
    if (res.status === 400 && /credit|balance|billing/i.test(msg)) throw new Error('На балансе Claude API закончились деньги.');
    if (res.status === 404) throw new Error('Модель не найдена — выбери другую модель в настройках.');
    if (res.status === 529 || res.status >= 500) throw new Error('Сервер ИИ перегружен, попробуй чуть позже.');
    throw new Error(`Ошибка ИИ (${res.status}). ${msg}`);
  }
  return res.json();
}

// ---------- Gemini ----------
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models/';

function geminiError(code, status, msg) {
  const all = `${status} ${msg}`;
  if (/location|region|country/i.test(msg)) return new Error('Gemini API недоступен в этом регионе.');
  if (code === 400 && /API.?key|API_KEY/i.test(all)) return new Error('Неверный ключ ИИ. Проверь его в настройках.');
  if (code === 401 || code === 403) return new Error('Ключ не подошёл к Gemini API.' + (msg ? ' ' + msg : ''));
  if (code === 429) return new Error('Бесплатный лимит запросов исчерпан. Подожди минуту; дневной лимит обновляется ночью.');
  if (code === 404) return new Error('Модель недоступна — выбери другую в настройках.');
  if (code >= 500) return new Error('Сервер ИИ перегружен, попробуй чуть позже.');
  return new Error(`Ошибка ИИ (${code}). ${msg}`);
}

const cooldown = {};
async function geminiCall(S, body) {
  const key = apiKey(S);
  if (!key) throw new Error('NO_KEY');
  let lastErr = null;
  const chain = modelChain(S);
  const ready = chain.filter(m => !(cooldown[m] > Date.now()));
  for (const model of ready.length ? ready : chain) {
    let res;
    try {
      res = await fetch(GEMINI + model + ':generateContent', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
      });
    } catch {
      throw new Error('Нет связи с ИИ. Проверь интернет.');
    }
    if (res.ok) { const j = await res.json(); j._model = model; return j; }
    let msg = '', status = '';
    try { const e = (await res.json()).error || {}; msg = e.message || ''; status = e.status || ''; } catch { /* */ }
    const err = geminiError(res.status, status, msg);
    const custom = !FREE_IDS.includes(model); // своя модель могла не подойти к ключу — тогда уходим на бесплатную
    if ([404, 429, 500, 503].includes(res.status) || (custom && [400, 401, 403].includes(res.status) && !/API.?key|API_KEY/i.test(msg + status))) { // пробуем запасную модель, эту на время пропускаем
      cooldown[model] = Date.now() + (res.status === 404 ? 6 * 3600e3 : 60e3);
      lastErr = err; continue;
    }
    throw err;
  }
  throw lastErr || new Error('ИИ не ответил.');
}

function gCandidate(r) {
  const c = r.candidates?.[0];
  if (!c) throw new Error(r.promptFeedback?.blockReason ? 'ИИ отказался отвечать на этот запрос.' : 'ИИ не ответил.');
  return c;
}
const gParts = r => r.candidates?.[0]?.content?.parts || [];
const gText = parts => parts.filter(p => p.text && !p.thought).map(p => p.text).join('\n').trim();

// Нейтральный формат вложений: {text} | {image:{mime,data}} | {pdf:data}
const toClaude = parts => parts.map(p => p.text != null ? { type: 'text', text: p.text }
  : p.image ? { type: 'image', source: { type: 'base64', media_type: p.image.mime, data: p.image.data } }
  : { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: p.pdf } });
const toGemini = parts => parts.map(p => p.text != null ? { text: p.text }
  : p.image ? { inlineData: { mimeType: p.image.mime, data: p.image.data } }
  : { inlineData: { mimeType: 'application/pdf', data: p.pdf } });

// Ответ строго по схеме — через принудительный вызов функции
async function structured(S, tool, parts, maxTokens) {
  if (provider(S) === 'claude') {
    const r = await claudeCall(S, { max_tokens: Math.min(maxTokens, 16000), tools: [tool], tool_choice: { type: 'tool', name: tool.name }, messages: [{ role: 'user', content: toClaude(parts) }] });
    const tu = r.content?.find(c => c.type === 'tool_use');
    if (!tu) throw new Error('ИИ не смог разобрать данные.');
    return tu.input;
  }
  const r = await geminiCall(S, {
    contents: [{ role: 'user', parts: toGemini(parts) }],
    tools: [{ functionDeclarations: [{ name: tool.name, description: tool.description, parameters: tool.input_schema }] }],
    toolConfig: { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: [tool.name] } },
    generationConfig: { maxOutputTokens: maxTokens },
  });
  gCandidate(r);
  const fc = gParts(r).find(p => p.functionCall)?.functionCall;
  if (!fc) throw new Error('ИИ не смог разобрать данные.');
  return fc.args || {};
}

// Проверка ключа: возвращает название модели, которая ответила
export async function ping(S) {
  if (provider(S) === 'claude') {
    await claudeCall(S, { max_tokens: 10, messages: [{ role: 'user', content: 'Ответь одним словом: работает' }] });
    return modelChain(S)[0];
  }
  const r = await geminiCall(S, { contents: [{ role: 'user', parts: [{ text: 'Ответь одним словом: работает' }] }], generationConfig: { maxOutputTokens: 1024 } });
  gCandidate(r);
  return r._model;
}

// Сжимаем фото, чтобы запрос был быстрым и дешёвым
export async function resizeImage(file, max = 1600) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { bmp = await createImageBitmap(file); }
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return { data: c.toDataURL('image/jpeg', 0.85).split(',')[1], media_type: 'image/jpeg' };
}

function receiptTool(S) {
  const names = S.categories.filter(c => c.type === 'expense' && !c.hidden).map(c => c.name);
  return {
    name: 'save_receipt',
    description: 'Сохранить распознанный кассовый чек',
    input_schema: {
      type: 'object',
      properties: {
        readable: { type: 'boolean', description: 'false, если это не чек или он нечитаем' },
        store: { type: 'string', description: 'Название магазина / торговой точки (коротко, без ТОО/ИП)' },
        date: { type: 'string', description: 'Дата покупки YYYY-MM-DD' },
        time: { type: 'string', description: 'Время HH:MM' },
        total: { type: 'number', description: 'Итог к оплате, тенге' },
        payment: { type: 'string', enum: ['card', 'cash', 'unknown'] },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Понятное название товара' },
              qty: { type: 'number' },
              price: { type: 'number', description: 'Цена за единицу' },
              sum: { type: 'number', description: 'Сумма позиции с учётом скидки' },
              category: { type: 'string', enum: names },
            },
            required: ['name', 'sum', 'category'],
          },
        },
      },
      required: ['readable', 'total', 'items'],
    },
  };
}

export async function readReceipt(S, file) {
  const img = await resizeImage(file);
  const res = await structured(S, receiptTool(S), [
    { image: { mime: img.media_type, data: img.data } },
    { text: `Это фото кассового чека (Казахстан, тенге). Сегодня ${U.today()}. Распознай магазин, дату, итог, способ оплаты и все позиции. Если год написан двумя цифрами — это 20XX. Скидки вычти из суммы позиции. Сокращённые названия расшифруй, если уверен. Каждой позиции подбери категорию из списка.` },
  ], 8192);
  if (res.readable === false) throw new Error('Не получилось прочитать чек. Сфотографируй ровнее и при хорошем свете.');
  return res;
}

// Текст страницы чека с сайта оператора фискальных данных (по QR-коду)
export async function readReceiptText(S, text) {
  const res = await structured(S, receiptTool(S), [
    { text: `Ниже текст страницы фискального чека с сайта оператора фискальных данных (Казахстан, тенге). Сегодня ${U.today()}. Извлеки магазин (название торговой точки или организации, коротко), дату и время покупки, итог, способ оплаты (наличные/карта) и ВСЕ позиции с количеством, ценой и суммой. Скидки вычти из суммы позиции. Каждой позиции подбери категорию из списка. Если это не чек — readable=false.\n\n---\n${String(text).slice(0, 30000)}` },
  ], 8192);
  if (res.readable === false) throw new Error('На странице по QR-коду нет чека.');
  return res;
}

export async function readStatementPdf(S, file) {
  const data = await U.fileToBase64(file);
  const tool = {
    name: 'save_statement',
    description: 'Сохранить операции из банковской выписки',
    input_schema: {
      type: 'object',
      properties: {
        statement_of: { type: 'string', enum: ['card', 'deposit'], description: 'deposit — выписка по депозиту/вкладу, card — по карте или счёту' },
        balance_end: { type: 'number', description: 'Остаток на конец периода, если указан' },
        balance_date: { type: 'string', description: 'Дата остатка YYYY-MM-DD' },
        rows: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              date: { type: 'string', description: 'YYYY-MM-DD' },
              sign: { type: 'string', enum: ['+', '-'] },
              amount: { type: 'number', description: 'Сумма без знака' },
              operation: { type: 'string', description: 'Покупка, Перевод, Пополнение, Снятие, Платеж, Разное' },
              details: { type: 'string', description: 'Магазин, получатель или описание' },
            },
            required: ['date', 'sign', 'amount', 'operation', 'details'],
          },
        },
      },
      required: ['rows'],
    },
  };
  const res = await structured(S, tool, [
    { pdf: data },
    { text: 'Это банковская выписка (Kaspi Gold или Kaspi Депозит). Извлеки ВСЕ операции из таблицы без пропусков, включая пополнения, вознаграждение (проценты) и снятия. Год из двух цифр — это 20XX.' },
  ], 32000);
  return {
    rows: (res.rows || []).map(x => ({ date: x.date, sign: x.sign === '+' ? 1 : -1, amount: Math.abs(+x.amount || 0), op: x.operation || '', details: x.details || '' })),
    balance: res.balance_end != null && res.balance_date ? { date: res.balance_date, amount: res.balance_end } : null,
    kind: res.statement_of === 'deposit' ? 'deposit' : 'card',
  };
}

// ---------- Чат ----------
const SYSTEM = `Ты — личный финансовый помощник в приложении «${self.APP_NAME || 'Карман'}». Пользователь живёт в Казахстане, основной банк — Kaspi. Основная валюта указана в данных ниже (обычно тенге ₸) — все суммы и ответы в ней, если не сказано иное. Отвечай по-русски, коротко и по делу, с конкретными цифрами из его данных. Простой язык, без воды. Форматирование: короткие абзацы, списки через «- », важное выделяй **так**.

Правила:
- Опирайся на данные пользователя ниже. Не выдумывай операции. Если данных мало — скажи, что стоит добавить.
- Когда просят что-то добавить (платёж, напоминание, доход, расход, цель, кредит) — сразу используй инструменты, без лишних вопросов. Подставляй разумные значения: ближайшая подходящая дата, счёт по смыслу.
- Регулярные платежи (коммуналка, интернет, связь, аренда, подписки, кредит, рассрочка, зарплата, аванс, садик, спортзал) ставь с recurring=true — это кнопка «на постоянку», платёж повторяется каждый месяц. Для кредита или рассрочки с известным сроком укажи months (сколько платежей осталось). Разовые — recurring=false.
- Если в истории видишь регулярный платёж, которого нет в календаре, — предложи его добавить.
- Кредиты: объясняй «лавину» (сначала самая высокая ставка — меньше переплата) и «снежный ком» (сначала самый маленький долг — быстрее первые победы). Считай сроки и переплату. Напоминай про досрочное погашение и рефинансирование.
- Накопления: считай, сколько откладывать в месяц или неделю, предлагай, на чём сократить, с цифрами из его категорий.
- Не советуй конкретные акции или криптовалюты; про инвестиции — только общие принципы и риски. Предупреждай о мошенниках: никому не сообщать коды из SMS, «служба безопасности банка» не звонит.
- Долги между людьми («дал Ерлану 5000 в долг», «занял у брата 20к», «Айгерим должна мне за кино») — инструмент add_person_debt. Это не кредиты банка: кредиты — add_debt.
- Лимиты трат («поставь лимит на кафе 30к», «хочу тратить на продукты не больше 80 тысяч») — set_budget. Если человек просит помочь с бюджетом, предложи лимиты по его средним тратам минус 10–20% на «хотелки».
- Копилка/депозит — это накопления: перевод туда не трата. Советуй сначала подушку безопасности на 3–6 месяцев расходов. Конкретные ставки банков не называй — они меняются.
- Факты РК (ноябрь 2026): инфляция 9,2%, базовая ставка 15,75%, КФГД гарантирует до 20 млн ₸ по сберегательным депозитам и до 10 млн ₸ по остальным, проценты по депозитам не облагаются налогом, кредиты не выдают при платежах >50% дохода. Kaspi не присылает уведомления о QR-оплатах и платежах — советуй загружать выписку.
- Советы давай с конкретными цифрами пользователя и одним следующим шагом. Не сравнивай с «другими людьми».
- Сумма «2к» = 2000, «1.5 млн» = 1 500 000.`;

export function buildContext(S) {
  const t = U.today(), ym = U.curYm();
  const L = [];
  const r = n => Math.round(n);
  L.push(`Сегодня ${t}, ${U.WEEKDAYS[U.parseYmd(t).getDay()]}. Основная валюта: ${F.base(S)} (${F.curSym(F.base(S))}).`);
  if (S.settings.name) L.push(`Имя: ${S.settings.name}.`);
  const kinds = { card: 'карта', cash: 'наличные', deposit: 'копилка/депозит' };
  L.push('Счета: ' + S.accounts.filter(a => !F.isFamily(a)).map(a => `${a.name} [id=${a.id}, ${kinds[a.kind] || 'карта'}${a.rate ? ', ' + a.rate + '% годовых' : ''}] ${F.fmtCur(F.accountBalance(S, a), F.accCur(a))}${F.accCur(a) !== 'KZT' ? ` (≈${r(F.accKzt(S, a))} ₸)` : ''}`).join('; ') + `. На тратах ${r(F.spendableBalance(S))} ₸, в копилке ${r(F.savingsBalance(S))} ₸.`);
  if (F.depositAccounts(S).length) { const fc = F.depositForecast(S, 12); L.push(`Копилка: проценты ~${r(fc.perMonth)} ₸/мес, пополнения в среднем ${r(fc.monthly)} ₸/мес, прогноз через год ${r(fc.total)} ₸.`); }
  const sb = F.subscriptions(S);
  if (sb.list.length) L.push(`Подписки: ${sb.list.map(x => `${x.ev.title} ${r(x.monthly)}`).join(', ')} — всего ${r(sb.monthly)} ₸/мес, ${r(sb.yearly)} ₸/год.`);
  const chs = (S.challenges || []).filter(c => !c.closed);
  if (chs.length) L.push('Челленджи: ' + chs.map(c => { const st = F.challengeStatus(S, c); return `${c.title} (${st.done ? 'выполнен' : st.failed ? 'сорвался' : `день ${st.passed} из ${c.days}`})`; }).join('; ') + '.');
  const sts = F.safeToSpend(S);
  const pe = F.payEvents(S);
  if (pe.length) L.push('Выплаты: ' + pe.map(e => `${e.title} ${+e.date.slice(8)}-го числа ~${r(e.amount)} ₸`).join('; ') + '.');
  if (sts.mode === 'pay') { const p = sts.plan; L.push(`Текущий период с ${p.start} до ${p.nextDate} (следующая выплата: ${p.next?.title || '—'}). Пришло ${r(p.received)} ₸${!p.received ? ` (ожидается ${r(p.expected)})` : ''}. Обязательные платежи периода ${r(p.mandatory)}, кредиты ${r(p.credit)}, в копилку ${r(p.savings)}, переводы людям ${r(p.people)}, дал в долг ${r(p.lent)}. Потратил на себя ${r(p.spentSelf)}. «Себе осталось» — это остаток на основном счёте ${p.main?.name || ''}: ${r(p.mainBal)} ₸; ещё оплатить по календарю до выплаты ${r(p.unpaid)} ₸; можно тратить ${r(p.perDay)} ₸ в день ${p.days} дн.`); }
  L.push(`Ближайшее поступление: ${sts.until} (через ${sts.days} дн.). Обязательных платежей до него: ${r(sts.due)} ₸. Можно тратить в день: ${r(sts.perDay)} ₸.`);
  const st = F.monthStats(S, ym);
  const top = Object.entries(st.byCat).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([c, v]) => `${F.catName(S, c)} ${r(v)}`).join(', ');
  L.push(`Текущий месяц (${ym}): доход ${r(st.income)}, расходы ${r(st.spending)}, накопления ${r(st.savings)}. По категориям: ${top || 'нет данных'}.`);
  const hist = [1, 2, 3].map(i => { const m = U.addMonthsYm(ym, -i); const s = F.monthStats(S, m); return `${m}: доход ${r(s.income)}, расходы ${r(s.spending)}, накопления ${r(s.savings)}`; });
  L.push('Прошлые месяцы: ' + hist.join('; ') + '.');
  const avg = F.avgMonthly(S, 3);
  if (avg) L.push(`Средние расходы по категориям в месяц: ` + Object.entries(avg.byCat).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([c, v]) => `${F.catName(S, c)} ${r(v)}`).join(', ') + '.');
  if (S.events.length) {
    L.push('Календарь платежей:');
    for (const e of S.events.slice(0, 60)) L.push(`- ${e.title}: ${r(e.amount)} ₸, ${e.type === 'income' ? 'поступление' : 'платёж'}, ${F.recurrenceText(e)}, категория ${F.catName(S, e.categoryId)}`);
  }
  const up = F.occurrencesBetween(S, U.addDays(t, -30), U.addDays(t, 45)).filter(F.isOpen);
  if (up.length) L.push('Неоплаченные ближайшие: ' + up.map(o => `${o.date} ${o.ev.title} ${r(o.ev.amount)}`).join('; ') + '.');
  if (S.goals.length) L.push('Цели: ' + S.goals.map(g => { const p = F.goalPlan(g); return `${g.name}: накоплено ${r(g.saved)} из ${r(g.target)}${g.deadline ? `, срок ${g.deadline}, нужно ${r(p.perMonth || 0)}/мес` : ''}`; }).join('; ') + '.');
  if (S.debts.length) L.push('Кредиты: ' + S.debts.map(d => `${d.name}: остаток ${r(d.balance)}, ставка ${d.rate}% годовых, платёж ${r(d.minPayment)}/мес`).join('; ') + '.');
  const open = (S.people || []).filter(F.personOpen);
  if (open.length) L.push('Долги людям: ' + open.map(d => `${d.name} ${d.dir === 'they_owe' ? 'должен пользователю' : '— пользователь должен'} ${r(F.personLeft(d))} ₸ с ${d.date}${d.due ? `, вернуть до ${d.due}` : ''}`).join('; ') + '.');
  const bs = F.budgetStatus(S, ym);
  if (bs.length) L.push('Лимиты на месяц: ' + bs.map(b => `${F.catName(S, b.catId)}: потрачено ${r(b.spent)} из ${r(b.limit)}${b.over ? ' (превышен)' : ''}`).join('; ') + '.');
  const rec = F.detectRecurring(S);
  if (rec.length) L.push('Похоже на регулярные, но нет в календаре: ' + rec.map(x => `${x.title} ~${x.amount} ₸ около ${x.day}-го`).join('; ') + '.');
  const dsm = F.dayStats(S, ym + '-01', t), sk = F.noSpendStreak(S);
  L.push(`Учёт ведётся с ${F.trackingStart(S)}. В этом месяце дней без трат: ${dsm.zeroDays} из ${dsm.trackedDays}; в среднем ${r(dsm.avgDay)} ₸ в день (с учётом дней без трат), ${r(dsm.avgActive)} ₸ в дни с тратами. Серия без трат сейчас ${sk.current} дн., лучшая ${sk.best} дн.`);
  const wp = F.weekdayPattern(S, 90);
  if (wp.days >= 14) L.push('Средние траты по дням недели (Пн..Вс): ' + wp.avg.map(v => r(v)).join(', ') + '.');
  try {
    const fc = F.forecastMonth(S, ym);
    L.push(`Прогноз расходов на месяц: ${r(fc.expected)} ₸ (вероятно от ${r(fc.low)} до ${r(fc.high)}; уже потрачено ${r(fc.spent)}, платежи календаря ${r(fc.bills)}).`);
    const an = F.anomalies(S, 14).slice(0, 3);
    if (an.length) L.push('Необычные траты за 2 недели: ' + an.map(a => `${r(a.amount)} ₸ в «${F.catName(S, a.catId)}» (обычно ~${r(a.usual)})`).join('; ') + '.');
    const dl = F.debtLoad(S); if (dl.pay) L.push(`Долговая нагрузка: ${Math.round(dl.ratio * 100)}% дохода (лимит в РК — 50%, комфортно — до 30%).`);
    const rw = F.rewards(S); L.push(`Уровень в приложении: ${rw.levelName}, ${rw.xp} XP; серия дней без лишних трат: ${rw.streak.current}, заморозок ${rw.streak.freezes}.`);
  } catch { /* прогноз не обязателен */ }
  L.push(`Операций всего: ${S.transactions.length}.`);
  const out = L.join('\n');
  return F.base(S) === 'KZT' ? out : out.replace(/ ₸/g, ' ' + F.curSym(F.base(S)));
}

function tools(S) {
  const exp = S.categories.filter(c => c.type === 'expense').map(c => c.name);
  const inc = S.categories.filter(c => c.type === 'income').map(c => c.name);
  const cats = [...new Set([...exp, ...inc])];
  const accs = S.accounts.map(a => a.id);
  return [
    {
      name: 'add_calendar_event',
      description: 'Добавить платёж или поступление в календарь. Регулярные — recurring=true (повтор каждый месяц), разовые — recurring=false.',
      input_schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          amount: { type: 'number' },
          type: { type: 'string', enum: ['expense', 'income'] },
          date: { type: 'string', description: 'Дата ближайшего платежа YYYY-MM-DD; день месяца станет днём повторения' },
          recurring: { type: 'boolean', description: 'true = «на постоянку», каждый месяц' },
          months: { type: 'integer', description: 'Сколько раз всего (кредит/рассрочка). Не указывай, если бессрочно.' },
          category: { type: 'string', enum: cats },
          account: { type: 'string', enum: accs },
        },
        required: ['title', 'amount', 'type', 'date', 'recurring'],
      },
    },
    {
      name: 'add_transaction',
      description: 'Записать уже совершённый расход или доход.',
      input_schema: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['expense', 'income'] },
          amount: { type: 'number' },
          category: { type: 'string', enum: cats },
          account: { type: 'string', enum: accs },
          date: { type: 'string', description: 'YYYY-MM-DD, по умолчанию сегодня' },
          note: { type: 'string' },
        },
        required: ['type', 'amount', 'category'],
      },
    },
    {
      name: 'add_goal',
      description: 'Создать цель накопления.',
      input_schema: {
        type: 'object',
        properties: { name: { type: 'string' }, target: { type: 'number' }, saved: { type: 'number' }, deadline: { type: 'string', description: 'YYYY-MM-DD' }, monthly: { type: 'number', description: 'Сколько откладывать в месяц' } },
        required: ['name', 'target'],
      },
    },
    {
      name: 'add_debt',
      description: 'Добавить кредит/рассрочку/долг для плана погашения.',
      input_schema: {
        type: 'object',
        properties: { name: { type: 'string' }, balance: { type: 'number' }, rate: { type: 'number', description: '% годовых (0 для рассрочки)' }, minPayment: { type: 'number' }, payDay: { type: 'integer', description: 'День платежа' } },
        required: ['name', 'balance', 'rate', 'minPayment'],
      },
    },
    {
      name: 'add_person_debt',
      description: 'Записать долг между пользователем и другим человеком (друг, родственник, коллега). they_owe — пользователь дал в долг/заплатил за человека; i_owe — пользователь занял у человека.',
      input_schema: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Имя человека' },
          amount: { type: 'number' },
          dir: { type: 'string', enum: ['they_owe', 'i_owe'] },
          date: { type: 'string', description: 'YYYY-MM-DD, по умолчанию сегодня' },
          due: { type: 'string', description: 'Срок возврата YYYY-MM-DD, если назван' },
          note: { type: 'string' },
          moved_money: { type: 'boolean', description: 'true, если деньги реально ушли/пришли на счёт пользователя (записать движение). false — например, долг за общий счёт, уже записанный в тратах.' },
        },
        required: ['name', 'amount', 'dir'],
      },
    },
    {
      name: 'set_budget',
      description: 'Поставить месячный лимит трат на категорию. limit=0 — убрать лимит.',
      input_schema: {
        type: 'object',
        properties: { category: { type: 'string', enum: exp }, limit: { type: 'number' } },
        required: ['category', 'limit'],
      },
    },
    {
      name: 'find_transactions',
      description: 'Найти операции пользователя для подробного анализа.',
      input_schema: {
        type: 'object',
        properties: { query: { type: 'string', description: 'Текст для поиска в описании' }, from: { type: 'string' }, to: { type: 'string' }, category: { type: 'string' }, type: { type: 'string', enum: ['expense', 'income', 'transfer'] }, limit: { type: 'integer' } },
      },
    },
  ];
}

function resolveCat(S, name, type) {
  return F.catByName(S, name, type)?.id || (type === 'income' ? 'other_inc' : 'other_exp');
}

// Выполнение действий ИИ. Возвращает текст для ИИ и действие (для кнопки «Отменить»)
export function execTool(S, name, a) {
  const r = n => Math.round(n);
  if (name === 'add_calendar_event') {
    const ev = {
      id: U.uid(), title: a.title, amount: Math.abs(+a.amount || 0), type: a.type === 'income' ? 'income' : 'expense',
      categoryId: resolveCat(S, a.category || a.title, a.type), accountId: F.acc(S, a.account) ? a.account : 'kaspi',
      date: /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') ? a.date : U.today(), recurring: !!a.recurring,
      months: a.recurring && a.months > 0 ? Math.round(a.months) : null, paid: {}, skipped: {}, note: '', created: Date.now(), by: 'ai',
    };
    if (!a.category) ev.categoryId = F.guessCategory(S, a.title, ev.type);
    S.events.push(ev);
    return { result: `Добавлено: ${ev.title}, ${r(ev.amount)} ₸, ${F.recurrenceText(ev)}.`, action: { kind: 'event', id: ev.id, label: `📅 ${ev.title} · ${U.money(ev.amount)} · ${F.recurrenceText(ev)}` } };
  }
  if (name === 'add_transaction') {
    const type = a.type === 'income' ? 'income' : 'expense';
    const tx = {
      id: U.uid(), type, amount: F.toAccAmount(S, F.acc(S, a.account) ? a.account : S.settings.defaultAccount, Math.abs(+a.amount || 0)), categoryId: resolveCat(S, a.category, type),
      accountId: F.acc(S, a.account) ? a.account : S.settings.defaultAccount, date: /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') ? a.date : U.today(),
      note: a.note || '', source: 'ai', created: Date.now(),
    };
    S.transactions.push(tx);
    return { result: `Записано: ${type === 'income' ? 'доход' : 'расход'} ${r(tx.amount)} ₸, ${F.catName(S, tx.categoryId)}, ${tx.date}.`, action: { kind: 'tx', id: tx.id, label: `${type === 'income' ? '➕' : '➖'} ${tx.note || F.catName(S, tx.categoryId)} · ${U.money(tx.amount)} · ${U.fmtDate(tx.date)}` } };
  }
  if (name === 'add_goal') {
    const g = { id: U.uid(), name: a.name, target: +a.target || 0, saved: +a.saved || 0, deadline: a.deadline || null, monthly: +a.monthly || null, icon: '🎯', history: [], created: Date.now() };
    S.goals.push(g);
    return { result: `Цель создана: ${g.name} на ${r(g.target)} ₸.`, action: { kind: 'goal', id: g.id, label: `🎯 ${g.name} · ${U.money(g.target)}` } };
  }
  if (name === 'add_debt') {
    const d = { id: U.uid(), name: a.name, balance: +a.balance || 0, rate: +a.rate || 0, minPayment: +a.minPayment || 0, payDay: a.payDay || null, created: Date.now() };
    S.debts.push(d);
    return { result: `Кредит добавлен: ${d.name}, остаток ${r(d.balance)} ₸.`, action: { kind: 'debt', id: d.id, label: `🏦 ${d.name} · ${U.money(d.balance)}` } };
  }
  if (name === 'add_person_debt') {
    const dir = a.dir === 'i_owe' ? 'i_owe' : 'they_owe';
    const date = /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') ? a.date : U.today();
    const d = { id: U.uid(), dir, name: String(a.name || 'Без имени').trim(), amount: Math.abs(+a.amount || 0), date, due: /^\d{4}-\d{2}-\d{2}$/.test(a.due || '') ? a.due : null, note: a.note || '', payments: [], closed: false, created: Date.now(), by: 'ai' };
    if (a.moved_money !== false) {
      const t = { id: U.uid(), type: dir === 'they_owe' ? 'expense' : 'income', amount: d.amount, categoryId: dir === 'they_owe' ? 'lend_out' : 'borrow_in', accountId: S.settings.defaultAccount, date, note: (dir === 'they_owe' ? 'В долг: ' : 'Взял в долг: ') + d.name, source: 'manual', debtId: d.id, created: Date.now() };
      S.transactions.push(t); d.txId = t.id;
    }
    (S.people ||= []).push(d);
    return { result: `Записан долг: ${d.name} ${dir === 'they_owe' ? 'должен пользователю' : '— пользователь должен'} ${r(d.amount)} ₸${d.due ? `, до ${d.due}` : ''}.`, action: { kind: 'person', id: d.id, label: `🤝 ${d.name} · ${dir === 'they_owe' ? 'должен мне' : 'я должен'} ${U.money(d.amount)}` } };
  }
  if (name === 'set_budget') {
    const c = F.catByName(S, a.category, 'expense');
    if (!c) return { result: 'Не нашёл такую категорию расходов' };
    const prev = S.budgets[c.id] || 0, lim = Math.max(0, Math.round(+a.limit || 0));
    if (lim) S.budgets[c.id] = lim; else delete S.budgets[c.id];
    return { result: lim ? `Лимит на «${c.name}»: ${r(lim)} ₸ в месяц.` : `Лимит на «${c.name}» убран.`, action: { kind: 'budget', id: c.id, prev, label: `📊 ${c.name} · ${lim ? 'лимит ' + U.money(lim) : 'без лимита'}` } };
  }
  if (name === 'find_transactions') {
    let list = S.transactions;
    if (a.query) { const q = a.query.toLowerCase(); list = list.filter(t => `${t.note} ${t.merchant}`.toLowerCase().includes(q)); }
    if (a.from) list = list.filter(t => t.date >= a.from);
    if (a.to) list = list.filter(t => t.date <= a.to);
    if (a.type) list = list.filter(t => t.type === a.type);
    if (a.category) { const c = F.catByName(S, a.category); if (c) list = list.filter(t => t.categoryId === c.id); }
    const total = U.sum(list, t => t.amount);
    list = [...list].sort((x, y) => y.date.localeCompare(x.date)).slice(0, Math.min(a.limit || 60, 150));
    return { result: `Найдено, сумма ${r(total)} ₸. Последние:\n` + list.map(t => `${t.date} ${t.type === 'income' ? '+' : t.type === 'transfer' ? '⇄' : '-'}${r(t.amount)} ${F.catName(S, t.categoryId)} | ${t.note || t.merchant || ''}`).join('\n') };
  }
  return { result: 'Неизвестный инструмент' };
}

export async function chat(S, userText, history) {
  const system = SYSTEM + '\n\nДАННЫЕ ПОЛЬЗОВАТЕЛЯ:\n' + buildContext(S);
  const msgs = [];
  for (const m of history.slice(-16)) {
    if (!m.content) continue;
    if (msgs.length && msgs[msgs.length - 1].role === m.role) msgs[msgs.length - 1].content += '\n\n' + m.content;
    else msgs.push({ role: m.role, content: m.content });
  }
  while (msgs.length && msgs[0].role !== 'user') msgs.shift();
  if (msgs.length && msgs[msgs.length - 1].role === 'user') msgs[msgs.length - 1].content += '\n\n' + userText;
  else msgs.push({ role: 'user', content: userText });
  return provider(S) === 'claude' ? chatClaude(S, system, msgs) : chatGemini(S, system, msgs);
}

function runTool(S, name, input, actions) {
  let out;
  try { out = execTool(S, name, input || {}); } catch (e) { out = { result: 'Ошибка: ' + e.message }; }
  if (out.action) actions.push(out.action);
  return out.result;
}

async function chatClaude(S, system, msgs) {
  const actions = [];
  let text = '';
  for (let i = 0; i < 6; i++) {
    const r = await claudeCall(S, { system, messages: msgs, tools: tools(S), max_tokens: 2048 });
    const part = (r.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n').trim();
    if (part) text += (text ? '\n\n' : '') + part;
    if (r.stop_reason !== 'tool_use') break;
    msgs.push({ role: 'assistant', content: r.content });
    msgs.push({ role: 'user', content: r.content.filter(c => c.type === 'tool_use').map(tu => ({ type: 'tool_result', tool_use_id: tu.id, content: runTool(S, tu.name, tu.input, actions) })) });
  }
  return { text: text || (actions.length ? 'Готово.' : '…'), actions };
}

async function chatGemini(S, system, msgs) {
  const contents = msgs.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const decl = tools(S).map(t => ({ name: t.name, description: t.description, parameters: t.input_schema }));
  const actions = [];
  let text = '';
  for (let i = 0; i < 6; i++) {
    const r = await geminiCall(S, {
      systemInstruction: { parts: [{ text: system }] },
      contents,
      tools: [{ functionDeclarations: decl }],
      generationConfig: { maxOutputTokens: 8192 },
    });
    const cand = gCandidate(r);
    const parts = cand.content?.parts || [];
    const part = gText(parts);
    if (part) text += (text ? '\n\n' : '') + part;
    const calls = parts.filter(p => p.functionCall);
    if (!calls.length) break;
    contents.push(cand.content); // как есть — с подписями размышлений Gemini 3
    contents.push({
      role: 'user',
      parts: calls.map(c => ({ functionResponse: { name: c.functionCall.name, ...(c.functionCall.id ? { id: c.functionCall.id } : {}), response: { result: runTool(S, c.functionCall.name, c.functionCall.args, actions) } } })),
    });
  }
  return { text: text || (actions.length ? 'Готово.' : '…'), actions };
}
