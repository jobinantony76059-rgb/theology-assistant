// The sign-in / create-account screen (used only when accounts are switched on in config.ts).
import { icons } from './icons';
import { fillLogos } from './logo';
import { joinInstitution, resetPassword, setNewPassword, signIn, signUp } from './cloud';

type Mode = 'signin' | 'signup' | 'forgot' | 'recovery';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

const PRIVACY =
  '🔒 Your chats, private messages and questions stay on your device. The app shares only your name, email, app version, device type, when you last used it and how many questions you ask (a number, never the words).';

export function showAccount(root: HTMLElement, onDone: () => void, mode: Mode = 'signin', note = '') {
  const field = (id: string, label: string, type = 'text', extra = '') =>
    `<label class="acc-field"><span>${label}</span><input id="${id}" type="${type}" ${extra} /></label>`;
  const body: Record<Mode, string> = {
    signin: `
      ${field('a-email', 'Email', 'email', 'autocomplete="email" required inputmode="email"')}
      ${field('a-pass', 'Password', 'password', 'autocomplete="current-password" required minlength="6"')}
      <button type="submit" class="btn primary wide">Sign in</button>
      <button type="button" class="link-btn small" data-go="forgot">Forgot password?</button>
      <div class="acc-switch">New here? <button type="button" class="link-btn" data-go="signup">Create an account</button></div>`,
    signup: `
      <fieldset class="acc-kind">
        <legend>How will you use Theo AI?</legend>
        <label class="acc-kind-opt"><input type="radio" name="a-kind" value="personal" checked />
          <span><b>Personal</b><small>For my own study. I use my own AI key.</small></span></label>
        <label class="acc-kind-opt"><input type="radio" name="a-kind" value="college" />
          <span><b>College / institution</b><small>My seminary or college gave me a code.</small></span></label>
      </fieldset>
      <div class="acc-row">
        <label class="acc-field acc-title"><span>Title</span>
          <select id="a-title"><option>Br.</option><option>Fr.</option><option>Sr.</option><option>Dn.</option><option>Dr.</option><option>Mr.</option><option>Ms.</option><option value="">None</option></select></label>
        ${field('a-name', 'Your name', 'text', 'autocomplete="name" required maxlength="60" placeholder="e.g. Sonu"')}
      </div>
      ${field('a-email', 'Email', 'email', 'autocomplete="email" required inputmode="email"')}
      ${field('a-pass', 'Choose a password', 'password', 'autocomplete="new-password" required minlength="8" placeholder="At least 8 characters"')}
      <div id="a-code-box" hidden>${field('a-code', 'Institution code', 'text', 'autocapitalize="characters" maxlength="40" placeholder="Given by your seminary or college"')}</div>
      <p class="acc-privacy small">${PRIVACY}</p>
      <button type="submit" class="btn primary wide">Create account</button>
      <div class="acc-switch">Already have an account? <button type="button" class="link-btn" data-go="signin">Sign in</button></div>`,
    forgot: `
      <p class="muted small">Type your email. We will send a link to choose a new password.</p>
      ${field('a-email', 'Email', 'email', 'autocomplete="email" required inputmode="email"')}
      <button type="submit" class="btn primary wide">Send the link</button>
      <div class="acc-switch"><button type="button" class="link-btn" data-go="signin">Back to sign in</button></div>`,
    recovery: `
      <p class="muted small">Choose a new password for your account.</p>
      ${field('a-pass', 'New password', 'password', 'autocomplete="new-password" required minlength="8"')}
      <button type="submit" class="btn primary wide">Save the new password</button>`,
  };
  const heading: Record<Mode, string> = {
    signin: 'Welcome. Sign in to continue',
    signup: 'Create your account',
    forgot: 'Reset your password',
    recovery: 'New password',
  };
  root.innerHTML = `
    <form class="lock-card acc-card" novalidate>
      <h1 class="lock-word"><span class="sr">Theo AI</span><span data-logo="word" aria-hidden="true"></span></h1>
      <p class="muted">${heading[mode]}</p>
      ${note ? `<p class="acc-note" role="status">${esc(note)}</p>` : ''}
      ${body[mode]}
      <p class="error" role="alert"></p>
    </form>`;
  fillLogos();
  root.hidden = false;
  const form = root.querySelector('form')!;
  const err = form.querySelector<HTMLElement>('.error')!;
  const val = (id: string) => form.querySelector<HTMLInputElement | HTMLSelectElement>('#' + id)?.value ?? '';
  form.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => (b.onclick = () => showAccount(root, onDone, b.dataset.go as Mode)));
  setTimeout(() => form.querySelector<HTMLInputElement>('input:not([type=radio])')?.focus(), 50);
  // Personal or college: the college choice asks for the institution's code.
  const codeBox = form.querySelector<HTMLElement>('#a-code-box');
  form.querySelectorAll<HTMLInputElement>('input[name="a-kind"]').forEach(
    (r) =>
      (r.onchange = () => {
        const college = r.value === 'college' && r.checked;
        if (!codeBox) return;
        codeBox.hidden = !college;
        const code = codeBox.querySelector('input')!;
        code.required = college;
        if (college) code.focus();
      }),
  );

  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    const btn = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    const label = btn.textContent;
    btn.disabled = true;
    btn.innerHTML = `<span class="spinner" aria-hidden="true"></span> Please wait…`;
    err.textContent = '';
    try {
      if (mode === 'signin') {
        await signIn(val('a-email'), val('a-pass'));
        done();
      } else if (mode === 'signup') {
        const r = await signUp({ name: val('a-name'), title: val('a-title'), email: val('a-email'), password: val('a-pass'), code: codeBox?.hidden ? '' : val('a-code') });
        if (r.needsEmail) return showAccount(root, onDone, 'signin', 'Almost done: open the link in the email we sent you, then sign in here.');
        if (r.badCode) {
          const again = prompt('That institution code was not found. Check it and type it again (or leave empty to continue as personal and add the code later in Settings):')?.trim();
          if (again) await joinInstitution(again).catch(() => null);
        }
        done();
      } else if (mode === 'forgot') {
        await resetPassword(val('a-email'));
        showAccount(root, onDone, 'signin', 'If that email has an account, a reset link is on its way. Check your inbox.');
      } else {
        await setNewPassword(val('a-pass'));
        history.replaceState(null, '', location.pathname);
        done();
      }
    } catch (x) {
      err.textContent = (x as Error).message;
      form.classList.remove('shake');
      void form.offsetWidth;
      form.classList.add('shake');
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  };
  const done = () => {
    root.hidden = true;
    onDone();
  };
}

/** Settings → "Your account" card. */
export function accountCard(a: { name: string; title: string; email: string; institution?: string | null; approved: boolean; admin?: boolean }, shared: number) {
  return `
    <div class="acc-box">
      <div class="acc-who"><span class="pc-avatar">${esc((a.name.charAt(0) || '?').toUpperCase())}</span>
        <div><b>${esc([a.title, a.name].filter(Boolean).join(' '))}</b><span class="small muted">${esc(a.email)}</span></div></div>
      <p class="small">${a.institution ? `Institution: <b>${esc(a.institution)}</b>` : 'Not linked to an institution yet.'}
        ${!a.approved && !a.admin ? '<br><span class="muted">Waiting for approval: type an institution code below, or ask the app creator.</span>' : ''}
        ${shared ? `<br>${icons.key} Your institution shares an AI key, so you don't need your own.` : ''}</p>
      <div class="add-btns">
        <input id="acc-code" class="acc-inline" placeholder="Institution code" aria-label="Institution code" autocapitalize="characters" />
        <button class="btn sm" type="button" id="acc-join">Join</button>
        <button class="btn sm danger" type="button" id="acc-out">Sign out</button>
      </div>
      <p class="small muted">${PRIVACY}</p>
    </div>`;
}
