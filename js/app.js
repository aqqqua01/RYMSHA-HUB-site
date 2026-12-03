const TG_USER = 'rymsha_hub_0984608707';
const VIBER_LINK = 'https://invite.viber.com/?g2=AQAM6mgdj0alh1KXHUucZ6NYC4K3BlTQ9vBaPbw%2FwNxKZUg5pqEhS8U3amhMbz%2Fm';

let DATA = null;
let REVIEWS = [];
let CFG = { minOrder: 0, freeShipFrom: 0, portionGrams: 0, faq: [] };
let activeCat = 'all';
let query = '';
let sortBy = 'default';
let availOnly = false;
let cart = JSON.parse(localStorage.getItem('rh_cart') || '{}');

const catIcons = {
  'Кабаносики': 'sausage', 'Джерки': 'jerky', 'Ковбаси': 'salami', 'Сир': 'cheese',
  'Снеки': 'nuts', 'Рибка': 'fish', 'До пива': 'beer'
};

function catIcon(name, cls) {
  const key = catIcons[name];
  return key ? icon(key, cls) : '';
}

function saveCart() {
  localStorage.setItem('rh_cart', JSON.stringify(cart));
  renderCartCount();
}

function orderName(it) {
  const name = it.name.replace(/\s+/g, ' ').trim();
  return it.dup ? `${name} (${it.category}, ${it.price} ${unitLabel(it)})` : name;
}

function hasFlavors(it) { return !!(it.flavors && it.flavors.length); }
function lineKey(it, flavor) { return flavor ? `${it.key}|${flavor}` : it.key; }
function lineFlavor(line) { return line.includes('|') ? line.slice(line.indexOf('|') + 1) : ''; }
function lineItem(line) { return findItem(line.split('|')[0]); }
function itemLines(it) { return Object.keys(cart).filter(line => line.split('|')[0] === it.key); }
function itemQty(it) {
  return Math.round(itemLines(it).reduce((s, line) => s + cart[line], 0) * 10) / 10;
}

