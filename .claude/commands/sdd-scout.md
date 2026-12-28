---
description: "Phase 0 — investiga prior art antes de diseñar o codear (NO INVENTES EL HILO NEGRO)"
argument-hint: "<service> <feature|task-id> [--mode feature|task]"
---

Corre **Scout** siguiendo `~/.claude/sdd/00-prior-art.md` al pie de la letra.

- Servicio: `$1`
- Objetivo: `$2`
- Modo: `$3` — si no se indica, deduce: un id tipo `5.3b` es `task`, un nombre de carpeta es `feature`.

Pasos:

1. Lee `~/.claude/sdd/00-prior-art.md` y `~/.claude/sdd/CONSTITUTION.md`.
2. Ejecuta el **protocolo de búsqueda completo** del modo que corresponda. En modo `task` son
   los siete puntos; ninguno es opcional. Delega la búsqueda amplia al agente `Explore` cuando
   convenga, y usa Context7 / `WebSearch` para el estado del arte en modo `feature`.
3. Escribe el reporte en `$1/docs/sdd/$2/prior-art.md` con la plantilla del documento.
4. Aplica el **Gate de Scout**. Si falla, dilo explícitamente y qué falta — no entregues un
   reporte incompleto como si fuera válido.
5. Registra el evento en `$1/docs/sdd/ledger.jsonl` según `~/.claude/sdd/LEDGER.md`
   (`step: "scout"`). Usa `date -u +%Y-%m-%dT%H:%M:%SZ` para el timestamp.

Reporta al final: el veredicto (¿ya está hecha? ¿código nuevo justificado?), qué se reusa,
qué se descartó y por qué, y las convenciones que el siguiente paso debe respetar.
