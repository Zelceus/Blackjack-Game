// The web copy of the game, on GitHub's free hosting. Friends without the app can play online rooms
// there, and an invite link takes them straight to one. The rooms themselves don't run on that site:
// like always, the host's phone deals the cards and the message relays pass them on.
import { PROTOCOL } from './advert.js';
import { CODE_LENGTH, tidyCode } from './online.js';

export const SITE = 'https://zelceus.github.io/Blackjack-Game/';

/** The web copy invites people to wherever it is itself; the apps invite them to SITE. */
const here = () => (/^https?:$/.test(location.protocol) ? location.origin + location.pathname.replace(/[^/]*$/, '') : null);

export const inviteLink = (code) => `${here() || SITE}#${code}`;

/** The room code in an invite link, or null. */
export function invitedTo(hash) {
  const code = tidyCode(String(hash).replace(/^#/, ''));
  return code.length === CODE_LENGTH && String(hash).replace(/^#/, '').toUpperCase() === code ? code : null;
}

/** Is there a web copy to send people to, and can it share a table with this version of the app? */
export async function canInvite() {
  if (here()) return true;
  try {
    const answer = await fetch(`${SITE}version.json?${Date.now()}`, { cache: 'no-store' });
    return answer.ok && (await answer.json()).protocol === PROTOCOL;
  } catch (e) {
    return false; // no internet, or no web copy
  }
}

/** Copy a text, from a tap. Says whether it worked. */
export async function copyText(words) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(words);
      return true;
    }
  } catch (e) { /* not allowed; try the older way */ }
  const box = document.createElement('textarea');
  box.value = words;
  box.readOnly = true;
  box.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
  document.body.append(box);
  box.select();
  box.setSelectionRange(0, words.length);
  let done = false;
  try { done = document.execCommand('copy'); } catch (e) { /* no luck */ }
  box.remove();
  return done;
}
