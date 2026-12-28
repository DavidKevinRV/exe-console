# Implement — construir, y luego alternar dos loops hasta que un pase fresco no encuentre nada

Con el blueprint revisado, se implementa. La estructura son **dos loops que alternan**:

- **Loop de completitud:** ¿está construido **todo** el plan y **cableado**?
- **Loop de code review:** ¿lo construido es correcto y limpio?

Se cicla hasta que un pase fresco no encuentra nada. Ambos tienen cap (`CAPS.md`).

---

## Las cinco reglas que hacen efectivos los loops

1. **Cada pase revisa el todo, no los arreglos del pase anterior.**
   Nunca decir "pase 2", "revisa lo que corregiste" ni "verifica las regresiones del cambio
   anterior". Se pide revisar el blueprint completo y el changeset completo, siempre.
2. **Revisar el código real, no los comentarios.**
   Un comentario que dice `# maneja el caso vacío` no es evidencia de que lo maneje.
3. **Verificar que todo está cableado.**
   Código que existe pero nadie llama no está terminado. Ver el loop de completitud.
4. **Probarlo, no afirmarlo.**
   Cada pase muestra los tests pasando y los comandos que corrió. "Terminado" significa
   gates en verde con salida pegada, no una afirmación de que funciona.
5. **Reusar antes de reconstruir.**
   Si un pase encuentra la misma lógica reimplementada, **se consolida** — no se deja una
   versión paralela. Y no se fuerza un encaje que no corresponde.

---

## Paso 1 — Implementar

El builder (`sdd-python-builder` / `sdd-go-builder`) recibe:

- `blueprint.md` — el plan completo. Se implementa **entero**, no por partes.
- `done.md` — el contrato. Los tests ya están escritos y en rojo.
- La lista cerrada de archivos que puede tocar.

Restricciones duras del builder:

- **No puede editar tests.** Si un test parece incorrecto, para y reporta.
- No puede tocar archivos fuera de la lista del blueprint.
- No puede saltarse las convenciones del prior art (`_conformance.py`, `PYMUPDF_ERRORS`, mappers).
- Elimina el código muerto que el blueprint declaró obsoleto.

### Commits por fase, no un mega-diff

Se construye en pasos pequeños y revisables, con checkpoint después de cada uno, para que
el rollback sea barato. Los reviews finales **sí** corren contra el blueprint completo y el
changeset completo — los commits fraccionados solo evitan producir un diff irrevisable.

Convención: `<tipo>(<scope>): <qué> (Task <id>)`, Conventional Commits, sin coautoría de agentes.

---

## Paso 2 — Loop de completitud

La pregunta: **¿está todo el plan construido Y conectado?**

`sdd-wiring-auditor` verifica, contra el blueprint:

- Cada paso del plan tiene código que lo implementa.
- Cada pieza nueva es **alcanzable**: el puerto tiene adaptador, el adaptador tiene
  `_conformance.py`, alguien llama al use case, `bootstrap/main.py` lo registra, la ruta
  está montada, el consumer está suscrito.
- El código muerto declarado **efectivamente se eliminó**.
- No hay símbolos nuevos sin referencias entrantes.

En una arquitectura hexagonal esto es el modo de fallo #1: un adaptador puede escribirse,
pasar sus unit tests, pasar `mypy` y **no estar registrado en ningún sitio**. Todos los
gates dan verde y la feature no existe.

Si hay hallazgos → se completa la implementación → se revisa de nuevo (pase fresco, sobre el todo).

---

## Paso 3 — Loop de code review

La pregunta: **¿lo construido es correcto y limpio?**

Reviewers por superficie (ver `20-blueprint.md`), en paralelo y aislados, más:

- `/code-review` para correctitud y simplificación genéricas.
- `/security-review` cuando el cambio toca entrada externa, secretos o PII.

Cada hallazgo se corrige y se vuelve a revisar. Limpio = un pase fresco sin hallazgos.

---

## La forma del loop

```
implementar el blueprint COMPLETO
round = 1
mientras round <= CAP_IMPLEMENT:
    completitud:  wiring-auditor sobre TODO
                  hallazgos → completar → continuar el loop
    code review:  reviewers ∥ aislados sobre TODO
                  hallazgos → corregir → continuar el loop
    si ambos limpios en el mismo round → LIMPIO, salir
    round += 1
si se agotó el cap → parked + escalar
```

Cambios sobre la marcha: las mejoras hechas durante la implementación están bien, pero hay
que confirmar que **siguen sirviendo al objetivo del blueprint** en vez de redefinirlo en
silencio. Cualquier deriva se reporta como hallazgo.

---

## Gates duros de salida

Ninguno negociable. Se pega la salida:

```bash
uv run ruff check .
uv run ruff format --check .
uv run mypy
uv run pytest
```

Go: `go build ./...` · `go vet ./...` · `go test ./...` · y
`grep -rn "strings.Contains(err" --include="*.go"` debe dar **cero** en producción.

Verificación de integridad del contrato: `git diff --stat <sha-tests>..HEAD -- tests/`
debe estar **vacío**. Si el builder tocó los tests, el ciclo se para.

Si un gate está rojo → `40-root-cause.md`. **No** se autodepura en bucle.
