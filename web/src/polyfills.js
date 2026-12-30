// Small gaps in the web components of older Android phones. Imported before everything else.
/* eslint-disable no-extend-native */
if (typeof globalThis === 'undefined') window.globalThis = window; // before Chrome 71
if (!Element.prototype.replaceChildren) { // before Chrome 86
  Element.prototype.replaceChildren = function replaceChildren(...nodes) {
    while (this.lastChild) this.removeChild(this.lastChild);
    this.append(...nodes);
  };
}
