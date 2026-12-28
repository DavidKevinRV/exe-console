---
description: "Phase 4 — diagnostica por consenso de causa raíz desde síntomas, sin autodepuración en bucle"
argument-hint: "<service> <task-id> [síntomas]"
---

Diagnostica el fallo de la task `$2` en `$1` siguiendo `~/.claude/sdd/40-root-cause.md`.

Síntomas: `$ARGUMENTS`

1. Lee `~/.claude/sdd/40-root-cause.md`.
2. **Reúne solo síntomas**: pasos de reproducción, esperado vs. real, logs y tracebacks
   literales. Nada más.
3. **Reproduce con un test que falla** antes de arreglar nada. Commitéalo. Si el síntoma no se
   reproduce, ese es el primer hallazgo y se para aquí.
4. Elige 2-3 diagnosticadores según la superficie del síntoma (tabla del documento) y lánzalos
   **en paralelo, aislados**. A cada uno le entregas **únicamente los síntomas**:
   - Nada de tu teoría de la causa.
   - Nada de los hallazgos de los otros diagnosticadores.
   - Nada del historial de intentos previos de fix.

   Si le pasas una causa sospechada, la va a confirmar. Ese es el fallo que este paso existe
   para evitar.
5. Cada uno reporta **una sola** causa raíz más probable, con archivo, línea y la cadena causal
   desde el síntoma. Sin archivo y línea, no cuenta como voto.
6. **Compara:**
   - Convergen → procede al plan de fix.
   - Divergen → sigue cavando: afina la reproducción o añade el especialista adecuado.
     **No elijas la causa que más te convence.** Cap 2 rondas; al agotarse, `parked` + escala.
7. El fix entra como **plan pequeño**: vuelve a `/sdd-blueprint` y luego a `/sdd-implement`.
   Un fix no se aplica directo sin pasar por los mismos gates.
8. Guarda en `$1/docs/sdd/$2/diagnose-<n>.md` y registra en el ledger (`step: "diagnose"`).
