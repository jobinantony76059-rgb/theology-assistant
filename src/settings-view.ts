import { cloudOn, getAccount, joinInstitution, sharedKeys, sync } from './cloud';
import { accountCard } from './account-view';
import { PROVIDERS } from './providers';
import type { CloudId } from './providers/types';
import { renderLocalBrains } from './settings-local';
import { DEFAULTS, loadSettings, saveSettings } from './settings';
import { getMeta } from './library/library';
import { icons } from './icons';

const KEY_HELP: Record<CloudId, { url: string; steps: string }> = {
  gemini: {
    url: 'https://aistudio.google.com/apikey',
    steps:
      'Open Google AI Studio, sign in with a Google account, tap "Create API key", then copy it and paste it here. Free. Also searches the internet for answers.',
  },
  groq: {
    url: 'https://console.groq.com/keys',
    steps: 'Open the Groq console, sign in, tap "Create API Key", copy and paste it here. Free and very fast.',
  },
  openrouter: {
    url: 'https://openrouter.ai/settings/keys',
    steps: 'Open OpenRouter, sign in, tap "Create Key", copy and paste it here. Use a model ending in ":free".',
  },
};

interface Handlers {
  onLock: () => void;
  onClearChats: () => Promise<void>;
}

export function renderSettings(root: HTMLElement, handlers: Handlers) {
  const s = loadSettings();

  const draw = () => {
    const acc = cloudOn() ? getAccount() : null;
    root.innerHTML = `
      ${acc ? `<section class="card"><h2>Your account</h2>${accountCard(acc, sharedKeys().length)}</section>` : ''}
      <section class="card">
        <h2>Online AI services</h2>
        <p class="muted">Paste at least one free key. The app tries them from top to bottom and switches
        automatically if one reaches its free limit. Keys are saved only on this device.</p>
        <div id="providers"></div>
      </section>

      <div id="local-brains"></div>

      <section class="card">
        <h2>Library</h2>
        <p class="muted">Before answering, the app searches these public-domain books and shows the passages it used.</p>
        <div id="lib-info" class="small muted">Loading…</div>
      </section>

      <section class="card">
        <h2>Privacy</h2>
        <p><b>Online:</b> your question is sent to the online AI service you set up above (for example Google or Groq)
        so that it can write the answer. Your API keys never leave this device except to talk to that service.</p>
        <p><b>LM Studio and the offline brain:</b> nothing is sent anywhere. The answer is made on this device.</p>
        <p>Your chats are saved only in this browser on this device.</p>
        <p class="muted small">The passcode is a light lock that keeps casual visitors out. It is not strong security.</p>
      </section>

      <section class="card">
        <h2>Data</h2>
        <div class="row-btns">
          <button id="clear-chats" class="btn danger">Delete all chats</button>
          <button id="lock-now" class="btn ghost">${cloudOn() ? 'Sign out' : 'Lock app'}</button>
        </div>
      </section>
      <p class="muted small center">Theo AI · made for Brother Sonu · version 1.1</p>`;

    renderLocalBrains(root.querySelector('#local-brains')!);
    const box = root.querySelector('#providers')!;
    s.order.forEach((id, idx) => {
      const p = PROVIDERS[id];
      const cfg = s.providers[id];
      const help = KEY_HELP[id];
      const el = document.createElement('div');
      el.className = 'provider';
      el.innerHTML = `
        <div class="provider-head">
          <span class="order-num">${idx + 1}</span>
          <strong>${p.label}</strong>
          <span class="spacer"></span>
          <button class="icon-btn sm" data-act="up" ${idx === 0 ? 'disabled' : ''} aria-label="Move up">${icons.up}</button>
          <button class="icon-btn sm" data-act="down" ${idx === s.order.length - 1 ? 'disabled' : ''} aria-label="Move down">${icons.down}</button>
        </div>
        <p class="muted small">${help.steps} <a class="src-link" href="${help.url}" target="_blank" rel="noopener noreferrer">Get a free key ${icons.external}</a></p>
        <label class="field">API key
          <div class="key-row">
            <input type="password" data-f="key" value="" placeholder="Paste key here" autocomplete="off" spellcheck="false" />
            <button class="btn ghost sm" data-act="show">Show</button>
          </div>
        </label>
        <label class="field">Model
          <input type="text" data-f="model" list="models-${id}" autocomplete="off" spellcheck="false" />
          <datalist id="models-${id}"></datalist>
        </label>
        <div class="row-btns">
          <button class="btn ghost sm" data-act="check">Check key</button>
          <button class="btn ghost sm" data-act="reset">Default model</button>
          <span class="check-result small"></span>
        </div>`;
      const keyIn = el.querySelector<HTMLInputElement>('[data-f="key"]')!;
      const modelIn = el.querySelector<HTMLInputElement>('[data-f="model"]')!;
      const result = el.querySelector<HTMLElement>('.check-result')!;
      keyIn.value = cfg.key;
      modelIn.value = cfg.model;

      keyIn.addEventListener('change', () => {
        cfg.key = keyIn.value.trim();
        saveSettings(s);
        result.textContent = cfg.key ? 'Saved.' : 'Removed.';
      });
      modelIn.addEventListener('change', () => {
        cfg.model = modelIn.value.trim() || DEFAULTS.providers[id].model;
        modelIn.value = cfg.model;
        saveSettings(s);
        result.textContent = 'Saved.';
      });

      el.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) =>
        b.addEventListener('click', async (e) => {
          e.preventDefault();
          const act = b.dataset.act;
          if (act === 'up' || act === 'down') {
            const j = act === 'up' ? idx - 1 : idx + 1;
            [s.order[idx], s.order[j]] = [s.order[j], s.order[idx]];
            saveSettings(s);
            draw();
          } else if (act === 'show') {
            keyIn.type = keyIn.type === 'password' ? 'text' : 'password';
            b.textContent = keyIn.type === 'password' ? 'Show' : 'Hide';
          } else if (act === 'reset') {
            cfg.model = DEFAULTS.providers[id].model;
            modelIn.value = cfg.model;
            saveSettings(s);
            result.textContent = 'Saved.';
          } else if (act === 'check') {
            cfg.key = keyIn.value.trim();
            saveSettings(s);
            if (!cfg.key) {
              result.textContent = 'Paste a key first.';
              return;
            }
            result.textContent = 'Checking…';
            try {
              const models = await p.listModels(cfg.key);
              const dl = el.querySelector('datalist')!;
              dl.innerHTML = models.map((m) => `<option value="${m}"></option>`).join('');
              const ok = models.includes(cfg.model);
              result.textContent = ok
                ? `✓ Key works. Model "${cfg.model}" is available.`
                : `✓ Key works. ${models.length} models found — tap the Model box to pick one.`;
              result.className = 'check-result small ok';
            } catch (err: any) {
              result.textContent = '✗ ' + (err?.message ?? 'Could not check the key.');
              result.className = 'check-result small bad';
            }
          }
        }),
      );
      box.appendChild(el);
    });

    root.querySelector('#clear-chats')!.addEventListener('click', async () => {
      if (confirm('Delete ALL chats on this device? This cannot be undone.')) {
        await handlers.onClearChats();
        alert('All chats deleted.');
      }
    });
    root.querySelector('#lock-now')!.addEventListener('click', handlers.onLock);
    root.querySelector('#acc-out')?.addEventListener('click', handlers.onLock);
    root.querySelector('#acc-join')?.addEventListener('click', async () => {
      const code = root.querySelector<HTMLInputElement>('#acc-code')!.value.trim();
      if (!code) return;
      try {
        const name = await joinInstitution(code);
        if (!name) return alert('That code was not found. Check it with your institution.');
        await sync().catch(() => null);
        alert(`You joined ${name}.`);
        draw();
      } catch (e) {
        alert((e as Error).message);
      }
    });

    getMeta()
      .then((m) => {
        const box = root.querySelector('#lib-info');
        if (!box) return;
        const byWork = new Map<string, { author: string; tradition: string; n: number }>();
        for (const w of m.works) {
          // group the many Apostolic Fathers letters under one line
          const key = w.tradition === 'Early Church Fathers' && !w.work.startsWith('Confessions') ? 'The Apostolic Fathers (ANF vol. 1, 1870)' : w.work;
          const cur = byWork.get(key) ?? { author: key.startsWith('The Apostolic') ? 'Clement, Ignatius, Polycarp and others' : w.author, tradition: w.tradition, n: 0 };
          cur.n += w.passages;
          byWork.set(key, cur);
        }
        box.innerHTML =
          '<ul class="lib-list">' +
          [...byWork.entries()]
            .map(([work, v]) => `<li><b>${work}</b>: ${v.author} · ${v.tradition} · ${v.n.toLocaleString()} passages</li>`)
            .join('') +
          `</ul><p>${m.count.toLocaleString()} passages in total.</p>`;
      })
      .catch(() => {
        const box = root.querySelector('#lib-info');
        if (box) box.textContent = 'The library could not be loaded (are you offline?).';
      });
  };

  draw();
}
