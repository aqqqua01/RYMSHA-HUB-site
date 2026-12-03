let CARRIERS = null;

async function load() {
  const res = await fetch('api/carriers.json');
  CARRIERS = await res.json();
  document.getElementById('disclaimer').innerHTML = icon('warn') + ' ' + CARRIERS.disclaimer;
  render('');
}

function carrierHtml(c) {
  return `
    <div class="carrier">
      <div class="carrier-name">${c.name}</div>
      <div class="carrier-cities">${c.cities}</div>
      ${c.price ? `<span class="price-tag">${c.price}</span>` : ''}
      <div class="carrier-meta">
        ${c.schedule ? `<span>${icon('calendar')} ${c.schedule}</span>` : ''}
        <span>${icon('box')} Адреса відправки: <b>${c.address}</b></span>
      </div>
      <div class="phone-row">
        ${c.phones.map(p => `<a class="phone-pill" href="tel:${p.replace(/\s/g, '')}">${icon('phone')} ${p}</a>`).join('')}
      </div>
    </div>`;
}

function render(q) {
  const body = document.getElementById('carriersBody');
  q = q.trim().toLowerCase();
  let html = '';
  for (const g of CARRIERS.groups) {
    const matches = q
      ? g.carriers.filter(c =>
          g.country.toLowerCase().includes(q) ||
          c.cities.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q))
      : g.carriers;
    if (!matches.length) continue;
    html += `
      <div class="country ${q ? 'open' : ''}">
        <button class="country-head">
          ${icon('globe', 'ico-red')} ${g.country}
          <span class="count">${matches.length} перевізн.</span>
          <span class="arrow">${icon('chevron')}</span>
        </button>
        <div class="country-body">${matches.map(carrierHtml).join('')}</div>
      </div>`;
  }
  body.innerHTML = html || `<p class="empty-note">${icon('empty', 'ico-lg')}<br>Нічого не знайдено. Спробуйте інше місто або напишіть нам, підкажемо.</p>`;
  body.querySelectorAll('.country-head').forEach(b =>
    b.onclick = () => b.parentElement.classList.toggle('open'));
}

document.getElementById('citySearch').oninput = e => render(e.target.value);
load();
