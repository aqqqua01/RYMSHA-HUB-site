fetch('api/settings.json')
  .then(r => r.json())
  .then(s => {
    if (s.gaId) {
      const el = document.createElement('script');
      el.async = true;
      el.src = 'https://www.googletagmanager.com/gtag/js?id=' + s.gaId;
      document.head.appendChild(el);
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { dataLayer.push(arguments); };
      gtag('js', new Date());
      gtag('config', s.gaId);
    }
    if (s.fbPixelId) {
      !function (f, b, e, v, n, t, s2) {
        if (f.fbq) return;
        n = f.fbq = function () {
          n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
        };
        if (!f._fbq) f._fbq = n;
        n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = [];
        t = b.createElement(e); t.async = !0; t.src = v;
        s2 = b.getElementsByTagName(e)[0]; s2.parentNode.insertBefore(t, s2);
      }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      fbq('init', s.fbPixelId);
      fbq('track', 'PageView');
    }
  })
  .catch(() => {});
