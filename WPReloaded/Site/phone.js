// Runs before YouTube's own scripts on every page.
// YouTube serves the version it made for old iPhones. This fills the gaps between that iPhone's browser and
// Edge 15, the web engine of Windows 10 Mobile. Each part checks first, so a feature the engine has is left alone.
(function () {
  'use strict';
  if (window.wprFixes) return;

  // ---- New or old. The engine keeps every page the app has written, and on Back or a reload it runs that copy again,
  // however much has changed since then. The storage remembers which copies have run, so the app can replace an old one.
  window.wprFixes = 'new';
  try {
    if (sessionStorage.getItem('wpr-%COPY%')) window.wprFixes = 'old';
    sessionStorage.setItem('wpr-%COPY%', '1');
  } catch (e) { }

  var slice = Array.prototype.slice;
  function add(target, name, value) {
    if (target && !(name in target)) Object.defineProperty(target, name, { value: value, writable: true, configurable: true });
  }
  function addGetter(target, name, get, set) {
    if (target && !(name in target)) Object.defineProperty(target, name, { get: get, set: set, configurable: true, enumerable: true });
  }

  // ---- The browser name. The page was requested under this name, and its scripts must see the same one.
  var browserName = '%BROWSER%';
  if (navigator.userAgent !== browserName) {
    [['userAgent', browserName], ['appVersion', browserName.replace('Mozilla/', '')]].forEach(function (p) {
      Object.defineProperty(Navigator.prototype, p[0], { get: function () { return p[1]; }, configurable: true, enumerable: true });
    });
  }

  // ---- The encoding. A page written by the app would otherwise count as Western European, which spoils other letters in links.
  if (!/^utf-8$/i.test(document.characterSet)) try { document.charset = 'utf-8'; } catch (e) { }

  // ---- Cameras and microphones. The app has none. The engine can hang when it is asked for the list.
  if (window.MediaDevices) MediaDevices.prototype.enumerateDevices = function () { return Promise.resolve([]); };

  // ---- Event listener options. Edge 15 reads { passive: true } as "true", which reverses the order of events.
  var optionsWork = false;
  try {
    window.addEventListener('wpr', null, Object.defineProperty({}, 'once', { get: function () { optionsWork = true; return false; } }));
  } catch (e) { }
  if (!optionsWork) {
    var nativeAdd = EventTarget.prototype.addEventListener, nativeRemove = EventTarget.prototype.removeEventListener;
    var onceWrappers = new WeakMap();
    var isCapture = function (o) { return !!(o && typeof o === 'object' ? o.capture : o); };
    EventTarget.prototype.addEventListener = function (type, listener, options) {
      var target = this || window, capture = isCapture(options), used = listener;
      if (listener && options && typeof options === 'object' && options.once) {
        var known = onceWrappers.get(listener);
        if (!known) onceWrappers.set(listener, known = []);
        if (known.some(function (k) { return k.target === target && k.type === type && k.capture === capture; })) return;
        var entry = { target: target, type: type, capture: capture, run: function (event) {
          target.removeEventListener(type, listener, capture);
          if (typeof listener === 'function') return listener.call(this, event);
          return listener.handleEvent(event);
        } };
        known.push(entry);
        used = entry.run;
      }
      return nativeAdd.call(target, type, used, capture);
    };
    EventTarget.prototype.removeEventListener = function (type, listener, options) {
      var target = this || window, capture = isCapture(options), known = listener && onceWrappers.get(listener);
      if (known) for (var i = known.length - 1; i >= 0; i--) {
        var k = known[i];
        if (k.target === target && k.type === type && k.capture === capture) {
          known.splice(i, 1);
          nativeRemove.call(target, type, k.run, capture);
        }
      }
      return nativeRemove.call(target, type, listener, capture);
    };
  }
  if (window.MediaQueryList && !('addEventListener' in MediaQueryList.prototype)) {
    MediaQueryList.prototype.addEventListener = function (type, listener) { if (type === 'change') this.addListener(listener); };
    MediaQueryList.prototype.removeEventListener = function (type, listener) { if (type === 'change') this.removeListener(listener); };
  }

  // ---- Touch events, which YouTube uses for swiping and seeking. Only for an engine that doesn't send them itself.
  if (!('ontouchstart' in window)) {
    var fingers = {}, quietUntil = 0;
    var touchList = function (list) { list.item = function (i) { return list[i] || null; }; return list; };
    var sendTouch = function (type, pointer) {
      var finger = fingers[pointer.pointerId];
      if (!finger) return;
      ['clientX', 'clientY', 'pageX', 'pageY', 'screenX', 'screenY'].forEach(function (k) { finger[k] = pointer[k]; });
      var over = type === 'touchend' || type === 'touchcancel';
      if (over) delete fingers[pointer.pointerId];
      var all = Object.keys(fingers).map(function (id) { return fingers[id]; });
      var event = new Event(type, { bubbles: true, cancelable: type !== 'touchcancel' });
      event.touches = touchList(all);
      event.targetTouches = touchList(all.filter(function (f) { return f.target === finger.target; }));
      event.changedTouches = touchList([finger]);
      finger.target.dispatchEvent(event);
      // A page that has dealt with the touch itself doesn't want the click that normally follows.
      if (event.defaultPrevented && type !== 'touchmove') quietUntil = Date.now() + 500;
    };
    window.addEventListener('pointerdown', function (event) {
      if (event.pointerType !== 'touch') return;
      quietUntil = 0;
      fingers[event.pointerId] = { identifier: event.pointerId, target: event.target, radiusX: 1, radiusY: 1, force: 1 };
      sendTouch('touchstart', event);
    }, true);
    window.addEventListener('pointermove', function (event) { sendTouch('touchmove', event); }, true);
    window.addEventListener('pointerup', function (event) { sendTouch('touchend', event); }, true);
    window.addEventListener('pointercancel', function (event) { sendTouch('touchcancel', event); }, true);
    ['mousedown', 'mouseup', 'click'].forEach(function (type) {
      window.addEventListener(type, function (event) {
        if (event.isTrusted && Date.now() < quietUntil) { event.preventDefault(); event.stopImmediatePropagation(); }
      }, true);
    });
  }

  // ---- Adding, moving and finding elements
  function toNode(items) {
    if (items.length === 1 && items[0] instanceof Node) return items[0];
    var f = document.createDocumentFragment();
    slice.call(items).forEach(function (n) { f.appendChild(n instanceof Node ? n : document.createTextNode(String(n))); });
    return f;
  }
  [Element, Document, DocumentFragment].forEach(function (C) {
    add(C.prototype, 'append', function append() { this.appendChild(toNode(arguments)); });
    add(C.prototype, 'prepend', function prepend() { this.insertBefore(toNode(arguments), this.firstChild); });
    addGetter(C.prototype, 'children', function () { return slice.call(this.childNodes).filter(function (n) { return n.nodeType === 1; }); });
    addGetter(C.prototype, 'firstElementChild', function () { return this.children[0] || null; });
    addGetter(C.prototype, 'lastElementChild', function () { var c = this.children; return c[c.length - 1] || null; });
    addGetter(C.prototype, 'childElementCount', function () { return this.children.length; });
  });
  add(DocumentFragment.prototype, 'getElementById', function (id) {
    return slice.call(this.querySelectorAll('[id]')).filter(function (n) { return n.id === id; })[0] || null;
  });
  [Element, CharacterData].forEach(function (C) {
    add(C.prototype, 'before', function before() { if (this.parentNode) this.parentNode.insertBefore(toNode(arguments), this); });
    add(C.prototype, 'after', function after() { if (this.parentNode) this.parentNode.insertBefore(toNode(arguments), this.nextSibling); });
    add(C.prototype, 'replaceWith', function replaceWith() { if (this.parentNode) this.parentNode.replaceChild(toNode(arguments), this); });
    addGetter(C.prototype, 'nextElementSibling', function () { var n = this; while ((n = n.nextSibling) && n.nodeType !== 1); return n; });
    addGetter(C.prototype, 'previousElementSibling', function () { var n = this; while ((n = n.previousSibling) && n.nodeType !== 1); return n; });
  });
  [Element, Document, DocumentFragment].forEach(function (C) {
    add(C.prototype, 'replaceChildren', function () { var n = toNode(arguments); while (this.firstChild) this.removeChild(this.firstChild); this.appendChild(n); });
  });
  add(Element.prototype, 'getAttributeNames', function () { return slice.call(this.attributes).map(function (a) { return a.name; }); });
  add(Element.prototype, 'toggleAttribute', function (name, force) {
    var on = force === undefined ? !this.hasAttribute(name) : !!force;
    if (on) { if (!this.hasAttribute(name)) this.setAttribute(name, ''); } else this.removeAttribute(name);
    return on;
  });
  addGetter(Node.prototype, 'isConnected', function () { var d = this.ownerDocument || this; return d === this || d.documentElement === this || d.contains && d.contains(this) || !!(d.documentElement && d.documentElement.contains(this)); });
  add(Node.prototype, 'getRootNode', function () { var n = this; while (n.parentNode) n = n.parentNode; return n; });
  add(Event.prototype, 'composedPath', function () {
    var path = [], n = this.target;
    while (n) { path.push(n); n = n.parentNode || (n === document ? window : null); }
    return path;
  });
  // Icons are drawn as SVG, which in Edge 15 misses some things ordinary elements have.
  ['classList', 'dataset', 'getElementsByClassName', 'insertAdjacentElement', 'insertAdjacentHTML', 'insertAdjacentText'].forEach(function (name) {
    if (name in SVGElement.prototype) return;
    var d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name);
    if (d) try { Object.defineProperty(SVGElement.prototype, name, d); } catch (e) { }
  });
  var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  var svgList; try { svgList = svg.classList; } catch (e) { }
  if (!svgList) Object.defineProperty(SVGElement.prototype, 'classList', { configurable: true, get: function () {
    var el = this;
    function read() { return (el.getAttribute('class') || '').split(/\s+/).filter(Boolean); }
    function write(list) { el.setAttribute('class', list.join(' ')); }
    var api = {
      contains: function (c) { return read().indexOf(c) >= 0; },
      add: function () { var l = read(); slice.call(arguments).forEach(function (c) { if (l.indexOf(c) < 0) l.push(c); }); write(l); },
      remove: function () { var a = slice.call(arguments); write(read().filter(function (c) { return a.indexOf(c) < 0; })); },
      toggle: function (c, force) { var on = force === undefined ? !api.contains(c) : !!force; api[on ? 'add' : 'remove'](c); return on; },
      item: function (i) { return read()[i] || null; },
      forEach: function (f, t) { read().forEach(f, t); },
      toString: function () { return read().join(' '); }
    };
    Object.defineProperty(api, 'length', { get: function () { return read().length; } });
    return api;
  } });
  var svgData; try { svgData = svg.dataset; } catch (e) { }
  if (!svgData) Object.defineProperty(SVGElement.prototype, 'dataset', { configurable: true, get: function () {
    var el = this, data = {};
    slice.call(el.attributes).forEach(function (a) {
      if (a.name.indexOf('data-') === 0) data[a.name.slice(5).replace(/-([a-z])/g, function (m, c) { return c.toUpperCase(); })] = a.value;
    });
    return data;
  } });
  ['focus', 'blur'].forEach(function (name) { add(SVGElement.prototype, name, function () { }); });

  // ---- Lists that can be walked with forEach, keys, values and entries
  function iterate(list, pick) {
    var i = 0, it = { next: function () { return i < list.length ? { value: pick(i++), done: false } : { value: undefined, done: true }; } };
    if (window.Symbol && Symbol.iterator) it[Symbol.iterator] = function () { return it; };
    return it;
  }
  [window.NodeList, window.DOMTokenList].forEach(function (C) {
    if (!C) return;
    add(C.prototype, 'forEach', Array.prototype.forEach);
    add(C.prototype, 'keys', function () { return iterate(this, function (i) { return i; }); });
    add(C.prototype, 'values', function () { var l = this; return iterate(l, function (i) { return l[i]; }); });
    add(C.prototype, 'entries', function () { var l = this; return iterate(l, function (i) { return [i, l[i]]; }); });
  });
  if (window.DOMTokenList) add(DOMTokenList.prototype, 'replace', function (a, b) { if (!this.contains(a)) return false; this.remove(a); this.add(b); return true; });

  // ---- Scrolling with options. The engine only knows scrollTo(x, y).
  function place(args, x, y, by) {
    var o = args[0];
    if (args.length === 1 && o && typeof o === 'object') return [o.left === undefined ? (by ? 0 : x) : +o.left, o.top === undefined ? (by ? 0 : y) : +o.top];
    return [+args[0] || 0, +args[1] || 0];
  }
  ['scroll', 'scrollTo', 'scrollBy'].forEach(function (name) {
    var native = window[name], by = name === 'scrollBy';
    window[name] = function () { var p = place(arguments, window.pageXOffset, window.pageYOffset, by); native.call(window, p[0], p[1]); };
    add(Element.prototype, name, function () {
      var p = place(arguments, this.scrollLeft, this.scrollTop, by);
      this.scrollLeft = (by ? this.scrollLeft : 0) + p[0];
      this.scrollTop = (by ? this.scrollTop : 0) + p[1];
    });
  });

  // ---- Small language and timing features
  add(window, 'queueMicrotask', function (f) { Promise.resolve().then(f); });
  add(window, 'origin', location.protocol + '//' + location.host);
  addGetter(Navigator.prototype, 'languages', function () { return [navigator.language]; });
  if (window.Performance) addGetter(Performance.prototype, 'timeOrigin', function () { return this.timing.navigationStart; });
  [window.HTMLAnchorElement, window.HTMLAreaElement].forEach(function (C) {
    if (C) addGetter(C.prototype, 'origin', function () { return this.protocol + '//' + this.host; });
  });
  [window.HTMLFormElement, window.HTMLInputElement, window.HTMLTextAreaElement, window.HTMLSelectElement, window.HTMLButtonElement].forEach(function (C) {
    if (C) add(C.prototype, 'reportValidity', function () { return this.checkValidity(); });
  });
  if (window.IntersectionObserverEntry) addGetter(IntersectionObserverEntry.prototype, 'isIntersecting', function () {
    var part = this.intersectionRect, box = this.boundingClientRect, root = this.rootBounds;
    if (this.intersectionRatio > 0 || part.width > 0 && part.height > 0) return true;
    // An element without any area counts as visible when it lies inside the visible part of the page.
    if (!root || box.width > 0 && box.height > 0 || !box.width && !box.height && !box.top && !box.left) return false;
    return box.bottom >= root.top && box.top <= root.bottom && box.right >= root.left && box.left <= root.right;
  });

  // ---- Element.animate. No old Edge has it. This goes straight to the end of the movement and reports it finished.
  add(Element.prototype, 'animate', function (frames, options) {
    var el = this, o = typeof options === 'number' ? { duration: options } : options || {};
    var time = (+o.duration || 0) * (o.iterations === undefined ? 1 : +o.iterations) + (+o.delay || 0);
    var last = {}, before = {}, listeners = { finish: [], cancel: [] }, timer, resolve, reject;
    if (Array.isArray(frames)) last = frames[frames.length - 1] || {};
    else for (var k in frames) last[k] = Array.isArray(frames[k]) ? frames[k][frames[k].length - 1] : frames[k];
    function apply() {
      for (var p in last) if (p !== 'offset' && p !== 'easing' && p !== 'composite') { if (!(p in before)) before[p] = el.style[p]; el.style[p] = last[p]; }
    }
    function restore() { for (var p in before) el.style[p] = before[p]; before = {}; }
    function tell(name) {
      var event = { type: name, target: a, currentTime: a.currentTime };
      if (typeof a['on' + name] === 'function') a['on' + name](event);
      listeners[name].slice().forEach(function (f) { f.call(a, event); });
    }
    function end() {
      if (a.playState === 'finished' || a.playState === 'idle') return;
      clearTimeout(timer);
      a.playState = 'finished';
      a.currentTime = time;
      if (o.fill === 'forwards' || o.fill === 'both') apply();
      resolve(a);
      tell('finish');
    }
    function start() { a.playState = 'running'; clearTimeout(timer); if (isFinite(time)) timer = setTimeout(end, time); }
    var a = {
      playState: 'running', currentTime: 0, playbackRate: 1, effect: null, onfinish: null, oncancel: null, ready: Promise.resolve(),
      finished: new Promise(function (yes, no) { resolve = yes; reject = no; }),
      play: start, pause: function () { clearTimeout(timer); a.playState = 'paused'; }, reverse: start, finish: end,
      cancel: function () { clearTimeout(timer); var was = a.playState; a.playState = 'idle'; restore(); if (was === 'running' || was === 'paused') { reject(new Error('Animation cancelled')); tell('cancel'); } },
      persist: function () { }, commitStyles: apply, updatePlaybackRate: function (r) { a.playbackRate = r; },
      addEventListener: function (name, f) { if (listeners[name]) listeners[name].push(f); },
      removeEventListener: function (name, f) { if (listeners[name]) listeners[name] = listeners[name].filter(function (g) { return g !== f; }); }
    };
    a.finished.catch(function () { });
    start();
    return a;
  });

  // ---- Addresses: URLSearchParams and url.searchParams
  if (!window.URLSearchParams) {
    var decode = function (s) { s = s.replace(/\+/g, ' '); try { return decodeURIComponent(s); } catch (e) { return s; } };
    var encode = function (s) { return encodeURIComponent(s).replace(/%20/g, '+').replace(/[!'()~]/g, function (c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase(); }); };
    var Params = window.URLSearchParams = function URLSearchParams(from) {
      var list = [];
      Object.defineProperty(this, '_list', { value: list, writable: true });
      Object.defineProperty(this, '_url', { value: null, writable: true });
      if (from === undefined || from === null) return;
      if (from instanceof Params) from._list.forEach(function (p) { list.push([p[0], p[1]]); });
      else if (typeof from === 'object' && typeof from.forEach === 'function') from.forEach(function (p) { list.push([String(p[0]), String(p[1])]); });
      else if (typeof from === 'object') Object.keys(from).forEach(function (k) { list.push([k, String(from[k])]); });
      else String(from).replace(/^\?/, '').split('&').forEach(function (part) {
        if (!part) return;
        var at = part.indexOf('=');
        list.push(at < 0 ? [decode(part), ''] : [decode(part.slice(0, at)), decode(part.slice(at + 1))]);
      });
    };
    var changed = function (p) { if (p._url) { var s = p.toString(); p._seen = p._url.search = s ? '?' + s : ''; } };
    Params.prototype = {
      constructor: Params,
      append: function (k, v) { this._list.push([String(k), String(v)]); changed(this); },
      'delete': function (k) { k = String(k); this._list = this._list.filter(function (p) { return p[0] !== k; }); changed(this); },
      get: function (k) { k = String(k); var f = this._list.filter(function (p) { return p[0] === k; })[0]; return f ? f[1] : null; },
      getAll: function (k) { k = String(k); return this._list.filter(function (p) { return p[0] === k; }).map(function (p) { return p[1]; }); },
      has: function (k) { k = String(k); return this._list.some(function (p) { return p[0] === k; }); },
      set: function (k, v) {
        k = String(k); v = String(v); var done = false;
        this._list = this._list.filter(function (p) { if (p[0] !== k) return true; if (done) return false; done = true; p[1] = v; return true; });
        if (!done) this._list.push([k, v]);
        changed(this);
      },
      sort: function () { this._list.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; }); changed(this); },
      forEach: function (f, t) { var self = this; this._list.slice().forEach(function (p) { f.call(t, p[1], p[0], self); }); },
      keys: function () { var l = this._list; return iterate(l, function (i) { return l[i][0]; }); },
      values: function () { var l = this._list; return iterate(l, function (i) { return l[i][1]; }); },
      entries: function () { var l = this._list; return iterate(l, function (i) { return [l[i][0], l[i][1]]; }); },
      toString: function () { return this._list.map(function (p) { return encode(p[0]) + '=' + encode(p[1]); }).join('&'); }
    };
    if (window.Symbol && Symbol.iterator) Params.prototype[Symbol.iterator] = Params.prototype.entries;
    var send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function (body) {
      if (body instanceof Params) {
        try { this.setRequestHeader('Content-Type', 'application/x-www-form-urlencoded;charset=UTF-8'); } catch (e) { }
        body = body.toString();
      }
      return send.call(this, body);
    };
  }
  if (window.URL && URL.prototype) {
    var linked = new WeakMap();
    addGetter(URL.prototype, 'searchParams', function () {
      var p = linked.get(this), now = this.search;
      if (p && p._seen === now) return p;
      if (p) p._list = new URLSearchParams(now)._list;
      else { p = new URLSearchParams(now); p._url = this; linked.set(this, p); }
      Object.defineProperty(p, '_seen', { value: now, writable: true, configurable: true });
      return p;
    });
    add(URL.prototype, 'toJSON', function () { return this.href; });
    if (String(new URL('https://m.youtube.com/a')) !== 'https://m.youtube.com/a')
      Object.defineProperty(URL.prototype, 'toString', { value: function () { return this.href; }, writable: true, configurable: true });
  }

  // ---- Requests that can be cancelled, and that send cookies to YouTube without being told to
  if (!window.AbortController) {
    var Signal = window.AbortSignal = function AbortSignal() { this.aborted = false; this.reason = undefined; this.onabort = null; Object.defineProperty(this, '_on', { value: [], writable: true }); };
    Signal.prototype = {
      constructor: Signal,
      addEventListener: function (type, f, o) { if (type === 'abort' && f) this._on.push({ f: f, once: !!(o && o.once) }); },
      removeEventListener: function (type, f) { this._on = this._on.filter(function (l) { return l.f !== f; }); },
      dispatchEvent: function () { return true; },
      throwIfAborted: function () { if (this.aborted) throw this.reason; }
    };
    window.AbortController = function AbortController() { this.signal = new Signal(); };
    AbortController.prototype.abort = function (reason) {
      var s = this.signal;
      if (s.aborted) return;
      if (reason === undefined) { reason = new Error('The operation was aborted.'); reason.name = 'AbortError'; }
      s.aborted = true;
      s.reason = reason;
      var event = { type: 'abort', target: s, currentTarget: s }, on = s._on;
      s._on = [];
      if (typeof s.onabort === 'function') s.onabort(event);
      on.forEach(function (l) { if (typeof l.f === 'function') l.f.call(s, event); else l.f.handleEvent(event); });
    };
  }
  if (window.fetch && window.Request && !('signal' in Request.prototype)) {
    var nativeFetch = window.fetch;
    window.fetch = function (input, init) {
      var o = {}, signal = init && init.signal;
      for (var k in init) if (k !== 'signal') o[k] = init[k];
      if (!o.credentials && !(input instanceof Request)) o.credentials = 'same-origin';
      if (input instanceof URL) input = input.href;
      if (o.body instanceof URLSearchParams) o.body = o.body.toString();
      if (!signal) return nativeFetch.call(window, input, o);
      return new Promise(function (resolve, reject) {
        function stop() { reject(signal.reason); }
        if (signal.aborted) return stop();
        signal.addEventListener('abort', stop);
        nativeFetch.call(window, input, o).then(resolve, reject);
      });
    };
  }
  if (window.Headers && Headers.prototype.forEach) {
    var pairs = function (h) { var l = []; h.forEach(function (v, k) { l.push([k, v]); }); return l; };
    add(Headers.prototype, 'keys', function () { var l = pairs(this); return iterate(l, function (i) { return l[i][0]; }); });
    add(Headers.prototype, 'values', function () { var l = pairs(this); return iterate(l, function (i) { return l[i][1]; }); });
    add(Headers.prototype, 'entries', function () { var l = pairs(this); return iterate(l, function (i) { return l[i]; }); });
    if (window.Symbol && Symbol.iterator) add(Headers.prototype, Symbol.iterator, Headers.prototype.entries);
  }

  // ---- video.play() answers with a promise everywhere but in Edge 15 and 16.
  var nativePlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    var answer = nativePlay.apply(this, arguments);
    return answer && answer.then ? answer : Promise.resolve();
  };

  // ---- What the app asks a page
  var errors = [];
  window.addEventListener('error', function (event) {
    if (event.message && errors.length < 5) errors.push(event.message + ' (' + String(event.filename).split('/').pop().slice(-30) + ':' + event.lineno + ')');
  });
  function videos() { return slice.call(document.querySelectorAll('video')); }
  window.wprState = function () {
    // YouTube marks its page as loading until its scripts have taken over.
    if (!document.body || /(^|\s)loading(\s|$)/.test(document.body.className)) return 'loading';
    return videos().some(function (v) { return !v.paused && !v.ended; }) ? 'playing' : 'ready';
  };
  window.wprErrors = function () { return errors.join('\n'); };
  // Back closes menus and the search box, which have an entry of their own in the history, such as #bottom-sheet.
  // Panels, such as the comments and a video's description, don't have one.
  window.wprClosePanel = function () {
    if (location.hash || !document.body.hasAttribute('engagement-panel-open')) return false;
    var button = document.querySelector('ytm-engagement-panel .close-button button, ytm-engagement-panel .ytWebScrimHiddenButton');
    if (button) button.click();
    return !!button;
  };
  window.wprIsWide = function () {
    var full = document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement;
    var v = full && full.tagName !== 'VIDEO' ? full.querySelector('video') : full;
    return !!v && v.videoWidth > v.videoHeight;
  };
  window.wprLeaveFullScreen = function () {
    (document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen).call(document);
  };
})();
