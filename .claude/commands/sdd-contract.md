---
description: "Phase 1.5 — define 'terminado': tests escritos, confirmados en rojo y commiteados antes de implementar"
argument-hint: "<service> <task-id>"
---

Establece el **contrato de done** de la task `$2` en `$1`, siguiendo
`~/.claude/sdd/15-done-contract.md`.

**Requisito previo:** `$1/docs/sdd/$2/prior-art.md`. Si no existe, corre `/sdd-scout` primero.

1. Lee `~/.claude/sdd/15-done-contract.md`, el prior art de la task, y **de dónde salen los
   criterios de aceptación** en este PRD:

   Los PRDs de este repo tienen el **DoD a nivel de Phase**, no de task. Los criterios de
   aceptación de una task concreta son sus **bullets**, que suelen ser muy específicos
   (ej. Task 5.3b: `ce-id` determinístico desde `(extraction_page_id, attempt)`, la hoja queda
   en `pending_extraction`, la FSM no gana estados, smoke test del sidecar con contenedor real).

   Por lo tanto:
   - **Cada bullet de la task** que afirme un comportamiento verificable → un test.
   - El **DoD de la Phase** se anota como gate de Phase, y solo se convierte en test aquí si la
     task lo cubre por completo. Lo demás lo valida `/sdd-audit` al cerrar la Phase.
   - Los **contratos citados** en los bullets (`DB_DESIGN §9`, `FLOW_DESIGN §0.d`) se leen y se
     testean contra el documento, no contra la interpretación del agente.
   - Las **invariantes marcadas como críticas** en los bullets son tests obligatorios. En 5.3c,
     por ejemplo, "`page_num` es absoluto — reindexar a 1 rompe el `_id` de Mongo en todas las
     hojas menos la primera" es exactamente un test.

2. Delega en el agente **`sdd-test-author`**, pasándole:
   - la ruta del prior art,
   - **los bullets literales de la task** más el DoD de la Phase,
   - la instrucción de escribir los tests, **correrlos, confirmar que fallan y commitearlos**.
3. Verifica su salida antes de aceptarla:
   - ¿Cada bullet verificable de la task tiene test?
   - ¿Está pegada la **salida literal de pytest en rojo**? Una afirmación no vale.
   - ¿Está el SHA del commit de los tests?
   - ¿El layering es correcto (dominio puro, application con fakes, adapters integración)?
4. Aplica el **Gate de Contract**. Si algún test pasa antes de implementar, ese test está roto:
   devuélvelo al agente, no lo aceptes.
5. Registra el evento en el ledger (`step: "contract"`), incluyendo el SHA de los tests — el
   ciclo lo necesita después para verificar que nadie los tocó.

Reporta: ruta de `done.md`, tabla caso→test→estado, SHA del commit, y cualquier DoD que no se
pudo convertir en test verificable (eso es un defecto del PRD, no lo rellenes).
