// Settings cards for the two no-limit backups: LM Studio (laptop) and the built-in offline brain.
import { lmstudio } from './providers';
import { DEFAULTS, isAndroidApp, loadSettings, saveSettings, type OfflineModelKey } from './settings';
import { icons } from './icons';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function renderLocalBrains(root: HTMLElement) {
  root.innerHTML = `${isAndroidApp() ? '' : lmStudioCard()}${offlineCard()}`;
  if (!isAndroidApp()) wireLmStudio(root);
  wireOffline(root);
}

// ---------------------------------------------------------------- LM Studio
function lmStudioCard(): string {
  const s = loadSettings().lmstudio;
  return `
    <section class="card" id="lm-card">
      <div class="card-head">
        <h2>LM Studio <span class="pill">laptop · no limits</span></h2>
        <label class="switch"><input type="checkbox" id="lm-on" ${s.enabled ? 'checked' : ''} /><span></span><span class="sr">Use LM Studio</span></label>
      </div>
      <p class="muted">Runs an AI model on this computer with the free LM Studio program: no key, no limits, works without internet.
      Slower and less accurate than the online services on an ordinary laptop. It's used when the online services can't answer.</p>
      <details class="howto">
        <summary>${icons.chevron} How to set it up (once)</summary>
        <ol>
          <li>Install LM Studio from <a class="src-link" href="https://lmstudio.ai" target="_blank" rel="noopener noreferrer">lmstudio.ai ${icons.external}</a></li>
          <li>In LM Studio, download a small model, for example <b>Qwen2.5 3B Instruct</b> or <b>Llama 3.2 3B Instruct</b> (about 2 GB).</li>
          <li>Open the <b>Developer</b> tab: load the model, turn on <b>Enable CORS</b>, then press <b>Start server</b>.</li>
          <li>Turn on the switch above and tap <b>Check connection</b>. If Chrome asks to allow access to devices on your local network, tap <b>Allow</b>.</li>
        </ol>
      </details>
      <div class="lm-fields" ${s.enabled ? '' : 'hidden'}>
        <label class="field">Server address
          <input type="text" id="lm-url" value="${esc(s.url)}" spellcheck="false" autocomplete="off" />
        </label>
        <label class="field">Model (leave empty to use the one loaded in LM Studio)
          <input type="text" id="lm-model" value="${esc(s.model)}" list="lm-models" spellcheck="false" autocomplete="off" />
          <datalist id="lm-models"></datalist>
        </label>
        <div class="row-btns">
          <button class="btn ghost sm" id="lm-check">Check connection</button>
          <span class="check-result small" id="lm-result"></span>
        </div>
      </div>
    </section>`;
}

function wireLmStudio(root: HTMLElement) {
  const on = root.querySelector<HTMLInputElement>('#lm-on')!;
  const url = root.querySelector<HTMLInputElement>('#lm-url')!;
  const model = root.querySelector<HTMLInputElement>('#lm-model')!;
  const result = root.querySelector<HTMLElement>('#lm-result')!;
  const save = () => {
    const s = loadSettings();
    s.lmstudio = { enabled: on.checked, url: url.value.trim() || DEFAULTS.lmstudio.url, model: model.value.trim() };
    saveSettings(s);
  };
  on.addEventListener('change', () => {
    save();
    root.querySelector<HTMLElement>('.lm-fields')!.hidden = !on.checked;
  });
  url.addEventListener('change', save);
  model.addEventListener('change', save);
  root.querySelector('#lm-check')!.addEventListener('click', async () => {
    save();
    result.className = 'check-result small';
    result.textContent = 'Checking…';
    try {
      const models = (await lmstudio.listModels('', url.value.trim() || DEFAULTS.lmstudio.url)).filter((m) => !/embed/i.test(m));
      root.querySelector('#lm-models')!.innerHTML = models.map((m) => `<option value="${esc(m)}"></option>`).join('');
      result.className = 'check-result small ok';
      result.textContent = models.length
        ? `✓ Connected. ${models.length} model${models.length > 1 ? 's' : ''} available.`
        : '✓ Connected, but no model is loaded. Load one in LM Studio.';
    } catch {
      result.className = 'check-result small bad';
      result.textContent = '✗ Not reachable. Is LM Studio open, with the server started and CORS turned on?';
    }
  });
}

// ---------------------------------------------------------------- Offline brain
function offlineCard(): string {
  return `
    <section class="card" id="off-card">
      <div class="card-head"><h2>Offline brain <span class="pill">built in · no internet needed</span></h2></div>
      <p class="muted">A small AI that runs inside this app. Download it once (on Wi-Fi), then it can answer even with no internet
      and no key. Its answers are simpler and can contain more mistakes than the online services. Used automatically
      when you're offline or the online services can't answer.</p>
      <div id="off-body" class="off-body"><p class="small muted">Checking…</p></div>
    </section>`;
}

