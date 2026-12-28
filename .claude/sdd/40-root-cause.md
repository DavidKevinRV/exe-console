# Diagnose — causa raíz por consenso

Para depurar, la meta es un **diagnóstico confiable antes de cualquier fix**.

Esto reemplaza el "autodepura hasta que esté verde". Un solo agente depurando confirma su
primera hipótesis: si le entregas una causa sospechada, **tiende a confirmarla**. Y si además
puede tocar los tests, el bucle termina en verde sin haber arreglado nada.

---

## Regla central: solo síntomas

Al lanzar los diagnosticadores se les da **únicamente**:

- Pasos de reproducción.
- Comportamiento esperado vs. real.
- Logs, tracebacks, mensajes de error literales.

Y **nunca**:

- Tu teoría de qué está pasando.
- Los hallazgos de otro diagnosticador.
- El historial de intentos previos de fix.
- "Creo que es por el mapper" ← esto contamina la investigación entera.

Arrancar cada agente desde los síntomas crudos mantiene cada investigación independiente.
Que agentes independientes lleguen a la **misma** causa raíz es señal fuerte de que
encontraste la real y no un callejón plausible.

---

## Procedimiento

1. **Reproducir con un test que falla, antes de arreglar.**
   El test confirma el diagnóstico y se queda como prueba de que el fix funcionó.
   Si el síntoma no se puede reproducir, eso es el primer hallazgo.

2. **Elegir 2-3 diagnosticadores que encajen con la superficie del síntoma.**
   No son agentes nuevos: son los mismos auditores en modo síntomas.

   | Síntoma en | Diagnosticadores |
   |---|---|
   | Estado inconsistente, transición inválida | `sdd-hexagon-auditor` + `sdd-python-builder` |
   | Algo "no se ejecuta" / no tiene efecto | `sdd-wiring-auditor` + `sdd-hexagon-auditor` |
   | Datos incorrectos, duplicados, dinero | `sdd-data-auditor` *(o `/code-review` high)* |
   | Test rojo intermitente | `sdd-test-auditor` *(o `/code-review` high)* |

3. **Cada uno investiga en aislamiento** y reporta **la causa raíz más probable, una sola**,
   con archivo y línea, y la cadena causal desde el síntoma hasta la causa.

4. **Comparar conclusiones.**

   | Resultado | Acción |
   |---|---|
   | Convergen en la misma causa | Proceder al fix |
   | Divergen | Seguir cavando: añadir el especialista adecuado, o afinar la reproducción. **No elegir la que más te gusta.** |
   | Convergen en "no reproducible" | El síntoma es del entorno o del test, no del código |

5. **El fix entra como plan pequeño**: vuelve a `20-blueprint.md` (enriquecer + review) y
   luego a `30-build-verify.md`. Un fix no se aplica directo sin pasar por los mismos gates.

---

## Salida: `docs/sdd/<task-id>/diagnose-<n>.md`

```markdown
# Diagnóstico — Task <id> · round <n>
Fecha: <YYYY-MM-DD>

## Síntomas entregados a los diagnosticadores
<literal — lo que vieron ellos, sin teorías>

## Test de reproducción
`tests/…::test_…` — <sha del commit que lo añade> · estado: ROJO

## Investigaciones independientes
| Diagnosticador | Causa raíz propuesta | Archivo:línea | Cadena causal |

## Consenso
- Convergencia: SÍ / NO
- Causa raíz acordada: <…>
- Si NO: qué falta para decidir, y qué especialista se añade

## Plan de fix
→ blueprint.md (round <n+1>)
```

---

## Gate de Diagnose

- No se propone fix sin convergencia. Cap en `CAPS.md`; agotado → `parked` + escalar.
- No se propone fix sin test de reproducción en rojo commiteado.
- Un diagnosticador que no cita archivo y línea no cuenta como voto.
