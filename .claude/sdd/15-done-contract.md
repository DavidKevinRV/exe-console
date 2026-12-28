# Contract — definir "terminado" de forma que una máquina lo pueda comprobar

Tres cosas convierten "parece terminado" en "está verificablemente terminado":
**tests, evidencia y barreras.** Se fijan **antes** de escribir una línea de implementación,
porque son la barra contra la que miden todos los loops posteriores.

---

## 1. Los tests son la fuente de verdad

El juicio de un agente se degrada a medida que se llena su contexto. Un test que pasa, no.

### Secuencia obligatoria (en este orden)

```
1. Listar casos de aceptación y edge cases desde el DoD de la task
2. Escribir los tests
3. CORRERLOS y confirmar que FALLAN  ← si pasan, el test no prueba nada
4. Commitearlos en rojo
5. Solo entonces: implementar hasta que pasen
```

**Por qué commitearlos primero:** cualquier modificación posterior a un test aparece en el diff.
Sin ese commit, un builder puede ajustar el test hasta que pase y nadie lo nota.

### Reglas duras

- Quien implementa **no puede editar los tests**. Si un test está mal, se para y se reporta;
  no se corrige de paso.
- Un test que pasa en el paso 3 es un test roto. Se arregla el test, no se sigue.
- No se escriben tests para cobertura. Se escriben para los casos del DoD y los edge cases
  que el prior art identificó como riesgo real.

### Layering (regla del proyecto, no negociable)

| Capa | Tipo | Prohibido |
|---|---|---|
| `domain/` | unit puro | mocks, BD, HTTP, frameworks |
| `application/` | fakes in-memory | Postgres, Mongo, broker, HTTP reales |
| `adapters/` | integración real | — (testcontainers, `httptest`, `tmp_path`) |
| E2E | al final del feature | — |

Preferir **fakes por inyección de constructor** sobre `patch`/mock. Parametrizar
(`@pytest.mark.parametrize`) en vez de repetir. `Decimal` para dinero, nunca `float`.

---

## 2. Evidencia, no afirmaciones

Cada agente **muestra la prueba**, no la reclama:

- El comando exacto que corrió.
- Su salida (o las líneas relevantes si es enorme).
- Para fallos: el traceback completo, no un resumen.

Revisar evidencia es más rápido que re-correr los checks, y funciona para ciclos que no
estuviste mirando. Una frase como "todos los tests pasan" sin salida adjunta **se rechaza**.

---

## 3. Barreras que obligan, no que piden

Las instrucciones se siguen casi siempre; los hooks se siguen siempre.
Los cuatro hooks (opcionales: exe-console no los instala) viven en `.claude/hooks/` y se activan solo dentro de un ciclo
(marcador `docs/sdd/.cycle-active`):

| Hook | Qué garantiza |
|---|---|
| `guard-bash.sh` | Bloquea comandos destructivos y lecturas de secretos |
| `format-on-write.sh` | `ruff format` / `gofmt` al escribir |
| `secretscan-on-write.sh` | Ningún secreto ni `.env` entra en un archivo |
| `tests-green-on-stop.sh` | **Un ciclo no puede declararse terminado con los gates en rojo** |

El último es el que hace que "loop hasta limpio" signifique algo.

---

## Salida: `docs/sdd/<task-id>/done.md`

```markdown
# Done Contract — Task <id>
Fecha: <YYYY-MM-DD> · DoD de origen: PRD Phase <n>, Task <id>

## Casos de aceptación  (del DoD del PRD)
| # | Caso | Test | Estado |
|---|------|------|--------|
| 1 | <observable> | `tests/unit/…::test_…` | RED commiteado |

## Edge cases  (del prior art + del dominio)
| # | Caso | Test | Estado |

## Comandos de verificación
```bash
uv run ruff check .
uv run ruff format --check .
uv run mypy
uv run pytest tests/unit/… tests/integration/… -q
```

## Evidencia del rojo inicial
<salida literal de pytest mostrando los fallos esperados>

## Commit de los tests
<sha> — "test(<scope>): contrato de Task <id> (rojo)"

## Fuera de alcance  (non-goals de esta task)
- <qué NO se construye aquí, para que el builder no se expanda>
```

---

## Gate de Contract

Falla si:

- Algún test del contrato **pasa** antes de implementar.
- No hay evidencia literal del rojo (salida de pytest pegada).
- Los tests no están commiteados.
- Un caso del DoD del PRD no tiene test asociado.
- El layering está mal (p. ej. un test de dominio que importa `sqlalchemy`).
