# Clarify — el gate humano condicional

Entre el blueprint revisado y la implementación hay **un** gate humano más. No es una pausa
para pedir permiso: es la entrega de las **preguntas abiertas** que quedaron después de que los
reviewers hicieran su trabajo.

**Se dispara solo si hay preguntas abiertas.** Si no hay ninguna, el ciclo sigue sin parar y
el loop se mantiene autónomo. Esa es la propiedad que hace que este gate no rompa loop-work.

---

## El principio: ningún supuesto sin fuente

Un agente que decide algo por su cuenta y no lo declara es exactamente el fallo que produce
código que reinventa, esquemas que divergen y decisiones que nadie tomó.

> **Un supuesto sin fuente citada no es una decisión. Es una pregunta.**

**Fuentes válidas**, y cada supuesto tiene que citar una con precisión:

| Fuente | Forma de citarla |
|---|---|
| Bullet de la task en el PRD | `PRD Task 5.3b, bullet 3` |
| Contrato de diseño | `FLOW_DESIGN §0.d` · `DB_DESIGN §9` |
| Decisión registrada del usuario | `D9` · `D-IMG-3` · `WS-0` · `D-B` · `D10` |
| Código existente | `src/…/page_image.py:32` |
| Prior art de la task | `prior-art.md § Ya existe y SE REUSA` |
| `Implementation Summary` de una task anterior | `PRD Task 5.3a, Implementation Summary` |
| Respuesta previa tuya en este feature | `D-5.3b-1` |

**No son fuentes válidas:** "es lo habitual", "por consistencia", "tiene sentido",
"probablemente", "asumo que", el nombre de una variable, ni la costumbre de otro proyecto.

---

## Disparadores objetivos

El gate se abre si se cumple **cualquiera** de estos. No es una valoración subjetiva:

1. **Supuesto sin fuente** en el registro del blueprint.
2. **Verdadera ambigüedad de diseño:** un hallazgo de reviewer con dos o más resoluciones
   válidas y ninguna claramente mejor.
3. **Contratos que se contradicen:** `FLOW_DESIGN`, `DB_DESIGN` y la última migración de Alembic
   no dicen lo mismo. Elegir en silencio cuál gana es inaceptable.
4. **Contrato nuevo no nombrado en el PRD:** un puerto, tabla, migración, topic, evento,
   variable de config o cambio de payload que el PRD no pidió.
5. **Una decisión `D-*` se reinterpreta o se extiende.** Esas decisiones las tomaste tú.
   Extenderlas no es una implementación, es una decisión nueva.
6. **Un bullet de la task no se pudo convertir en test verificable** (viene de `/sdd-contract`).
7. **Prior art `PARCIAL`** con una razón discutible sobre qué se conserva y qué se rehace.
8. **El cambio necesita tocar archivos fuera de su boundary** declarado.
9. **Retrofit a una task ya cerrada** — cambiar algo de 5.1/5.2/5.3a al implementar 5.3b altera
   trabajo ya aprobado.

## Caza de supuestos no declarados

El riesgo obvio: el blueprint declara tres supuestos cómodos y se calla los cinco incómodos.
Por eso el registro **se audita**, no se acepta.

En el primer round del review loop (no en el último: ahí abre hallazgos cuando ya no hay margen
para cerrarlos), a `sdd-hexagon-auditor` se le añade este encargo:

> *"Además de tu checklist: busca decisiones que el blueprint tomó y **no** registró como
> supuesto. Para cada paso del plan pregúntate qué eligió el autor que el PRD, los contratos
> de diseño y el prior art no determinan. Un supuesto no declarado es un hallazgo."*

Es adversarial a propósito: buscar omisiones es más fiable que pedirle a quien escribió el plan
que confiese lo que dio por obvio.

---

## Cómo se presenta

**Batcheado, no a cuentagotas.** Todas las preguntas en una sola interacción.

Cada pregunta lleva:

- **Qué se decidió** y en qué paso del blueprint.
- **Por qué es una pregunta**: qué disparador la abrió.
- **Opciones concretas**, cada una con su consecuencia.
- **Una recomendación** con su razón. Nunca "¿qué prefieres?" a secas.
- **Qué se rompe si se elige mal**, cuando sea relevante.

Usa `AskUserQuestion` cuando las opciones sean acotadas; prosa cuando la pregunta sea abierta.

Si el número de preguntas es grande (más de ~6), eso **en sí mismo** es el hallazgo: la task
está mal especificada. Repórtalo así en vez de someter al usuario a un interrogatorio.

---

## Las respuestas se persisten como decisiones

Este repo ya tiene una convención para las decisiones del usuario: los códigos `D9`, `D-IMG-3`,
`WS-0`. Las respuestas de este gate entran en ese mismo registro:

1. Se numeran `D-<task>-<n>` — p. ej. `D-5.3b-1`.
2. Se escriben en la sección **Decisiones del usuario** del blueprint, con la pregunta, la
   respuesta y la fecha.
3. Se propagan al bullet correspondiente de la task en el PRD, para que las tasks siguientes las
   lean como contrato y no vuelvan a preguntar.
4. Pasan a ser **fuente válida** para los supuestos posteriores.
5. Se registran en el ledger (`step: "clarify"`).

Una decisión respondida y no persistida se vuelve a preguntar. Eso es lo que hace que el gate
se cierre en vez de repetirse.

---

## Salida: sección en `blueprint.md`

```markdown
## Registro de supuestos
| # | Supuesto | Fuente | Estado |
|---|----------|--------|--------|
| 1 | El `ce-id` se deriva de `(extraction_page_id, attempt)` | PRD Task 5.3b, bullet 3 | trazado |
| 2 | `attempt` arranca en 1, no en 0 | — | **ABIERTO → pregunta 1** |

## Preguntas abiertas
### 1. <pregunta>
- **Decidido en:** blueprint §N
- **Disparador:** supuesto sin fuente
- **Opciones:** A) … consecuencia … · B) … consecuencia …
- **Recomendación:** A, porque …
- **Si se elige mal:** …

## Decisiones del usuario
| Código | Pregunta | Respuesta | Fecha |
| D-5.3b-1 | ¿`attempt` arranca en 0 o en 1? | En 1; el 0 se reserva… | 2026-08-11 |
```

## Gate de Clarify

- Un blueprint sin **Registro de supuestos** no pasa. "No hubo supuestos" es casi siempre falso;
  si de verdad no hubo, se escribe y se justifica citando qué lo determinaba todo.
- Ningún supuesto queda en estado `ABIERTO` sin una pregunta asociada.
- No se procede a implementar con preguntas sin responder.
- Ninguna respuesta se queda sin código `D-*` persistido.