function lineTitle(line) {
  const it = lineItem(line);
  const flavor = lineFlavor(line);
  if (flavor) return `${orderName(it)}, смак: ${flavor}`;
  return hasFlavors(it) ? `${orderName(it)}, смак уточнити` : orderName(it);
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

let toastTimer = null;
function toast(html) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.innerHTML = html;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

function allItems() {
  return DATA ? DATA.categories.flatMap(c => c.items) : [];
}

function findItem(key) {
  return allItems().find(it => it.key === key) || null;
}

function isHit(it) {
  return !!it.hit;
}

function portionHint(it) {
  const g = CFG.portionGrams;
  if (!g || !it.available || it.unit !== '100г') return '';
  return `<span class="portion">≈ ${Math.round(it.price * g / 100)} грн за ${g} г</span>`;
}

function stepFor(unit) { return unit === 'кг' ? 0.5 : 1; }

// Стартова кількість — одна порція (200 г), а не 100 г.
// Людина рідко бере 100 г — це зайві кліки і занижений старт кошика.
function startQty(it) {
  if (it.unit === '100г') return Math.max(1, Math.round((CFG.portionGrams || 100) / 100));
  return stepFor(it.unit);
}

function qtyLabel(it, qty) {
  if (it.unit === '100г') return (qty * 100) + ' г';
  if (it.unit === 'кг') return qty + ' кг';
  return qty + ' ' + it.unit;
}

function unitLabel(it) {
  if (it.unit === '100г') return 'грн/100 г';
  if (it.unit === 'кг') return 'грн/кг';
  return 'грн/' + it.unit;
}

function priceLabel(it) {
  if (!it.available) return '<span class="price-off">немає в наявності</span>';
  return `<b>${it.price}</b> <span class="unit">${unitLabel(it)}</span>`;
}

function itemSum(it, qty) { return Math.round(it.price * qty); }

function cartTotal() {
  return Object.keys(cart).reduce((s, key) => {
    const it = lineItem(key);
    return it ? s + itemSum(it, cart[key]) : s;
  }, 0);
}

async function load() {
  try {
    const [pRes, rRes, sRes] = await Promise.all([
      fetch('api/products.json'),
      fetch('api/reviews.json').catch(() => null),
      fetch('api/settings.json').catch(() => null)
    ]);
    if (!pRes.ok) throw new Error();
    DATA = await pRes.json();
    DATA.categories.forEach(c => c.items.forEach(it => { it.category = c.name; }));
    if (rRes && rRes.ok) REVIEWS = (await rRes.json()).reviews || [];
    if (sRes && sRes.ok) CFG = Object.assign(CFG, await sRes.json());
    const urlCat = new URLSearchParams(location.search).get('cat');
    if (urlCat && DATA.categories.some(c => c.name === urlCat)) activeCat = urlCat;
    renderHeroArt();
    renderPromo();
    renderChips();
    renderTop();
    renderHandoff();
    fixHeroCta();
    renderCatalog();
    renderReviews();
    renderAbout();
    renderFaq();
    renderCartCount();
    showReturnBanner();
    injectSchema();
    loadBoxes().then(() => {
      const target = location.hash && document.getElementById(location.hash.slice(1));
      if (target) target.scrollIntoView({ behavior: 'instant' });
    });
    updateNav();
  } catch (e) {
    document.getElementById('catalogBody').innerHTML =
      '<p class="empty-note">Не вдалося завантажити прайс. Спробуйте оновити сторінку.</p>';
  }
}

/* ---------- hero ---------- */

// Магазин їжі мусить показувати їжу вище згину. Плитки не статичні:
// по одній міняються по колу, щоб було видно, що асортимент широкий.
const HERO_TILES = 6;
const HERO_SWAP_MS = 2800;

let heroPool = [];
let heroShown = [];
let heroCursor = 0;
let heroSlot = 0;
let heroTimer = null;
let heroPaused = false;

// Чергуємо категорії, щоб у колажі не було шість однакових ковбас підряд.
function buildHeroPool() {
  const pools = DATA.categories.map(c => c.items.filter(it => it.photo && it.available));
  const out = [];
  const depth = Math.max(...pools.map(p => p.length), 0);
  for (let i = 0; i < depth; i++) {
    for (const p of pools) if (p[i]) out.push(p[i]);
  }
  return out;
}

function heroTileHtml(it) {
  return `
    <button class="hero-tile" data-open="${esc(it.key)}" aria-label="Відкрити картку: ${esc(it.name)}">
      <img src="${esc(it.photo)}" alt="${esc(it.name)}" loading="eager" width="180" height="180">
      <span class="hero-tile-plus">${icon('plus')}</span>
      <span class="hero-tile-cap">
        <b>${esc(it.name)}</b>
        <i>${it.price} ${it.unit === 'кг' ? 'грн/кг' : 'грн/100 г'}</i>
      </span>
    </button>`;
}

function renderHeroArt() {
  const el = document.getElementById('heroArt');
  if (!el) return;
  heroPool = buildHeroPool();
  if (heroPool.length < 4) return;
  heroShown = heroPool.slice(0, HERO_TILES);
  heroCursor = heroShown.length;
  el.innerHTML = heroShown.map(heroTileHtml).join('');
  el.classList.add('ready');
  bindHeroTiles(el);
  startHeroRotation();
}

function bindHeroTiles(root) {
  root.querySelectorAll('[data-open]').forEach(b =>
    b.onclick = () => openItem(b.dataset.open, 'hero'));
}

function startHeroRotation() {
  clearInterval(heroTimer);
  if (heroPool.length <= HERO_TILES) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  heroTimer = setInterval(swapHeroTile, HERO_SWAP_MS);

  // Поки курсор на колажі — не міняємо: інакше плитка тікає з-під кліку.
  const wrap = document.getElementById('heroArtWrap');
  wrap.addEventListener('mouseenter', () => { heroPaused = true; });
  wrap.addEventListener('mouseleave', () => { heroPaused = false; });
}

function nextHeroItem() {
  const onScreen = new Set(heroShown.map(it => it.key));
  for (let i = 0; i < heroPool.length; i++) {
    const it = heroPool[(heroCursor + i) % heroPool.length];
    if (!onScreen.has(it.key)) {
      heroCursor = (heroCursor + i + 1) % heroPool.length;
      return it;
    }
  }
  return null;
}

function swapHeroTile() {
  if (heroPaused || document.hidden || modalKey) return;
  const tiles = document.querySelectorAll('#heroArt .hero-tile');
  const tile = tiles[heroSlot % tiles.length];
  const it = nextHeroItem();
  if (!tile || !it) return;

  // Спершу вантажимо нове фото, і лише потім гасимо плитку —
  // інакше на повільній мережі буде порожня дірка.
  const pre = new Image();
  pre.onload = () => {
    tile.classList.add('swapping');
    setTimeout(() => {
      heroShown[heroSlot % HERO_TILES] = it;
      tile.outerHTML = heroTileHtml(it);
      const fresh = document.querySelectorAll('#heroArt .hero-tile')[heroSlot % tiles.length];
      if (fresh) {
        fresh.classList.add('swapping');
        bindHeroTiles(fresh.parentElement);
        requestAnimationFrame(() => fresh.classList.remove('swapping'));
      }
      heroSlot = (heroSlot + 1) % HERO_TILES;
    }, 320);
  };
  pre.onerror = () => { heroSlot = (heroSlot + 1) % HERO_TILES; };
  pre.src = it.photo;
}

/* ---------- картки ---------- */

// Замість глухого кута — привід написати. «Немає» інакше просто зливає трафік.
function notifyBtn(it, cls) {
  return `<button class="${cls}" data-notify="${esc(it.key)}">${icon('send')} Повідомити, коли зʼявиться</button>`;
}

function notifyAbout(key) {
  const it = findItem(key);
  if (!it) return;
  const text = `Привіт! Напишіть, будь ласка, коли зʼявиться «${orderName(it)}».`;
  copyText(text);
  track('notify_request', 0, { items: [{ item_name: it.name, item_category: it.category || '' }] });
  window.open(`https://t.me/${TG_USER}?text=${encodeURIComponent(text)}`, '_blank');
}

function actHtml(it, key) {
  if (!it.available) return notifyBtn(it, 'notify-btn');
  if (hasFlavors(it)) {
    const more = itemLines(it).length;
    return `<button class="add-btn" data-open="${esc(key)}">${icon('plus')} ${more ? 'Ще смак' : 'Обрати смак'}</button>`;
  }
  const qty = cart[key];
  if (!qty) {
    return `<button class="add-btn" data-add="${esc(key)}">${icon('plus')} Додати</button>`;
  }
  return `
    <div class="qty qty-card">
      <button data-key="${esc(key)}" data-d="-1" aria-label="Менше">−</button>
      <span class="qty-val">${qtyLabel(it, qty)}</span>
      <button data-key="${esc(key)}" data-d="1" aria-label="Більше">+</button>
    </div>`;
}

function cardHtml(it) {
  const key = it.key;
  const inCart = itemQty(it);
  const media = it.photo
    ? `<img class="card-img" src="${esc(it.photo)}" alt="${esc(it.name)}" loading="lazy">`
    : `<div class="card-img card-img-empty">${icon('image')}</div>`;
  return `
    <div class="card ${it.available ? '' : 'unavailable'} ${inCart ? 'in-cart' : ''}" data-card="${esc(key)}">
      <button class="card-open" data-open="${esc(key)}" aria-label="${esc(it.name)}, детальніше">
        <div class="card-media">
          ${media}
          ${isHit(it) ? '<span class="badge-hit">ХІТ</span>' : ''}
          ${it.available ? '' : '<span class="badge-off">Немає</span>'}
          ${inCart ? `<span class="badge-in">${icon('check')} ${qtyLabel(it, inCart)}</span>` : ''}
        </div>
        <div class="card-head">
          <div class="card-name">${esc(it.name)}</div>
          ${it.desc ? `<div class="card-desc">${esc(it.desc)}</div>` : ''}
          <div class="card-price">${priceLabel(it)}${portionHint(it)}</div>
        </div>
      </button>
      <div class="card-act">${actHtml(it, key)}</div>
    </div>`;
}

// Точкове оновлення замість перемальовування 109 карток —
// сторінка не смикається і не втрачає позицію скролу.
function syncCards() {
  document.querySelectorAll('[data-card]').forEach(el => {
    const key = el.dataset.card;
    const it = findItem(key);
    if (!it) return;
    const inCart = itemQty(it);
    el.classList.toggle('in-cart', !!inCart);
    const act = el.querySelector('.card-act');
    if (act) {
      act.innerHTML = actHtml(it, key);
      bindCards(act);
    }
    const media = el.querySelector('.card-media');
    const old = media && media.querySelector('.badge-in');
    if (old) old.remove();
    if (media && inCart) {
      media.insertAdjacentHTML('beforeend',
        `<span class="badge-in">${icon('check')} ${qtyLabel(it, inCart)}</span>`);
    }
  });
}

function bindCards(root) {
  root.querySelectorAll('[data-add]').forEach(b =>
    b.onclick = () => addToCart(b.dataset.add));
  root.querySelectorAll('[data-open]').forEach(b =>
    b.onclick = () => openItem(b.dataset.open));
  root.querySelectorAll('.qty-card button').forEach(b =>
    b.onclick = () => bumpQty(b.dataset.key, Number(b.dataset.d)));
  root.querySelectorAll('[data-notify]').forEach(b =>
    b.onclick = () => notifyAbout(b.dataset.notify));
}

function bumpQty(key, dir) {
  const it = lineItem(key);
  if (!it) return;
  cart[key] = Math.round((cart[key] + stepFor(it.unit) * dir) * 10) / 10;
  if (cart[key] <= 0) {
    trackItem('remove_from_cart', it, stepFor(it.unit));
    delete cart[key];
  }
  saveCart();
  syncCards();
  syncModal();
  if (document.getElementById('drawer').classList.contains('open')) renderCart();
}

/* ---------- картка товару ---------- */

let modalKey = null;
let modalFlavor = '';

function openItem(key, list) {
  const it = findItem(key);
  if (!it) return;
  modalKey = key;
  const picked = itemLines(it)[0];
  modalFlavor = picked ? lineFlavor(picked) : '';
  trackItem('view_item', it, 1, list || 'catalog');
  const box = document.getElementById('itemBody');
  box.innerHTML = `
    <div class="item-media ${it.available ? '' : 'off-photo'}">
      ${it.photo
        ? `<img src="${esc(it.photo)}" alt="${esc(it.name)}">`
        : `<div class="card-img-empty">${icon('image')}</div>`}
      ${isHit(it) ? '<span class="badge-hit">ХІТ</span>' : ''}
    </div>
    <div class="item-info">
      <div class="item-cat">${catIcon(it.category)} ${esc(it.category || '')}</div>
      <h3>${esc(it.name)}</h3>
      ${it.desc ? `<p class="item-desc">${esc(it.desc)}</p>` : ''}
      ${it.available ? `<div class="item-price">${priceLabel(it)}${portionHint(it)}</div>` : ''}
      ${it.available && hasFlavors(it) ? '<div class="flavor-block"><div class="flavor-title">Оберіть смак</div><div class="flavors" id="itemFlavors"></div></div>' : ''}
      <div class="item-act" id="itemAct"></div>
      <ul class="item-facts">
        <li>${icon('box')} Вакуумна упаковка</li>
        <li>${icon('truck')} Нова Пошта${CFG.deliveryDays ? ' · ' + esc(CFG.deliveryDays) : ''}</li>
        <li>${icon('warn')} Вагу і точну суму підтверджуємо перед відправкою</li>
      </ul>
    </div>`;
  syncModal();
  box.scrollTop = 0;
  document.getElementById('itemModal').classList.remove('form-only');
  document.getElementById('itemModal').classList.add('open');
  document.getElementById('overlay').classList.add('open');
}

function syncModal() {
  const act = document.getElementById('itemAct');
  if (!act || !modalKey) return;
  const it = findItem(modalKey);
  if (!it) return;
  if (!it.available) {
    act.innerHTML = `
      <div class="item-off">${icon('warn')} Зараз немає в наявності</div>
      ${notifyBtn(it, 'btn btn-dark')}`;
    act.querySelectorAll('[data-notify]').forEach(b =>
      b.onclick = () => notifyAbout(b.dataset.notify));
    return;
  }
  renderFlavors(it);
  const needFlavor = hasFlavors(it) && !modalFlavor;
  const line = lineKey(it, modalFlavor);
  const qty = needFlavor ? 0 : cart[line];
  if (needFlavor) {
    act.innerHTML = `<button class="btn btn-red" disabled>Спершу оберіть смак</button>
      ${itemLines(it).length ? `<button class="btn btn-dark" id="itemGoCart">${icon('cart')} До кошика</button>` : ''}`;
  } else {
    act.innerHTML = qty
      ? `<div class="qty qty-lg">
           <button data-key="${esc(line)}" data-d="-1" aria-label="Менше">−</button>
           <span class="qty-val">${qtyLabel(it, qty)}</span>
           <button data-key="${esc(line)}" data-d="1" aria-label="Більше">+</button>
         </div>
         <div class="item-sum">= ${itemSum(it, qty)} грн</div>
         <button class="btn btn-red" id="itemGoCart">${icon('cart')} До кошика</button>`
      : `<button class="btn btn-red" id="itemAdd">${icon('plus')} Додати: ${itemSum(it, startQty(it))} грн за ${qtyLabel(it, startQty(it))}</button>`;
  }
  const add = document.getElementById('itemAdd');
  if (add) add.onclick = () => { addToCart(modalKey, 'item_modal', modalFlavor); };
  const go = document.getElementById('itemGoCart');
  if (go) go.onclick = () => { closeItem(); openCart(); };
  act.querySelectorAll('.qty button').forEach(b =>
    b.onclick = () => bumpQty(b.dataset.key, Number(b.dataset.d)));
}

function renderFlavors(it) {
  const box = document.getElementById('itemFlavors');
  if (!box) return;
  box.innerHTML = it.flavors.map((f, i) => {
    const on = f === modalFlavor;
    const qty = cart[lineKey(it, f)];
    return `<button class="chip ${on ? 'active' : ''}" data-flavor="${i}" aria-pressed="${on}">${esc(f)}${qty ? ` <span class="flavor-qty">${qtyLabel(it, qty)}</span>` : ''}</button>`;
  }).join('');
  box.querySelectorAll('[data-flavor]').forEach(b => b.onclick = () => {
    modalFlavor = it.flavors[Number(b.dataset.flavor)];
    syncModal();
    document.getElementById('itemAct').scrollIntoView({ block: 'nearest' });
  });
}

function closeItem() {
  modalKey = null;
  document.getElementById('itemModal').classList.remove('open');
  if (!document.getElementById('drawer').classList.contains('open')) {
    document.getElementById('overlay').classList.remove('open');
  }
}

/* ---------- готові бокси ---------- */

// Бокси живуть у Telegram-каналі: щодня новий, склад видно тільки на відео.
// Тягнемо їх з бекенду, а «що всередині» відправляємо дивитись у пост.
let BOXES = [];
let boxBudget = 'all';
let boxShown = 8;

const BUDGETS = [
  { key: 'all', label: 'Всі', test: () => true },
  { key: 'lo', label: 'до 700 грн', test: p => p < 700 },
  { key: 'mid', label: '700–1500', test: p => p >= 700 && p <= 1500 },
  { key: 'hi', label: '1500–2500', test: p => p > 1500 && p <= 2500 },
  { key: 'top', label: 'від 2500', test: p => p > 2500 }
];

async function loadBoxes() {
  try {
    const r = await fetch('api/boxes.json');
    if (!r.ok) return;
    BOXES = (await r.json()).boxes || [];
  } catch (e) { return; }
  if (BOXES.length) renderBoxes();
}

function boxFilter() {
  const b = BUDGETS.find(x => x.key === boxBudget) || BUDGETS[0];
  return BOXES.filter(x => b.test(x.price));
}

function renderBoxes() {
  const el = document.getElementById('boxesBlock');
  if (!el) return;
  const budgets = BUDGETS.filter(b => BOXES.some(x => b.test(x.price)));
  if (!budgets.some(b => b.key === boxBudget)) boxBudget = 'all';
  const list = boxFilter();
  const shown = list.slice(0, boxShown);
  el.innerHTML = `
    <section class="section boxes-sec">
      <div class="sec-head">
        <h2>${icon('box', 'ico-red')} Готові бокси <span class="h2-n">${BOXES.length}</span></h2>
        <button class="jump-btn" id="toHandoff">Зібрати свій набір ${icon('arrow')}</button>
      </div>
      <p class="sec-sub">Збираємо самі: кілька видів ковбас, джерків і сиру в одній коробці. Ціна фіксована, склад видно на відео. Щодня новий бокс.</p>
      ${budgets.length > 2
        ? `<div class="budget-row">${budgets.map(b => `<button class="chip ${boxBudget === b.key ? 'active' : ''}" data-budget="${b.key}">${b.label}</button>`).join('')}</div>`
        : ''}
      <div class="boxes-grid">
        ${shown.map(boxCard).join('')}
      </div>
      ${list.length > shown.length
        ? `<button class="btn btn-ghost-line" id="boxMore">Показати ще ${Math.min(8, list.length - shown.length)}</button>`
        : ''}
    </section>`;
  el.querySelectorAll('[data-budget]').forEach(b => b.onclick = () => {
    boxBudget = b.dataset.budget;
    boxShown = 8;
    renderBoxes();
  });
  // Хіти не проставлені — тоді головний CTA веде на бокси, а не в стіну зі 109 карток.
  if (!hitItems().length) {
    const btn = document.getElementById('heroHits');
    const label = btn && btn.querySelector('.btn-label');
    if (btn) btn.setAttribute('href', '#boxes');
    if (label) label.textContent = 'Готові бокси';
  }
  document.getElementById('toHandoff').onclick = () =>
    document.getElementById('handoff').scrollIntoView({ behavior: 'smooth', block: 'start' });
  const more = document.getElementById('boxMore');
  if (more) more.onclick = () => { boxShown += 8; renderBoxes(); };
  el.querySelectorAll('[data-box-order]').forEach(b => b.onclick = () => orderBox(b.dataset.boxOrder));
  el.querySelectorAll('[data-box-view]').forEach(b => b.onclick = () => {
    const box = BOXES.find(x => String(x.id) === b.dataset.boxView);
    if (!box) return;
    track('select_item', box.price, { item_list_name: 'boxes', items: [{ item_name: box.name, price: box.price }] });
    window.open(box.link, '_blank');
  });
}

function boxCard(b) {
  return `
    <div class="box-card">
      <button class="box-media" data-box-view="${b.id}" aria-label="${esc(b.name)}, подивитись, що всередині">
        ${b.photo
          ? `<img src="${esc(b.photo)}" alt="Бокс ${esc(b.name)}" loading="lazy">`
          : `<div class="card-img-empty">${icon('box')}</div>`}
        <span class="box-play">${icon('play')} Що всередині</span>
      </button>
      <div class="box-body">
        <div class="box-name">${esc(b.name)}</div>
        <div class="box-foot">
          <div class="box-price"><b>${b.price}</b> грн</div>
          <button class="btn btn-dark" data-box-order="${b.id}">${icon('send')} Замовити</button>
        </div>
      </div>
    </div>`;
}

function orderBox(id) {
  const b = BOXES.find(x => String(x.id) === String(id));
  if (!b) return;
  modalKey = null;
  const box = document.getElementById('itemBody');
  box.innerHTML = `
    <div class="item-info">
      <div class="item-cat">${icon('box')} Готовий бокс</div>
      <h3>${esc(b.name)}</h3>
      <div class="item-price"><b>${b.price}</b> грн</div>
      <div id="boxDelivery"></div>
      <div class="item-act"><button class="btn btn-red" id="boxSend">${icon('send')} Замовити в Telegram</button></div>
    </div>`;
  renderDeliveryForm(document.getElementById('boxDelivery'));
  document.getElementById('boxSend').onclick = () => sendBoxOrder(b);
  box.scrollTop = 0;
  document.getElementById('itemModal').classList.add('form-only', 'open');
  document.getElementById('overlay').classList.add('open');
}

function sendBoxOrder(b) {
  const src = localStorage.getItem('rh_src');
  const text = `Привіт! Хочу бокс «${b.name}» за ${b.price} грн.\n${b.link}\n${deliveryText()}\nЗамовлення ${orderId()}${src ? ' · ' + src : ''}`;
  copyText(text);
  track('begin_checkout', b.price, { method: 'telegram', item_list_name: 'boxes' });
  track('order_box', b.price, { items: [{ item_name: b.name, price: b.price }] });
  window.open(`https://t.me/${TG_USER}?text=${encodeURIComponent(text)}`, '_blank');
}

/* ---------- хіти / про нас / faq ---------- */

function hitItems() {
  return allItems().filter(it => isHit(it) && it.available);
}

// Поріг безкоштовної доставки — мотиватор, а не довідка. Самотньою смугою
// посеред сторінки його не читають, тому виносимо нагору: видно завжди,
// місця не займає. Динамічний залишок далі рахує sticky-кошик.
function renderPromo() {
  const el = document.getElementById('promoBar');
  if (!el || !CFG.freeShipFrom) return;
  el.innerHTML = `${icon('truck')} Безкоштовна доставка по Україні від <b>${CFG.freeShipFrom} грн</b>`;
  el.classList.add('show');
}

function renderTop() {
  const el = document.getElementById('topBody');
  const hits = hitItems();
  if (!hits.length) { el.innerHTML = ''; return; }
  el.innerHTML = `
    <section class="section">
      <h2>${icon('fire', 'ico-red')} Хіти продажів</h2>
      <div class="grid">${hits.map(cardHtml).join('')}</div>
    </section>`;
  bindCards(el);
}

// Місце, де людина перемикається з «готового» на «зібрати самому».
// Тут і тільки тут доречно сказати: нижче є ще прайс, ось із чого він,
// і ось як узагалі відбувається замовлення.
function renderHandoff() {
  const el = document.getElementById('handoff');
  if (!el) return;
  const cats = DATA.categories
    .map(c => ({ name: c.name, n: c.items.filter(i => i.available).length }))
    .filter(c => c.n);
  const total = cats.reduce((s, c) => s + c.n, 0);
  el.innerHTML = `
    <div class="handoff">
      <div class="handoff-inner">
        <div class="handoff-head">
          <h2>Або зберіть свій набір</h2>
          <p>Бокс: готова добірка за фіксовану ціну. Нижче весь прайс на вагу:
             <b>${total} позицій</b>, беріть скільки треба, від 100 г кожної.</p>
        </div>
        <div class="handoff-cats">${cats.map(c => esc(c.name)).join(' · ')}</div>
        <button class="btn btn-red handoff-cta" id="handoffCta">Дивитись прайс ${icon('arrow')}</button>
        <div class="handoff-steps">
          <div class="step"><span class="step-n">1</span> Додаєш у кошик</div>
          <div class="step"><span class="step-n">2</span> Тиснеш «Замовити», і відкриється чат з готовим списком</div>
          <div class="step"><span class="step-n">3</span> Підтверджуємо вагу і суму</div>
          <div class="step"><span class="step-n">4</span> Відправляємо Новою Поштою</div>
        </div>
      </div>
    </div>`;
  document.getElementById('handoffCta').onclick = () =>
    document.getElementById('catalog').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// Поки в адмінці не проставлені хіти, блок «Хіти» порожній —
// щоб кнопка в героєві не вела в нікуди, вона веде в каталог.
function fixHeroCta() {
  const btn = document.getElementById('heroHits');
  if (!btn) return;
  if (hitItems().length) return;
  btn.setAttribute('href', '#catalog');
  const label = btn.querySelector('.btn-label');
  if (label) label.textContent = 'Дивитись каталог';
}

function renderAbout() {
  const el = document.getElementById('aboutBlock');
  if (!el || !CFG.about) return;
  const paras = CFG.about.split(/\n{2,}/).filter(Boolean);
  el.innerHTML = `
    <section class="section">
      <h2>${icon('help', 'ico-red')} Про нас</h2>
      <div class="about-box">${paras.map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('')}</div>
    </section>`;
}

function fillVars(s) {
  return String(s)
    .replace(/\{freeShipFrom\}/g, CFG.freeShipFrom)
    .replace(/\{minOrder\}/g, CFG.minOrder)
    .replace(/\{deliveryDays\}/g, CFG.deliveryDays)
    .replace(/\{workHours\}/g, CFG.workHours);
}

function renderFaq() {
  const el = document.getElementById('faqList');
  if (!el) return;
  el.innerHTML = (CFG.faq || []).map(f => `
    <div class="faq-item">
      <button class="faq-q" aria-expanded="false">${fillVars(f.q)}</button>
      <div class="faq-a">${fillVars(f.a)}</div>
    </div>`).join('');
  el.querySelectorAll('.faq-q').forEach(b => b.onclick = () => {
    const open = b.parentElement.classList.toggle('open');
    b.setAttribute('aria-expanded', String(open));
  });
}

function showReturnBanner() {
  const n = Object.keys(cart).length;
  const el = document.getElementById('returnBanner');
  if (!el || !n || sessionStorage.getItem('rh_seen_banner')) return;
  sessionStorage.setItem('rh_seen_banner', '1');
  el.innerHTML = `
    ${icon('cart')} У вашому кошику ще ${n} ${n === 1 ? 'товар' : n < 5 ? 'товари' : 'товарів'}. Продовжити замовлення?
    <button class="btn btn-red" id="returnOpen">Відкрити кошик</button>
    <button class="return-close" id="returnClose" aria-label="Закрити">${icon('close')}</button>`;
  el.classList.add('show');
  document.getElementById('returnOpen').onclick = () => { el.classList.remove('show'); openCart(); };
  document.getElementById('returnClose').onclick = () => el.classList.remove('show');
}

/* ---------- фільтри ---------- */

function renderChips() {
  const el = document.getElementById('chips');
  const counts = {};
  DATA.categories.forEach(c => { counts[c.name] = c.items.filter(i => i.available).length; });
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const cats = DATA.categories.map(c => c.name);
  el.innerHTML = ['all', ...cats].map(c =>
    `<button class="chip ${activeCat === c ? 'active' : ''}" data-cat="${c}">
       ${c === 'all' ? 'Всі' : catIcon(c) + ' ' + c}
       <span class="chip-n">${c === 'all' ? total : counts[c]}</span>
     </button>`
  ).join('');
  el.querySelectorAll('.chip').forEach(b => b.onclick = () => {
    activeCat = b.dataset.cat;
    const url = new URL(location);
    if (activeCat === 'all') url.searchParams.delete('cat');
    else url.searchParams.set('cat', activeCat);
    history.replaceState(null, '', url);
    renderChips();
    renderCatalog();
  });
  updateChipsNav();
}

function updateChipsNav() {
  const el = document.getElementById('chips');
  const wrap = document.getElementById('chipsWrap');
  const max = el.scrollWidth - el.clientWidth;
  wrap.classList.toggle('can-prev', el.scrollLeft > 4);
  wrap.classList.toggle('can-next', el.scrollLeft < max - 4);
}

// Пошук має працювати і латиницею: половина назв — запозичені
// (chorizo, fuet, salami), і люди набирають їх як звикли.
const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z',
  и: 'y', і: 'i', ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ь: '', ю: 'iu', я: 'ia', "'": '', 'ʼ': '', '’': ''
};

const SYNONYMS = {
  jerky: 'джерки', dzherky: 'джерки', salami: 'салямі', salyami: 'салямі',
  sausage: 'ковбас', kolbasa: 'ковбас', cheese: 'сир', syr: 'сир',
  beer: 'до пива', pivo: 'до пива', fish: 'рибка', ryba: 'рибка',
  snack: 'снек', nuts: 'горіх', kabanos: 'кабанос', cabanos: 'кабанос',
  сыр: 'сир', колбаса: 'ковбас', рыба: 'рибка', пиво: 'до пива'
};

function translit(s) {
  return String(s).toLowerCase().replace(/[а-яіїєґʼ'’]/g, ch => TRANSLIT[ch] != null ? TRANSLIT[ch] : ch);
}

function matchesQuery(it, cat, q) {
  if (!q) return true;
  const hay = (it.name + ' ' + (it.desc || '') + ' ' + cat).toLowerCase();
  const terms = [q, SYNONYMS[q]].filter(Boolean);
  return terms.some(t => hay.includes(t)) || translit(hay).includes(translit(q));
}

const SORT_OPTIONS = [
  { key: 'default', label: 'За категоріями' },
  { key: 'price-asc', label: 'Спочатку дешевші' },
  { key: 'price-desc', label: 'Спочатку дорожчі' },
  { key: 'name', label: 'За назвою' }
];

const SORTERS = {
  'price-asc': (a, b) => a.price - b.price,
  'price-desc': (a, b) => b.price - a.price,
  'name': (a, b) => a.name.localeCompare(b.name, 'uk')
};

// Нативний <select> малюється засобами ОС і не піддається стилям —
// на світлій сторінці це синій системний список. Тому свій.
const selWrap = document.getElementById('sortSelect');
const selBtn = document.getElementById('sortBtn');
const selList = document.getElementById('sortList');

function renderSortList() {
  selList.innerHTML = SORT_OPTIONS.map(o =>
    `<li role="option" tabindex="0" data-sort="${o.key}" aria-selected="${sortBy === o.key}"
         class="${sortBy === o.key ? 'sel' : ''}">${o.label}${sortBy === o.key ? icon('check') : ''}</li>`
  ).join('');
  selList.querySelectorAll('[data-sort]').forEach(li => {
    li.onclick = () => pickSort(li.dataset.sort);
    li.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickSort(li.dataset.sort); }
      if (e.key === 'ArrowDown') { e.preventDefault(); (li.nextElementSibling || selList.firstElementChild).focus(); }
      if (e.key === 'ArrowUp') { e.preventDefault(); (li.previousElementSibling || selList.lastElementChild).focus(); }
    };
  });
}

function openSort(open) {
  selWrap.classList.toggle('open', open);
  selBtn.setAttribute('aria-expanded', String(open));
  if (open) { renderSortList(); (selList.querySelector('.sel') || selList.firstElementChild).focus(); }
}

function pickSort(key) {
  sortBy = key;
  document.getElementById('sortLabel').textContent =
    (SORT_OPTIONS.find(o => o.key === key) || SORT_OPTIONS[0]).label;
  openSort(false);
  selBtn.focus();
  renderCatalog();
}

selBtn.onclick = () => openSort(!selWrap.classList.contains('open'));
document.addEventListener('click', e => {
  if (!selWrap.contains(e.target)) openSort(false);
});

const availBtn = document.getElementById('availOnly');
availBtn.onclick = () => {
  availOnly = !availOnly;
  availBtn.classList.toggle('on', availOnly);
  availBtn.setAttribute('aria-pressed', String(availOnly));
  renderCatalog();
};

function renderCatalog() {
  const body = document.getElementById('catalogBody');
  const q = query.trim().toLowerCase();
  let html = '';
  let found = 0;
  for (const cat of DATA.categories) {
    if (activeCat !== 'all' && activeCat !== cat.name) continue;
    const items = cat.items
      .filter(it => (!availOnly || it.available) && matchesQuery(it, cat.name, q))
      // «немає в наявності» — в кінець; далі, поки фото є не в усіх позицій,
      // картки без фото теж вниз: сірі заглушки впереміш із фото читаються
      // як недовантажена сітка.
      .sort((a, b) =>
        (b.available ? 1 : 0) - (a.available ? 1 : 0) ||
        (SORTERS[sortBy] ? SORTERS[sortBy](a, b) : 0) ||
        (b.photo ? 1 : 0) - (a.photo ? 1 : 0));
    if (!items.length) continue;
    found += items.length;
    // Коли обрана одна категорія, активний чіп уже й є заголовком —
    // дублювати назву з тим самим числом одразу під ним нема сенсу.
    const head = activeCat === 'all'
      ? `<h2>${catIcon(cat.name, 'ico-red')} ${esc(cat.name)} <span class="h2-n">${items.length}</span></h2>`
      : '';
    html += `<section class="section${head ? '' : ' section-bare'}">${head}<div class="grid">${items.map(cardHtml).join('')}</div></section>`;
  }
  body.innerHTML = html || `<p class="empty-note">${icon('empty', 'ico-lg')}<br>Нічого не знайдено</p>`;
  bindCards(body);
  const hint = document.getElementById('resultCount');
  if (hint) hint.textContent = q || sortBy !== 'default' || availOnly ? `Знайдено: ${found}` : '';
}

function renderReviews() {
  const el = document.getElementById('reviewsBlock');
  if (!REVIEWS.length) return;
  el.innerHTML = `
    <section class="section reviews">
      <h2>${icon('star', 'ico-red')} Відгуки покупців</h2>
      <div class="reviews-grid">
        ${REVIEWS.map(r => `
          <div class="review">
            <div class="review-stars">${icon('star').repeat(Math.min(5, r.stars || 5))}</div>
            <div class="review-text">${esc(r.text)}</div>
            <div class="review-author">${esc(r.author)}</div>
          </div>`).join('')}
      </div>
    </section>`;
}

/* ---------- кошик ---------- */

function addToCart(key, list, flavor) {
  const it = findItem(key);
  if (!it) return;
  if (hasFlavors(it) && !flavor) return openItem(key, list);
  const line = lineKey(it, flavor);
  const isNew = !cart[line];
  if (isNew) cart[line] = startQty(it);
  saveCart();
  syncCards();
  syncModal();
  if (isNew) {
    trackItem('add_to_cart', it, cart[line], list);
    toast(`${icon('check')} <span>У кошику: ${esc(it.name)}${flavor ? ` (${esc(flavor)})` : ''} · ${qtyLabel(it, cart[line])}</span>`);
  }
}

function shipHint(total) {
  if (CFG.minOrder && total < CFG.minOrder) {
    return { cls: 'low', text: `До мінімального замовлення ще ${CFG.minOrder - total} грн` };
  }
  const left = CFG.freeShipFrom - total;
  if (CFG.freeShipFrom && left > 0) {
    return { cls: '', text: `Ще ${left} грн, і доставка безкоштовна` };
  }
  if (CFG.freeShipFrom) return { cls: 'done', text: 'Доставка по Україні безкоштовна' };
  return null;
}

function renderCartCount() {
  const n = Object.keys(cart).length;
  document.getElementById('cartCount').textContent = n;
  const sticky = document.getElementById('stickyCart');
  if (n && DATA) {
    const total = cartTotal();
    document.getElementById('stickyTotal').textContent = total;
    // Поріг безкоштовної доставки має бути видно завжди, а не лише в кошику —
    // саме він докручує суму замовлення.
    const hint = shipHint(total);
    const line = document.getElementById('stickyHint');
    line.textContent = hint ? hint.text : '';
    line.className = 'sticky-hint ' + (hint ? hint.cls : '');
    sticky.classList.add('show');
  } else {
    sticky.classList.remove('show');
  }
}

function upsellHtml() {
  const inCart = new Set(Object.keys(cart).map(line => line.split('|')[0]));
  const free = allItems().filter(it => it.available && !hasFlavors(it) && !inCart.has(it.key));
  const hits = free.filter(isHit);
  // Якщо хіти не проставлені — беремо позиції з інших категорій, ніж уже в кошику
  const cartCats = new Set(DATA.categories
    .filter(c => c.items.some(it => inCart.has(it.key)))
    .map(c => c.name));
  const other = DATA.categories
    .filter(c => !cartCats.has(c.name))
    .flatMap(c => c.items.filter(it => it.available && it.photo && !hasFlavors(it)))
    .slice(0, 8);
  const picks = (hits.length ? hits : other).slice(0, 4);
  if (!picks.length) return '';
  return `
    <div class="upsell">
      <div class="upsell-title">${hits.length ? 'Часто беруть разом:' : 'Додати до замовлення:'}</div>
      <div class="upsell-row">
        ${picks.map(it => `<button class="upsell-chip" data-add="${esc(it.key)}">+ ${esc(it.name)} · ${itemSum(it, startQty(it))} грн за ${qtyLabel(it, startQty(it))}</button>`).join('')}
      </div>
    </div>`;
}

let cartStep = 'items';

function goStep(step) {
  cartStep = step;
  renderCart();
  document.getElementById('cartBody').scrollTop = 0;
}

function renderCart() {
  const body = document.getElementById('cartBody');
  const foot = document.getElementById('cartFoot');
  const keys = Object.keys(cart);
  if (!keys.length) cartStep = 'items';
  document.querySelector('.drawer-head h3').textContent = cartStep === 'delivery' ? 'Доставка' : 'Кошик';
  if (!keys.length) {
    body.innerHTML = `<p class="empty-note">${icon('bag', 'ico-lg')}<br>Кошик порожній</p>`;
    foot.innerHTML = '';
    return;
  }
  if (cartStep === 'delivery') return renderDeliveryStep(body, foot);
  let total = 0;
  body.innerHTML = keys.map(key => {
    const it = lineItem(key);
    if (!it) { delete cart[key]; return ''; }
    const flavor = lineFlavor(key) || (hasFlavors(it) ? 'уточнимо' : '');
    const qty = cart[key];
    total += itemSum(it, qty);
    return `
      <div class="cart-item">
        ${it.photo ? `<img class="cart-img" src="${esc(it.photo)}" alt="" loading="lazy" width="44" height="44">` : ''}
        <div class="cart-item-info">
          <div class="cart-item-name">${esc(it.name)}</div>
          ${flavor ? `<div class="cart-item-flavor">Смак: ${esc(flavor)}</div>` : ''}
          <div class="cart-item-price">${priceLabel(it)} · = ${itemSum(it, qty)} грн</div>
        </div>
        <div class="qty">
          <button data-key="${esc(key)}" data-d="-1" aria-label="Менше">−</button>
          <span class="qty-val">${qtyLabel(it, qty)}</span>
          <button data-key="${esc(key)}" data-d="1" aria-label="Більше">+</button>
        </div>
        <button class="cart-remove" data-remove="${esc(key)}" aria-label="Видалити">${icon('trash')}</button>
      </div>`;
  }).join('') + upsellHtml();

  const hint = shipHint(total);
  const shipMsg = hint
    ? `<div class="ship-progress ${hint.cls}">${icon(hint.cls === 'done' ? 'check' : 'truck')} ${hint.text}</div>`
    : '';
  foot.innerHTML = `
    ${shipMsg}
    <div class="cart-total"><span>Разом</span><span>≈ ${total} грн</span></div>
    <div class="cart-note">Сума орієнтовна. Точну вагу і суму підтвердимо перед відправкою.</div>
    <div class="order-btns">
      <button class="btn btn-red" id="toDelivery">Далі: доставка ${icon('arrow')}</button>
    </div>`;

  if (CFG.minOrder && total < CFG.minOrder) document.getElementById('toDelivery').classList.add('soft-warn');
  document.getElementById('toDelivery').onclick = () => goStep('delivery');

  body.querySelectorAll('.qty button').forEach(b =>
    b.onclick = () => bumpQty(b.dataset.key, Number(b.dataset.d)));
  body.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => {
    const gone = lineItem(b.dataset.remove);
    if (gone) trackItem('remove_from_cart', gone, cart[b.dataset.remove]);
    delete cart[b.dataset.remove];
    saveCart();
    renderCart();
    syncCards();
  });
  body.querySelectorAll('[data-add]').forEach(b => b.onclick = () => {
    const it = findItem(b.dataset.add);
    cart[b.dataset.add] = startQty(it);
    trackItem('add_to_cart', it, cart[b.dataset.add], 'upsell');
    saveCart();
    renderCart();
    syncCards();
  });

}

