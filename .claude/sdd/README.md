# SDD — workflow agéntico de desarrollo

Sistema nuevo, **aditivo**: no reemplaza ni modifica `/next`, `agentic-prd-writer` ni los
agentes anteriores. Ambos flujos comparten el PRD (que es la cola de trabajo) y escriben en
directorios distintos, así que no se pisan.

| | Flujo viejo | Flujo SDD |
|---|---|---|
| Entrada | `/next` | `/sdd-cycle` |
| Artefactos | `<service>/docs/specs/` | `<service>/docs/sdd/` |
| Aprobación | humana, por task | PRD una vez + re-audit al cierre |
| Tests | después del código | antes, en rojo, commiteados |
| Review | 1 pase, 1 reviewer | loops hasta limpio, reviewers aislados |
| Estado | solo checkboxes | checkboxes + `ledger.jsonl` |

---

## Los archivos de este directorio son la única fuente de verdad

Comandos, agentes y (más adelante) workflows **leen de aquí**. No se duplica contenido:
cambias una regla en un archivo y cambia en las tres capas.

| Archivo | Qué define |
|---|---|
| `CONSTITUTION.md` | Las reglas no negociables. Manda sobre cualquier prompt |
| `00-prior-art.md` | Scout — protocolo de búsqueda y gate anti-hilo-negro |
| `15-done-contract.md` | Contract — test-first, evidencia, barreras |
| `20-blueprint.md` | Blueprint — enriquecimiento + review loop del plan |
| `25-open-questions.md` | Clarify — gate humano condicional: ningún supuesto sin fuente |
| `30-build-verify.md` | Implement — loops de completitud y code review |
| `40-root-cause.md` | Diagnose — consenso desde síntomas |
| `90-reaudit.md` | Re-audit de cierre de Phase/PRD |
| `LEDGER.md` | Esquema del ledger, selección de task, reconciliación |
| `CAPS.md` | Caps de cada loop + disciplina de tokens |

---

## Comandos

```
/sdd-scout      <service> <feature|task> [--mode feature|task]
/sdd-prd        <service> <feature>
/sdd-contract   <service> <task-id>
/sdd-blueprint  <service> <task-id>
/sdd-clarify    <service> <task-id>
/sdd-implement  <service> <task-id>
/sdd-diagnose   <service> <task-id> [síntomas]
/sdd-audit      <service> <feature> [phase-n]
/sdd-cycle      <service> <feature> [task-id] [--light] [--worktree]
```

Cada uno funciona solo. `/sdd-cycle` los encadena con caps y ledger.

## Agentes

Núcleo actual (4). Se añaden más cuando duela — no por completitud.

| Agente | Rol | Tools |
|---|---|---|
| `sdd-test-author` | Escribe el contrato de tests, confirma el rojo | escribe |
| `sdd-python-builder` | Implementa el blueprint. No toca tests | escribe |
| `sdd-hexagon-auditor` | Fronteras, pureza de dominio, puertos, errores | read-only |
| `sdd-wiring-auditor` | ¿Construido **y cableado y llamado**? | read-only |

Pendientes para cuando aparezca la necesidad: `sdd-data-auditor` (migraciones, idempotencia),
`sdd-test-auditor` (teatro de cobertura), `sdd-go-builder` / `sdd-go-reviewer`,
`sdd-security-auditor`. Mientras tanto se usan los builtins `/code-review` y `/security-review`.

## Hooks

En `.claude/hooks/` del proyecto, registrados en su `.claude/settings.json` (opcionales: exe-console no los instala).
**Todos condicionados al marcador `<service>/docs/sdd/.cycle-active`** — fuera de un ciclo son
inertes y una sesión normal no cambia de comportamiento.

| Hook | Evento | Qué garantiza |
|---|---|---|
| `guard-bash.sh` | PreToolUse·Bash | Bloquea destructivos, lectura de secretos y publicación externa |
| `format-on-write.sh` | PostToolUse·Write\|Edit | `ruff format` / `gofmt` al escribir |
| `secretscan-on-write.sh` | PostToolUse·Write\|Edit | Ningún secreto queda escrito |
| `tests-green-on-stop.sh` | Stop | **Un ciclo no se declara terminado con gates en rojo** |

`_cycle-active.sh` es el helper compartido que localiza el marcador.
`tests-green-on-stop.sh` cuesta ~30s en extractor-service (ruff+format+mypy+pytest) y se rinde
a los 3 intentos para no atrapar al agente en un bucle.

---

## Flujo completo

```
FEATURE ── una vez
  /sdd-scout <svc> <feature> --mode feature     estado del arte + tu código
  /sdd-prd   <svc> <feature>                    PRD con non-goals y DoD verificables
  ▸ GATE HUMANO: apruebas el PRD

TASK ── loop autónomo · /sdd-cycle
  scout      ¿ya existe? ¿ya está hecha? → reconcilia estado
  contract   tests → ROJO confirmado → commit
  blueprint  enriquece + registro de supuestos → reviewers ∥ aislados → limpio (cap 3)
  clarify    ▸ GATE HUMANO CONDICIONAL — solo si hay supuestos sin fuente
             sin preguntas → sigue sin parar · con preguntas → para y las entrega juntas
             las respuestas se persisten como D-<task>-<n> en blueprint y PRD
  implement  builder → completitud ⇄ code review → limpio (cap 3) → gates duros
  diagnose   si rojo: síntomas solos → consenso → el fix vuelve a blueprint
  close      [x] + Implementation Summary + commit + ledger + tablero (opcional)

CIERRE ── al completar Phase o PRD
  /sdd-audit <svc> <feature> <n>
  ▸ GATE HUMANO: los gaps se vuelven tasks nuevas
```

## Primeros pasos

1. `/sdd-scout extractor-service 5.3b` — solo el scout, sobre la siguiente task real.
   Verás si el gate anti-hilo-negro encuentra el notebook `ocr_process.ipynb` y el puerto
   `page_image.py` que ya existen.
2. Si el reporte es bueno: `/sdd-cycle extractor-service extractor-service 5.3b`.
3. Cuando el ciclo esté afinado contra tu repo: se añade
   `.claude/workflows/sdd-cycle.js` para correrlo desatendido con `/loop`.
