// Dashboard front — JFA-015/016/017/018.
// Lecture via /api/metrics + /api/tracker. Écriture statut/notes via
// POST /api/tracker/update. Aucun appel externe.

const app = document.getElementById('app');

const STATUTS = [
  'évaluée', 'cv_généré', 'lettre_générée', 'postulée', 'entretien',
  'relance', 'refus', 'offre', 'acceptée', 'abandonnée',
];

const STATUS_LABELS = {
  'évaluée': 'Évaluées', 'cv_généré': 'CV généré', 'lettre_générée': 'Lettre générée',
  'postulée': 'Postulées', 'relance': 'Relances', 'entretien': 'Entretiens',
  'refus': 'Refus', 'offre': 'Offres', 'acceptée': 'Acceptées', 'abandonnée': 'Abandons',
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstChild;
}

function rowsHtml(obj, labels = {}) {
  const entries = Object.entries(obj).sort((a, b) => b[1] - a[1]);
  if (!entries.length) return '<div class="muted">—</div>';
  return entries.map(([k, v]) =>
    `<div class="row"><span>${esc(labels[k] || k)}</span><span>${v}</span></div>`
  ).join('');
}

function bar(label, value, max, { suffix = '', good = false } = {}) {
  const w = max > 0 ? Math.round((value / max) * 100) : 0;
  return `<div class="bar-wrap">
    <span class="bar-label">${esc(label)}</span>
    <span class="bar-track"><span class="bar-fill${good ? ' good' : ''}" style="width:${w}%"></span></span>
    <span class="bar-val">${value}${suffix}</span>
  </div>`;
}

function archetypeHtml(conv) {
  const entries = Object.entries(conv)
    .filter(([k]) => k && k !== '(vide)')
    .sort((a, b) => b[1].tauxEntretien - a[1].tauxEntretien);
  if (!entries.length) return '<div class="muted">—</div>';
  return entries.map(([arch, d]) =>
    bar(arch, d.tauxEntretien, 100, { suffix: `% · ${d.entretiens}/${d.evaluees}`, good: d.tauxEntretien >= 50 })
  ).join('');
}

// Le score prédit-il les entretiens ? (JFA-039) — taux d'entretien des
// candidatures envoyées, par tranche de score, + verdict calculé côté serveur.
function calibrationHtml(c) {
  if (!c) return '<div class="muted">—</div>';
  const tranches = c.tranches.map(t =>
    t.envoyees
      ? bar(`Score ${t.label}`, t.tauxEntretien, 100, { suffix: `% · ${t.entretiens}/${t.envoyees}`, good: t.tauxEntretien >= 50 })
      : `<div class="bar-wrap"><span class="bar-label">Score ${esc(t.label)}</span><span class="bar-track"></span><span class="bar-val muted">aucune</span></div>`
  ).join('');
  return `<div style="margin-bottom:10px">${esc(c.message)}</div>${tranches}`;
}

// --- Pont vers Claude Code (JFA-019) ---
// Prompt /job contextuel selon le statut. Copié au presse-papier : la personne
// le colle dans Claude Code. AUCUN appel réseau — toute l'IA reste sur l'abonnement.
function promptFor(r) {
  const ent = r.entreprise || '';
  if (r.statut === 'entretien') return `/job entretien ${ent}`;
  if (r.statut === 'postulée' || r.statut === 'relance') return `/job relance ${ent}`;
  return `/job recherche ${ent}`;
}

// --- Kanban (JFA-016) + édition notes (JFA-018) + pont (JFA-019) ---
function jcard(r) {
  const opts = STATUTS.map(s =>
    `<option value="${esc(s)}"${s === r.statut ? ' selected' : ''}>${esc(STATUS_LABELS[s] || s)}</option>`
  ).join('');
  const offre = r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">offre ↗</a>` : '';
  return `<div class="jcard">
    <div class="t">${esc(r.entreprise) || '—'}</div>
    <div class="s">${esc(r.poste)} · ${esc(r.grade) || '?'} · ${esc(r.score) || '?'}</div>
    <select class="js-statut" data-entreprise="${esc(r.entreprise)}" data-poste="${esc(r.poste)}">${opts}</select>
    <input class="js-notes" type="text" placeholder="notes…" value="${esc(r.notes)}"
      data-entreprise="${esc(r.entreprise)}" data-poste="${esc(r.poste)}" />
    <div class="jactions">
      ${offre}
      <button class="js-copy" data-prompt="${esc(promptFor(r))}" title="Copier le prompt à coller dans Claude Code">copier /job</button>
    </div>
  </div>`;
}