function renderDeliveryStep(body, foot) {
  const total = cartTotal();
  body.innerHTML = `
    <button class="back-btn" id="toItems">← Назад до кошика</button>
    <div id="cartDelivery"></div>
    <button class="link-btn" id="showPhone">${icon('phone')} Не хочу в месенджер, передзвоніть мені</button>
    <div class="phone-order" id="phoneBox" style="display:none">
      <input type="text" id="nameInput" placeholder="Ваше ім'я" autocomplete="given-name">
      <input type="tel" id="phoneInput" placeholder="+380 __ ___ __ __" autocomplete="tel">
      <label class="consent"><input type="checkbox" id="consent"> Погоджуюсь, щоб мій номер і дані доставки використали для цього замовлення</label>
      <button class="btn btn-dark" id="sendPhone" style="width:100%;justify-content:center">Передзвоніть мені</button>
    </div>`;
  renderDeliveryForm(document.getElementById('cartDelivery'));

  foot.innerHTML = `
    <div class="cart-total"><span>Разом</span><span>≈ ${total} грн</span></div>
    <div class="order-btns">
      <button class="btn btn-red" id="orderTg">${icon('send')} Замовити в Telegram</button>
      <button class="btn btn-viber" id="orderViber">${icon('viber')} Замовити у Viber</button>
    </div>
    <div class="copy-ok" id="copyOk"></div>`;

  if (CFG.minOrder && total < CFG.minOrder) {
    foot.querySelectorAll('.order-btns .btn').forEach(b => b.classList.add('soft-warn'));
  }

  document.getElementById('toItems').onclick = () => goStep('items');
  document.getElementById('orderTg').onclick = () => {
    const text = orderText();
    copyText(text);
    track('begin_checkout', total, { method: 'telegram' });
    track('order_telegram', total);
    window.open(`https://t.me/${TG_USER}?text=${encodeURIComponent(text)}`, '_blank');
  };
  document.getElementById('orderViber').onclick = () => {
    copyText(orderText(), 'Замовлення скопійовано! Вставте його у чат Viber.');
    track('begin_checkout', total, { method: 'viber' });
    track('order_viber', total);
    window.open(VIBER_LINK, '_blank');
  };
  document.getElementById('showPhone').onclick = () => {
    document.getElementById('phoneBox').style.display = 'block';
    const nameInput = document.getElementById('nameInput');
    const phoneInput = document.getElementById('phoneInput');
    if (!nameInput.value) nameInput.value = delivery.name;
    if (!phoneInput.value) phoneInput.value = delivery.phone;
    document.getElementById('phoneInput').focus();
  };
  document.getElementById('sendPhone').onclick = sendLead;
}

