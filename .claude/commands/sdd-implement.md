---
description: "Phase 3 — implementa el blueprint y alterna loops de completitud y code review hasta que un pase fresco no encuentre nada"
argument-hint: "<service> <task-id>"
---

Implementa la task `$2` en `$1` siguiendo `~/.claude/sdd/30-build-verify.md`.

**Requisitos previos:** `blueprint.md` limpio y `done.md` con los tests en rojo commiteados.

1. Lee `~/.claude/sdd/30-build-verify.md` y `~/.claude/sdd/CAPS.md`.
2. **Construir.** Delega en `sdd-python-builder` (o `sdd-go-builder` si el servicio es Go),
   pasándole el blueprint, el contrato, el prior art y la lista cerrada de archivos.
   Se implementa el plan **completo**, en commits por fase.
3. **Loop alternado**, cap 3 rounds:
   - **Completitud:** `sdd-wiring-auditor` sobre todo el blueprint y todo el changeset.
     Hallazgos → completar → seguir.
   - **Code review:** reviewers por superficie, en paralelo y aislados, más `/code-review`.
     `/security-review` si el cambio toca entrada externa, secretos o PII.
     Hallazgos → corregir → seguir.
   - Limpio = ambos sin hallazgos en el mismo round.

   En cada round: **nunca** digas "pase N" ni "revisa lo corregido". Se revisa el todo.
4. **Gates duros de salida**, con salida pegada:
   ```
   uv run ruff check .   ·   uv run ruff format --check .
   uv run mypy           ·   uv run pytest
   ```
   Go: `go build ./...` · `go vet ./...` · `go test ./...` ·
   `grep -rn "strings.Contains(err" --include="*.go"` = cero.
5. **Integridad del contrato:** `git diff --stat <sha-tests>..HEAD -- tests/` debe estar vacío.
   Si el builder tocó los tests, **para el ciclo** y repórtalo — es una violación del contrato,
   no un detalle.
6. Si un gate queda rojo: **no autodepures**. Ve a `/sdd-diagnose` con los síntomas crudos.
7. Registra un evento por round en el ledger (`step: "implement"`, `round: n`).

Al agotar el cap: `parked` + escala con los hallazgos que siguen vivos.
