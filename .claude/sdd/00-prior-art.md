# Scout — Prior Art · NO INVENTES EL HILO NEGRO

**Premisa:** asume que **no eres el primero** en construir esto. Ni en el mundo, ni en este repo.
El trabajo es encontrar lo que ya existe, decidir qué se reusa, y **solo entonces** diseñar.

Este documento tiene dos modos. El comando te dice cuál corres.

| Modo | Cuándo | Alimenta a |
|---|---|---|
| `feature` | Antes de escribir un PRD | El PRD: stack, patrones, constraints |
| `task`    | Antes de escribir un blueprint | El blueprint + el ledger |

---

## MODO `feature` — estado del arte

Se ejecuta **una vez por feature**, antes del PRD. Decide stack y patrones con evidencia
en vez de por costumbre. Es el momento más barato de evitar un build custom.

### Qué investigar

1. **Estado del arte:** ¿cómo se resuelve este problema hoy? ¿Qué librerías, frameworks o
   servicios ya lo hacen? **Cita fuentes** (URL + fecha o versión).
2. **Stack de mejor encaje** dados los constraints de este repo (Python 3.12 estricto,
   hexagonal, Postgres + Mongo, workers, sin frameworks en el dominio), con el razonamiento.
3. **Patrones probados** para este tipo de feature.
4. **Anti-patrones conocidos** a evitar.
5. **Recomendación build-vs-reuse:** qué se adopta, qué se envuelve, qué genuinamente
   tiene que ser custom — y por qué.

### Herramientas

- Documentación de terceros: **Context7 primero** (es regla del proyecto), luego `WebSearch`.
- Nunca contestes de memoria sobre versiones, APIs o precios. Búscalo.

---

## MODO `task` — lo que ya está en casa

Se ejecuta **al inicio de cada ciclo**, antes del blueprint. Es el que impide que el loop
reconstruya lo que ya está en el repo, y el que reconcilia el estado tras un ciclo caído.

### Protocolo de búsqueda (mecánico — no lo improvises)

Corre los siete. Un scout que no puede citar qué corrió, no corrió.

1. **Puertos ya declarados**
   `ls src/*/application/ports/` y grep del verbo de la task.
   *La capacidad que necesitas probablemente ya tiene puerto.*
2. **Concepto en los dos idiomas**
   Este repo tiene docstrings en español e identificadores en inglés. Buscar en uno solo
   pierde la mitad. Grep del término en ES **y** EN.
3. **Decisiones ya tomadas**
   `ls <service>/docs/specs/` y `ls <service>/docs/sdd/` — ¿ya hay un spec de esta área?
4. **Prior art ejecutable**
   `ls <service>/notebooks/` — este repo vendoriza exploración en notebooks. Un notebook
   puede ser la implementación de referencia completa de la task.
5. **Historia**
   `git log --oneline -25` y `git log -S"<símbolo>" --oneline` — ¿ya se intentó y se revirtió?
6. **Dependencias instaladas**
   `pyproject.toml` / `go.mod` — *¿ya hay una librería que hace esto?* Reimplementar una
   dependencia es la forma más caras de hilo negro.
7. **Contratos vinculantes**
   `docs/FLOW_DESIGN.md`, `docs/DB_DESIGN.md`, y la **última migración de Alembic**
   (`migrations/versions/`). El diseño dice qué debería ser; la migración dice qué **es** hoy.
   Si difieren, eso es un hallazgo y va en el reporte.

### Convenciones invisibles de este repo

Ningún gate las detecta, así que un agente que no las conoce las rompe en silencio:

- **`_conformance.py`** en cada directorio de adaptador (aserciones estáticas de puerto).
  Su ausencia **no** hace fallar a mypy — hay que verificarla a ojo.
- **`adapters/outbound/pymupdf_errors.py`** centraliza la tupla de excepciones de PyMuPDF.
  Tres adaptadores ya la usan. Redeclararla localmente es un defecto (y `FzErrorBase`
  **no** hereda de `RuntimeError`, así que redeclararla mal es fácil).
- **Mappers explícitos** entre ORM y dominio en `adapters/outbound/db/mappers.py`.
- `tests/conftest.py` ya tiene fixtures. Reusarlas antes de escribir nuevas.

---

## Salida: `docs/sdd/<id>/prior-art.md`

```markdown
# Prior Art — <feature|task id>
Modo: feature | task · Fecha: <YYYY-MM-DD>

## Búsquedas ejecutadas
| # | Qué corrí | Resultado |
|---|-----------|-----------|
<una fila por cada punto del protocolo, con el comando literal>

## Contratos vinculantes
- FLOW_DESIGN.md §<n> — <qué dicta para esto>
- DB_DESIGN.md §<n> — <tablas/campos>
- migrations/versions/<última> — schema real HOY
- Divergencias diseño↔schema: <ninguna | cuáles>

## Ya existe y SE REUSA
| Necesito | Ya existe en | Cómo lo reuso |

## Ya existe y NO sirve
| Encontré | Por qué no sirve (razón técnica) | Qué construyo en su lugar |

## Convenciones a respetar en este cambio
- <lista concreta>

## Código muerto que este cambio deja obsoleto
- <archivo:símbolo → se elimina en el mismo commit | ninguno>

## Estado del arte  (solo modo feature)
- Cómo se resuelve hoy: <…> [fuente]
- Stack recomendado: <…> porque <…>
- Anti-patrones a evitar: <…>
- Build vs reuse: adoptar <…> / envolver <…> / custom <…> porque <…>

## Veredicto
- ¿Esta task YA ESTÁ HECHA en el código? SÍ / NO / PARCIAL — <evidencia>
- ¿Código nuevo justificado? SÍ / NO — si NO, esta task es wiring, no implementación
- Riesgo de duplicación detectado: <ninguno | qué y dónde>
```

---

## Gate de Scout

El scout **falla** (y se reintenta, cap en `CAPS.md`) si:

- La tabla de búsquedas ejecutadas está incompleta — faltan puntos del protocolo.
- **"SE REUSA" y "NO sirve" están ambas vacías.** En un repo con 12 puertos y 8 adaptadores,
  una task que no reusa nada y no descartó nada significa que no se buscó. Esta es la
  *forcing function*: sin ella la regla es un consejo y se ignora.
- Hay un veredicto sin evidencia que lo respalde.

## Qué hace el ciclo con el veredicto

| Veredicto | Acción |
|---|---|
| YA ESTÁ HECHA = SÍ | Marcar `[x]` en el PRD, anotar en el ledger, avanzar a la siguiente task. **Sin codear.** |
| YA ESTÁ HECHA = PARCIAL | El blueprint arranca desde lo que existe; se declara explícitamente qué falta. |
| Código nuevo justificado = NO | La task se reescribe como wiring en el blueprint. |
| Riesgo de duplicación detectado | Va al blueprint como restricción, y `sdd-hexagon-auditor` lo verifica. |

El caso `YA ESTÁ HECHA = SÍ` no es un caso raro: es el **mecanismo de reconciliación** cuando un
ciclo murió a mitad y dejó código escrito con el checkbox sin marcar.
