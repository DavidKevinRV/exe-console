# Re-audit — antes de declarar una Phase o un PRD terminado

Los checkboxes de las tasks se marcan de a uno, en ciclos separados, con contextos distintos.
Nadie ha mirado el conjunto. Este es ese pase.

Se corre cuando **todas** las tasks de una Phase están en `[x]`, y otra vez cuando todas las
Phases del PRD lo están. Es el único otro gate humano del flujo.

---

## Tres preguntas

### 1. Estado del arte — ¿sigue siendo la decisión correcta?

El PRD fijó stack y patrones al inicio. Las tasks pueden haber tardado.

- ¿Hay ahora una librería, versión o enfoque mejor que cuando se decidió?
- ¿Alguna dependencia quedó sin mantenimiento, deprecada, o con CVE?
- ¿Alguna decisión del PRD se invalidó por lo que se aprendió implementando?

Usar **Context7** y `WebSearch`. Un hallazgo aquí no obliga a rehacer: se registra como
task nueva con su razón, y tú decides.

### 2. Completitud — ¿todo entregado **y cableado**?

- Cada task marcada `[x]`: ¿existe el código, y **alguien lo llama**?
- Cada DoD de la Phase: ¿hay un test o una evidencia que lo demuestre?
- ¿Quedó código muerto que algún blueprint declaró obsoleto y nadie eliminó?
- ¿Quedaron adaptadores sin registrar en `bootstrap/main.py`?
- ¿Quedó lógica duplicada entre tasks? Ciclos independientes duplican con facilidad: la
  task 5.2 y la 5.3 no se vieron entre sí.

Esta última es la razón principal por la que este pase existe. El prior art de cada task
protege contra duplicar lo **preexistente**; solo el re-audit ve lo que las tasks del
mismo feature se duplicaron **entre ellas**.

### 3. Correctitud — ¿está verde de verdad?

Gates completos del servicio, con salida pegada:

```bash
uv run ruff check .   &&  uv run ruff format --check .
uv run mypy           &&  uv run pytest
```

Más:
- `git diff --stat` de los tests contra sus commits de contrato: ¿alguno se debilitó?
- ¿Las migraciones corren limpias desde cero y el schema coincide con `DB_DESIGN.md`?
- ¿El flujo E2E de la Phase funciona, no solo sus unidades?

---

## Salida: `docs/sdd/<feature>/reaudit-phase-<n>.md`

```markdown
# Re-audit — <feature> · Phase <n>
Fecha: <YYYY-MM-DD> · Tasks cubiertas: <lista>

## 1. Estado del arte
| Decisión del PRD | ¿Sigue vigente? | Alternativa hoy | Recomendación |

## 2. Completitud
| Task | Código existe | Cableado y llamado | DoD con evidencia |
| 5.1  | ✅ | ✅ bootstrap:34 | ✅ tests/integration/… |

### Duplicación entre tasks
| Lógica | Aparece en | Consolidar en |

### Código muerto pendiente
| Declarado obsoleto en | Sigue vivo en |

## 3. Correctitud
<salida de los cuatro gates>
- Tests debilitados: <ninguno | cuáles>
- Migraciones desde cero: <ok | qué falla>
- E2E de la Phase: <ok | qué falla>

## Gaps → tasks nuevas
| # | Gap | Task propuesta | Phase destino |

## Veredicto
LIMPIO  ·  GAPS (n)  ·  BLOQUEADO
```

---

## Qué se hace con el resultado

| Veredicto | Acción |
|---|---|
| LIMPIO | Marcar la Phase `✅ COMPLETED` en el PRD. **Solo aquí** — nunca al cerrar una task suelta. |
| GAPS | Cada gap se convierte en task nueva en el PRD, y el ciclo sigue. Se re-audita al cerrarlas. |
| BLOQUEADO | Se escala. Un gate en rojo o una duplicación estructural no se documenta y se ignora. |

**Nota sobre el PRD:** el `/next` original marcaba la Phase entera como `✅ COMPLETED` al
cerrar **una** task. Eso es lo que dejó `Phase 5` marcada con `5.3b`, `5.3c` y `5.4` sin hacer.
En este flujo la Phase solo se marca aquí, y solo con veredicto LIMPIO.
