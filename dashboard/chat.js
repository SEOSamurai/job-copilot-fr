// Chat copilote de candidature (JFA-023d). Consomme le flux SSE du worker
// (relayé par server.mjs) et cache le plumbing : les events techniques (outils,
// auth, session) deviennent une progression en français simple. La personne
// ne voit ni « agent », ni noms d'outils, ni JSON.

const logEl = document.getElementById('log');
const inputEl = document.getElementById('input');
const sendBtn = document.getElementById('send');
const newBtn = document.getElementById('new');
const statusEl = document.getElementById('status');
const whoEl = document.getElementById('who');
const addWhoBtn = document.getElementById('addWho');
const clipBtn = document.getElementById('clip');
const fileEl = document.getElementById('file');
const attachedEl = document.getElementById('attached');
const veilleEl = document.getElementById('veille');
const veilleBarEl = document.getElementById('veilleBar');
const veilleListEl = document.getElementById('veilleList');
const veilleCountEl = document.getElementById('veilleCount');
const veilleCaretEl = document.getElementById('veilleCaret');

let attachments = [];     // fichiers déposés, en attente d'envoi (JFA-033)
let lastText = '';        // dernier message envoyé (pour « génère quand même »)
let pendingNewJob = false; // le prochain envoi démarre une nouvelle candidature
let bot = null;            // bulle assistant du tour en cours
let streamed = '';         // texte accumulé du tour
let profil = null;         // profil actif (qui candidate) — jamais devinée côté serveur

// Jeton d'accès (uniquement nécessaire quand le serveur est exposé au réseau).
// Fourni une fois dans l'URL (?t=…), puis mémorisé pour les appels suivants.
const url = new URL(location.href);
const urlToken = url.searchParams.get('t');
if (urlToken) localStorage.setItem('jfa_token', urlToken);
const TOKEN = localStorage.getItem('jfa_token') || null;

function withToken(path) {
  if (!TOKEN) return path;
  const u = new URL(path, location.origin);
  u.searchParams.set('t', TOKEN);
  return u.pathname + u.search;
}
const authHeaders = () => (TOKEN ? { 'X-JFA-Token': TOKEN } : {});

// Noms d'outils → progression lisible (jamais montrer le nom brut).
const TOOL_LABEL = {
  Read: 'Je lis ton profil et l’offre…',
  Glob: 'Je parcours tes infos…',
  Grep: 'Je parcours tes infos…',
  mcp__jfa__generate_pdf: 'Je prépare un document…',
  mcp__jfa__save_report: 'J’enregistre l’évaluation…',
  mcp__jfa__append_candidature: 'Je mets à jour ton suivi…',
  mcp__jfa__update_candidature: 'Je mets à jour ton suivi…',
  mcp__jfa__save_profile: 'J’enregistre ton profil…',
};

function scroll() { logEl.scrollTop = logEl.scrollHeight; }

function addMsg(role, text) {
  const wrap = document.createElement('div');
  wrap.className = `msg ${role}`;
  const b = document.createElement('div');
  b.className = 'bubble';
  b.textContent = text;
  wrap.appendChild(b);
  logEl.appendChild(wrap);
  scroll();
  return b;
}

function startBotTurn() {
  streamed = '';
  bot = addMsg('bot', 'Je prépare ta candidature… (~1 min)');
  const prog = document.createElement('div');
  prog.className = 'progress';
  bot.parentElement.appendChild(prog);
  bot._prog = prog;
  bot._steps = new Set();
}

function addStep(text) {
  if (!bot || bot._steps.has(text)) return;
  bot._steps.add(text);
  const s = document.createElement('span');
  s.className = 'step';
  s.textContent = `· ${text}`;
  bot._prog.appendChild(s);
  scroll();
}

function setBusy(busy) {
  sendBtn.disabled = busy;
  sendBtn.textContent = busy ? '…' : 'Envoyer';
}