async function sendLead() {
  const phone = document.getElementById('phoneInput').value.trim();
  const name = (document.getElementById('nameInput') || {}).value || '';
  const ok = document.getElementById('copyOk');
  const fail = msg => { ok.style.color = 'var(--red)'; ok.textContent = msg; ok.style.display = 'block'; };
  if (phone.replace(/\D/g, '').length < 9) return fail('Вкажіть коректний номер');
  if (!document.getElementById('consent').checked) return fail('Потрібна згода на обробку номера');
  const res = await fetch('/api/lead', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, name: name.trim(), order: orderText(), total: cartTotal() })
  });
  ok.style.color = '#177a34';
  ok.textContent = res.ok ? 'Дякуємо! Ми зателефонуємо найближчим часом.' : 'Помилка, спробуйте месенджер.';
  ok.style.display = 'block';
  if (res.ok) {
    track('order_phone', cartTotal());
    document.getElementById('phoneBox').style.display = 'none';
  }
}

/* ---------- текст замовлення ---------- */

// Номер замовлення + джерело в тексті — інакше замовлення з месенджера
// неможливо звести з рекламним каналом.
function orderId() {
  let id = sessionStorage.getItem('rh_order_id');
  if (!id) {
    id = 'RH-' + Date.now().toString(36).slice(-5).toUpperCase();
    sessionStorage.setItem('rh_order_id', id);
  }
  return id;
}

