# Caps — condiciones de parada de cada loop

"Loop hasta que un pase fresco no encuentre nada" necesita un tope, o el loop trilla y quema
tokens sin fin. Cada nivel tiene cap, y **agotar un cap no es un fallo del loop: es un
hallazgo sobre la task.** Se registra con `cap_exhausted: true` y se escala.

---

## Los caps

| Loop | Cap | Al agotarse |
|---|---|---|
| **Scout** (reintentos del reporte) | 2 | `parked` — si dos scouts no logran un reporte válido, la task está mal definida |
| **Blueprint** (rounds de review del plan) | 3 | `parked` + escalar. Tres rounds sin converger = desacuerdo de diseño, decisión humana |
| **Implement** (rounds completitud ⇄ review) | 3 | `parked` + escalar con la lista de hallazgos que siguen vivos |
| **Diagnose** (rondas de consenso) | 2 | `parked` + escalar. Sin convergencia no se propone fix |
| **Task** (intentos completos de ciclo) | 2 | `parked` — la task se saca de la cola, el loop sigue con la siguiente |
| **Cycle** (tasks por invocación de loop) | 5 | Se detiene y reporta. Evita una sesión desatendida infinita |

Diagnosticadores por ronda de `/sdd-diagnose`: **3**. Reviewers por round de blueprint o
implement: **los que toquen la superficie**, típicamente 2-4, nunca "todos por si acaso".

---

## Cómo se escala

Al `parked`, el ciclo manda un `PushNotification` (una línea con la task, el step y el motivo)
y reporta:

1. Qué task, qué step, en qué round murió.
2. Los hallazgos vivos, con archivo y línea.
3. El artefacto donde está el detalle (`docs/sdd/<task>/…`).
4. Las opciones concretas si las hay — no "¿qué hago?".

Los únicos tres momentos que notifican son: **clarify con preguntas**, **task parked** y **fin de
ciclo**. Ver `~/.claude/commands/sdd-cycle.md`. Nada de progreso rutinario.

La task queda `[ ]` en el PRD con `⛔ PARKED (cycle c-000N)`, y el loop **continúa con la
siguiente task elegible**. Una task bloqueada no bloquea el feature.

---

## Disciplina de tokens — cuándo NO correr el loop completo

Este workflow compra calidad con tokens: un ciclo con reviewers en paralelo puede costar un
orden de magnitud más que una edición directa. Hay que **igualar el método a lo que está en juego.**

### Ciclo completo

- La task es no trivial o toca varios componentes.
- Equivocarse cuesta de verdad: datos de producción, dinero, migraciones, integraciones
  difíciles de revertir.
- Hay superficies independientes que reviewers distintos pueden cubrir en paralelo.
- Quieres perspectivas independientes que atrapen lo que un solo pase optimista se salta.

### Ciclo ligero — `scout` → `contract` → `implement`, sin loops de review

- Cambio local y acotado: un mapper, un campo, un mensaje de log.
- La task es lineal y no hay nada real que paralelizar.

### Edición directa — sin ciclo

- Typo, rename, arreglo de una línea.
- Puedes leer el resultado y confirmarlo más rápido de lo que tarda un review loop.

**Regla:** si el resultado vale más que los tokens que cuesta, corre los loops.
Si no, edita en su sitio. Levantar reviewers y loops de completitud para un rename solo
quema presupuesto sin comprar nada.

El modo se declara al invocar `/sdd-cycle` y **se registra en el ledger**, para que después
se pueda ver si un ciclo ligero fue la decisión correcta.
