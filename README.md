# KLYO Dynamic WS-to-WS Proxy

Relais WebSocket-vers-WebSocket léger et optimisé (Node.js + `ws`), prêt pour être déployé sur **Google AI Studio / Cloud Run** devant un serveur **Xray-core (VLESS + WebSocket)** ou **SSH-WS**.

## 1. Variables d'environnement

- `PORT` : port d'écoute HTTP/WebSocket (défaut `8080`, standard Cloud Run / AI Studio).
- `DEFAULT_TARGET_WS` : URL WebSocket de votre VPS backend (ex: `ws://VOTRE_IP_VPS:10000`).
- `ROUTES_JSON` *(optionnel)* : JSON associant chaque chemin à un serveur cible précis :
  ```json
  {"/revendeur1":"ws://IP_VPS_1:10000/revendeur1","/revendeur2":"ws://IP_VPS_2:10000/revendeur2"}
  ```

## 2. Configuration Xray-core attendue sur votre VPS

Exemple d'inbound `VLESS + WS` sur le port `10000` et le chemin `/revendeur1` :

```json
{
  "inbounds": [
    {
      "port": 10000,
      "listen": "0.0.0.0",
      "protocol": "vless",
      "settings": {
        "clients": [
          {
            "id": "70325c5b-bb07-4db6-ab05-f2a41dc2450a"
          }
        ],
        "decryption": "none"
      },
      "streamSettings": {
        "network": "ws",
        "wsSettings": {
          "path": "/revendeur1"
        }
      }
    }
  ]
}
```

## 3. Déploiement

1. Poussez ce dossier sur votre dépôt **GitHub**.
2. Déployez-le sur **Google Cloud Run** ou via **Google AI Studio** en définissant `DEFAULT_TARGET_WS` vers l'IP/port de votre VPS.
3. Vérifiez que `GET https://votre-domaine/revendeur1` renvoie :
   `Optimized Dynamic WS-to-WS Proxy is running.`
