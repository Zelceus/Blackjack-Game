const SVG = 'http://www.w3.org/2000/svg';

function apply(el, props) {
  for (const key of Object.keys(props || {})) {
    const v = props[key];
    if (v === null || v === undefined || v === false) continue;
    if (key === 'class') el.setAttribute('class', v);
    else if (key === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), v);
    else if (key in el && typeof v !== 'string' && !(el instanceof SVGElement)) el[key] = v;
    else el.setAttribute(key, v === true ? '' : v);
  }
}

function add(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    if (Array.isArray(c)) add(el, c);
    else el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)));
  }
}

/** Create an HTML element: h('button', { class: 'x', onclick }, 'Deal') */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  apply(el, props);
  add(el, children);
  return el;
}

/** Create an SVG element. */
export function s(tag, props, ...children) {
  const el = document.createElementNS(SVG, tag);
  apply(el, props);
  add(el, children);
  return el;
}

/** Point at a shared drawing from art.js. */
export function use(id, cls) {
  return s('svg', { class: cls || 'ico', 'aria-hidden': 'true', focusable: 'false' }, s('use', { href: `#${id}` }));
}

/** Set text only when it changed, so nothing repaints for no reason. */
export function text(el, value) {
  const t = String(value);
  if (el.textContent !== t) el.textContent = t;
}

export function toggle(el, name, on) {
  if (el.classList.contains(name) !== Boolean(on)) el.classList.toggle(name, Boolean(on));
}

/** Buttons that answer on touch without the page scrolling or zooming underneath. */
export function button(cls, label, onTap, props) {
  return h('button', { type: 'button', class: cls, onclick: onTap, ...(props || {}) }, label);
}
