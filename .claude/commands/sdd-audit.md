---
description: "Re-audit de cierre — estado del arte, completitud+wiring y correctitud antes de marcar una Phase o un PRD como terminado"
argument-hint: "<service> <feature> [phase-n]"
---

Re-audita `$2` en `$1` siguiendo `~/.claude/sdd/90-reaudit.md`.
Alcance: Phase `$3` si se indica; el PRD completo si no.

Se corre cuando **todas** las tasks del alcance están en `[x]`. Los checkboxes se marcaron de a
uno, en ciclos separados, con contextos distintos: nadie ha mirado el conjunto todavía.

1. Lee `~/.claude/sdd/90-reaudit.md`, el PRD y el ledger del servicio.
2. **Estado del arte:** ¿las decisiones de stack del PRD siguen siendo correctas? ¿Alguna
   dependencia quedó deprecada o con CVE? Usa Context7 y `WebSearch`, no la memoria.
3. **Completitud:** por cada task marcada `[x]`, ¿existe el código **y alguien lo llama**?
   Delega en `sdd-wiring-auditor` con alcance de Phase, no de task.
   Presta atención especial a **duplicación entre tasks del mismo feature**: el prior art de
   cada task protege contra duplicar lo preexistente, pero solo este pase ve lo que las tasks
   se duplicaron entre ellas.
4. **Correctitud:** los cuatro gates completos con salida pegada, más:
   - `git diff` de los tests contra sus commits de contrato — ¿alguno se debilitó?
   - ¿Las migraciones corren limpias desde cero y el schema coincide con `DB_DESIGN.md`?
   - ¿El flujo E2E de la Phase funciona, no solo sus unidades?
5. Guarda en `$1/docs/sdd/$2/reaudit-phase-$3.md` y registra en el ledger (`step: "reaudit"`).
6. Veredicto:
   - **LIMPIO** → marca la Phase `✅ COMPLETED` en el PRD. **Solo aquí.** Nunca al cerrar una
     task suelta — eso es lo que dejó `Phase 5` marcada como completa con tres tasks sin hacer.
   - **GAPS** → convierte cada gap en task nueva del PRD y sigue el ciclo.
   - **BLOQUEADO** → escala. Un gate rojo o una duplicación estructural no se documenta y se ignora.

Este es el segundo y último gate humano del flujo: los gaps los conviertes en tasks, pero la
decisión de qué hacer con los hallazgos de estado del arte es del usuario.