function boardHtml(rows) {
  const byStatut = {};
  for (const s of STATUTS) byStatut[s] = [];
  for (const r of rows) (byStatut[r.statut] || (byStatut[r.statut] = [])).push(r);
  return STATUTS.map(s =>
    `<div class="col"><h3>${esc(STATUS_LABELS[s] || s)} (${byStatut[s].length})</h3>${byStatut[s].map(jcard).join('')}</div>`
  ).join('');
}

// À relancer (JFA-014)
function relancesHtml(list) {
  if (!list || !list.length) return '<div class="muted">Aucune relance à faire 👍</div>';
  return list.map(r => `<div class="row">
    <span><strong>${esc(r.entreprise) || '—'}</strong> · ${esc(r.poste)} <span class="muted">(${r.joursDepuis}j)</span></span>
    <button class="js-copy" data-prompt="${esc('/job relance ' + (r.entreprise || ''))}">copier /job relance</button>
  </div>`).join('');
}

// Nouvelles offres du scan (JFA-013)
function pipelineHtml(nouvelles) {
  if (!nouvelles || !nouvelles.length) return '<div class="muted">Aucune nouvelle offre en attente.</div>';
  const items = nouvelles.slice(0, 30).map(r => `<div class="row">
    <span>${r.url ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.entreprise) || '—'}</a>` : (esc(r.entreprise) || '—')} · ${esc(r.poste)} <span class="muted">(${esc(r.source)})</span></span>
  </div>`).join('');
  return items;
}

function render(m, rows, relances, pipeline) {
  const nb = (pipeline && pipeline.length) || 0;
  const pipelineSection = `
      <section>
        <h2>🆕 Nouvelles offres (scan) <span class="muted" style="font-weight:400;font-size:13px">— ${nb} en attente · <code>/job pipeline</code> pour évaluer</span></h2>
        <div class="card">${pipelineHtml(pipeline)}</div>
      </section>`;

  if (!m.total) {
    app.innerHTML = '';
    app.appendChild(el(`<div>
      <div class="empty">Tracker vide.<br>Lance des évaluations via <code>/job</code> dans Claude Code pour alimenter le dashboard.</div>
      ${nb ? pipelineSection : ''}
    </div>`));
    return;
  }

  const f = m.funnel;
  app.innerHTML = '';
  app.appendChild(el(`
    <div>
      <div class="grid">
        <div class="card"><h2>Total évaluées</h2><div class="big">${m.total}</div></div>
        <div class="card"><h2>Score moyen</h2><div class="big">${m.scoreMoyen ?? 'n/a'}</div></div>
        <div class="card"><h2>Taux de réponse</h2><div class="big">${m.taux.reponse}%</div><div class="muted">des postulées</div></div>
        <div class="card"><h2>Taux d'entretien</h2><div class="big">${m.taux.entretien}%</div><div class="muted">des postulées</div></div>
      </div>

      ${pipelineSection}

      <section>
        <h2>🔔 À relancer <span class="muted" style="font-weight:400;font-size:13px">— postulées sans réponse ≥ 14j</span></h2>
        <div class="card">${relancesHtml(relances)}</div>
      </section>

      <section>
        <h2>Funnel</h2>
        <div class="card">
          ${bar('Évaluées', f.evaluees, f.evaluees)}
          ${bar('Postulées', f.postulees, f.evaluees)}
          ${bar('Entretiens', f.entretiens, f.evaluees)}
          ${bar('Offres', f.offres, f.evaluees)}
          ${bar('Acceptées', f.acceptees, f.evaluees, { good: true })}
          <div class="row" style="margin-top:8px"><span class="muted">Refus / Abandons</span><span class="muted">${f.refus} / ${f.abandons}</span></div>
        </div>
      </section>

      <section>
        <h2>Conversion par archétype</h2>
        <div class="card">${archetypeHtml(m.archetypesConversion)}</div>
      </section>

      <section>
        <h2>Le score prédit-il les entretiens ? <span class="muted" style="font-weight:400;font-size:13px">— taux d'entretien des candidatures envoyées, par tranche de score</span></h2>
        <div class="card">${calibrationHtml(m.calibration)}</div>
      </section>

      <section>
        <h2>Pipeline <span class="muted" style="font-weight:400;font-size:13px">— change le statut ou édite les notes, c'est écrit dans tracker.tsv</span></h2>
        <div class="board">${boardHtml(rows)}</div>
      </section>

      <section>
        <h2>Répartition par grade</h2>
        <div class="card">${rowsHtml(m.parGrade)}</div>
      </section>
    </div>
  `));
}

// --- Profil actif + jeton d'accès (JFA-029 / JFA-030) ---
// Le dashboard lit et écrit le tracker D'UN profil. Avec plusieurs profils, le
// serveur exige lequel : on le passe explicitement partout.
const _url = new URL(location.href);
const _urlToken = _url.searchParams.get('t');
if (_urlToken) localStorage.setItem('jfa_token', _urlToken);
const TOKEN = localStorage.getItem('jfa_token') || null;
let PROFIL = localStorage.getItem('jfa_profil') || _url.searchParams.get('profil') || null;

function api(path, params = {}) {
  const u = new URL(path, location.origin);
  if (PROFIL) u.searchParams.set('profil', PROFIL);
  if (TOKEN) u.searchParams.set('t', TOKEN);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.pathname + u.search;
}
const authHeaders = () => (TOKEN ? { 'X-JFA-Token': TOKEN } : {});

async function postUpdate(payload) {
  const res = await fetch(api('/api/tracker/update'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ ...payload, profile: PROFIL }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// Délégation d'événements : statut (change) et notes (blur).
app.addEventListener('change', async e => {
  const sel = e.target.closest('.js-statut');
  if (!sel) return;
  try {
    await postUpdate({ entreprise: sel.dataset.entreprise, poste: sel.dataset.poste, statut: sel.value });
    load(); // recalcule funnel/taux
  } catch (err) { alert('Échec MAJ statut : ' + err.message); load(); }
});

app.addEventListener('blur', async e => {
  const inp = e.target.closest('.js-notes');
  if (!inp) return;
  try {
    await postUpdate({ entreprise: inp.dataset.entreprise, poste: inp.dataset.poste, notes: inp.value });
  } catch (err) { alert('Échec MAJ notes : ' + err.message); }
}, true);

// Copie du prompt /job vers le presse-papier (JFA-019).
app.addEventListener('click', async e => {
  const btn = e.target.closest('.js-copy');
  if (!btn) return;
  const prompt = btn.dataset.prompt;
  try {
    await navigator.clipboard.writeText(prompt);
    const old = btn.textContent;
    btn.textContent = 'copié ✓';
    setTimeout(() => { btn.textContent = old; }, 1200);
  } catch {
    window.prompt('Copie ce prompt dans Claude Code :', prompt);
  }
});

// Sélecteur de profil, injecté dans l'en-tête quand il y en a plusieurs.
async function initProfil() {
  const r = await fetch(api('/api/profils'), { headers: authHeaders() });
  const { profils = [] } = await r.json();
  if (!profils.length) return;
  if (!PROFIL || !profils.some(p => p.slug === PROFIL)) PROFIL = profils[0].slug;
  localStorage.setItem('jfa_profil', PROFIL);
  if (profils.length < 2) return;

  const sub = document.querySelector('header .sub');
  const wrap = document.createElement('div');
  wrap.style.marginTop = '8px';
  wrap.innerHTML = `<label style="font-size:13px;color:var(--muted)">Profil :
    <select id="profilSel" style="background:var(--card);color:var(--txt);border:1px solid var(--line);border-radius:6px;padding:3px 6px;font-size:13px">
      ${profils.map(p => `<option value="${esc(p.slug)}"${p.slug === PROFIL ? ' selected' : ''}>${esc(p.slug)}</option>`).join('')}
    </select></label>`;
  sub?.after(wrap);
  document.getElementById('profilSel').addEventListener('change', e => {
    PROFIL = e.target.value;
    localStorage.setItem('jfa_profil', PROFIL);
    load();
  });
}

async function load() {
  try {
    const [m, t, rel, pipe] = await Promise.all([
      fetch(api('/api/metrics'), { headers: authHeaders() }).then(r => r.json()),
      fetch(api('/api/tracker'), { headers: authHeaders() }).then(r => r.json()),
      fetch(api('/api/relances'), { headers: authHeaders() }).then(r => r.json()),
      fetch(api('/api/pipeline'), { headers: authHeaders() }).then(r => r.json()),
    ]);
    if (m.error) throw new Error(m.error);
    render(m, t.rows || [], rel.relances || [], pipe.nouvelles || []);
  } catch (err) {
    app.innerHTML = `<div class="empty">Erreur de chargement : ${esc(err.message)}</div>`;
  }
}

initProfil().then(load).catch(load);
