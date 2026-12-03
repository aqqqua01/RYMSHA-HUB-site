(function () {
  const burger = document.getElementById('burger');
  const menu = document.getElementById('mobileMenu');
  const backdrop = document.getElementById('menuBackdrop');
  const use = burger.querySelector('use');
  const cartBtn = document.getElementById('cartOpen');

  function setMenu(open) {
    menu.classList.toggle('open', open);
    backdrop.classList.toggle('open', open);
    burger.setAttribute('aria-expanded', String(open));
    burger.setAttribute('aria-label', open ? 'Закрити меню' : 'Меню');
    use.setAttribute('href', open ? '#i-close' : '#i-menu');
  }

  burger.onclick = () => setMenu(!menu.classList.contains('open'));
  backdrop.onclick = () => setMenu(false);
  menu.onclick = e => { if (e.target.closest('a')) setMenu(false); };
  if (cartBtn) cartBtn.addEventListener('click', () => setMenu(false));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
  window.matchMedia('(min-width: 761px)').addEventListener('change', e => { if (e.matches) setMenu(false); });
})();
