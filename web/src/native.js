// Finds the phone's side of the app. Android offers window.BlackjackNative, iOS a message handler;
// in a plain browser there is neither, and only the solo game is available.
import { Radio } from './net/radio.js';

export class Native {
  constructor() {
    const android = window.BlackjackNative;
    const ios = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.blackjack;
    const send = android ? (s) => android.post(s) : ios ? (s) => ios.postMessage(s) : null;
    this.available = Boolean(send);
    this.radio = new Radio((cmd) => { if (send) send(JSON.stringify(cmd)); });
    window.__fromNative = (json) => {
      const event = typeof json === 'string' ? JSON.parse(json) : json;
      this.radio.receive(event);
    };
  }

  post(cmd) {
    this.radio.command(cmd);
  }

  on(type, fn) {
    return this.radio.on(type, fn);
  }
}
