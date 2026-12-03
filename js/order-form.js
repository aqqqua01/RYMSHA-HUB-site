const delivery = { zone: 'ua', name: '', phone: '', city: '', branch: '', country: '', carrier: '', abroadCity: '' };
let carrierGroups = null;
let carriersFailed = false;
let openPick = '';

async function loadCarriers() {
  try {
    const r = await fetch('api/carriers.json');
    if (!r.ok) throw new Error();
    carrierGroups = (await r.json()).groups || [];
  } catch (e) {
    carriersFailed = true;
  }
}

function currentGroup() {
  return (carrierGroups || []).find(g => g.country === delivery.country) || null;
}

function currentCarrier() {
  const group = currentGroup();
  return group && delivery.carrier !== '' ? group.carriers[Number(delivery.carrier)] || null : null;
}

function deliveryText() {
  const value = key => delivery[key].trim();
  const who = [value('name'), value('phone')].filter(Boolean).join(', ');
  const person = who ? 'Отримувач: ' + who : '';

  if (delivery.zone === 'ua') {
    const to = [value('city'), value('branch') ? 'відділення/поштомат ' + value('branch') : ''].filter(Boolean).join(', ');
    if (!to && !person) return 'Доставка: адресу уточнимо';
    return ['Доставка: Нова Пошта, ' + (to || 'відділення уточнимо'), person].filter(Boolean).join('\n');
  }

  const carrier = currentCarrier();
  return [
    'Доставка: Європа' + (delivery.country ? ', ' + delivery.country : ', країну уточнимо'),
    value('abroadCity') ? 'Моє місто: ' + value('abroadCity') : '',
    carrier ? 'Перевізник: ' + carrier.name : 'Перевізника уточнимо',
    carrier ? 'Відправити на: ' + carrier.address : '',
    person
  ].filter(Boolean).join('\n');
}

function fieldHtml(key, label, type, auto) {
  return `<label class="dl-field"><span>${label}</span>
    <input type="${type}" data-field="${key}" value="${esc(delivery[key])}" autocomplete="${auto}" maxlength="80"></label>`;
}

function pickHtml(key, label, shown, options) {
  const open = openPick === key;
  return `
    <div class="dl-field"><span>${label}</span>
      <button type="button" class="dl-pick ${open ? 'open' : ''}" data-open-pick="${key}" aria-expanded="${open}">
        <span>${shown ? esc(shown) : 'Обрати'}</span>${icon('chevron')}
      </button>
      ${open ? `<div class="dl-list">${options.map(o =>
        `<button type="button" data-pick="${key}" data-value="${esc(o.value)}">${esc(o.label)}</button>`).join('')}</div>` : ''}
    </div>`;
}

function europeHtml() {
  if (carriersFailed) return '<p class="dl-note">Не вдалося завантажити перевізників, уточнимо в чаті.</p>';
  if (!carrierGroups) return '<p class="dl-note">Завантажуємо перевізників…</p>';
  const group = currentGroup();
  const carrier = currentCarrier();
  return `
    ${pickHtml('country', 'Країна', delivery.country, carrierGroups.map(g => ({ value: g.country, label: g.country })))}
    ${group ? pickHtml('carrier', 'Перевізник', carrier && carrier.name,
      group.carriers.map((c, i) => ({ value: String(i), label: c.name + ': ' + c.cities }))) : ''}
    ${carrier ? `<p class="dl-note">${esc(carrier.cities)}${carrier.schedule ? '<br>' + esc(carrier.schedule) : ''}</p>` : ''}
    ${fieldHtml('abroadCity', 'Ваше місто там', 'text', 'off')}`;
}

function renderDeliveryForm(el) {
  const ua = delivery.zone === 'ua';
  el.innerHTML = `
    <div class="dl">
      <div class="dl-title">Куди доставити?</div>
      <p class="dl-note">Необов'язково: що не заповните, уточнимо в чаті.</p>
      <div class="dl-zones">
        <button type="button" class="chip ${ua ? 'active' : ''}" data-zone="ua" aria-pressed="${ua}">Україна</button>
        <button type="button" class="chip ${ua ? '' : 'active'}" data-zone="eu" aria-pressed="${!ua}">Європа</button>
      </div>
      ${fieldHtml('name', "Ім'я та прізвище", 'text', 'name')}
      ${fieldHtml('phone', 'Телефон', 'tel', 'tel')}
      ${ua
        ? fieldHtml('city', 'Місто', 'text', 'address-level2') + fieldHtml('branch', 'Відділення або поштомат №', 'text', 'off')
        : europeHtml()}
    </div>`;

  el.querySelectorAll('[data-field]').forEach(input =>
    input.oninput = () => { delivery[input.dataset.field] = input.value; });

  el.querySelectorAll('[data-zone]').forEach(b => b.onclick = () => {
    delivery.zone = b.dataset.zone;
    openPick = '';
    renderDeliveryForm(el);
    if (delivery.zone === 'eu' && !carrierGroups) {
      carriersFailed = false;
      loadCarriers().then(() => renderDeliveryForm(el));
    }
  });

  el.querySelectorAll('[data-open-pick]').forEach(b => b.onclick = e => {
    e.stopPropagation();
    const key = b.dataset.openPick;
    openPick = openPick === key ? '' : key;
    renderDeliveryForm(el);
    el.querySelector(`[data-open-pick="${key}"]`).focus({ preventScroll: true });
  });

  el.querySelectorAll('[data-pick]').forEach(b => b.onclick = e => {
    e.stopPropagation();
    const key = b.dataset.pick;
    delivery[key] = b.dataset.value;
    if (key === 'country') {
      const group = currentGroup();
      delivery.carrier = group && group.carriers.length === 1 ? '0' : '';
    }
    openPick = '';
    renderDeliveryForm(el);
    el.querySelector(`[data-open-pick="${key}"]`).focus({ preventScroll: true });
  });
}
