---
description: "Gate humano condicional — entrega las preguntas abiertas del blueprint antes de implementar; no para si no hay ninguna"
argument-hint: "<service> <task-id>"
---

Abre el gate de aclaración de la task `$2` en `$1`, siguiendo `~/.claude/sdd/25-open-questions.md`.

**Requisito previo:** `blueprint.md` con el review loop cerrado y su **registro de supuestos**.

1. Lee `~/.claude/sdd/25-open-questions.md` y `$1/docs/sdd/$2/blueprint.md`.
2. Revisa el **registro de supuestos**: todo supuesto cuya fuente esté vacía o no sea trazable
   con precisión es una pregunta. "Es lo habitual", "por consistencia" y "tiene sentido"
   **no son fuentes**.
3. Recorre los **nueve disparadores objetivos** del documento. No decides por intuición si algo
   "quedó claro": compruebas los disparadores uno por uno.
4. **Si no hay ninguna pregunta abierta:** dilo en una línea, registra `step: "clarify"`,
   `result: "ok"` en el ledger, y **sigue sin parar**. El ciclo se mantiene autónomo.
5. **Si hay preguntas:** preséntalas **todas de una vez**, nunca a cuentagotas. Cada una con:
   - qué se decidió y en qué paso del blueprint,
   - qué disparador la abrió,
   - opciones concretas con su consecuencia,
   - **tu recomendación con su razón** — nunca "¿qué prefieres?" a secas,
   - qué se rompe si se elige mal, cuando aplique.

   Usa `AskUserQuestion` si las opciones son acotadas; prosa si la pregunta es abierta.
   Si salen más de ~6 preguntas, **eso es el hallazgo**: la task está mal especificada.
   Repórtalo así en vez de someter al usuario a un interrogatorio.
6. **Persiste las respuestas** o se volverán a preguntar:
   - código `D-$2-<n>` en la sección *Decisiones del usuario* del blueprint,
   - propagadas al bullet correspondiente de la task en el PRD, para que las tasks siguientes
     las lean como contrato,
   - ledger `step: "clarify"` con los códigos asignados.
7. Ajusta el blueprint con lo decidido. Si una respuesta cambia el plan de forma sustancial,
   vuelve a correr **un** round de review sobre el blueprint corregido.

Este es el único gate humano dentro del ciclo. Su valor está en que **no se dispara por
costumbre**: se dispara cuando hay algo que de verdad no estaba determinado.
