---
description: "Phase 1 — escribe un PRD alimentado por prior art, con non-goals y DoD verificables por máquina"
argument-hint: "<service> <feature-name>"
---

Escribe el PRD de la feature `$2` en el servicio `$1`.

**Requisito previo:** debe existir `$1/docs/sdd/$2/prior-art.md` en modo `feature`.
Si no existe, corre Scout primero (`~/.claude/sdd/00-prior-art.md`) — el stack y los patrones del
PRD tienen que salir de evidencia, no de costumbre.

1. Lee `$1/docs/sdd/$2/prior-art.md` y `~/.claude/sdd/CONSTITUTION.md`.
2. Entrevista al usuario: 1-2 preguntas dirigidas por turno, conversacional, sin listas
   abrumadoras. Usa ejemplos de código reales del repo para aclarar lo que preguntas.
3. Redacta el PRD con la estructura de `agentic-prd-writer` (Overview, Technical Context,
   Implementation Plan con Phases → Tasks `[ ]` → DoD `[ ]`) **más estas tres secciones que
   esa plantilla no tiene**:
   - **Non-goals:** qué explícitamente NO se construye, para que el trabajo no se desborde.
   - **Decisiones de stack con evidencia:** cada elección citando el prior art que la sustenta.
   - **Anti-patrones a evitar:** los que el prior art identificó.
4. **Cada DoD tiene que ser comprobable por una máquina.** Un DoD como
   *"el caso de uso procesa hojas con diferentes estrategias"* no sirve — el loop se atasca.
   Reescríbelo como *"`uv run pytest tests/integration/test_extract_pages.py` pasa"*.
   Este es el punto de mayor rendimiento de todo el flujo: el loop solo es tan bueno como
   sus DoD.
5. Presenta el borrador, itera con el usuario, y guarda **solo cuando lo apruebe**.
   Ruta: si el servicio ya tiene PRDs, **sigue su layout existente**
   (ver `LEDGER.md § Resolución del PRD`); si no tiene ninguno, usa `$1/docs/prds/$2/prd.md`.
   No introduzcas un layout nuevo en un servicio que ya tiene uno — el ciclo resuelve ambos,
   pero mezclarlos dentro del mismo servicio crea la ambigüedad que sí es un hallazgo.

**Este es el gate humano principal del flujo.** Después de aprobar el PRD, el ciclo corre
autónomo hasta el re-audit. Vale la pena la iteración aquí.

Al terminar, si el proyecto sincroniza PRDs con un tablero de tareas (Jira, Linear…), ofrécelo.
