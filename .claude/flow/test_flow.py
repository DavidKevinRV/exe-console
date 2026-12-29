"""Transiciones válidas e inválidas, pausas, reapertura, sync idempotente y notas."""

from __future__ import annotations

from pathlib import Path

import pytest

import flow as f

PRD = """# Demo

## Overview

Hace una cosa
en dos líneas.

## Goals

- Meta uno
  que sigue.

## Non-Goals

- No hace esto.

## Implementation Plan

### Phase 1 (PROJ-1): Contratos — ✅ COMPLETED

- **Tasks:**
  - [x] Task 1.1: Puerto nuevo.
- **Definition of Done (DoD):**
  - [x] `pytest` pasa.

### Phase 2: Núcleo

- **Tasks:**
  - [ ] Task 2.1: Caso de uso
        con continuación.
    - Files: `a.py` (new), `b.py`
    - Depends on: none
  - [ ] Task 2.2: Adaptador.
    - Files: `c.py`
    - Depends on: 2.1
- **Parallel Groups:** none
- **Definition of Done (DoD):**
  - [ ] `pytest tests/x.py` pasa.
"""


def run(root: Path, *args: str) -> int:
    return f.main(["--root", str(root), *args])


@pytest.fixture
def root(tmp_path: Path) -> Path:
    (tmp_path / "prd.md").write_text(PRD, encoding="utf-8")
    assert run(tmp_path, "init", "demo", "--mode", "prd", "--summary", "s") == 0
    assert run(tmp_path, "sync", "demo", "prd.md") == 0
    return tmp_path


def test_sync_reads_the_prd_and_keeps_state_on_resync(root: Path) -> None:
    flow = f.load(root, "demo")
    assert flow.summary == "Hace una cosa\nen dos líneas."
    assert flow.goals == ["Meta uno que sigue."] and flow.non_goals == ["No hace esto."]
    assert [(p.id, p.ticket, p.state) for p in flow.phases] == [
        ("1", "PROJ-1", "completed"),
        ("2", None, "pending"),
    ]
    task = flow.phases[1].tasks[0]
    assert task.title == "Caso de uso con continuación."
    assert task.files == ["`a.py` (new)", "`b.py`"] and task.depends_on == []
    assert flow.phases[1].tasks[1].depends_on == ["2.1"]

    assert run(root, "set", "demo", "task", "2.1", "spec_drafted", "--spec", "docs/specs/x.md") == 0
    assert run(root, "sync", "demo", "prd.md") == 0
    again = f.load(root, "demo").phases[1].tasks[0]
    assert (again.state, again.spec) == ("spec_drafted", "docs/specs/x.md")


def test_every_declared_transition_is_accepted_and_any_other_is_rejected() -> None:
    for kind, table in f.TRANSITIONS.items():
        states = set(table) | {s.lstrip("!") for targets in table.values() for s in targets}
        for current, targets in table.items():
            if current in f.PAUSES[kind]:
                continue
            for new in states - {current} - set(f.PAUSES[kind]):
                declared = new in targets or "!" + new in targets
                try:
                    f.transition(kind, current, new, None, "motivo")
                    accepted = True
                except f.FlowError:
                    accepted = False
                assert accepted == declared, (kind, current, new)


def test_skipping_a_state_fails_and_leaves_the_file_untouched(root: Path) -> None:
    before = (f.features_dir(root) / "demo.yaml").read_text()
    assert run(root, "set", "demo", "phase", "2", "implementing") == 1
    assert run(root, "set", "demo", "task", "9.9", "spec_drafted") == 1
    assert (f.features_dir(root) / "demo.yaml").read_text() == before


def test_a_blocked_phase_only_resumes_where_it_was(root: Path) -> None:
    for state in ("specifying", "reviewing", "blocked"):
        assert run(root, "set", "demo", "phase", "2", state) == 0
    assert run(root, "set", "demo", "phase", "2", "implementing") == 1
    assert run(root, "set", "demo", "phase", "2", "reviewing") == 0
    history = [(e.from_state, e.to_state) for e in f.load(root, "demo").history if e.target == "phase 2"]
    assert history[-2:] == [("reviewing", "blocked"), ("blocked", "reviewing")]


def test_reopening_closed_work_requires_a_reason(root: Path) -> None:
    assert run(root, "set", "demo", "phase", "1", "specifying") == 1
    assert run(root, "set", "demo", "phase", "1", "blocked") == 1
    assert run(root, "set", "demo", "phase", "1", "specifying", "--reason", "nota 1") == 0
    assert f.load(root, "demo").history[-1].reason == "nota 1"