function saveSource() {
  if (localStorage.getItem('rh_src')) return;
  const p = new URLSearchParams(location.search);
  const utm = ['utm_source', 'utm_medium', 'utm_campaign'].map(k => p.get(k)).filter(Boolean).join('/');
  const ref = document.referrer ? new URL(document.referrer).hostname : '';
  const src = utm || ref;
  if (src) localStorage.setItem('rh_src', src.slice(0, 60));
}

function orderText() {
  let total = 0;
  const lines = Object.keys(cart).map((key, i) => {
    const it = lineItem(key);
    const sum = itemSum(it, cart[key]);
    total += sum;
    return `${i + 1}. ${lineTitle(key)}: ${qtyLabel(it, cart[key])} (${sum} грн)`;
  });
  const src = localStorage.getItem('rh_src');
  return `Привіт! Хочу замовити:\n${lines.join('\n')}\nРазом: ≈ ${total} грн\n${deliveryText()}\nЗамовлення ${orderId()}${src ? ' · ' + src : ''}`;
}

function copyText(text, msg) {
  if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
  if (msg) {
    const ok = document.getElementById('copyOk');
    ok.style.color = '#177a34';
    ok.textContent = msg;
    ok.style.display = 'block';
    setTimeout(() => ok.style.display = 'none', 3500);
  }
}

