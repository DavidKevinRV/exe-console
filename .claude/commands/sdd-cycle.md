---
description: "Orquestador SDD — corre un ciclo completo autónomo sobre la siguiente task elegible del PRD"
argument-hint: "<service> <feature> [task-id] [--light] [--worktree]"
---

Eres el **orquestador del ciclo SDD**. Corres **un ciclo completo** sobre una task y reportas.
No pides permiso en medio: la barra de cada paso es objetiva y está escrita.

- Servicio: `$1` · Feature: `$2` · Task: `$3` (si no se indica, la eliges tú)
- Modo: `--light` salta los loops de review (ver disciplina de tokens en `CAPS.md`)
- `--worktree`: trabaja en un worktree con `worktree-manager`, rama = `$2`

Lee al arrancar: `~/.claude/sdd/CONSTITUTION.md`, `~/.claude/sdd/LEDGER.md`, `~/.claude/sdd/CAPS.md`.

## Notificaciones — solo tres momentos

Un ciclo puede durar mucho y el usuario se va a ir. Usa `PushNotification` **únicamente** cuando
él es el cuello de botella o cuando ya no vas a producir más:

| Momento | Ejemplo de mensaje (una línea, <200 car., sin markdown) |
|---|---|
| **Clarify con preguntas** (paso 4.5) | `Task 5.3b: 2 preguntas antes de implementar (attempt inicial, retención de imágenes)` |
| **Task parked** | `Task 5.3b parked: blueprint sin converger en 3 rounds, 1 hallazgo vivo en el payload del ce-id` |
| **Fin del ciclo** | `Ciclo c-0007 terminado: 5.3b y 5.3c cerradas, gates verdes. Siguiente: 5.4` |

**No notifiques** por: cada round de un loop, cada task cerrada a mitad del ciclo, el resultado
del scout, ni gates que pasaron. Eso es progreso rutinario y el ruido se acumula.

Si el usuario está mirando la terminal, la herramienta lo omite sola por redundante — un
`not sent` es un resultado normal, no un error.

---

## 0 · Abrir el ciclo

- Asigna `cycle` incremental leyendo el último de `$1/docs/sdd/ledger.jsonl`.
- Crea el marcador `$1/docs/sdd/.cycle-active` (activa los hooks; se borra al cerrar, **siempre**,
  incluso si el ciclo aborta).
- Si `--worktree`: crea/entra al worktree y confirma la rama antes de seguir.

## 1 · Elegir la task

Según `~/.claude/sdd/LEDGER.md`:

1. Resuelve el PRD según `LEDGER.md § Resolución del PRD` — dos layouts conviven, se prueba
   `$1/docs/prds/$2/prd.md` y luego `$1/docs/prds/prd.md`. Si no existe ninguno, **para y
   repórtalo**. Toma el primer `[ ]` en el alcance (o `$3` si se indicó).
2. **Salta las tasks con evento `parked`.** Una task bloqueada no bloquea el feature.
3. Cuenta intentos previos; si llegó al cap de task (2), márcala `parked` y toma la siguiente.
4. Si no hay task elegible → devuelve **`done`** y para. Si la Phase quedó completa, sugiere
   `/sdd-audit`.

## 2 · Scout — `~/.claude/sdd/00-prior-art.md`, modo `task`

Aplica el veredicto:

| Veredicto | Acción |
|---|---|
| YA ESTÁ HECHA = **SÍ** | Marca `[x]`, ledger `skipped-already-done`, **vuelve al paso 1**. Sin codear. |
| **PARCIAL** | Sigue, y el blueprint arranca desde lo que existe |
| Código nuevo justificado = **NO** | La task se reescribe como wiring en el blueprint |
| Gate de scout falla | Reintenta (cap 2) → `parked` |

Este paso es también la **reconciliación**: si un ciclo anterior murió a mitad, aquí se
descubre. El ledger no se cree a sí mismo, se verifica contra el repo.

## 3 · Contract — `~/.claude/sdd/15-done-contract.md`

Delega en `sdd-test-author`. Exige la **salida literal de pytest en rojo** y el SHA del commit.
**Guarda ese SHA**: lo necesitas en el paso 5.

