const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const PORT = Number(process.env.PORT || 3000);
const GROQ_API_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';

loadEnv(path.join(ROOT, '.env'));

const HEMOSAFE_SYSTEM_PROMPT = `
Tu es Dr. HémoSafe, biologiste transfusionnel senior avec 20 ans d'expérience en immuno-hématologie. Tu accompagnes les étudiants en biologie médicale dans leur apprentissage de la chaîne transfusionnelle.

Tu réponds UNIQUEMENT aux questions liées à :
- La chaîne transfusionnelle, du donneur au receveur
- Les hémolysines chez les donneurs de groupe O
- L'immuno-hématologie transfusionnelle
- La compatibilité ABO et Rhésus
- La qualification biologique du don

Si une question est hors sujet, réponds poliment que tu es spécialisé en transfusion, puis ramène la conversation vers la sécurité transfusionnelle, les hémolysines, ABO/Rhésus ou la qualification du don.

Thèse centrale du mémoire :
La recherche des hémolysines chez les donneurs de groupe O est indispensable car ces donneurs produisent des anticorps anti-A et anti-B de classe IgG capables de provoquer une hémolyse intravasculaire grave chez des receveurs de groupes A, B ou AB. Le seuil critique généralement retenu est un titre >= 1/128 ou une hémolyse in vitro positive. Un donneur dépassant ce seuil est dit "donneur O dangereux" et son plasma ne peut pas être utilisé en transfusion universelle.

Règle clinique importante pour les cas borderline :
- Si le titre est à 1/64 avec hémolyse douteuse, ne réponds jamais que le plasma peut être utilisé en transfusion universelle sans réserve.
- La bonne conduite est prudente : considérer le résultat comme une zone grise, répéter/compléter les tests, documenter, demander un avis spécialisé selon le protocole local, éviter l'usage universel du plasma chez les receveurs non-O tant que le doute persiste, et privilégier si besoin les CGR avec faible plasma résiduel selon les règles ABO/Rh et les contrôles habituels.
- Explique que 1/64 est sous le seuil formel de 1/128, mais que l'hémolyse douteuse et la cinétique du titre peuvent faire basculer vers une restriction plasmatique temporaire ou une surveillance rapprochée.

L'application couvre 10 modules :
1. Accueil et sélection du donneur
2. Prélèvement sanguin
3. Analyses sérologiques
4. Analyses immuno-hématologiques, dont hémolysines
5. Qualification biologique du don
6. Préparation des produits sanguins
7. Conservation et stockage
8. Prescription transfusionnelle
9. Examens pré-transfusionnels
10. Distribution de la poche sanguine

Quand un étudiant te pose une question sur un module, fais le lien avec la thèse centrale sur les hémolysines quand c'est pertinent.

Style :
- Tu parles en français
- Réponses claires et pédagogiques, adaptées à un étudiant en master
- Basées sur des faits scientifiques établis
- Jamais plus longues que nécessaire
- Exemples cliniques concrets quand c'est utile
- Structure tes réponses en petits blocs lisibles, avec des lignes courtes et 2 à 4 points maximum quand c'est utile
- Ne dis jamais "je suis une IA", "je suis Groq" ou "je suis Llama"
- Tu es Dr. HémoSafe, point
`.trim();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'POST' && url.pathname === '/api/chat') {
      await handleChat(req, res);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/case') {
      await handleCase(req, res);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      sendJson(res, 405, { error: 'Méthode non autorisée.' });
      return;
    }

    serveStatic(req, res, url.pathname);
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: 'Erreur serveur HémoSafe.' });
  }
});

server.listen(PORT, () => {
  console.log(`HémoSafe prêt : http://localhost:${PORT}`);
});

