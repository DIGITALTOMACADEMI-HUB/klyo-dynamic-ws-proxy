# Instructions pour Google AI Studio / Agent de Déploiement

Ce dépôt contient un **service backend pur Node.js 20** (`server.js`) faisant office de **relais HTTP + WebSocket-vers-WebSocket** (`Dynamic WS-to-WS Proxy`).

## Règles impératives pour l’IA / AI Studio

1. **Ne pas transformer ce projet en application frontend React/HTML** : ce service doit rester un Node.js pur exécutant `node server.js` via le `Dockerfile` fourni.
2. **Port d'écoute** : `0.0.0.0:$PORT` (défaut `8080`, obligatoire pour Cloud Run).
3. **Variable d'environnement par défaut** :
   - `DEFAULT_TARGET_WS=ws:/162.248.100.47/:10000` (déjà configurée par défaut dans `server.js`).
   - `ROUTES_JSON` (optionnel) pour router des chemins spécifiques (`/vless`, `/vless`, etc.).
4. **Déploiement cible (Google Cloud Run)** :
   - Utiliser le `Dockerfile` à la racine du dépôt.
   - Activer les connexions WebSocket longue durée (`timeout=3600s`, HTTP/1.1 & WebSocket upgrade).
   - Rendre le service accessible publiquement (`--allow-unauthenticated`).

## Commande de déploiement Cloud Run attendue

```bash
gcloud run deploy dynamic-ws-proxy \
  --source . \
  --platform managed \
  --region europe-west1 \
  --port 8080 \
  --timeout 3600 \
  --allow-unauthenticated \
  --set-env-vars "DEFAULT_TARGET_WS=ws://162.248.100.47:10000"
```

## Vérification après déploiement

- `GET https://<URL_SERVICE>/` ou `GET https://<URL_SERVICE>/vless` doit répondre `HTTP 200` avec le texte exact :
  `Optimized Dynamic WS-to-WS Proxy is running.`
- `GET https://<URL_SERVICE>/healthz` doit répondre `HTTP 200` avec `{"ok":true,...}`.
- Les requêtes `Upgrade: websocket` sur `/vless` sont relayées en temps réel vers `ws://162.248.100.47:10000/vless`.
