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