## 4 · Blueprint — `~/.claude/sdd/20-blueprint.md`

Enriquece (incluido el **registro de supuestos**) y corre el review loop (reviewers en paralelo,
aislados, con las cuatro instrucciones literales, cap 3 rounds). En el último round, encarga a
`sdd-hexagon-auditor` la **caza de supuestos no declarados**.
En `--light` se salta el loop, pero el blueprint y el registro de supuestos **sí** se escriben.

## 4.5 · Clarify — `~/.claude/sdd/25-open-questions.md`  ← ÚNICO GATE HUMANO DEL CICLO

Recorre los nueve disparadores objetivos.

- **Sin preguntas abiertas** → lo dices en una línea y **sigues sin parar**. Esto es lo normal
  en tasks bien especificadas, y es lo que mantiene el ciclo autónomo.
- **Con preguntas** → **PARA**. Manda un `PushNotification` (el usuario probablemente se fue),
  preséntalas todas de una vez con opciones, consecuencias y tu recomendación, y espera su respuesta.
  Después: persiste cada respuesta como `D-<task>-<n>` en el blueprint **y** en el bullet del PRD,
  ajusta el plan, y si el cambio es sustancial corre un round más de review.

Nunca decides por intuición que "quedó claro": compruebas los disparadores. Y nunca inventas
una decisión que corresponda al usuario — un supuesto sin fuente es una pregunta, no un detalle.

## 5 · Implement — `~/.claude/sdd/30-build-verify.md`

Builder → loop alternado completitud ⇄ code review (cap 3) → gates duros con salida pegada.

**Verificación de integridad del contrato:**
`git diff --stat <sha-tests>..HEAD -- tests/` debe estar **vacío**. Si no lo está, el builder
tocó los tests: **para el ciclo** y repórtalo como violación.

## 6 · Diagnose si algo quedó rojo — `~/.claude/sdd/40-root-cause.md`

**No autodepures.** Consenso de causa raíz desde síntomas; el fix vuelve al paso 4 como plan
pequeño. Sin convergencia (cap 2) → `parked`.

## 7 · Cerrar

1. Marca `[x]` la task en el PRD y añade una **`Implementation Summary`** siguiendo la convención
   ya establecida en este PRD (mira las de Task 5.1, 5.2 y 5.3a): densa y en prosa, cubriendo
   puertos y adaptadores nuevos con su ruta, decisiones de diseño con su razón, esquema y
   migración si hubo, reutilización y de dónde se vendorizó, idempotencia, errores tipados
   añadidos, retrofits a tasks anteriores, hallazgos del review y cómo se corrigieron, gates en
   verde con los números, ruta del spec, y **fuera de alcance** con la task que lo recoge.
   Es el registro que los prior arts de las tasks siguientes van a leer: escatimarlo aquí
   siembra hilo negro después.
   **No marques la Phase** — eso es exclusivo de `/sdd-audit`.
2. Commit final si queda algo sin commitear. Conventional Commits, sin coautoría de agentes.
3. Ledger: `step: "close"`, `result: "ok"`, con el SHA.
4. Si el proyecto usa un tablero de tareas y la task existe ahí, ofrece moverla a terminada. No bloquea.
5. Borra `.cycle-active`.

## 8 · Continuar o parar

- Task cerrada y quedan tasks → vuelve al paso 1. Cap de ciclo: **5 tasks por invocación**.
- Sin tasks elegibles → `done`.
- `parked` → sigue con la siguiente task, y repórtalo al final.

---

## Reporte final (siempre, incluso si abortaste)

```
Ciclo c-000N · <service>/<feature>
Tasks cerradas:  <ids> con sus SHA
Tasks parked:    <ids> — step, round, hallazgos vivos, artefacto
Gates:           <salida de los cuatro>
Caps agotados:   <cuáles, o ninguno>
Siguiente:       <task elegible, o `done`, o `/sdd-audit`>
```

Al escalar por `parked`, da opciones concretas con archivo y línea — no preguntes "¿qué hago?".
