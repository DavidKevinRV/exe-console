# Blueprint — enriquecer el plan y revisarlo antes de codear

Dos movimientos: **enriquecer** (de "qué" a "cómo") y **revisar en loop con reviewers
independientes** hasta que un pase fresco no encuentre nada.

Este loop **reemplaza la aprobación humana del spec**. La barra deja de ser tu paciencia
y pasa a ser objetiva.

---

## Paso 1 — Enriquecer

El blueprint parte del `prior-art.md` y del `done.md`. Para cada parte del plan, añade:

| Sección | Qué contiene |
|---|---|
| **El cómo** | Pasos concretos y componentes involucrados |
| **Los por qués** | El razonamiento detrás de cada decisión |
| **Resultado esperado** | Cómo se ve el éxito, de forma observable |
| **Cómo se cablea** | Cómo se conectan las piezas nuevas al sistema existente: qué puerto, qué use case las llama, qué se registra en `bootstrap/main.py` |
| **Código muerto a eliminar** | Lo que este cambio deja obsoleto — se borra en el mismo cambio |
| **Riesgo de regresión y mitigación** | Qué se puede romper y cómo se protege |

Las últimas tres son las que tu template de spec anterior no tenía, y son justo las que
evitan hilo negro acumulado y sorpresas en integración.

### Registro de supuestos — obligatorio

Además, **todo lo que decidiste y no estaba determinado** se declara en el registro de supuestos,
con su fuente citada. Ver `25-open-questions.md`: un supuesto sin fuente no es una decisión, es
una pregunta para el usuario. Escribir el registro es parte de enriquecer, no un extra.

Además, heredado del prior art:

- **Puertos reusados** (con su ruta) vs puertos nuevos (con justificación).
- **Convenciones a respetar**: `_conformance.py`, `PYMUPDF_ERRORS`, mappers explícitos.
- **Archivos que este cambio puede tocar** — lista cerrada. Es el boundary que
  `sdd-hexagon-auditor` verifica y lo que hace segura la ejecución en worktree.

---

## Paso 2 — Review loop independiente

### Cómo elegir reviewers

Por **superficie que toca el cambio**, no todos siempre:

| Toca | Reviewer |
|---|---|
| Fronteras, capas, puertos, adaptadores nuevos | `sdd-hexagon-auditor` |
| Piezas nuevas que deben quedar conectadas | `sdd-wiring-auditor` |
| Tests, layering, calidad del contrato | `sdd-test-auditor` *(si existe; si no, `/code-review`)* |
| Migraciones, Mongo, idempotencia, dinero | `sdd-data-auditor` *(si existe)* |
| Secretos, PII, entrada externa | `/security-review` |

En modo blueprint revisan **el plan**, no el código todavía.

### Las cuatro instrucciones que hacen honesto el review

Van **literalmente** en el prompt de cada reviewer:

1. *"Otro reviewer está revisando este plan **independientemente** de ti."*
   → evita que se validen entre ellos.
2. *"**Verifica contra el código directamente.** No confíes en lo que el plan afirma."*
   → ancla la crítica en la realidad, no en el optimismo del plan.
3. *"Reporta solo problemas que puedas sustentar con un archivo y una línea."*
   → sin esto salen opiniones.
4. **Nunca** decir "este es el pase 2" ni "revisa lo que se corrigió".
   → anclar al reviewer estrecha su atención a los cambios recientes.
   Cada pase revisa **el plan completo**.

### Caza de supuestos no declarados (último round)

En el round final, a `sdd-hexagon-auditor` se le añade literalmente:

> *"Además de tu checklist: busca decisiones que el blueprint tomó y **no** registró como
> supuesto. Para cada paso del plan pregúntate qué eligió el autor que el PRD, los contratos de
> diseño y el prior art no determinan. Un supuesto no declarado es un hallazgo."*

Pedirle a quien escribió el plan que confiese lo que dio por obvio no funciona. Buscar omisiones
desde fuera, sí.

### Aislamiento

Cada reviewer es **su propio subagente**. Nombrar varios reviewers dentro de una misma
sesión no es aislarlos: el contexto compartido arrastra los hallazgos anteriores, que es
exactamente el sesgo que el review independiente existe para eliminar.

Los reviewers son **read-only**. No corrigen; reportan.

### El loop

```
round = 1
mientras round <= CAP_BLUEPRINT:
    lanzar reviewers en paralelo (aislados)
    si ningún reviewer reporta problema → LIMPIO, salir
    corregir el blueprint con todos los hallazgos
    round += 1
si se agotó el cap → parked + escalar al humano
```

Cap y política de agotamiento: `CAPS.md`.

---

## Salida: `docs/sdd/<task-id>/blueprint.md`

```markdown
# Blueprint — Task <id>
Fecha: <YYYY-MM-DD>
Entradas: prior-art.md · done.md · PRD Phase <n>

## Objetivo
<una frase — qué queda funcionando y observable al terminar>

## Fuera de alcance
<non-goals, heredados de done.md>

## Reuso
| Necesito | Reuso de | Nuevo porque |

## Plan
### <n>. <paso>
- **Cómo:** …
- **Por qué:** …
- **Resultado esperado:** …
- **Wiring:** puerto `…` · llamado desde `…` · registrado en `bootstrap/main.py:…`

## Código muerto a eliminar
| Archivo:símbolo | Por qué queda obsoleto |

## Riesgo de regresión
| Riesgo | Mitigación | Test que lo cubre |

## Archivos que este cambio puede tocar
- <lista cerrada>

## Convenciones aplicables
- <de prior-art.md>

## Registro de supuestos
| # | Supuesto | Fuente | Estado |
| 1 | … | PRD Task 5.3b, bullet 3 | trazado |
| 2 | … | — | ABIERTO → pregunta 1 |

## Preguntas abiertas
<vacío si no hay ninguna — ver 25-open-questions.md>

## Decisiones del usuario
| Código | Pregunta | Respuesta | Fecha |

## Historial de review
| Round | Reviewer | Hallazgo | Resolución |
| 1 | sdd-hexagon-auditor | … | corregido en §2 |
| 2 | — | sin hallazgos | LIMPIO |
```

---

## Gate de Blueprint

Falla si:

- Algún paso no tiene **wiring** explícito ("¿quién lo llama?" sin respuesta).
- La lista de archivos permitidos está vacía o dice "los necesarios".
- No hay sección de código muerto (si no hay ninguno, se escribe "ninguno" con razón).
- Un round cerró sin que ningún reviewer haya citado archivo y línea.
- **Falta el registro de supuestos**, o algún supuesto no cita fuente y tampoco tiene pregunta.

## Siguiente paso

Blueprint limpio → **`25-open-questions.md`**. Si el registro de supuestos no dejó ninguna
pregunta abierta, ese gate no para y se pasa directo a implementar.