def test_notes_are_scoped_to_something_that_exists_and_can_be_closed(root: Path) -> None:
    assert run(root, "note", "demo", "add", "--scope", "2.1", "--kind", "cambio", "otro", "campo") == 0
    assert run(root, "note", "demo", "add", "--scope", "7", "texto") == 1
    assert run(root, "note", "demo", "add", "--kind", "queja", "texto") == 1
    assert run(root, "note", "demo", "close", "1", "aplicada") == 0
    assert run(root, "note", "demo", "close", "1", "borrada") == 1
    (note,) = f.load(root, "demo").notes
    assert (note.scope, note.kind, note.text, note.state) == ("2.1", "cambio", "otro campo", "aplicada")


def test_quick_mode_is_one_task_and_init_never_overwrites(tmp_path: Path) -> None:
    assert run(tmp_path, "init", "fix-x", "--mode", "quick", "--summary", "Arreglar X") == 0
    assert run(tmp_path, "init", "fix-x", "--mode", "quick") == 1
    assert run(tmp_path, "init", "../evil", "--mode", "quick") == 1
    assert run(tmp_path, "set", "fix-x", "feature", "in_progress") == 0
    assert [t.id for t in f.load(tmp_path, "fix-x").phases[0].tasks] == ["1.1"]


LINT_PRD = """### Phase 1: Base

- **Tasks:**
  - [ ] Task 1.1: Modelo.
    - Files: `src/m.py` (new), `pyproject.toml`
    - Depends on: none
  - [ ] Task 1.2: Usa el modelo.
    - Files: `src/m.py`, `src/x.py`
    - Depends on: 1.1, 2.1
  - [ ] Task 1.3: Sin marcas.
- **Parallel Groups:** A: 1.1, 1.2
- **Definition of Done (DoD):**
  - [ ] `pytest` pasa; ver `src/real.py:2` y `src/real.py:9`.

### Phase 2: Después

- **Tasks:**
  - [ ] Task 2.1: Otra.
    - Files: `src/m.py`
    - Depends on: 1.1
"""


def test_lint_reports_every_mechanical_defect_with_its_prd_line(tmp_path: Path) -> None:
    (tmp_path / "src").mkdir()
    (tmp_path / "src" / "real.py").write_text("a\nb\n", encoding="utf-8")
    (tmp_path / "pyproject.toml").touch()
    findings = f.lint(LINT_PRD, tmp_path)
    expected = [
        "L13 cita: src/real.py no tiene la línea 9",
        "L7 task 1.2: src/x.py no existe y ninguna task lo marca `(new)`",
        "L7 task 1.2: depende de 2.1, de una Phase posterior",
        "L10 task 1.3: falta `- Files:`",
        "L10 task 1.3: falta `- Depends on:`",
        "L11 Phase 1 grupo A: 1.1 toca el archivo caliente pyproject.toml",
        "L11 Phase 1 grupo A: 1.1 y 1.2 comparten src/m.py",
        "L11 Phase 1 grupo A: 1.1 y 1.2 dependen una de la otra",
        "L15 Phase 2: falta `- **Definition of Done (DoD):**`",
        "L15 Phase 2: falta `- **Parallel Groups:**`",
    ]
    assert findings == expected
    (tmp_path / "prd.md").write_text(LINT_PRD, encoding="utf-8")
    assert run(tmp_path, "lint", "prd.md") == 1


def test_lint_spec_reports_missing_sections_bad_boundary_and_unsourced_assumptions(
    root: Path,
) -> None:
    spec = """## Goal
## Reuse Inventory
## Implementation Steps
## Edge Cases / Error Handling
## Files this change may touch
- `nope.py`
- `ok.py` (new)
## Registro de supuestos
| # | Supuesto | Fuente | Estado |
|---|---|---|---|
| 1 | a | — | trazado |
| 2 | b | — | **ABIERTO** |
"""
    assert f.lint_spec(spec, root) == [
        "L6 boundary: nope.py no existe y no está marcado `(new)`",
        "L11 supuesto 1: sin fuente y no está ABIERTO",
        "spec: falta la sección `## Testing Plan`",
    ]
    assert run(root, "review", "demo", "1", "--task", "2.1", "--bloqueantes", "0",
               "--menores", "1", "--nits", "0") == 0
    assert f.load(root, "demo").reviews[0].task == "2.1"