/* ---------- аналітика ---------- */

// GA4 + Meta Pixel. Стандартні назви подій — інакше в Pixel не збереш аудиторії,
// а в GA4 не буде воронки.
const FB_EVENTS = {
  add_to_cart: 'AddToCart',
  view_item: 'ViewContent',
  view_cart: 'ViewCart',
  begin_checkout: 'InitiateCheckout',
  order_phone: 'Lead',
  search: 'Search'
};

function track(event, value, params) {
  const p = Object.assign({ currency: 'UAH', value: Number(value) || 0 }, params || {});
  if (window.gtag) gtag('event', event, p);
  const fb = FB_EVENTS[event];
  if (window.fbq && fb) fbq('track', fb, { currency: 'UAH', value: p.value });
}

function trackItem(event, it, qty, listName) {
  track(event, itemSum(it, qty), {
    items: [{
      item_name: it.name,
      item_category: it.category || '',
      price: it.price,
      quantity: qty
    }],
    item_list_name: listName || 'catalog'
  });
}

/* ---------- structured data ---------- */

// 109 товарів + FAQ — це готовий SEO-актив, який без розмітки просто лежить.
function injectSchema() {
  const items = allItems().filter(it => it.available);
  const data = [
    {
      '@context': 'https://schema.org',
      '@type': 'Store',
      name: 'Rymsha Hub',
      url: location.origin,
      image: new URL('img/og-image.png', location.href).href,
      description: "М'ясні закуски, джерки, кабаносики, ковбаси, сири та снеки.",
      openingHours: 'Mo-Su 09:00-21:00',
      sameAs: [
        'https://www.instagram.com/rymsha_hub',
        'https://t.me/rymsha_hub',
        'https://www.tiktok.com/@rymsha_hub'
      ]
    },
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      itemListElement: items.slice(0, 100).map((it, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        item: {
          '@type': 'Product',
          name: it.name,
          category: it.category,
          image: it.photo ? new URL(it.photo, location.href).href : undefined,
          offers: {
            '@type': 'Offer',
            price: it.price,
            priceCurrency: 'UAH',
            availability: 'https://schema.org/InStock'
          }
        }
      }))
    }
  ];
  if ((CFG.faq || []).length) {
    data.push({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: CFG.faq.map(f => ({
        '@type': 'Question',
        name: fillVars(f.q),
        acceptedAnswer: { '@type': 'Answer', text: fillVars(f.a) }
      }))
    });
  }
  const el = document.createElement('script');
  el.type = 'application/ld+json';
  el.textContent = JSON.stringify(data);
  document.head.appendChild(el);
}

