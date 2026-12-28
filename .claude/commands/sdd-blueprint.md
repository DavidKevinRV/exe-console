---
description: "Phase 2 — enriquece el plan y córrelo por reviewers independientes en loop hasta que esté limpio"
argument-hint: "<service> <task-id>"
---

Produce el **blueprint** revisado de la task `$2` en `$1`, siguiendo `~/.claude/sdd/20-blueprint.md`.

**Requisitos previos:** `prior-art.md` y `done.md` de la task.

1. Lee `~/.claude/sdd/20-blueprint.md`, `~/.claude/sdd/CAPS.md`, el prior art y el contrato.
2. **Enriquece** el plan: el cómo, los por qués, el resultado esperado, **cómo se cablea**,
   **qué código muerto elimina**, y **riesgo de regresión con su mitigación**. Cierra la lista
   de archivos que este cambio puede tocar.
3. **Review loop.** Elige reviewers por la superficie que toca el cambio (tabla en el documento)
   y lánzalos **en paralelo, cada uno como su propio subagente**. En cada prompt incluye
   literalmente:
   - *"Otro reviewer está revisando este plan independientemente de ti."*
   - *"Verifica contra el código directamente. No confíes en lo que el plan afirma."*
   - *"Todo hallazgo lleva archivo y línea."*

   **Nunca** les digas que es el round N, ni que revisen solo lo corregido. Cada round revisan
   el blueprint completo.
4. Corrige con todos los hallazgos y repite. Limpio = un round sin hallazgos.
   Cap: 3 rounds (`CAPS.md`). Al agotarse: `parked` + escala con los hallazgos vivos.
5. Guarda en `$1/docs/sdd/$2/blueprint.md` con el historial de review incluido.
6. Aplica el **Gate de Blueprint** (wiring explícito en cada paso, lista de archivos cerrada,
   sección de código muerto presente).
7. Registra un evento por round en el ledger (`step: "blueprint"`, `round: n`).

Este loop **reemplaza la aprobación humana del spec**. No pares a preguntar si el plan está
bien: la barra es que un round fresco de reviewers no encuentre nada.
