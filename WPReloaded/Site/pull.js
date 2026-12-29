// Pulling a page down from its top loads it again, as in other browsers. The web engine of Windows phones can't do this.
(function () {
  'use strict';
  if (window.wprPull) return;
  window.wprPull = true;

  var slack = 12;    // how far a finger moves before it is clear where it is going
  var enough = 140;  // how far it has to pull from there
  var pull = null;   // the touch that is a pull, or may become one
  var isOver = false, disc = null;

  // Whether a touch here would move the page itself, and the page is at its top.
  function isAtTop(target) {
    if (window.pageYOffset > 0 || document.fullscreenElement || document.webkitFullscreenElement) return false;
    // Menus and the search box have an address of their own, such as #bottom-sheet. Panels, such as the comments, don't.
    if (location.hash || document.body && document.body.hasAttribute('engagement-panel-open')) return false;
    for (var e = target; e && e.nodeType === 1; e = e.parentNode) {
      if (e.scrollTop > 0 || e.getAttribute('aria-modal') === 'true' || /dialog$/.test(e.getAttribute('role') || '')) return false;
      // YouTube does the dragging itself here, as with Shorts and the time bar.
      if (getComputedStyle(e).touchAction === 'none') return false;
    }
    return true;
  }

  function show(part) {
    if (!disc) {
      disc = document.createElement('div');
      disc.className = 'wpr-pull';
      disc.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5a7 7 0 1 0 7 7"/><path d="M12 1v8l4-4z"/></svg>';
    }
    if (!disc.parentNode) document.documentElement.appendChild(disc);
    disc.classList.toggle('wpr-ready', part >= 1);
    disc.style.opacity = Math.min(1, 0.3 + part);
    // Beyond the point where it is enough, the disc follows only a little.
    disc.style.transform = 'translateY(' + (100 * Math.min(1, part) + 20 * Math.min(1, Math.max(0, part - 1))) + 'px)';
    disc.firstChild.style.transform = 'rotate(' + 270 * Math.min(1, part) + 'deg)';
  }

  function letGo() {
    pull = null;
    if (disc && disc.parentNode) disc.parentNode.removeChild(disc);
  }

  function reload() {
    isOver = true;
    pull = null;
    disc.classList.add('wpr-turning');
    // The app puts a new copy of the page in place of the small one. Being replaced, the old copy won't be in the way of Back.
    location.replace('/supported_browsers?next_url=' + encodeURIComponent(location.href));
  }

  window.addEventListener('touchstart', function (event) {
    if (isOver) return;
    if (pull) letGo();
    if (event.touches.length !== 1 || !isAtTop(event.target)) return;
    var touch = event.touches[0];
    pull = { x: touch.clientX, y: touch.clientY, part: 0, isSure: false, last: null };
  }, true);

  window.addEventListener('touchmove', function (event) {
    if (!pull) return;
    // The page has moved after all, or it has a use of its own for the movement.
    if (event.touches.length !== 1 || window.pageYOffset > 0 || pull.last && pull.last.defaultPrevented) return letGo();
    pull.last = event;
    var touch = event.touches[0], down = touch.clientY - pull.y, aside = Math.abs(touch.clientX - pull.x);
    if (!pull.isSure) {
      if (Math.max(Math.abs(down), aside) < slack) return;
      if (down < aside * 1.5) return letGo();
      pull.isSure = true;
    }
    pull.part = Math.max(0, down - slack) / enough;
    show(pull.part);
  }, true);

  window.addEventListener('touchend', function () {
    if (!pull) return;
    if (pull.part >= 1) reload(); else letGo();
  }, true);
  window.addEventListener('touchcancel', function () { if (pull) letGo(); }, true);
})();
