// Translates YouTube's style sheets for the phone's web engine.
// Edge 15 skips style properties that are newer than itself. For every sheet that uses such properties, this adds
// a small sheet right behind it that says the same in older words. It reads the sheets as they arrive, so it keeps
// working when YouTube renames its classes.
(function () {
  'use strict';
  if (window.wprStyles) return;
  window.wprStyles = true;

  var slice = Array.prototype.slice;
  var sides = ['top', 'right', 'bottom', 'left'];
  var picturesFit = 'objectFit' in document.documentElement.style;
  var masks = 'maskImage' in document.documentElement.style || 'webkitMaskImage' in document.documentElement.style;

  // Splits "1px calc(2px + 3px)" into its values.
  function values(text) { return text.match(/(?:[^\s(]+\([^()]*(?:\([^()]*\)[^()]*)*\)|[^\s]+)/g) || []; }

  // The older words for one rule, as [ending of the selector, declarations] pairs.
  function translate(body) {
    var d = {}, same = '', out = [];
    body.split(';').forEach(function (part) {
      var at = part.indexOf(':');
      if (at > 0) d[part.slice(0, at).trim().toLowerCase()] = part.slice(at + 1).trim();
    });
    if (d.inset) {
      var v = values(d.inset);
      v = [v[0], v[1] || v[0], v[2] || v[0], v[3] || v[1] || v[0]];
      sides.forEach(function (side, i) { same += side + ':' + v[i] + ';'; });
    }
    ['margin', 'padding'].forEach(function (p) {
      [['inline', 'left', 'right'], ['block', 'top', 'bottom']].forEach(function (axis) {
        var both = values(d[p + '-' + axis[0]] || '');
        var start = d[p + '-' + axis[0] + '-start'] || both[0], end = d[p + '-' + axis[0] + '-end'] || both[1] || both[0];
        if (start) same += p + '-' + axis[1] + ':' + start + ';';
        if (end) same += p + '-' + axis[2] + ':' + end + ';';
      });
    });
    if (/(fit|max)-content/.test(d.width)) same += 'width:auto;'; // the same thing for boxes that float above the page
    if (!picturesFit && /^(cover|contain|scale-down)/.test(d['object-fit'])) same += '--wpr-fit:' + (d['object-fit'] === 'cover' ? 'cover' : 'contain') + ';';
    // Thin rims of light are gradients cut out with a mask. Without masks they would cover the whole button.
    if (!masks && /exclude|xor/.test(d['mask-composite'] || d['-webkit-mask-composite'])) same += 'display:none;';
    if (same) out.push(['', same]);

    // Space between the items of a flexible row or column. The engine knows it for grids only.
    if (!/grid/.test(d.display)) {
      var gap = values(d.gap || ''), way = d['flex-direction'] || 'row', row = !/^column/.test(way);
      var along = row ? d['column-gap'] || gap[1] || gap[0] : d['row-gap'] || gap[0];
      var across = row && /^wrap/.test(d['flex-wrap']) && (d['row-gap'] || gap[0]);
      if (along && along !== 'normal') out.push([' > * + *', 'margin-' + (/reverse/.test(way) ? row ? 'right' : 'bottom' : row ? 'left' : 'top') + ':' + along + ';']);
      if (across && across !== 'normal') out.push([' > *', 'margin-bottom:' + across + ';']);
    }
    return out;
  }

  var newer = /gap\s*:|inset\s*:|-inline|-block|object-fit|mask-composite|t-content|x-content/; // in every rule that needs a translation
  function translateSheet(css) {
    if (!newer.test(css)) return '';
    var blocks = [], result = '', re = /([^{}]*)([{}])/g, m;
    css = css.replace(/\/\*[\s\S]*?\*\//g, '');
    while ((m = re.exec(css))) {
      if (m[2] === '{') { blocks.push(m[1].slice(m[1].lastIndexOf(';') + 1).trim()); continue; }
      var selector = blocks.pop();
      if (!newer.test(m[1]) || !selector || selector.charAt(0) === '@' || blocks.some(function (b) { return !/^@(media|supports)/.test(b); })) continue;
      translate(m[1]).forEach(function (rule) {
        var text = selector.split(',').map(function (s) { return s.trim() + rule[0]; }).join(',') + '{' + rule[1] + '}';
        result += blocks.reduceRight(function (inner, b) { return b + '{' + inner + '}'; }, text);
      });
    }
    return result;
  }

  function add(css, sheet) {
    var text = translateSheet(css);
    if (!text) return;
    var style = document.createElement('style');
    style.wprDone = true;
    style.textContent = text;
    sheet.parentNode.insertBefore(style, sheet.nextSibling);
    slice.call(document.images).forEach(fit);
  }

  function look(node) {
    if (node.wprDone) return;
    if (node.tagName === 'STYLE') {
      node.wprDone = true;
      add(node.textContent, node);
    } else if (node.tagName === 'LINK' && /stylesheet/.test(node.rel) && node.href.indexOf(location.protocol + '//' + location.host + '/') === 0) {
      node.wprDone = true;
      var request = new XMLHttpRequest();
      request.onload = function () { if (request.status === 200) add(request.responseText, node); };
      request.open('GET', node.href);
      request.send();
    }
  }

  // ---- Pictures that fill their box. Without this they are squashed into it.
  // The picture moves to the background, which old engines can crop, and its own copy gets no room to show.
  var waiting = [];
  function fit(img) {
    if (picturesFit) return;
    if (!waiting.length) requestAnimationFrame(fitWaiting);
    if (waiting.indexOf(img) < 0) waiting.push(img);
  }
  function fitWaiting() {
    var list = [];
    waiting.forEach(function (img) {
      var way = img.src && img.naturalWidth && getComputedStyle(img).getPropertyValue('--wpr-fit').trim();
      var background = way && 'url("' + img.src.replace(/"/g, '%22') + '") center / ' + way + ' no-repeat';
      if (!background || background === img.wprBackground) return;
      img.wprBackground = background;
      list.push(img);
    });
    waiting = [];
    // Measuring and changing take turns for all pictures together, as each switch between them costs a new layout.
    var widths = list.map(function (img) { return img.offsetWidth; });
    list.forEach(function (img) {
      img.style.boxSizing = 'border-box';
      img.style.paddingLeft = '100%'; // of the box around it, which is as wide as the picture in most cases
      img.style.background = img.wprBackground;
    });
    var room = list.map(function (img) { return parseFloat(getComputedStyle(img).paddingLeft); });
    list.forEach(function (img, i) { if (widths[i] && Math.abs(room[i] - widths[i]) > 1) img.style.paddingLeft = widths[i] + 'px'; });
  }
  window.addEventListener('resize', function () {
    slice.call(document.images).forEach(function (img) {
      if (!img.wprBackground || !/px$/.test(img.style.paddingLeft)) return;
      img.style.paddingLeft = img.wprBackground = '';
      fit(img);
    });
  });
  document.addEventListener('load', function (event) { if (event.target.tagName === 'IMG') fit(event.target); }, true);

  // YouTube adds sheets to the head and straight to the body, some of them only when a page needs them.
  function watch(place) {
    slice.call(place.children).forEach(look);
    new MutationObserver(function (changes) {
      changes.forEach(function (c) { slice.call(c.addedNodes).forEach(look); });
    }).observe(place, { childList: true });
  }
  document.addEventListener('DOMContentLoaded', function () { watch(document.head); watch(document.body); });
})();
