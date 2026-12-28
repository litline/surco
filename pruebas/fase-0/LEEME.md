# Fase 0: pruebas de usar y tirar

Usa el código de Vitral (`../vitral`), sin cambiarlo. Los resultados están en `docs/diseno.md`.

| Qué | Cómo |
|---|---|
| El móvil bloqueado | `sh enlace.sh` y abrir en el móvil la dirección `trycloudflare.com` que enseña. Al acabar, `node src/informe.mjs` |
| Los navegadores de este equipo | `sh construir.sh && WEB=tmp/kib64 node tmp/navegadores.mjs chrome` (o `firefox`) |
| Hydra | `sh src/hydra.sh && node tmp/hydra.mjs; docker stop surco-fase0-hydra` |

`tmp/` son las canciones generadas y lo compilado: se puede borrar, pero hay que volver a generar las canciones.