async function post(text, { force = false, newJob = false, files = [] } = {}) {
  const r = await fetch(withToken('/api/chat/message'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ text, force, newJob, profile: profil, attachments: files }),
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    addMsg('bot', `Oups, je n'ai pas pu envoyer : ${e.error || r.status}`).classList.add('err');
    setBusy(false);
  }
}

function send() {
  const text = inputEl.value.trim();
  // Un fichier joint seul suffit (« voici mon CV » sans un mot).
  const files = attachments.filter(a => a.path).map(a => a.path);
  if ((!text && !files.length) || sendBtn.disabled) return;
  if (pendingNewJob) {
    const d = document.createElement('div');
    d.className = 'msg bot';
    d.innerHTML = '<div class="bubble" style="opacity:.7">— nouvelle candidature —</div>';
    logEl.appendChild(d);
  }
  const shown = files.length
    ? `${text}${text ? '\n' : ''}📎 ${attachments.map(a => a.name).join(', ')}`
    : text;
  addMsg('me', shown);
  lastText = text;
  setBusy(true);
  post(text, { newJob: pendingNewJob, files });
  pendingNewJob = false;
  attachments = [];
  renderAttachments();
  inputEl.value = '';
  inputEl.focus();
}

// Rendu d'un sous-ensemble de markdown (titres, gras, code) SANS innerHTML :
// chaque morceau devient un nœud créé un par un, son texte posé par
// textContent. Le message de l'agent peut citer une offre écrite par un
// inconnu : aucune balise qu'il contiendrait n'est jamais interprétée.
function renderMarkdown(el, text) {
  el.textContent = '';
  const lines = String(text).split('\n');
  lines.forEach((line, i) => {
    const titre = line.match(/^#{1,6}\s+(.*)$/);
    const parent = titre ? el.appendChild(document.createElement('strong')) : el;
    const contenu = titre ? titre[1] : line;
    // **gras** et `code` ; le reste reste du texte brut.
    for (const part of contenu.split(/(\*\*[^*]+\*\*|`[^`]+`)/)) {
      if (!part) continue;
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        parent.appendChild(document.createElement('strong')).textContent = part.slice(2, -2);
      } else if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        parent.appendChild(document.createElement('code')).textContent = part.slice(1, -1);
      } else {
        parent.appendChild(document.createTextNode(part));
      }
    }
    if (i < lines.length - 1) el.appendChild(document.createTextNode('\n'));
  });
}

function finalize(result) {
  if (!bot) startBotTurn();
  renderMarkdown(bot, result?.message || '(terminé)');
  const status = result?.status;

  const pdfs = result?.artifacts?.pdfs || [];
  if (pdfs.length) {
    const files = document.createElement('div');
    files.className = 'files';
    for (const p of pdfs) {
      const a = document.createElement('a');
      a.href = pdfHref(p.path);
      a.target = '_blank';
      a.textContent = p.type === 'lettre' ? '📄 Lettre de motivation' : '📄 CV';
      files.appendChild(a);
    }
    bot.parentElement.appendChild(files);
  }

  // Session Claude expirée : c'est la personne qui administre l'outil qui doit reconnecter, pas la personne.
  // On le dit sans jargon et sans faire croire à un bug de sa part (JFA-026).
  if (status === 'auth-required') {
    bot.textContent = 'Je ne peux pas travailler pour le moment : la connexion à l’assistant a expiré. La personne qui administre l’outil doit la renouveler, puis tu pourras relancer.';
    bot.classList.add('err');
    scroll();
    return;
  }

  // Onboarding : la conversation continue, aucun document n'est attendu.
  if (status === 'onboarding' || status === 'onboarding-done') {
    if (status === 'onboarding-done') {
      const d = document.createElement('div');
      d.className = 'card-cand';
      d.textContent = 'Ton profil est enregistré ✅ Tu peux maintenant coller une offre d’emploi.';
      bot.parentElement.appendChild(d);
    }
    scroll();
    return;
  }

  if (status === 'no-docs') {
    const btn = document.createElement('button');
    btn.className = 'btn-force';
    btn.textContent = 'Générer quand même';
    btn.onclick = () => {
      btn.disabled = true;
      addMsg('me', '(générer quand même)');
      setBusy(true);
      post(lastText, { force: true });
    };
    bot.parentElement.appendChild(btn);
  }
  scroll();
}

function handle(ev) {
  let data;
  try { data = JSON.parse(ev.data); } catch { return; }
  // Le flux SSE est commun au serveur : on ignore ce qui concerne un autre
  // profil (sinon deux personnes verraient passer la candidature de l'autre).
  if (data.profile && profil && data.profile !== profil) return;
  switch (data.type) {
    case 'ready':
      statusEl.textContent = 'prêt'; statusEl.classList.add('on'); break;
    case 'turn-start':
      startBotTurn(); break;
    case 'text':
      if (!bot) startBotTurn();
      streamed += (streamed ? '\n' : '') + data.text;
      bot.textContent = streamed;
      scroll(); break;
    case 'tool':
      addStep(TOOL_LABEL[data.name] || 'Je travaille…'); break;
    case 'turn-done':
      finalize(data.result); setBusy(false); break;
    case 'turn-error':
      if (!bot) startBotTurn();
      bot.textContent = `Désolée, un souci est survenu : ${data.message}`;
      bot.classList.add('err'); setBusy(false); break;
    case 'worker-exit':
      statusEl.textContent = 'interrompu'; statusEl.classList.remove('on');
      if (sendBtn.disabled) { if (bot) { bot.textContent = 'Connexion interrompue — réessaie.'; bot.classList.add('err'); } setBusy(false); }
      break;
    // 'session', 'auth', 'warn' : internes, non affichés
    default: break;
  }
}

function connect() {
  const es = new EventSource(withToken('/api/chat/stream'));
  es.onopen = () => { statusEl.textContent = 'prêt'; statusEl.classList.add('on'); };
  es.onmessage = handle;
  es.onerror = () => { statusEl.textContent = 'reconnexion…'; statusEl.classList.remove('on'); };
}

// Charge les profils. Un seul → sélecteur masqué (aucune friction). Plusieurs →
// choix explicite, mémorisé, car le serveur refuse de deviner qui candidate.
async function loadProfiles() {
  try {
    const r = await fetch(withToken('/api/profils'), { headers: authHeaders() });
    const { profils = [] } = await r.json();
    if (!profils.length) {
      addMsg('bot', "Aucun profil n'existe encore. Clique sur « + » à côté de « Profil » pour créer le tien — je te poserai ensuite quelques questions.");
      return;
    }
    const saved = localStorage.getItem('jfa_profil');
    profil = (saved && profils.some(p => p.slug === saved)) ? saved : profils[0].slug;
    whoEl.innerHTML = '';
    for (const p of profils) {
      const o = document.createElement('option');
      o.value = p.slug;
      o.textContent = p.onboarde ? p.slug : `${p.slug} (à compléter)`;
      whoEl.appendChild(o);
    }
    whoEl.value = profil;
    whoEl.addEventListener('change', () => {
      profil = whoEl.value;
      localStorage.setItem('jfa_profil', profil);
      addMsg('bot', `On passe sur le profil « ${profil} ».`);
      loadVeille(); // chaque profil a SA veille
    });
  } catch {
    addMsg('bot', "Je n'ai pas pu charger les profils. Vérifie que le serveur tourne.").classList.add('err');
  }
}

sendBtn.addEventListener('click', send);
inputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); }
});
newBtn.addEventListener('click', () => { pendingNewJob = true; inputEl.focus(); inputEl.placeholder = 'Nouvelle offre — colle-la ici…'; });

// Les liens PDF doivent aussi porter le jeton quand le serveur est exposé.
function pdfHref(path) { return withToken(`/${path}`); }

// --- Dépôt de fichier (JFA-033) ---
// Le fichier part vers le serveur DÈS la sélection (il faut un chemin avant de
// pouvoir en parler à l'agent), mais il n'est transmis à l'agent qu'à l'envoi du
// message : la personne peut encore retirer une pièce jointe avant d'envoyer.

function renderAttachments() {
  attachedEl.innerHTML = '';
  for (const a of attachments) {
    const chip = document.createElement('span');
    chip.className = `chip${a.path ? '' : ' up'}`;
    const label = document.createElement('span');
    label.textContent = a.path ? `📎 ${a.name}` : `⏳ ${a.name}`;
    chip.appendChild(label);
    if (a.path) {
      const x = document.createElement('button');
      x.textContent = '✕';
      x.title = 'Retirer';
      x.onclick = () => { attachments = attachments.filter(o => o !== a); renderAttachments(); };
      chip.appendChild(x);
    }
    attachedEl.appendChild(chip);
  }
}

async function upload(file) {
  const entry = { name: file.name, path: null };
  attachments.push(entry);
  renderAttachments();
  try {
    const form = new FormData();
    form.append('file', file);
    const r = await fetch(withToken(`/api/upload?profil=${encodeURIComponent(profil ?? '')}`), {
      method: 'POST', headers: authHeaders(), body: form,
    });
    const data = await r.json();
    if (!r.ok || !data.ok) throw new Error(data.error || `HTTP ${r.status}`);
    entry.path = data.path;
    entry.name = data.name;
  } catch (e) {
    attachments = attachments.filter(o => o !== entry);
    addMsg('bot', `Je n'ai pas pu récupérer « ${file.name} » : ${e.message}`).classList.add('err');
  }
  renderAttachments();
}

clipBtn.addEventListener('click', () => fileEl.click());
fileEl.addEventListener('change', async () => {
  for (const f of fileEl.files) await upload(f);
  fileEl.value = ''; // permet de re-choisir le même fichier
  inputEl.focus();
});

// Créer un profil depuis le chat : l'onboarding se poursuit dans la conversation.
addWhoBtn.addEventListener('click', async () => {
  const nom = window.prompt('Prénom de la personne (crée un nouveau profil) :');
  if (!nom || !nom.trim()) return;
  try {
    const r = await fetch(withToken('/api/profils'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({ nom: nom.trim() }),
    });
    const data = await r.json();
    if (!r.ok || !data.ok) throw new Error(data.error || `HTTP ${r.status}`);
    await loadProfiles();
    profil = data.slug;
    whoEl.value = profil;
    localStorage.setItem('jfa_profil', profil);
    addMsg('bot', `Profil « ${profil} » créé. Présente-toi en quelques mots (prénom, formation, ce que tu cherches) et je te pose les questions au fur et à mesure.`);
  } catch (e) {
    addMsg('bot', `Je n'ai pas pu créer le profil : ${e.message}`).classList.add('err');
  }
});

// --- Veille : offres du scan de fond (JFA-032) ---
//
// HORS CHEMIN CRITIQUE : un échec ici ne doit jamais gêner le flux « colle une
// offre ». Le panneau reste simplement caché.
//
// POURQUOI ON NE RÉCUPÈRE PAS L'ANNONCE AUTOMATIQUEMENT : `pipeline.tsv` ne
// porte que des métadonnées (entreprise, poste, lieu, URL) — pas le texte de
// l'offre. Et l'agent n'a AUCUN outil réseau, par conception (moindre privilège,
// anti-exfiltration — cf. worker/permissions.mjs) : il ne peut pas aller lire
// l'URL. Le clic ouvre donc l'annonce et amorce le message ; la personne colle
// la description. Contourner ça demanderait de rendre le réseau à l'agent, ce
// qui casserait la défense anti-injection.

const VEILLE_MAX = 15; // on n'inonde pas l'UI ; les plus récentes d'abord

function veilleRow(o) {
  const row = document.createElement('div');
  row.className = 'veille-row';

  const co = document.createElement('span');
  co.className = 'co';
  co.textContent = o.entreprise || '(entreprise inconnue)';

  const po = document.createElement('span');
  po.className = 'po';
  po.textContent = [o.poste, o.lieu].filter(Boolean).join(' · ') || '—';

  const src = document.createElement('span');
  src.className = 'src';
  src.textContent = o.source || '?';

  const use = document.createElement('button');
  use.className = 'use';
  use.textContent = 'Candidater';
  use.onclick = () => {
    // Ouvre l'annonce pour que la personne puisse copier la description.
    if (o.url) window.open(o.url, '_blank', 'noopener');
    // Pas de .filter(Boolean) ici : il mangerait aussi les lignes vides, or ce
    // sont elles qui aèrent le message et laissent une ligne où taper. Les
    // champs absents sont écartés un par un, par spread.
    inputEl.value = [
      `Offre repérée par la veille (${o.source || 'source inconnue'}) :`,
      `- Entreprise : ${o.entreprise || '?'}`,
      `- Poste : ${o.poste || '?'}`,
      ...(o.lieu ? [`- Lieu : ${o.lieu}`] : []),
      ...(o.url ? [`- Annonce : ${o.url}`] : []),
      '',
      "Colle ci-dessous le texte de l'annonce (je n'y ai pas accès depuis ici) :",
      '',
    ].join('\n');
    pendingNewJob = true; // c'est une nouvelle candidature, pas un tour de suivi
    veilleEl.classList.remove('open');
    veilleCaretEl.textContent = '▾';
    inputEl.focus();
    inputEl.setSelectionRange(inputEl.value.length, inputEl.value.length);
  };

  // Offre d'exemple (démo) : le texte complet est connu du serveur. « Évaluer »
  // l'envoie TEL QUEL, sans le retoucher : son empreinte désigne la réponse
  // enregistrée à rejouer (worker/replay.mjs). Constat Codex 10 : sans ce
  // bouton, rien ne reliait une offre de la veille à son évaluation.
  if (o.source === 'fixtures') {
    use.textContent = 'Évaluer';
    use.onclick = async () => {
      try {
        const r = await fetch(withToken(`/api/offre-exemple?url=${encodeURIComponent(o.url)}`), { headers: authHeaders() });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const { texte } = await r.json();
        inputEl.value = texte;
        pendingNewJob = true;
        veilleEl.classList.remove('open');
        veilleCaretEl.textContent = '▾';
        send();
      } catch (e) {
        addMsg('bot', `Je n'ai pas pu lire cette offre d'exemple : ${e.message}`).classList.add('err');
      }
    };
  }

  row.append(co, po, src, use);
  return row;
}

async function loadVeille() {
  try {
    // La veille est scopée par profil (JFA-034) : sans `profil`, le serveur
    // refuse plutôt que de montrer les offres de quelqu'un d'autre.
    const r = await fetch(withToken(`/api/pipeline?profil=${encodeURIComponent(profil ?? '')}`), { headers: authHeaders() });
    if (!r.ok) return;
    const { nouvelles = [] } = await r.json();
    if (!nouvelles.length) return;
    veilleCountEl.textContent = String(nouvelles.length);
    veilleListEl.innerHTML = '';
    // Les plus récentes d'abord (la date est en ISO, donc triable telle quelle).
    const recentes = [...nouvelles]
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
      .slice(0, VEILLE_MAX);
    for (const o of recentes) veilleListEl.appendChild(veilleRow(o));
    if (nouvelles.length > recentes.length) {
      const more = document.createElement('div');
      more.className = 'veille-row';
      more.style.color = 'var(--muted)';
      more.textContent = `… et ${nouvelles.length - recentes.length} autre(s) — visibles dans le dashboard.`;
      veilleListEl.appendChild(more);
    }
    veilleEl.hidden = false;
  } catch {
    // silencieux : la veille est un bonus, pas le chemin critique
  }
}

veilleBarEl.addEventListener('click', () => {
  const open = veilleEl.classList.toggle('open');
  veilleCaretEl.textContent = open ? '▴' : '▾';
});

// loadVeille() APRES loadProfiles() : la veille est scopee par profil, et
// `profil` n'est resolu qu'une fois les profils charges. L'appeler avant
// enverrait `profil=` vide et le serveur refuserait (400).
loadProfiles().then(loadVeille);
connect();