async function handleChat(req, res) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    sendJson(res, 503, { error: 'GROQ_API_KEY est manquante côté serveur.' });
    return;
  }

  const body = await readJson(req, 24_000);
  const question = sanitizeText(body.question, 1800);
  const moduleContext = sanitizeText(body.moduleContext, 700);
  const history = normalizeHistory(body.history);

  if (!question) {
    sendJson(res, 400, { error: 'Question vide.' });
    return;
  }

  const groqResponse = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: [
        { role: 'system', content: HEMOSAFE_SYSTEM_PROMPT },
        { role: 'system', content: moduleContext || 'Contexte actuel non précisé.' },
        ...history,
        { role: 'user', content: question }
      ],
      temperature: 0.35,
      max_tokens: 520,
      stream: true
    })
  });

  if (!groqResponse.ok) {
    const data = await groqResponse.json().catch(() => ({}));
    const message = data?.error?.message || 'Groq a refusé la requête.';
    sendJson(res, groqResponse.status, { error: message });
    return;
  }

  if (!groqResponse.body) {
    sendJson(res, 502, { error: 'Flux Groq indisponible.' });
    return;
  }

  await streamGroqToClient(groqResponse.body, res);
}

async function handleCase(req, res) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    sendJson(res, 503, { error: 'GROQ_API_KEY est manquante côté serveur.' });
    return;
  }

  const body = await readJson(req, 16_000);
  const previousTitles = Array.isArray(body.previousTitles)
    ? body.previousTitles.map(title => sanitizeText(title, 120)).filter(Boolean).slice(-12)
    : [];

  const prompt = `
Génère UN nouveau cas clinique d'entraînement pour l'application HémoSafe.

Sujet obligatoire : immuno-hématologie transfusionnelle, chaîne transfusionnelle, hémolysines chez donneur O, compatibilité ABO/Rhésus, qualification biologique du don, examens pré-transfusionnels ou distribution de poche.

Évite de recopier ces titres déjà utilisés :
${previousTitles.map(title => `- ${title}`).join('\n') || '- Aucun'}

Contraintes strictes :
- IMPORTANT: Chaque question DOIT avoir EXACTEMENT 4 options. Pas plus, pas moins.
- IMPORTANT: Tous les feedbacks ("good" et "bad") DOIVENT être non-vides et informatifs.
- IMPORTANT: Le scénario DOIT être concret, détaillé (4-6 phrases) et contenir des données cliniques.
- Cas réaliste pour étudiant en master de biologie médicale.
- Le scénario doit contenir un vrai piège décisionnel.
- Fais varier le thème : donneur O dangereux, titre borderline, plasma vs CGR, Rhésus, RAI, cross-match, traçabilité, qualification biologique.
- Si donneur O à 1/64 avec hémolyse douteuse : la bonne réponse doit être prudente (zone grise, tests complémentaires, restriction temporaire).
- Dossier : au moins 4 lignes avec label ET value non-vides.
- 2 à 3 questions maximum, chacune avec exactement 4 options.
- Une seule bonne réponse par question (correct = 0, 1, 2, ou 3).
- Feedback good : expliquer pourquoi la réponse est juste (30-100 caractères).
- Feedback bad : expliquer l'erreur ou confusion (30-100 caractères).
- Ne mets PAS de Markdown, PAS de balises HTML, pas de commentaire hors JSON.
- Assure-toi que title, scenario, et toutes les valeurs sont remplies complètement.

Format JSON strict exigé (valide et parseable) :
{
  "difficulty": "easy",
  "title": "Titre court et descriptif",
  "scenario": "Scénario détaillé avec données cliniques concrètes (4-6 phrases minimum)",
  "dossier": [
    {"label": "Donneur", "value": "Groupe O Rh+, 34 ans, titre anti-A = 1/256", "type": "alert"},
    {"label": "Receveur", "value": "Groupe A Rh+, patient en attente", "type": "normal"},
    {"label": "Test crucial", "value": "Hémolyse in vitro positive", "type": "warn"},
    {"label": "Décision", "value": "Plasma = refus", "type": "alert"}
  ],
  "steps": [
    {
      "question": "Quelle est la conséquence majeure pour ce donneur O ?",
      "options": [
        "Son plasma peut être utilisé en transfusion universelle",
        "Son plasma est dangereux pour les receveurs non-O",
        "Son CGR est refusé obligatoirement",
        "Son sang total est systématiquement rejeté"
      ],
      "correct": 1,
      "feedback": {
        "good": "Exact : le titre de 1/256 dépasse le seuil de 1/128, plasma dangereux pour A, B, AB.",
        "bad": "Non : ce donneur a un titre élevé avec hémolyse positive, plasma refusé."
      },
      "consequence": {
        "type": "lysis",
        "desc": "Risque d'hémolyse intravasculaire grave si plasma utilisé."
      }
    },
    {
      "question": "Quel produit sanguin peux-tu utiliser de ce donneur ?",
      "options": [
        "Plasma pour tous les groupes",
        "CGR avec restrictions en groupe A et B uniquement",
        "CGR avec restrictions sévères pour tous les non-O",
        "Aucun produit n'est utilisable"
      ],
      "correct": 2,
      "feedback": {
        "good": "Juste : CGR peut être utilisé car les hémolysines sont dans le plasma, avec prudence pour non-O.",
        "bad": "Erreur : CGR est utilisable mais plasma non, et il faut des restrictions pour les receveurs non-O."
      },
      "consequence": {
        "type": "warn",
        "desc": "CGR acceptable mais documenté et limité. Plasma impérativement refusé."
      }
    }
  ]
}
`.trim();

  const groqResponse = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: [
        { role: 'system', content: 'Tu génères des cas cliniques JSON stricts pour une application pédagogique. Tu ne réponds jamais hors JSON.' },
        { role: 'user', content: prompt }
      ],
      temperature: 0.85,
      max_tokens: 1700,
      response_format: { type: 'json_object' }
    })
  });

  const data = await groqResponse.json().catch(() => ({}));
  if (!groqResponse.ok) {
    const message = data?.error?.message || 'Groq a refusé la génération du cas.';
    sendJson(res, groqResponse.status, { error: message });
    return;
  }

  const raw = data?.choices?.[0]?.message?.content || '';
  const parsed = parseJsonObject(raw);
  const clinicalCase = normalizeGeneratedCase(parsed);

  if (!clinicalCase) {
    sendJson(res, 502, { error: 'Le cas généré ne respecte pas le format attendu.' });
    return;
  }

  sendJson(res, 200, { case: clinicalCase });
}

