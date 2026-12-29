// What the app and a page have to do with each other. Runs before everything else on every page.
// It is a script of its own, so that it still works if one of the fixes for the phone's web engine doesn't.
(function () {
  'use strict';
  if (window.wprFixes) return;

  // ---- The address. In a page that the app has written, the phone's engine adds YouTube's moves to the history but leaves
  // the address as it is. YouTube goes by the address, so on Back it would stay where it is. A jump within the page ends this.
  try {
    var address = location.href, state = history.state;
    history.replaceState(state, '', '#wpr');
    if (location.hash !== '#wpr') {
      window.addEventListener('hashchange', function (event) { if (/#wpr$/.test(event.newURL)) event.stopImmediatePropagation(); }, true);
      location.replace('#wpr');
    }
    history.replaceState(state, '', address);
  } catch (e) { }

  // ---- New or old. The engine keeps every page the app has written, and on Back or a reload it runs that copy again,
  // however much has changed since then. The storage remembers which copies have run, so the app can replace an old one.
  window.wprFixes = 'new';
  try {
    if (sessionStorage.getItem('wpr-%COPY%')) window.wprFixes = 'old';
    sessionStorage.setItem('wpr-%COPY%', '1');
  } catch (e) { }

  // ---- What goes wrong. The app shows it if YouTube doesn't start, or if one of the app's own scripts has failed.
  var errors = [], slice = Array.prototype.slice;
  window.addEventListener('error', function (event) {
    if (event.message && errors.length < 5) errors.push(event.message + ' (' + String(event.filename).split('/').pop().slice(-30) + ':' + event.lineno + ')');
  });
  window.wprErrors = function () { return errors.join('\n'); };

  // ---- Playing in the background. YouTube pauses when it learns that nobody sees the page, so it doesn't learn that.
  var hidden = Object.getOwnPropertyDescriptor(Document.prototype, 'hidden');
  function isUnseen() { return !!hidden && !!hidden.get && hidden.get.call(document); }
  ['hidden', 'webkitHidden', 'msHidden'].forEach(function (name) {
    if (name in document) Object.defineProperty(Document.prototype, name, { get: function () { return false; }, configurable: true, enumerable: true });
  });
  ['visibilityState', 'webkitVisibilityState', 'msVisibilityState'].forEach(function (name) {
    if (name in document) Object.defineProperty(Document.prototype, name, { get: function () { return 'visible'; }, configurable: true, enumerable: true });
  });
  ['visibilitychange', 'webkitvisibilitychange', 'msvisibilitychange'].forEach(function (type) {
    window.addEventListener(type, function (event) { event.stopImmediatePropagation(); replaceFrames(Object.keys(waiting)); }, true);
  });

  // The engine draws no frames while nobody sees the page, but YouTube waits for some before it goes on to the next
  // video. A clock stands in for them until the page is seen again.
  var ask = window.requestAnimationFrame, cancel = window.cancelAnimationFrame, waiting = {};
  function replaceFrames(ids) {
    if (isUnseen()) ids.forEach(function (id) { setTimeout(replaceFrame, 100, id); });
  }
  function replaceFrame(id) {
    var callback = waiting[id];
    if (!callback || !isUnseen()) return;
    window.cancelAnimationFrame(id);
    callback(performance.now());
  }
  window.requestAnimationFrame = function (callback) {
    var id = ask.call(window, function (time) { delete waiting[id]; callback(time); });
    waiting[id] = callback;
    replaceFrames([id]);
    return id;
  };
  window.cancelAnimationFrame = function (id) {
    delete waiting[id];
    cancel.call(window, id);
  };

  // ---- Who paused a video. The engine does it by itself when Windows suspends the app, or when another app wants to be
  // heard. The page always asks for it, so its last wish tells the two apart.
  ['play', 'pause'].forEach(function (name) {
    var native = HTMLMediaElement.prototype[name];
    HTMLMediaElement.prototype[name] = function () {
      this.wprWanted = name === 'play';
      return native.apply(this, arguments);
    };
  });
  function isCut(video) { return video.paused && !video.ended && !!video.wprWanted; }

  // ---- What the app asks a page
  function videos() { return slice.call(document.querySelectorAll('video')); }
  window.wprState = function () {
    // YouTube marks its page as loading until its scripts have taken over.
    if (!document.body || /(^|\s)loading(\s|$)/.test(document.body.className)) return 'loading';
    // The silent previews in lists go on forever, so they don't count as something to watch.
    var watching = /^\/(watch|shorts)/.test(location.pathname);
    return videos().some(function (v) { return !v.paused && !v.ended && (watching || !v.muted); }) ? 'playing' : 'ready';
  };
  function player() { return document.getElementById('movie_player'); }
  // The engine can get stuck on a video that it has the data for, such as the one after an ad. Neither playing nor
  // moving helps then, only loading the video again.
  var place = -1, since = 0, restarts = {};
  function restartIfStuck(video) {
    var at = video.currentTime, p = player(), id = p && p.getVideoData && p.getVideoData().video_id, hasData = false;
    if (video.paused || video.ended || at !== place) {
      place = at;
      since = Date.now();
      return;
    }
    for (var i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= at + 0.5 && video.buffered.end(i) > at + 2) hasData = true;
    if (!hasData || !id || Date.now() - since < 8000 || restarts[id] > 1) return;
    restarts[id] = (restarts[id] || 0) + 1;
    since = Date.now();
    p.loadVideoById(id, p.getCurrentTime());
  }
  // The video that can be heard, for the app to keep playing and to show on the lock screen. Previews in lists are muted.
  // loud: whether the page is to be heard although nobody can touch it.
  window.wprNow = function (loud) {
    var now = { state: wprState(), sound: false, cut: false, next: false, title: '', author: '', picture: '' };
    // YouTube mutes what it plays without having been touched, such as the next video, until somebody touches it.
    var p = player(), hushed = !!(p && p.isMutedByMutedAutoplay && p.isMutedByMutedAutoplay());
    if (hushed && loud) p.unMute();
    var heard = videos().filter(function (v) { return v.currentSrc && !v.muted; });
    if (loud && heard.length) restartIfStuck(heard[0]);
    now.sound = heard.some(function (v) { return !v.paused && !v.ended; });
    now.cut = !now.sound && heard.some(isCut);
    now.next = !now.sound && (hushed || heard.some(function (v) { return v.ended; })); // the page may go on by itself
    var data = heard.length && p && p.getVideoData && p.getVideoData();
    if (data && data.video_id) {
      now.title = data.title || 'YouTube';
      now.author = data.author || '';
      now.picture = 'https://i.ytimg.com/vi/' + data.video_id + '/hqdefault.jpg';
    } else if (now.sound) now.title = document.title || 'YouTube';
    return JSON.stringify(now);
  };
  // Plays what the engine has paused. The engine can refuse at first, so the app asks until the sound is back.
  window.wprGoOn = function () {
    videos().forEach(function (v) { if (!v.muted && isCut(v)) v.play(); });
  };
  // The buttons on the lock screen, by the names Windows gives them.
  window.wprPress = function (button) {
    var p = player(), v = videos().filter(function (v) { return v.currentSrc; })[0];
    if (button === 'Play') p && p.playVideo ? p.playVideo() : v && v.play();
    else if (button === 'Pause') p && p.pauseVideo ? p.pauseVideo() : v && v.pause();
    else if (button === 'Next') p && p.nextVideo && p.nextVideo();
    else if (button === 'Previous') {
      // Like other players: first back to the start, then to the one before, if there is one.
      if (v && v.currentTime < 5 && p && p.getPlaylistIndex && p.getPlaylistIndex() > 0) p.previousVideo();
      else if (p && p.seekTo) p.seekTo(0, true);
      else if (v) v.currentTime = 0;
    }
  };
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
