import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Libellés de sections par défaut (français). Les templates les exposent en
// placeholders `{{LABEL_*}}` pour que les documents puissent être produits dans
// la langue de l'offre (le domaine `ia` génère souvent en anglais — voir
// modes/_partage-ia.md). Non fournis => valeurs FR, donc les appels existants
// (domaine marketing) continuent de fonctionner à l'identique.
const DEFAULT_LABELS = {
  cv: {
    LABEL_PROFIL: 'Profil',
    LABEL_EXPERIENCES: 'Expériences',
    LABEL_FORMATION: 'Formation',
    LABEL_COMPETENCES: 'Compétences',
    LABEL_LANGUES: 'Langues',
    LABEL_INTERETS: "Centres d'intérêt",
  },
  lettre: {
    LABEL_OBJET: 'Objet :',
  },
};

// Complète les données du template : libellés par défaut + champs composés
// (rétro-compatibilité — `LIEU_DATE` et `OBJET` sont dérivés des anciens champs
// VILLE/DATE/POSTE/REFERENCE quand ils ne sont pas fournis explicitement).
function withTemplateDefaults(type, data) {
  const out = { ...DEFAULT_LABELS[type === 'cv' ? 'cv' : 'lettre'], ...data };
  if (type !== 'cv') {
    if (out.LIEU_DATE === undefined) {
      out.LIEU_DATE = [out.VILLE, out.DATE].every(v => v !== undefined)
        ? `${out.VILLE}, le ${out.DATE}`
        : (out.DATE ?? out.VILLE ?? '');
    }
    if (out.OBJET === undefined) {
      const ref = out.REFERENCE ? ` — ${out.REFERENCE}` : '';
      out.OBJET = out.POSTE ? `Candidature au poste de ${out.POSTE}${ref}` : '';
    }
  }
  return out;
}

async function generatePdf(options) {
  const {
    type = 'cv',
    templateData = {},
    outputPath,
  } = options;

  const templateFile = type === 'cv'
    ? join(__dirname, 'templates', 'cv-template.html')
    : join(__dirname, 'templates', 'lettre-template.html');

  let html = await readFile(templateFile, 'utf-8');

  for (const [key, value] of Object.entries(withTemplateDefaults(type, templateData))) {
    html = html.replaceAll(`{{${key}}}`, value);
  }

  const fontsDir = join(__dirname, 'fonts');
  html = html.replaceAll("url('../fonts/", `url('file:///${fontsDir.replace(/\\/g, '/')}/`);

  const outputDir = dirname(outputPath);
  if (!existsSync(outputDir)) {
    await mkdir(outputDir, { recursive: true });
  }

  const browser = await chromium.launch();
  const page = await browser.newPage();

  await page.setContent(html, { waitUntil: 'networkidle' });

  await page.pdf({
    path: outputPath,
    format: 'A4',
    printBackground: true,
    margin: { top: '0', right: '0', bottom: '0', left: '0' },
  });

  await browser.close();

  return outputPath;
}

export { generatePdf, withTemplateDefaults, DEFAULT_LABELS };

// CLI : ne s'exécute QUE lancé directement (`node generate-pdf.mjs …`), jamais à
// l'import — le worker importe generatePdf() et l'import doit être sans effet de
// bord (pas de parsing d'argv, pas de process.exit).
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isMain) {
  const args = process.argv.slice(2);

  if (args.includes('--help') || args.length === 0) {
    console.log(`
Usage: node generate-pdf.mjs --type <cv|lettre> --data <json-file> --output <pdf-path> --profil <slug>

Options:
  --type     Type de document : cv ou lettre (défaut: cv)
  --data     Chemin vers un fichier JSON contenant les données du template
  --output   Chemin de sortie du PDF
  --profil   Profil dont cv.md et _profil.md servent de source de faits :
             tout chiffre absent de ces fichiers bloque la génération (JFA-037)
  --sans-verif-faits   Génère malgré des chiffres non sourcés (à éviter)

Exemple:
  node generate-pdf.mjs --type cv --data data/temp-cv-data.json --output output/cv-entreprise.pdf --profil alice
`);
    process.exit(0);
  }

  const getArg = (name) => {
    const idx = args.indexOf(`--${name}`);
    return idx !== -1 && idx + 1 < args.length ? args[idx + 1] : null;
  };

  const type = getArg('type') || 'cv';
  const dataFile = getArg('data');
  const output = getArg('output') || join(__dirname, 'output', `${type}-${Date.now()}.pdf`);

  if (!dataFile) {
    console.error('Erreur: --data est requis. Fournir un fichier JSON avec les données du template.');
    process.exit(1);
  }

  const templateData = JSON.parse(await readFile(dataFile, 'utf-8'));

  // Contrôle des faits chiffrés (JFA-037), même règle que l'outil du worker.
  const slug = getArg('profil');
  if (slug) {
    const { resolveProfile } = await import('./profiles.mjs');
    const { verifierFaits, messageFaits, chargerSources } = await import('./faits.mjs');
    const profile = resolveProfile(slug);
    const faits = verifierFaits(type, templateData, await chargerSources(profile));
    if (!faits.ok && !args.includes('--sans-verif-faits')) {
      console.error(messageFaits(faits, { sourcesRel: `${profile.rel.cvMd} / ${profile.rel.profilMd}` }));
      process.exit(2);
    }
    console.log(messageFaits(faits));
  } else {
    console.warn('⚠ Faits chiffrés non vérifiés : passer --profil <slug> pour contrôler le document contre cv.md.');
  }

  const pdfPath = await generatePdf({ type, templateData, outputPath: output });
  console.log(`PDF généré : ${pdfPath}`);
}