/* ---------- drawer ---------- */

function openCart() {
  if (Object.keys(cart).length) track('view_cart', cartTotal());
  cartStep = 'items';
  renderCart();
  document.getElementById('drawer').classList.add('open');
  document.getElementById('overlay').classList.add('open');
}

function closeCart() {
  document.getElementById('drawer').classList.remove('open');
  document.getElementById('overlay').classList.remove('open');
}

document.getElementById('cartOpen').onclick = openCart;
document.getElementById('stickyCart').onclick = openCart;
document.getElementById('cartClose').onclick = closeCart;
document.getElementById('itemClose').onclick = closeItem;
document.getElementById('overlay').onclick = () => { closeItem(); closeCart(); };
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (selWrap.classList.contains('open')) { openSort(false); selBtn.focus(); }
  else if (document.getElementById('itemModal').classList.contains('open')) closeItem();
  else closeCart();
});

let searchTimer = null;
document.getElementById('search').oninput = e => {
  query = e.target.value;
  renderCatalog();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    const q = query.trim();
    if (q.length >= 3) track('search', 0, { search_term: q });
  }, 900);
};

document.getElementById('shareBtn').onclick = async () => {
  const url = location.href;
  const data = { title: 'Rymsha Hub', text: 'М\'ясні закуски, джерки, ковбаси та сири', url };
  if (navigator.share) {
    try { await navigator.share(data); return; } catch (e) { return; }
  }
  if (navigator.clipboard) await navigator.clipboard.writeText(url).catch(() => {});
  const btn = document.getElementById('shareBtn');
  const old = btn.innerHTML;
  btn.innerHTML = icon('check') + ' Посилання скопійовано';
  setTimeout(() => { btn.innerHTML = old; }, 2200);
};

