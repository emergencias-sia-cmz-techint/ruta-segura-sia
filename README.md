# RUTA SEGURA · SIA CMZ II (v1.6)

Aplicación web interactiva de cierre de año para seguridad vial, diseñada para operación multi-estación en tiempo real con **Firebase Firestore**.

## Flujo operativo (2 estaciones simultáneas)
1. **Registro / Código de participante:** Cada participante ingresa su nombre/RUT/código (o se genera un ID de sesión) en el PC de la **Estación 1 (Reacción)** o en una pantalla de bienvenida.
2. **Estación 1 · Tiempo de Reacción:** Mide múltiples rondas (por defecto 5 ensayos) con señal visual aleatoria, calcula promedio, mejor tiempo y desviación, y guarda en Firestore (`participants/{id}`).
3. **Estación 2 · Distancia de Detención:** Simula velocidad/condición (seco, mojado, grava/calamina, carga) y calcula distancia de reacción + frenado + total, guardando en Firestore.
4. **Resultados & Dashboard en tiempo real:** Al completar ambas estaciones, el participante ve su resumen final y el **Dashboard** consolida a todos los participantes en vivo.

## Subir a GitHub
```bash
git init
git add .
git commit -m "feat: RUTA SEGURA SIA CMZ II v1.6 con soporte Firebase Firestore"
git branch -M main
git remote add origin <TU_REPO_URL>
git push -u origin main
```

## Configurar Firebase
1. Crea un proyecto en [Firebase Console](https://console.firebase.google.com/).
2. Activa **Firestore Database** en modo producción o prueba.
3. Copia las credenciales Web en `firebase-config.js`.
4. Publica las reglas de `firestore.rules` (o ajusta según autenticación anónima/corporativa).
