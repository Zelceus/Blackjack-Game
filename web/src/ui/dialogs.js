import { button, h } from './dom.js';
import { sound } from './sound.js';

/** One dialog at a time, sitting near the top so the keyboard never covers it. */
export class Dialogs {
  constructor(root) {
    this.root = root;
    this.current = null;
  }

  /** actions: [{ label, look, run, keep }]. Buttons close the dialog unless `keep` is set. */
  open({ title, body, actions = [], onDismiss, wide, aside }) {
    this.close();
    const box = h('div', { class: `dialog${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title });
    const handle = { box, close: () => { if (this.current === handle) this.close(); }, dismiss: () => { handle.close(); if (onDismiss) onDismiss(); } };
    const row = h('div', { class: 'dialog-actions' }, actions.map((a) => button(`act ${a.look || ''}`, a.label, () => {
      if (!a.keep) handle.close();
      if (a.run) a.run();
    })));
    // A wide dialog is a page to read, so its button sits beside the title and the text gets the height.
    if (wide) box.append(h('div', { class: 'dialog-top' }, h('h2', {}, title), aside, row), h('div', { class: 'dialog-body', tabIndex: 0 }, body));
    else box.append(h('h2', {}, title), h('div', { class: 'dialog-body' }, body), row);
    const veil = h('div', { class: 'veil' }, box);
    veil.addEventListener('click', (e) => { if (e.target === veil && onDismiss) handle.dismiss(); });
    this.root.append(veil);
    handle.veil = veil;
    this.current = handle;
    sound.play('whoosh', { gain: 0.6 });
    return handle;
  }

  close() {
    if (!this.current) return;
    this.current.veil.remove();
    this.current = null;
  }

  /** Android's back button: closes a dialog that can be dismissed. */
  back() {
    if (!this.current) return false;
    this.current.dismiss();
    return true;
  }
}

export class Toasts {
  constructor(root) {
    this.el = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    root.append(this.el);
  }

  say(message) {
    const t = h('div', { class: 'toast' }, message);
    this.el.append(t);
    sound.play('ding', { gain: 0.8 });
    while (this.el.children.length > 2) this.el.firstChild.remove();
    setTimeout(() => t.remove(), 3600);
  }

  clear() {
    this.el.replaceChildren();
  }
}
