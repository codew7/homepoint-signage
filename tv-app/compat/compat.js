/* Lo que core-js no cubre y usan index.html / store-session.js en un
   WebView viejo. Corre antes que cualquier otro script. */
(function () {
  var EP = Element.prototype;

  if (!EP.matches) EP.matches = EP.webkitMatchesSelector || EP.msMatchesSelector;

  if (!EP.closest) {
    EP.closest = function (selector) {
      var el = this;
      while (el && el.nodeType === 1) {
        if (el.matches(selector)) return el;
        el = el.parentNode;
      }
      return null;
    };
  }

  // gap en flexbox llego recien en Chrome 84: sin el, compat.css separa
  // con margenes bajo html.no-flexgap
  function detectFlexGap() {
    var flex = document.createElement('div');
    flex.style.display = 'flex';
    flex.style.flexDirection = 'column';
    flex.style.rowGap = '1px';
    flex.appendChild(document.createElement('div'));
    flex.appendChild(document.createElement('div'));
    document.body.appendChild(flex);
    var supported = flex.scrollHeight === 1;
    flex.parentNode.removeChild(flex);
    if (!supported) document.documentElement.className += ' no-flexgap';
  }

  if (document.body) detectFlexGap();
  else document.addEventListener('DOMContentLoaded', detectFlexGap);
})();