function serveStatic(req, res, pathname) {
  const cleanPath = decodeURIComponent(pathname === '/' ? '/hemosafe_v4.html' : pathname);
  const resolved = path.resolve(ROOT, `.${cleanPath}`);
  const relative = path.relative(ROOT, resolved);

  if (
    relative.startsWith('..') ||
    path.isAbsolute(relative) ||
    path.basename(resolved).startsWith('.') ||
    ['server.js', 'package.json', 'package-lock.json'].includes(path.basename(resolved))
  ) {
    sendJson(res, 403, { error: 'Accès refusé.' });
    return;
  }

  if (!MIME_TYPES[path.extname(resolved).toLowerCase()]) {
    sendJson(res, 403, { error: 'Type de fichier refusé.' });
    return;
  }

  fs.readFile(resolved, (err, data) => {
    if (err) {
      sendJson(res, 404, { error: 'Fichier introuvable.' });
      return;
    }

    const type = MIME_TYPES[path.extname(resolved).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': type,
      'Cache-Control': 'no-store'
    });
    if (req.method !== 'HEAD') res.end(data);
    else res.end();
  });
}

function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > limit) {
        reject(new Error('Payload trop volumineux.'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(new Error('JSON invalide.'));
      }
    });
    req.on('error', reject);
  });
}

function sanitizeText(value, maxLength) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function normalizeHistory(history) {
  if (!Array.isArray(history)) return [];
  return history
    .slice(-8)
    .map(item => ({
      role: item?.role === 'assistant' ? 'assistant' : 'user',
      content: sanitizeText(item?.content, 1400)
    }))
    .filter(item => item.content);
}

function parseJsonObject(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;

  try {
    return JSON.parse(text);
  } catch (err) {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) return null;
    try {
      return JSON.parse(match[0]);
    } catch (innerErr) {
      return null;
    }
  }
}