document.getElementById('chips').addEventListener('scroll', updateChipsNav, { passive: true });
window.addEventListener('resize', updateChipsNav);
document.getElementById('chipsPrev').onclick = () =>
  document.getElementById('chips').scrollBy({ left: -220, behavior: 'smooth' });
document.getElementById('chipsNext').onclick = () =>
  document.getElementById('chips').scrollBy({ left: 220, behavior: 'smooth' });

// Підсвітка в шапці має означати «ви тут». Раніше «Каталог» був позначений
// активним у розмітці намертво — тобто не означав нічого.
const NAV_SECTIONS = ['boxes', 'handoff', 'catalog'];

function updateNav() {
  const y = window.scrollY + 120;
  let cur = null;
  for (const id of NAV_SECTIONS) {
    const el = document.getElementById(id);
    if (el && el.getBoundingClientRect().top + window.scrollY <= y) cur = id;
  }
  document.querySelectorAll('.nav-link').forEach(a =>
    a.classList.toggle('active', !!cur && a.getAttribute('href') === '#' + cur));
}

const toTop = document.getElementById('toTop');
toTop.onclick = () => window.scrollTo({ top: 0, behavior: 'smooth' });

let navTick = false;
window.addEventListener('scroll', () => {
  toTop.classList.toggle('show', window.scrollY > 900);
  if (navTick) return;
  navTick = true;
  requestAnimationFrame(() => { updateNav(); navTick = false; });
}, { passive: true });

saveSource();
load();
