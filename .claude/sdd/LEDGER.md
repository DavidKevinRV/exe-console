# Ledger — estado persistido del workflow

El PRD dice **qué** hay que hacer. El ledger dice **qué pasó al intentarlo**.
Sin él, "loop hasta limpio" es un bucle infinito: una task que falla y no se marca `[x]`
vuelve a ser elegida en el ciclo siguiente, para siempre.

**Ubicación:** `<service>/docs/sdd/ledger.jsonl` — uno por servicio.
**Append-only.** Nunca se edita ni se borra una línea. Es historial de auditoría.

---

## Esquema

Una línea JSON por **evento**, no por task. Una task genera varias líneas.

```json
{
  "ts": "2026-08-11T14:32:07Z",
  "cycle": "c-0007",
  "task": "5.3b",
  "phase_prd": "5",
  "step": "scout|contract|blueprint|implement|diagnose|close|reaudit",
  "round": 1,
  "result": "ok|failed|clean|parked|skipped-already-done",
  "evidence": "docs/sdd/5.3b/prior-art.md",
  "gate": "pytest",
  "detail": "test_dispatch_idempotent: duplicate sheet_id",
  "commit": "a1b2c3d",
  "cap_exhausted": false
}
```

| Campo | Notas |
|---|---|
| `ts` | UTC ISO-8601. **Siempre** de `date -u +%Y-%m-%dT%H:%M:%SZ`, nunca inventado |
| `cycle` | ID incremental del ciclo. Correlaciona todos los eventos de un mismo `/sdd-cycle` |
| `step` | Qué fase del workflow produjo el evento |
| `round` | Iteración dentro de ese step (los loops de blueprint/implement) |
| `result` | Ver tabla de abajo |
| `evidence` | Ruta al artefacto o el comando corrido. **Obligatorio** cuando `result` no es `ok` |
| `commit` | SHA si el step produjo commit |
| `cap_exhausted` | `true` cuando el step murió por agotar su cap — es lo que se busca al diagnosticar |

## Valores de `result`

| Valor | Significa |
|---|---|
| `ok` | El step terminó bien |
| `clean` | Un loop cerró sin hallazgos (blueprint/implement) |
| `failed` | El step falló y se va a reintentar |
| `parked` | Se agotaron los intentos. **La task se saca de la cola** y se escala |
| `skipped-already-done` | El scout determinó que ya estaba hecha. Se marcó `[x]` sin codear |

---

## Cómo se lee al arrancar un ciclo

```bash
# ¿hay tasks parked? no se vuelven a elegir
grep '"result":"parked"' docs/sdd/ledger.jsonl

# intentos de una task concreta
grep '"task":"5.3b"' docs/sdd/ledger.jsonl | grep '"step":"close"'

# dónde se agotaron caps (diagnóstico del propio workflow)
grep '"cap_exhausted":true' docs/sdd/ledger.jsonl
```

### Resolución del PRD

En este repo **conviven dos layouts** de PRD. Se prueban en este orden y gana el primero que exista:

| # | Ruta | Quién lo usa |
|---|---|---|
| 1 | `<service>/docs/prds/<feature>/prd.md` | `discovery-service` — una carpeta por feature (`f1-discovery-ingestion`, `f2-processing-llm`, …) |
| 2 | `<service>/docs/prds/prd.md` | `extractor-service` — un solo PRD por servicio; el argumento `<feature>` solo delimita el scope dentro del documento |

- Si **existen ambos**, manda el 1 y la ambigüedad se reporta como hallazgo del ciclo.
- Si **no existe ninguno**, el ciclo **para y lo reporta**. Nunca se adivina un PRD ni se crea
  uno sobre la marcha: el PRD es el gate humano y sale de `/sdd-prd`.

Selección de la siguiente task:

1. Primer `[ ]` del PRD resuelto, en el scope.
2. Si esa task tiene un evento `parked` → **saltarla** y tomar la siguiente.
3. Si tiene eventos `failed` sin `close`, contar los intentos y comparar con el cap de task.
4. Si no hay ninguna elegible → el ciclo devuelve `done`.

---

## Reconciliación tras un ciclo caído

Un ciclo puede morir a mitad (Ctrl-C, crash, límite de contexto) dejando código escrito y el
checkbox sin marcar. El ledger dice **hasta dónde llegó**:

| Último evento | Estado real probable | Qué hace el ciclo siguiente |
|---|---|---|
| `scout/ok` | Solo hay reporte | Continúa desde `contract` |
| `contract/ok` | Tests en rojo commiteados | Continúa desde `blueprint` |
| `blueprint/clean` | Plan listo, nada implementado | Continúa desde `implement` |
| `implement/failed` | Código a medias | El **scout** de la task decide: reusar lo parcial o revertir |
| sin evento `close` | La task no está cerrada | Se reintenta la task |

El scout en modo `task` es lo que hace esto seguro: su veredicto
*"¿YA ESTÁ HECHA? SÍ/NO/PARCIAL"* reconcilia el ledger contra el código real.
**El ledger no se cree a sí mismo: se verifica contra el repo.**

---

## Marcado en el PRD

El ledger no reemplaza los checkboxes: los complementa.

- Task cerrada → `[x]` en el PRD **y** evento `close/ok` en el ledger.
- Task parked → `[ ]` intacto + `⛔ PARKED (cycle c-000N)` junto al título de la task.
- Phase completa → `✅ COMPLETED` **solo** tras un re-audit LIMPIO (`90-reaudit.md`).
