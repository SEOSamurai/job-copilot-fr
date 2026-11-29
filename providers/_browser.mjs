// Helpers anti-blocage partagés par les providers de scan.
// JFA-007 : User-Agent réaliste + rotation + délai avec jitter.

// Pool d'UA desktop récents et complets (un UA tronqué type
// "AppleWebKit/537.36" sans "Chrome/x Safari" est trivial à flagger comme bot).
const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
];

let uaCursor = 0;

// Rotation round-robin : UA différent à chaque appel (déterministe).
export function pickUserAgent() {
  const ua = USER_AGENTS[uaCursor % USER_AGENTS.length];
  uaCursor++;
  return ua;
}

// Contexte Playwright crédible : UA tournant, locale/timezone FR, viewport
// desktop, Accept-Language. À utiliser à la place de browser.newContext brut.
export async function newScanContext(browser) {
  return browser.newContext({
    userAgent: pickUserAgent(),
    locale: 'fr-FR',
    timezoneId: 'Europe/Paris',
    viewport: { width: 1366, height: 768 },
    extraHTTPHeaders: { 'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8' },
  });
}

// Délai poli entre requêtes, avec jitter aléatoire pour casser la régularité
// machine (rate-limit + camouflage).
export function politeDelay(baseMs = 2000, jitterMs = 1000) {
  const ms = baseMs + Math.floor(Math.random() * jitterMs);
  return new Promise(r => setTimeout(r, ms));
}
