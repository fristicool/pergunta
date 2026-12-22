(function () {
  'use strict';

  var MESSAGE_SOURCE = 'pergunta-embed';
  var STYLE_ID = 'pergunta-embed-styles';
  var DEFAULT_MIN_HEIGHT = 480;

  var scriptEl = document.currentScript;
  var defaultBaseUrl = window.location.origin;
  if (scriptEl && scriptEl.src) {
    try {
      defaultBaseUrl = new URL(scriptEl.src).origin;
    } catch (_e) {
      // keep window.location.origin fallback
    }
  }

  var activeOverlay = null;
  var listeners = {};
  var idCounter = 0;

  function nextEmbedId() {
    idCounter += 1;
    return 'pg-' + Date.now().toString(36) + '-' + idCounter.toString(36);
  }

  function normalizeBaseUrl(raw) {
    var base = String(raw || defaultBaseUrl || '').replace(/\/+$/, '');
    return base || window.location.origin;
  }

  function getOrigin(urlStr) {
    try {
      return new URL(urlStr, window.location.href).origin;
    } catch (_e) {
      return '';
    }
  }

  function resolveTheme(theme) {
    if (theme === 'light' || theme === 'dark') {
      return theme;
    }
    try {
      var root = document.documentElement;
      if (root && (root.classList.contains('dark') || root.getAttribute('data-theme') === 'dark')) {
        return 'dark';
      }
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
        return 'dark';
      }
    } catch (_e) {
      // ignore matchMedia errors
    }
    return 'light';
  }

  function buildIframeSrc(options, embedId) {
    var base = normalizeBaseUrl(options.baseUrl);
    var slug = encodeURIComponent(String(options.slug || '').trim());
    var params = new URLSearchParams();
    params.set('embed', '1');
    params.set('embedId', embedId);

    var resolvedTheme = resolveTheme(options.theme || 'auto');
    if (resolvedTheme === 'light' || resolvedTheme === 'dark') {
      params.set('theme', resolvedTheme);
    }
    if (options.transparent) {
      params.set('transparent', '1');
    }

    if (options.prefill && typeof options.prefill === 'object') {
      var keys = Object.keys(options.prefill);
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        var val = options.prefill[key];
        if (key && val !== undefined && val !== null && String(val) !== '') {
          params.append(key, String(val));
        }
      }
    }

    return base + '/f/' + slug + '?' + params.toString();
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = [
      '.pg-embed-overlay{position:fixed;inset:0;z-index:2147483000;display:flex;background:rgba(25,25,25,.52);backdrop-filter:blur(3px);opacity:0;transition:opacity 180ms ease;}',
      '.pg-embed-overlay[data-open="true"]{opacity:1;}',
      '.pg-embed-overlay[data-mode="popup"]{align-items:center;justify-content:center;padding:16px;}',
      '.pg-embed-overlay[data-mode="drawer"]{align-items:stretch;justify-content:flex-end;padding:0;}',
      '.pg-embed-panel{position:relative;background:#ffffff;display:flex;flex-direction:column;overflow:hidden;box-shadow:0 24px 64px rgba(0,0,0,.22);transition:transform 200ms cubic-bezier(.16,1,.3,1);}',
      '.pg-embed-panel[data-theme="dark"]{background:#191919;}',
      '.pg-embed-overlay[data-mode="popup"] .pg-embed-panel{width:100%;max-width:680px;height:min(86vh,760px);border-radius:14px;transform:translateY(10px) scale(.985);}',
      '.pg-embed-overlay[data-mode="popup"][data-open="true"] .pg-embed-panel{transform:translateY(0) scale(1);}',
      '.pg-embed-overlay[data-mode="drawer"] .pg-embed-panel{width:100%;max-width:560px;height:100%;border-radius:0;transform:translateX(28px);}',
      '.pg-embed-overlay[data-mode="drawer"][data-open="true"] .pg-embed-panel{transform:translateX(0);}',
      '.pg-embed-close{position:absolute;top:12px;right:12px;z-index:2;width:32px;height:32px;border-radius:9999px;border:1px solid rgba(25,25,25,.12);background:rgba(255,255,255,.92);color:#191919;font-size:18px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0;}',
      '.pg-embed-panel[data-theme="dark"] .pg-embed-close{border-color:rgba(255,255,255,.16);background:rgba(32,32,32,.92);color:#f5f5f4;}',
      '.pg-embed-close:hover{opacity:.85;}',
      '.pg-embed-iframe{width:100%;border:0;display:block;background:transparent;}',
    ].join('');
    document.head.appendChild(style);
  }

  function handleMessage(event) {
    var data = event.data;
    if (!data || typeof data !== 'object' || data.source !== MESSAGE_SOURCE) {
      return;
    }
    var embedId = data.embedId;
    var entry = embedId ? listeners[embedId] : null;
    if (!entry) return;

    if (entry.expectedOrigin && event.origin !== entry.expectedOrigin) {
      return;
    }

    if (data.type === 'pergunta:resize') {
      if (entry.mode === 'inline' && entry.iframe) {
        var nextHeight = Number(data.height);
        if (isFinite(nextHeight) && nextHeight > 0) {
          var clamped = Math.max(entry.minHeight, Math.ceil(nextHeight));
          entry.iframe.style.height = clamped + 'px';
        }
      }
      return;
    }

    if (data.type === 'pergunta:ready' && typeof entry.onReady === 'function') {
      entry.onReady({
        formId: data.formId,
        slug: data.slug,
        totalSteps: data.totalSteps,
      });
      return;
    }

    if (data.type === 'pergunta:stepChange' && typeof entry.onStepChange === 'function') {
      entry.onStepChange({
        fromStep: data.fromStep,
        toStep: data.toStep,
        totalSteps: data.totalSteps,
      });
      return;
    }

    if (data.type === 'pergunta:submit' && typeof entry.onSubmit === 'function') {
      entry.onSubmit({
        submissionId: data.submissionId,
        slug: data.slug,
        output: data.output,
      });
      return;
    }

    if (data.type === 'pergunta:close') {
      if (entry.mode === 'popup' || entry.mode === 'drawer') {
        closeOverlay();
      }
    }
  }

  window.addEventListener('message', handleMessage);

  function mount(containerOrSelector, options) {
    if (!options || !options.slug) {
      throw new Error('Pergunta.mount requires { slug }');
    }
    var container =
      typeof containerOrSelector === 'string'
        ? document.querySelector(containerOrSelector)
        : containerOrSelector;
    if (!container) {
      throw new Error('Pergunta.mount target element not found');
    }

    injectStyles();
    var embedId = nextEmbedId();
    var minHeight = Number(options.minHeight) > 0 ? Number(options.minHeight) : DEFAULT_MIN_HEIGHT;
    var src = buildIframeSrc(options, embedId);

    var iframe = document.createElement('iframe');
    iframe.className = 'pg-embed-iframe';
    iframe.src = src;
    iframe.title = options.title || 'Pergunta form';
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('allow', 'clipboard-write');
    iframe.setAttribute('loading', 'lazy');
    iframe.style.height = minHeight + 'px';
    iframe.style.colorScheme = resolveTheme(options.theme || 'auto');

    container.innerHTML = '';
    container.appendChild(iframe);

    listeners[embedId] = {
      mode: 'inline',
      iframe: iframe,
      minHeight: minHeight,
      expectedOrigin: getOrigin(src),
      onReady: options.onReady,
      onStepChange: options.onStepChange,
      onSubmit: options.onSubmit,
    };

    return {
      embedId: embedId,
      iframe: iframe,
      destroy: function () {
        delete listeners[embedId];
        if (iframe.parentNode) {
          iframe.parentNode.removeChild(iframe);
        }
      },
    };
  }

  function closeOverlay() {
    if (!activeOverlay) return;
    var current = activeOverlay;
    activeOverlay = null;

    delete listeners[current.embedId];
    document.removeEventListener('keydown', current.onKeyDown);
    document.body.style.overflow = current.prevOverflow;

    current.overlay.setAttribute('data-open', 'false');
    setTimeout(function () {
      if (current.overlay.parentNode) {
        current.overlay.parentNode.removeChild(current.overlay);
      }
    }, 180);

    if (typeof current.onClose === 'function') {
      current.onClose();
    }
  }

  function openOverlay(mode, options) {
    if (!options || !options.slug) {
      throw new Error('Pergunta.' + (mode === 'drawer' ? 'openDrawer' : 'openPopup') + ' requires { slug }');
    }
    if (activeOverlay) {
      closeOverlay();
    }

    injectStyles();
    var embedId = nextEmbedId();
    var resolvedTheme = resolveTheme(options.theme || 'auto');
    var src = buildIframeSrc(options, embedId);

    var overlay = document.createElement('div');
    overlay.className = 'pg-embed-overlay';
    overlay.setAttribute('data-mode', mode);
    overlay.setAttribute('data-open', 'false');

    var panel = document.createElement('div');
    panel.className = 'pg-embed-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-label', options.title || 'Pergunta form');
    panel.setAttribute('data-theme', resolvedTheme);

    var closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'pg-embed-close';
    closeBtn.setAttribute('aria-label', 'Close form');
    closeBtn.innerHTML = '&times;';
    closeBtn.addEventListener('click', closeOverlay);

    var iframe = document.createElement('iframe');
    iframe.className = 'pg-embed-iframe';
    iframe.src = src;
    iframe.title = options.title || 'Pergunta form';
    iframe.setAttribute('frameborder', '0');
    iframe.setAttribute('allow', 'clipboard-write');
    iframe.style.height = '100%';
    iframe.style.flex = '1 1 auto';
    iframe.style.colorScheme = resolvedTheme;

    panel.appendChild(closeBtn);
    panel.appendChild(iframe);
    overlay.appendChild(panel);

    overlay.addEventListener('click', function (ev) {
      if (ev.target === overlay) {
        closeOverlay();
      }
    });

    var onKeyDown = function (ev) {
      if (ev.key === 'Escape') {
        closeOverlay();
      }
    };

    var prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    document.body.appendChild(overlay);

    window.requestAnimationFrame(function () {
      overlay.setAttribute('data-open', 'true');
    });

    listeners[embedId] = {
      mode: mode,
      iframe: iframe,
      minHeight: DEFAULT_MIN_HEIGHT,
      expectedOrigin: getOrigin(src),
      onReady: options.onReady,
      onStepChange: options.onStepChange,
      onSubmit: options.onSubmit,
    };

    activeOverlay = {
      embedId: embedId,
      overlay: overlay,
      onKeyDown: onKeyDown,
      prevOverflow: prevOverflow,
      onClose: options.onClose,
    };

    return {
      embedId: embedId,
      iframe: iframe,
      close: closeOverlay,
    };
  }

  function parsePrefillAttr(raw) {
    if (!raw) return undefined;
    try {
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : undefined;
    } catch (_e) {
      return undefined;
    }
  }

  function init() {
    var inlineNodes = document.querySelectorAll('[data-pergunta-form]');
    for (var i = 0; i < inlineNodes.length; i++) {
      var el = inlineNodes[i];
      if (el.getAttribute('data-pergunta-bound') === '1') continue;
      var slug = el.getAttribute('data-pergunta-form');
      if (!slug) continue;
      el.setAttribute('data-pergunta-bound', '1');
      mount(el, {
        slug: slug,
        baseUrl: el.getAttribute('data-pergunta-base-url') || defaultBaseUrl,
        theme: el.getAttribute('data-pergunta-theme') || 'auto',
        transparent: el.getAttribute('data-pergunta-transparent') === 'true',
        minHeight: Number(el.getAttribute('data-pergunta-min-height')) || DEFAULT_MIN_HEIGHT,
        prefill: parsePrefillAttr(el.getAttribute('data-pergunta-prefill')),
        title: el.getAttribute('data-pergunta-title') || undefined,
      });
    }

    var triggers = document.querySelectorAll('[data-pergunta-open]');
    for (var j = 0; j < triggers.length; j++) {
      var btn = triggers[j];
      if (btn.getAttribute('data-pergunta-bound') === '1') continue;
      btn.setAttribute('data-pergunta-bound', '1');
      btn.addEventListener('click', (function (target) {
        return function (ev) {
          ev.preventDefault();
          var targetSlug = target.getAttribute('data-pergunta-open');
          if (!targetSlug) return;
          var targetMode = target.getAttribute('data-pergunta-mode') === 'drawer' ? 'drawer' : 'popup';
          openOverlay(targetMode, {
            slug: targetSlug,
            baseUrl: target.getAttribute('data-pergunta-base-url') || defaultBaseUrl,
            theme: target.getAttribute('data-pergunta-theme') || 'auto',
            transparent: target.getAttribute('data-pergunta-transparent') === 'true',
            prefill: parsePrefillAttr(target.getAttribute('data-pergunta-prefill')),
            title: target.getAttribute('data-pergunta-title') || undefined,
          });
        };
      })(btn));
    }
  }

  window.Pergunta = {
    mount: mount,
    openPopup: function (options) {
      return openOverlay('popup', options);
    },
    openDrawer: function (options) {
      return openOverlay('drawer', options);
    },
    close: closeOverlay,
    init: init,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
