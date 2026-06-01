# HémoSafe

Application pédagogique sur la chaîne transfusionnelle avec un chat Dr. HémoSafe servi par un proxy backend Groq.

## Démarrage

1. Installez Node.js 18 ou plus.
2. Vérifiez que `.env` contient `GROQ_API_KEY`.
3. Lancez :

```powershell
npm start
```

4. Ouvrez :

```text
http://localhost:3000
```

## Sécurité

La clé Groq reste côté serveur dans `.env`, qui est ignoré par Git. Le navigateur appelle seulement `/api/chat`; il ne reçoit jamais la clé.
