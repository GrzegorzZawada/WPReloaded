// Makes YouTube's pages lighter for the phone's web engine without changing what they do.
// Each part takes the place of something that works, but costs this engine far more than others.
(function () {
  'use strict';
  if (window.wprSpeed) return;
  window.wprSpeed = true;

  var native = Object.getOwnPropertyNames(window);
  var insert = { appendChild: Node.prototype.appendChild, insertBefore: Node.prototype.insertBefore };

  // ---- What is in view. YouTube asks to be told when pictures and videos come into view. To find that out, the engine looks at
  // every one of them again after each frame and each timer, and YouTube has a timer that never rests. That alone keeps the phone
  // more than half busy, and warm, while nobody touches it. This looks when the page scrolls, when there is something new, and
  // once a second in case something else has moved. (The engine also takes the screen for two and a half times its size.)
  var often = 100, atLeast = 1000;
  var watchers = [], frame = 0, timer = 0, lookedAt = 0, everything = true;

  // YouTube loads pictures and the rest of a list when they are about to come into view. That is too late for a slow phone, so
  // it looks further ahead once the page has had nothing new for a while. This says how far, in screens.
  var ahead = 0, newest = 0;

  function Watcher(callback, options) {
    if (typeof callback !== 'function') throw new TypeError('The callback is not a function.');
    options = options || {};
    var steps = [].concat(options.threshold === undefined ? 0 : options.threshold).map(Number);
    var margin = String(options.rootMargin || '0px').trim().split(/\s+/);
    margin = [margin[0], margin[1] || margin[0], margin[2] || margin[0], margin[3] || margin[1] || margin[0]];
    this.root = options.root && options.root.nodeType === 1 ? options.root : null;
    this.rootMargin = margin.join(' ');
    this.thresholds = (steps.length ? steps : [0]).sort(function (a, b) { return a - b; });
    this._margin = margin.map(function (m) { return { size: parseFloat(m) || 0, isPart: /%$/.test(m) }; });
    this._callback = callback;
    this._targets = new Map();
  }
  Watcher.prototype = {
    constructor: Watcher,
    observe: function (target) {
      if (!target || target.nodeType !== 1) throw new TypeError('The target is not an element.');
      if (this._targets.has(target)) return;
      this._targets.set(target, { step: -1, gap: 0, from: 0, goneAt: 0 });
      newest = performance.now();
      ahead = 0;
      if (watchers.indexOf(this) < 0) watchers.push(this);
      lookSoon();
    },
    unobserve: function (target) { if (this._targets.delete(target) && !this._targets.size) rest(this); },
    disconnect: function () { this._targets.clear(); rest(this); },
    takeRecords: function () { return []; }
  };
  function rest(watcher) {
    var at = watchers.indexOf(watcher);
    if (at >= 0) watchers.splice(at, 1);
  }

  function lookSoon() {
    clearTimeout(timer);
    timer = 0;
    if (!frame) frame = requestAnimationFrame(look);
  }
  function lookLater() { if (!frame && !timer && watchers.length) timer = setTimeout(lookSoon, Math.max(0, lookedAt + often - performance.now())); }
  function lookEverywhere() { everything = true; lookLater(); }
  window.addEventListener('scroll', function (event) { if (event.target === document) lookLater(); else lookEverywhere(); }, true);
  window.addEventListener('resize', lookEverywhere);
  document.addEventListener('transitionend', lookEverywhere, true);
  setInterval(lookEverywhere, atLeast);

  function look() {
    frame = 0;
    var time = performance.now(), page = document.documentElement, clips = new Map(), news = [], all = everything;
    everything = false;
    if (all && time - newest > 1000) ahead = 1.5;
    page = { left: 0, top: 0, right: page.clientWidth, bottom: page.clientHeight };
    watchers.forEach(function (watcher) {
      var entries = lookFor(watcher, page, clips, time, all);
      if (entries.length) news.push([watcher, entries]);
    });
    lookedAt = performance.now();
    news.forEach(function (n) {
      try { n[0]._callback.call(n[0], n[1], n[0]); } catch (e) { setTimeout(function () { throw e; }); }
    });
  }

  function lookFor(watcher, page, clips, time, all) {
    var root = watcher.root ? watcher.root.getBoundingClientRect() : page, y = window.pageYOffset, entries = [];
    function margin(side, whole) { var m = watcher._margin[side]; return m.isPart ? m.size * whole / 100 : m.size; }
    var width = root.right - root.left, height = root.bottom - root.top;
    var top = root.top - margin(0, height), right = root.right + margin(1, width), bottom = root.bottom + margin(2, height), left = root.left - margin(3, width);
    if (watcher._margin[2].isPart && watcher._margin[2].size > 0) bottom += ahead * height;
    watcher._targets.forEach(function (seen, target) {
      // What was further away than the page has scrolled since can't have come into view. Asking where it is takes the most time.
      if (!all && seen.gap > Math.abs(y - seen.from)) return;
      var box = target.getBoundingClientRect(), part = null, share = 0, step = 0;
      var isShown = box.width || box.height || box.top || box.left;
      if (isShown && box.bottom >= top && box.top <= bottom && box.right >= left && box.left <= right) {
        part = cut({ left: Math.max(box.left, left), top: Math.max(box.top, top), right: Math.min(box.right, right), bottom: Math.min(box.bottom, bottom) }, target.parentNode, watcher.root, clips);
        if (part) {
          share = box.width && box.height ? Math.min(1, (part.right - part.left) * (part.bottom - part.top) / (box.width * box.height)) : 1;
          while (step < watcher.thresholds.length && watcher.thresholds[step] <= share) step++;
        }
      }
      seen.gap = step || watcher.root ? 0 : isShown ? Math.max(0, box.top - bottom, top - box.bottom) : Infinity;
      seen.from = y;
      // YouTube often forgets what it has watched on earlier pages. Nothing may hold on to that forever.
      if (all) {
        if (isShown || document.contains(target)) seen.goneAt = 0;
        else if (!seen.goneAt) seen.goneAt = time;
        else if (time - seen.goneAt > 60000) watcher.unobserve(target);
      }
      if (step === seen.step) return;
      seen.step = step;
      entries.push({
        time: time, target: target, isIntersecting: step > 0, intersectionRatio: share, boundingClientRect: copy(box),
        intersectionRect: copy(part || { left: 0, top: 0, right: 0, bottom: 0 }), rootBounds: copy({ left: left, top: top, right: right, bottom: bottom })
      });
    });
    return entries;
  }

  function copy(r) { return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.right - r.left, height: r.bottom - r.top, x: r.left, y: r.top }; }

  // What is left of a part of the screen after everything around an element that hides what doesn't fit into it.
  function cut(part, around, root, clips) {
    for (var e = around; e && e.nodeType === 1 && e !== root && e !== document.body; e = e.parentNode) {
      var clip = clips.get(e);
      if (clip === undefined) {
        var style = getComputedStyle(e);
        clips.set(e, clip = style.overflowX === 'visible' && style.overflowY === 'visible' ? null : e.getBoundingClientRect());
      }
      if (!clip) continue;
      part.left = Math.max(part.left, clip.left);
      part.top = Math.max(part.top, clip.top);
      part.right = Math.min(part.right, clip.right);
      part.bottom = Math.min(part.bottom, clip.bottom);
      if (part.left > part.right || part.top > part.bottom) return null;
    }
    return part;
  }
  if (window.IntersectionObserver) window.IntersectionObserver = Watcher;

  // ---- Endless animations, such as the ring at the end of a list. The engine draws the page again for each of their steps, even
  // if they are far out of view. phone.css stops those with the mark.
  var rings = new Watcher(function (entries) {
    entries.forEach(function (entry) {
      if (!document.contains(entry.target)) rings.unobserve(entry.target); // its animation starts anew if it comes back
      else if (entry.isIntersecting) entry.target.removeAttribute('wpr-still');
      else entry.target.setAttribute('wpr-still', '');
    });
  });
  document.addEventListener('animationstart', function (event) {
    if (/infinite/.test(getComputedStyle(event.target, event.pseudoElement || null).animationIterationCount)) rings.observe(event.target);
  }, true);

  // ---- Reports. To find out how long one of its reports is, YouTube makes a file out of every single character. With the usual
  // hundred thousand of them, that takes this engine many seconds, in which nothing answers. In one piece it takes no time.
  var NativeBlob = window.Blob;
  window.Blob = function Blob(parts, options) {
    if (!arguments.length) return new NativeBlob();
    if (parts && parts.length > 99 && [].every.call(parts, function (part) { return typeof part === 'string' && part.length === 1; })) {
      parts = [[].join.call(parts, '').replace(/[\ud800-\udfff]/g, '\ufffd')]; // on their own, the halves of a character are unknown ones
    }
    return new NativeBlob(parts, options || {});
  };
  window.Blob.prototype = NativeBlob.prototype;

  // ---- Lists. YouTube shows the first few entries and then builds all the others in one go. That takes seconds in which nothing
  // answers, and it heats the phone. This builds them when they are needed: a few at a time, two screens ahead.
  function isFar() { return document.documentElement.scrollHeight - window.pageYOffset > 3 * window.innerHeight; }

  document.addEventListener('load', function (event) {
    var queue = /\/scheduler\.js/.test(event.target.src) && window.yt && yt.scheduler && yt.scheduler.instance;
    if (!queue || !queue.addJob || !queue.cancelJob) return;
    var add = queue.addJob, cancel = queue.cancelJob, running = '', held = [];

    queue.addJob = function (job, priority, delay) {
      // YouTube puts off its first player until the page has nothing else to do for a while. That can take a phone very long.
      if (priority === 0 && delay === undefined && isVideo(location.pathname) && !document.querySelector('.html5-video-player')) return add.call(this, job, 4, 20);
      if (priority !== 8 || delay !== undefined) return add.apply(this, arguments);
      // The job that builds the next entries asks for itself again as long as there are any. Such jobs run right after each other when
      // they are added without a delay. With one, even of 0, the page can do something else in between.
      var text = String(job), isNext = text === running, waits = isNext && isFar();
      var part = { run: function () {
        held = held.filter(function (other) { return other !== part; });
        running = text;
        try { job(); } finally { running = ''; }
      } };
      part.id = add.call(this, part.run, priority, waits ? 5000 : isNext ? 0 : undefined);
      if (waits) held.push(part);
      return part.id;
    };
    queue.cancelJob = function (id) {
      held = held.filter(function (part) { return part.id !== id; });
      return cancel.apply(this, arguments);
    };
    window.addEventListener('scroll', function (event) {
      if (!held.length || event.target === document && isFar()) return;
      held.splice(0).forEach(function (part) {
        cancel(part.id);
        add(part.run, 8, 0);
      });
    }, true);
  }, true);

  // ---- YouTube's player. It is one function with thousands of names inside, and when any part of it runs for the first time, the
  // engine goes through all of them. That takes longer than the work itself. Names of the page don't have this problem, so this
  // takes the player's insides out of the function. They come from one place, which gives no name twice.
  var opened = ''; // the folder of the player this was done to, which its other parts come from
  var clash;

  function open(text) {
    var start = /^(var _yt_player=\{\};)?\(function\(([\w$]+)\)\{var window=this;/.exec(text), close = '})(_yt_player);', end = text.lastIndexOf(close);
    if (!start || end < 0 || text.slice(end + close.length).trim()) return '';
    if (!opened) {
      // The page has some names as short as the player's, which would take their place.
      var taken = Object.getOwnPropertyNames(window).filter(function (name) { return name.length < 4 && native.indexOf(name) < 0; }).concat('pis');
      if (taken.indexOf(start[2]) >= 0) return '';
      taken = taken.filter(function (name) { return name.length > 1; }).join('|').replace(/\$/g, '\\$');
      clash = new RegExp('(?:[,;}]\\s*|var |function )(?:' + taken + ')(?:=(?!=)|\\()');
    }
    return clash.test(text) ? '' : (start[1] || '') + 'var ' + start[2] + '=_yt_player;' + text.slice(start[0].length, end);
  }

  function run(text) {
    var script = document.createElement('script');
    script.text = text;
    insert.appendChild.call(document.head, script);
    document.head.removeChild(script);
  }

  function get(address, ready) {
    var request = new XMLHttpRequest();
    request.onloadend = ready;
    request.address = new URL(address, location.href).href;
    request.open('GET', address, !!ready);
    try { request.send(); } catch (e) { } // without a connection
    return request;
  }

  function tell(script, type) { script.dispatchEvent(new Event(type)); }

  // Leaves a script to the engine after all.
  function leave(script) {
    var plain = document.createElement('script');
    plain.onload = plain.onerror = function (event) { tell(script, event.type); };
    plain.src = script.src;
    insert.appendChild.call(document.head, plain);
  }

  // The player's other parts, such as the one for subtitles
  function bringPart(script) {
    var folder = script.src.slice(0, script.src.lastIndexOf('/') + 1);
    var request = get(script.src, function () {
      if (request.status !== 200) return leave(script);
      run(folder === opened && open(request.responseText) || request.responseText);
      tell(script, 'load');
    });
  }

  // ---- When the player comes. On most lists, YouTube loads it before it shows anything, for the previews. This lets the list come
  // first, and the player once the page has calmed down or someone has chosen a video.
  var isWanted = isVideo(location.pathname);
  var player = null, asking = []; // the request for it, and YouTube's scripts that ask for it
  var kept = null;                // the player if YouTube hasn't asked for it yet. Finding one too early, it wouldn't play anything.

  function isVideo(path) { return /^\/(watch|shorts|live|clip|embed)\b/.test(path); }
  function hasPlayer() { return !!(window.yt && window.yt.player && window.yt.player.Application); }

  function runPlayer(request) {
    var better = open(request.responseText);
    if (better) opened = request.address.slice(0, request.address.lastIndexOf('/') + 1);
    run(better || request.responseText);
  }

  // Video pages come with the player. The app puts a call of this in its place, and leaves it to the engine if this can't get it.
  window.wprPlayer = function (address) {
    var request = get(address);
    if (request.status !== 200) return false;
    runPlayer(request);
    return true;
  };

  function getPlayer(address) {
    if (player) return;
    player = get(address, function () { if (isWanted) startPlayer(); });
  }

  function startPlayer() {
    if (!kept && !hasPlayer()) {
      if (!player || player.readyState < 4) return; // it starts when it is there
      var request = player;
      player = null; // or its two million characters would stay
      if (request.status !== 200) {
        asking.splice(0).forEach(leave);
        return;
      }
      runPlayer(request);
      if (!asking.length && hasPlayer()) {
        kept = window.yt.player.Application;
        delete window.yt.player.Application;
      }
    }
    if (kept && asking.length) {
      window.yt.player.Application = kept;
      kept = null;
    }
    asking.splice(0).forEach(function (script) { tell(script, 'load'); });
  }

  function want() {
    isWanted = true;
    if (player || kept) startPlayer();
    else if (!hasPlayer() && window.ytcfg && ytcfg.get('PLAYER_JS_URL')) getPlayer(ytcfg.get('PLAYER_JS_URL'));
  }

  Object.keys(insert).forEach(function (name) {
    Node.prototype[name] = function (node) {
      if (node && node.tagName === 'SCRIPT' && node.src && /^$|javascript/.test(node.type) && node.src.indexOf(location.protocol + '//' + location.host + '/s/player/') === 0) {
        node.type = 'text/plain'; // the engine doesn't run it, but YouTube finds it where it has put it
        if (!/\/base\.js$/.test(node.src)) bringPart(node);
        else {
          asking.push(node);
          if (kept || hasPlayer()) setTimeout(startPlayer); else getPlayer(node.src);
        }
      }
      return insert[name].apply(this, arguments);
    };
  });

  if (!isWanted) {
    var pictures = 0, shownAt = 0, calm = 0, last = performance.now(), end = last + 20000;
    document.addEventListener('load', function (event) {
      if (event.target.tagName === 'IMG' && event.target.naturalWidth > 60 && ++pictures === 2) shownAt = performance.now();
    }, true);
    window.addEventListener('click', function (event) {
      var link = !isWanted && event.target.closest && event.target.closest('a');
      if (link && isVideo(link.pathname)) setTimeout(want); // YouTube asks for the video first, which takes a while to come
    }, true);
    var waiting = setInterval(function () {
      var now = performance.now(), isLate = now - last > 350;
      last = now;
      calm = isLate ? 0 : calm + 1;
      if (isVideo(location.pathname) || shownAt && (calm > 1 || now - shownAt > 3000) && document.querySelector('a[href*="/watch?"]') || now > end && asking.length) want();
      if (isWanted) clearInterval(waiting);
    }, 250);
  }

  // The player plays with sound only after it has seen a touch, for which it gets some videos ready. If it comes after the touch
  // that has chosen the video, it starts silently. This shows it that touch.
  var isTouched = false, listen = window.addEventListener;
  listen.call(window, 'click', function () { isTouched = true; }, true);
  window.addEventListener = function (type, listener, options) {
    listen.apply(this || window, arguments);
    if (isTouched && /^(click|touchstart)$/.test(type) && options && options.capture && /VIDEO[^]*\.load\(\)/.test(listener)) {
      try { listener(); } catch (e) { setTimeout(function () { throw e; }); }
    }
  };
})();