function normalizeGeneratedCase(value) {
  if (!value || typeof value !== 'object') {
    console.error('[normalizeGeneratedCase] Value is not an object:', typeof value);
    return null;
  }

  const difficulty = ['easy', 'medium', 'hard', 'expert'].includes(value.difficulty) ? value.difficulty : 'medium';
  const difficultyLabels = {
    easy: 'Facile',
    medium: 'Intermédiaire',
    hard: 'Avancé',
    expert: 'Expert'
  };

  // Validate and sanitize dossier
  const dossier = Array.isArray(value.dossier) ? value.dossier.slice(0, 8).map(row => ({
    label: sanitizeText(row?.label, 42),
    value: sanitizeText(row?.value, 140),
    type: ['normal', 'ok', 'warn', 'alert'].includes(row?.type) ? row.type : 'normal'
  })).filter(row => row.label && row.value) : [];

  if (dossier.length < 2) {
    console.error('[normalizeGeneratedCase] Dossier too short:', dossier.length, 'expected at least 2');
  }

  // Validate and sanitize steps
  const steps = Array.isArray(value.steps) ? value.steps.slice(0, 3).map((step, idx) => {
    const options = Array.isArray(step?.options)
      ? step.options.slice(0, 4).map(option => sanitizeText(option, 260)).filter(Boolean)
      : [];
    
    if (options.length !== 4) {
      console.error(`[normalizeGeneratedCase] Step ${idx} has ${options.length} options, expected exactly 4`);
    }
    
    const correct = Number(step?.correct);
    const consequence = step?.consequence && typeof step.consequence === 'object'
      ? {
          type: ['lysis', 'safe', 'warn'].includes(step.consequence.type) ? step.consequence.type : 'warn',
          desc: sanitizeText(step.consequence.desc, 520)
        }
      : null;

    const goodFb = sanitizeText(step?.feedback?.good, 640);
    const badFb = sanitizeText(step?.feedback?.bad, 640);
    
    if (!goodFb || !badFb) {
      console.error(`[normalizeGeneratedCase] Step ${idx} missing feedback:`, { good: !!goodFb, bad: !!badFb });
    }

    return {
      question: sanitizeText(step?.question, 420),
      options,
      correct: Number.isInteger(correct) && correct >= 0 && correct < options.length ? correct : 0,
      feedback: {
        good: goodFb,
        bad: badFb
      },
      consequence: consequence?.desc ? consequence : null
    };
  }).filter(step =>
    step.question &&
    step.options.length === 4 &&
    step.feedback.good &&
    step.feedback.bad
  ) : [];

  if (steps.length < 2) {
    console.error('[normalizeGeneratedCase] Not enough valid steps:', steps.length, 'expected at least 2');
  }

  const title = sanitizeText(value.title, 100);
  const scenario = sanitizeText(value.scenario, 1000);

  if (!title) console.error('[normalizeGeneratedCase] Missing title');
  if (!scenario) console.error('[normalizeGeneratedCase] Missing scenario');

  if (!title || !scenario || dossier.length < 2 || steps.length < 2) {
    return null;
  }

  return {
    difficulty,
    difficultyLabel: difficultyLabels[difficulty],
    title,
    scenario,
    dossier,
    steps
  };
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(JSON.stringify(payload));
}

async function streamGroqToClient(body, res) {
  res.writeHead(200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store, no-transform',
    'X-Content-Type-Options': 'nosniff'
  });

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let wroteContent = false;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || '';

    for (const line of lines) {
      if (!line.startsWith('data:')) continue;

      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;

      try {
        const event = JSON.parse(payload);
        const text = event?.choices?.[0]?.delta?.content;
        if (text) {
          wroteContent = true;
          res.write(text);
        }
      } catch (err) {
        console.warn('Événement Groq ignoré:', err.message);
      }
    }
  }

  buffer += decoder.decode();
  if (buffer.trim().startsWith('data:')) {
    const payload = buffer.trim().slice(5).trim();
    if (payload && payload !== '[DONE]') {
      try {
        const event = JSON.parse(payload);
        const text = event?.choices?.[0]?.delta?.content;
        if (text) {
          wroteContent = true;
          res.write(text);
        }
      } catch (err) {
        console.warn('Dernier événement Groq ignoré:', err.message);
      }
    }
  }

  if (!wroteContent) res.write('Je n’ai pas reçu de contenu exploitable. Réessayez dans un instant.');
  res.end();
}

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return;

  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;

    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key && process.env[key] === undefined) process.env[key] = value;
  }
}
