(function () {
  var RECOVERY_KEY = 'ekklesia_boot_recovery_ts';
  var COOLDOWN_MS = 30000;
  var recovering = false;

  function clearSwAndCaches() {
    var tasks = [];
    if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistrations) {
      tasks.push(
        navigator.serviceWorker
          .getRegistrations()
          .then(function (regs) {
            return Promise.all(
              regs.map(function (reg) {
                return reg.unregister().catch(function () {});
              })
            );
          })
          .catch(function () {})
      );
    }
    if ('caches' in window && window.caches.keys) {
      tasks.push(
        window.caches
          .keys()
          .then(function (names) {
            return Promise.all(
              names.map(function (name) {
                return window.caches.delete(name).catch(function () {});
              })
            );
          })
          .catch(function () {})
      );
    }
    return Promise.all(tasks);
  }

  function showManualFallback() {
    var root = document.getElementById('root');
    if (!root || window.__EKKLESIA_APP_MOUNTED__ || root.childNodes.length > 0) return;

    var wrapper = document.createElement('div');
    wrapper.style.cssText =
      'min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#0f172a;color:#f8fafc;font-family:system-ui,-apple-system,sans-serif;';

    var card = document.createElement('div');
    card.style.cssText =
      'max-width:420px;width:100%;background:#1e293b;border:1px solid #334155;border-radius:16px;padding:24px;text-align:center;';

    var title = document.createElement('h1');
    title.textContent = 'Ekklesia Tesorería';
    title.style.cssText = 'font-size:18px;font-weight:700;margin:0 0 8px 0;color:#ffffff;';

    var desc = document.createElement('p');
    desc.textContent =
      'Se detectó una actualización pendiente o caché desactualizada en este navegador. Tus datos en la nube están seguros.';
    desc.style.cssText = 'font-size:13px;line-height:1.5;color:#cbd5e1;margin:0 0 18px 0;';

    var btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Limpiar caché y recargar';
    btn.style.cssText =
      'width:100%;padding:12px 16px;border:none;border-radius:10px;background:#f59e0b;color:#0f172a;font-weight:700;font-size:14px;cursor:pointer;';
    btn.onclick = function () {
      btn.disabled = true;
      btn.textContent = 'Restaurando...';
      clearSwAndCaches().finally(function () {
        try {
          sessionStorage.removeItem(RECOVERY_KEY);
        } catch (e) {}
        window.location.reload();
      });
    };

    card.appendChild(title);
    card.appendChild(desc);
    card.appendChild(btn);
    wrapper.appendChild(card);
    root.appendChild(wrapper);
  }

  function triggerBootRecovery() {
    if (window.__EKKLESIA_APP_MOUNTED__ || recovering) return;
    recovering = true;

    var canAutoReload = false;
    try {
      var last = Number(sessionStorage.getItem(RECOVERY_KEY) || '0');
      if (!last || Date.now() - last >= COOLDOWN_MS) {
        sessionStorage.setItem(RECOVERY_KEY, String(Date.now()));
        canAutoReload = true;
      }
    } catch (e) {
      canAutoReload = false;
    }

    if (canAutoReload) {
      clearSwAndCaches().finally(function () {
        var url = new URL(window.location.href);
        url.searchParams.set('_r', String(Date.now()));
        window.location.replace(url.toString());
      });
    } else {
      showManualFallback();
    }
  }

  window.addEventListener(
    'error',
    function (event) {
      var target = event && event.target;
      if (!target || window.__EKKLESIA_APP_MOUNTED__) return;
      var tag = target.tagName;
      if (tag === 'SCRIPT' || tag === 'LINK') {
        triggerBootRecovery();
      }
    },
    true
  );

  window.setTimeout(function () {
    if (!window.__EKKLESIA_APP_MOUNTED__) {
      var root = document.getElementById('root');
      if (root && root.childNodes.length === 0) {
        triggerBootRecovery();
      }
    }
  }, 7000);
})();