async function wireOffline(root: HTMLElement) {
  const body = root.querySelector<HTMLElement>('#off-body')!;
  const eng = await import('./offline/engine');
  const s = loadSettings();
  // Suggest the Light model on phones and the Best model on the laptop.
  const suggested: OfflineModelKey = isAndroidApp() ? 'light' : 'best';
  const offered = (k: OfflineModelKey) => !eng.OFFLINE_MODELS[k].hidden;
  let choice: OfflineModelKey = s.offline.ready || (offered(s.offline.model) ? s.offline.model : suggested);

  const est = await navigator.storage?.estimate?.().catch(() => undefined);
  const free = est?.quota && est.usage !== undefined ? est.quota - est.usage : undefined;

  const draw = async () => {
    const st = loadSettings();
    const ready = st.offline.ready;
    if (ready && !(await eng.isDownloaded(ready).catch(() => false))) {
      st.offline.ready = '';
      saveSettings(st);
    }
    const readyNow = loadSettings().offline.ready;
    const st2 = loadSettings();
    body.innerHTML = `
      <div class="model-list" role="radiogroup" aria-label="Offline model">
        ${(Object.keys(eng.OFFLINE_MODELS) as OfflineModelKey[])
          .filter((k) => offered(k) || readyNow === k || choice === k)
          .map((k) => {
            const m = eng.OFFLINE_MODELS[k];
            return `<label class="model-opt ${choice === k ? 'sel' : ''}">
              <input type="radio" name="off-model" value="${k}" ${choice === k ? 'checked' : ''} />
              <span class="model-txt"><b>${m.label}${k === suggested ? ' <span class="pill">Suggested</span>' : ''}</b><span class="small muted">${m.detail} · ${eng.formatBytes(m.bytes)}</span></span>
              ${readyNow === k ? '<span class="pill ok">Ready</span>' : ''}
            </label>`;
          })
          .join('')}
      </div>
      <p class="small muted">${free !== undefined ? `Free space for this app: about ${eng.formatBytes(free)}.` : ''}
        ${self.crossOriginIsolated ? `Fast mode is on: the offline brain can use up to ${navigator.hardwareConcurrency || 'several'} processor cores.` : 'Fast mode is not available here (the offline brain uses one processor core, so it is slower).'}
        ${eng.speedInfo()}</p>
      ${
        eng.hasGraphicsChip()
          ? `<label class="check-row"><input type="checkbox" id="off-gpu" ${st2.offline.gpu ? 'checked' : ''} />
             <span>Try the graphics chip <span class="small muted">(faster on some devices; if it doesn't work, the app switches back by itself)</span></span></label>`
          : ''
      }
      <div class="progress" hidden><div class="bar"></div></div>
      <div class="row-btns">
        ${
          readyNow === choice
            ? `<button class="btn ghost sm danger" id="off-delete">Delete from device</button><span class="check-result small ok">✓ Ready to use offline</span>`
            : `<button class="btn primary sm" id="off-download">Download ${eng.formatBytes(eng.OFFLINE_MODELS[choice].bytes)}</button>
               <span class="check-result small" id="off-result">Wi-Fi recommended.</span>`
        }
      </div>`;

    body.querySelector<HTMLInputElement>('#off-gpu')?.addEventListener('change', (e) => {
      const s2 = loadSettings();
      s2.offline.gpu = (e.target as HTMLInputElement).checked;
      saveSettings(s2);
    });

    body.querySelectorAll<HTMLInputElement>('input[name="off-model"]').forEach((r) =>
      r.addEventListener('change', () => {
        choice = r.value as OfflineModelKey;
        const s2 = loadSettings();
        s2.offline.model = choice;
        saveSettings(s2);
        draw();
      }),
    );

    body.querySelector('#off-delete')?.addEventListener('click', async () => {
      if (!confirm('Delete the offline brain from this device? You can download it again later.')) return;
      await eng.deleteModel(choice).catch(() => {});
      const s2 = loadSettings();
      s2.offline.ready = '';
      saveSettings(s2);
      draw();
    });

    const dl = body.querySelector<HTMLButtonElement>('#off-download');
    dl?.addEventListener('click', async () => {
      const m = eng.OFFLINE_MODELS[choice];
      if (free !== undefined && free < m.bytes * 1.1) {
        if (!confirm('This device may not have enough free space for this model. Try anyway?')) return;
      }
      const result = body.querySelector<HTMLElement>('#off-result')!;
      const prog = body.querySelector<HTMLElement>('.progress')!;
      const bar = prog.querySelector<HTMLElement>('.bar')!;
      dl.disabled = true;
      body.querySelectorAll<HTMLInputElement>('input[name="off-model"]').forEach((r) => (r.disabled = true));
      prog.hidden = false;
      result.className = 'check-result small';
      result.textContent = 'Starting download… keep this screen open.';
      try {
        await eng.downloadModel(choice, (loaded, total) => {
          const pct = Math.min(100, Math.round((loaded / total) * 100));
          bar.style.transform = `scaleX(${pct / 100})`;
          result.textContent = `Downloading… ${pct}% (${eng.formatBytes(loaded)} of ${eng.formatBytes(total)})`;
        });
        if (!(await eng.isDownloaded(choice))) throw new Error('incomplete');
        const s2 = loadSettings();
        s2.offline.ready = choice;
        s2.offline.model = choice;
        saveSettings(s2);
        draw();
      } catch (e) {
        console.warn(e);
        result.className = 'check-result small bad';
        result.textContent = '✗ The download stopped. Check the internet connection and tap Download again (it continues where it stopped).';
        dl.disabled = false;
        body.querySelectorAll<HTMLInputElement>('input[name="off-model"]').forEach((r) => (r.disabled = false));
      }
    });
  };
  draw();
}
