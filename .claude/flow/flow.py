"""Estado del flow /exe: un YAML por feature, con máquina de estados, notas e historial.

Único escritor de `.claude/flow/features/<feature>.yaml`. Los agentes y la consola web lo
llaman; nadie edita el YAML a mano. `prd.md` manda en el contenido, este archivo en el estado.

    flow.py init <feature> --mode prd|quick --summary "..."
    flow.py sync <feature> <prd.md>          # Phases y Tasks desde el PRD; conserva estados
    flow.py set <feature> feature|phase|task [id] <estado> [--reason ..] [--spec ..] [--rounds n] [--summary ..]
    flow.py note <feature> add --scope feature|<phase>|<task> --kind mejora|anotacion|cambio "texto"
    flow.py note <feature> close <id> aplicada|descartada
    flow.py lint <prd.md>                     # chequeos mecánicos del PRD; exit 1 si hay hallazgos
    flow.py lint-spec <spec.md>               # lo mismo para un spec de /exe
    flow.py review <feature> <round> [--task id] --bloqueantes n --menores n --nits n
    flow.py show <feature> | flow.py list     # JSON
"""

from __future__ import annotations

import argparse
import fcntl
import json
import os
import re
import sys
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Literal

import yaml
from pydantic import BaseModel, Field

Kind = Literal["feature", "phase", "task"]

# estado -> estados a los que puede pasar. `!` = exige --reason (reabrir trabajo cerrado).
TRANSITIONS: dict[Kind, dict[str, tuple[str, ...]]] = {
    "feature": {
        "triage": ("drafting_prd", "in_progress"),
        "drafting_prd": ("prd_ready",),
        "prd_ready": ("in_progress", "drafting_prd"),
        "in_progress": ("done",),
        "done": ("!in_progress",),
    },
    "phase": {
        "pending": ("specifying",),
        "specifying": ("reviewing",),
        "reviewing": ("specifying", "implementing"),
        "implementing": ("testing", "specifying"),  # specifying: siguiente task secuencial
        "testing": ("implementing", "code_review"),
        "code_review": ("implementing", "awaiting_commit"),
        "awaiting_commit": ("completed", "implementing"),
        "completed": ("!specifying",),
    },
    "task": {
        "pending": ("spec_drafted",),
        "spec_drafted": ("spec_approved",),
        "spec_approved": ("spec_drafted", "implementing"),
        "implementing": ("integrated", "spec_drafted"),
        "integrated": ("implementing", "done"),
        "done": ("!pending",),
        "parked": ("pending",),
    },
}
# Pausas: se entra desde cualquier estado activo y se vuelve solo al estado de origen.
PAUSES: dict[Kind, tuple[str, ...]] = {
    "feature": (),
    "phase": ("blocked", "escalated"),
    "task": ("parked",),
}
FINAL = {"feature": "done", "phase": "completed", "task": "done"}


class FlowError(Exception):
    """Operación rechazada: transición inválida, id desconocido o archivo ausente."""


class Task(BaseModel):
    id: str
    title: str
    state: str = "pending"
    files: list[str] = Field(default_factory=list)
    depends_on: list[str] = Field(default_factory=list)
    spec: str | None = None
    review_rounds: int = 0
    summary: str | None = None


class Phase(BaseModel):
    id: str
    title: str
    ticket: str | None = None
    state: str = "pending"
    resume_to: str | None = None
    parallel_groups: str = "none"
    tasks: list[Task] = Field(default_factory=list)


class Note(BaseModel):
    id: int
    at: str
    scope: str
    kind: Literal["mejora", "anotacion", "cambio"]
    text: str
    state: Literal["abierta", "aplicada", "descartada"] = "abierta"


class Event(BaseModel):
    at: str
    target: str
    from_state: str | None
    to_state: str
    reason: str | None = None


class Review(BaseModel):
    """Hallazgos de un round de revisión (PRD o spec), para medir si el primero cierra."""

    at: str
    task: str | None = None  # None: revisión del PRD
    round: int
    bloqueantes: int
    menores: int
    nits: int


class Flow(BaseModel):
    feature: str
    mode: Literal["prd", "quick"]
    state: str = "triage"
    summary: str = ""
    goals: list[str] = Field(default_factory=list)
    non_goals: list[str] = Field(default_factory=list)
    prd: str | None = None
    ticket: str | None = None
    phases: list[Phase] = Field(default_factory=list)
    notes: list[Note] = Field(default_factory=list)
    reviews: list[Review] = Field(default_factory=list)
    history: list[Event] = Field(default_factory=list)


def now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def transition(kind: Kind, current: str, new: str, resume_to: str | None, reason: str | None) -> None:
    """Valida `current -> new`; lanza FlowError si la máquina de estados no lo permite."""

    pauses = PAUSES[kind]
    if current in pauses and kind == "phase":
        allowed: tuple[str, ...] = (resume_to,) if resume_to else ()
    elif new in pauses and current != FINAL[kind] and current not in pauses:
        return
    else:
        allowed = TRANSITIONS[kind].get(current, ())
    if "!" + new in allowed:
        if not reason:
            raise FlowError(f"{kind}: reabrir {current} -> {new} exige --reason")
        return
    if new not in allowed:
        options = ", ".join(s.lstrip("!") for s in allowed + (() if current in pauses else pauses)) or "ninguno"
        raise FlowError(f"{kind}: transición inválida {current} -> {new} (válidos: {options})")


def features_dir(root: Path) -> Path:
    return root / ".claude" / "flow" / "features"


@contextmanager
def opened(root: Path, feature: str, *, create: Flow | None = None) -> Iterator[Flow]:
    """Carga el flow bajo candado exclusivo y lo guarda de forma atómica al salir sin error."""

    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", feature):
        raise FlowError(f"nombre de feature inválido: {feature!r} (kebab-case)")
    path = features_dir(root) / f"{feature}.yaml"
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path.parent / ".lock", "w") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if create is not None:
            if path.exists():
                raise FlowError(f"{feature}: ya existe {path}")
            flow = create
        elif not path.exists():
            raise FlowError(f"{feature}: no existe {path}; corre `flow.py init` primero")
        else:
            flow = Flow.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))
        yield flow
        tmp = path.with_suffix(".tmp")
        tmp.write_text(
            yaml.safe_dump(flow.model_dump(), sort_keys=False, allow_unicode=True, width=100),
            encoding="utf-8",
        )
        os.replace(tmp, path)


def load(root: Path, feature: str) -> Flow:
    path = features_dir(root) / f"{feature}.yaml"
    if not path.exists():
        raise FlowError(f"{feature}: no existe {path}")
    return Flow.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))


def find(flow: Flow, kind: Kind, item_id: str | None) -> Flow | Phase | Task:
    if kind == "feature":
        return flow
    for phase in flow.phases:
        if kind == "phase" and phase.id == item_id:
            return phase
        for task in phase.tasks:
            if kind == "task" and task.id == item_id:
                return task
    raise FlowError(f"{flow.feature}: no hay {kind} {item_id!r}")


def set_state(
    flow: Flow,
    kind: Kind,
    item_id: str | None,
    new: str,
    *,
    reason: str | None = None,
    spec: str | None = None,
    rounds: int | None = None,
    summary: str | None = None,
) -> None:
    item = find(flow, kind, item_id)
    current = item.state
    if new != current:
        resume_to = item.resume_to if isinstance(item, Phase) else None
        transition(kind, current, new, resume_to, reason)
        if isinstance(item, Phase):
            item.resume_to = current if new in PAUSES["phase"] else None
        item.state = new
        target = kind if kind == "feature" else f"{kind} {item_id}"
        flow.history.append(
            Event(at=now(), target=target, from_state=current, to_state=new, reason=reason)
        )
    if isinstance(item, Task):
        item.spec = spec or item.spec
        item.review_rounds = rounds if rounds is not None else item.review_rounds
    if summary is not None and not isinstance(item, Phase):
        item.summary = summary


_PHASE = re.compile(r"^### Phase (\d+)(?: \(([A-Z]+-\d+)\))?: (.+?)(?: — ✅ COMPLETED)?\s*$")
_TASK = re.compile(r"^\s*- \[([ xX])\] Task (\d+\.\d+[a-z]?): (.*)$")
_SUB = re.compile(r"^\s+- (Files|Depends on): (.*)$")
_GROUPS = re.compile(r"^- \*\*Parallel Groups:\*\* (.*)$")
_SECTIONS = {"## Overview": "summary", "## Goals": "goals", "## Non-Goals": "non_goals"}


def parse_prd(text: str) -> Flow:
    """Extrae resumen, Phases y Tasks de un PRD con la plantilla de agentic-prd-writer/exe-prd."""

    parsed = Flow(feature="x", mode="prd")
    section: str | None = None
    buckets: dict[str, list[str]] = {"summary": [], "goals": [], "non_goals": []}
    task: Task | None = None
    for line in text.splitlines():
        if line.startswith("## "):
            section = _SECTIONS.get(line.strip())
            continue
        if section and not parsed.phases:
            if section == "summary":
                buckets[section].append(line)
            elif line.startswith("- "):
                buckets[section].append(line[2:].strip())
            elif line.startswith("  ") and buckets[section]:
                buckets[section][-1] += " " + line.strip()
        if m := _PHASE.match(line):
            parsed.phases.append(Phase(id=m[1], ticket=m[2], title=m[3].strip()))
            task = None
        elif not parsed.phases:
            continue
        elif m := _TASK.match(line):
            task = Task(id=m[2], title=m[3].strip(), state="done" if m[1] != " " else "pending")
            parsed.phases[-1].tasks.append(task)
        elif (m := _SUB.match(line)) and task:
            values = [v.strip() for v in m[2].split(",") if v.strip().lower() != "none"]
            if m[1] == "Files":
                task.files = values
            else:
                task.depends_on = values
        elif m := _GROUPS.match(line):
            parsed.phases[-1].parallel_groups = m[1].strip()
            task = None
        elif line.startswith("- **"):
            task = None
        elif task and line.startswith("    ") and not line.lstrip().startswith("- "):
            task.title += " " + line.strip()
    parsed.summary = "\n".join(buckets["summary"]).strip()
    parsed.goals, parsed.non_goals = buckets["goals"], buckets["non_goals"]
    return parsed


def sync(flow: Flow, prd_path: str, text: str) -> None:
    """Reemplaza el contenido por el del PRD; el estado de lo que ya existía se conserva."""

    parsed = parse_prd(text)
    if not parsed.phases:
        raise FlowError(f"{prd_path}: no se encontró ninguna `### Phase N: …`")
    old_phases = {p.id: p for p in flow.phases}
    old_tasks = {t.id: t for p in flow.phases for t in p.tasks}
    for phase in parsed.phases:
        if before := old_phases.get(phase.id):
            phase.state, phase.resume_to = before.state, before.resume_to
        elif phase.tasks and all(t.state == "done" for t in phase.tasks):
            phase.state = "completed"
        for task in phase.tasks:
            if kept := old_tasks.get(task.id):
                task.state, task.spec = kept.state, kept.spec
                task.review_rounds, task.summary = kept.review_rounds, kept.summary
    flow.phases, flow.prd = parsed.phases, prd_path
    flow.summary = parsed.summary or flow.summary
    flow.goals, flow.non_goals = parsed.goals, parsed.non_goals
    flow.ticket = flow.ticket or next((p.ticket for p in parsed.phases if p.ticket), None)


# Archivos que dos tasks paralelas no pueden tocar (exe-prd § Paso A, condición 3).
_HOT = re.compile(
    r"(^|/)(migrations?|piccolo_migrations)/|(^|/)bootstrap|(^|/)runtime\.py$|(^|/)__init__\.py$"
    r"|(^|/)openapi\.ya?ml$|^ui/src/api/|(^|/)pyproject\.toml$|(^|/)(uv\.lock|package-lock\.json"
    r"|pnpm-lock\.yaml|poetry\.lock)$|\.example$|(^|/)[^/]*\.example\.[^/]+$"
)
_GROUP = re.compile(r"(?<![\w])([A-Z]): ((?:\d+\.\d+[a-z]?(?:, )?)+)")
_CITE = re.compile(r"`((?:\.\./)?[\w./-]+\.[A-Za-z]\w*):(\d+)(?:-(\d+))?`")
_PATH = re.compile(r"`([^`]+)`(.*)")


def lint(text: str, root: Path) -> list[str]:
    """Chequeos mecánicos del PRD; cada hallazgo lleva la línea del PRD. Lista vacía = limpio.

    Lo que un script puede probar no se le pide a un revisor: rutas, citas, marcas de task,
    dependencias declaradas y las cuatro condiciones de los grupos paralelos.
    """

    found: list[str] = []
    phases: list[dict[str, object]] = []
    tasks: dict[str, dict[str, object]] = {}
    task: dict[str, object] | None = None
    for n, line in enumerate(text.splitlines(), 1):
        for m in _CITE.finditer(line):
            path, end = root / m[1], int(m[3] or m[2])
            if not path.is_file():
                found.append(f"L{n} cita: {m[1]} no existe (usa la ruta desde la raíz del repo)")
            elif end > len(path.read_text(encoding="utf-8", errors="replace").splitlines()):
                found.append(f"L{n} cita: {m[1]} no tiene la línea {end}")
        if m := _PHASE.match(line):
            phases.append({"id": m[1], "line": n, "groups": None, "dod": False, "tasks": []})
            task = None
        elif not phases:
            continue
        elif m := _TASK.match(line):
            task = {"id": m[2], "phase": phases[-1]["id"], "line": n, "done": m[1] != " ",
                    "files": None, "deps": None}
            tasks[m[2]] = task
            phases[-1]["tasks"].append(m[2])  # type: ignore[attr-defined]
        elif (m := _SUB.match(line)) and task:
            values = [v.strip() for v in m[2].split(",") if v.strip().lower() != "none"]
            task["files" if m[1] == "Files" else "deps"] = values
        elif m := _GROUPS.match(line):
            phases[-1]["groups"] = (n, m[1].strip())
            task = None
        elif line.startswith("- **Definition of Done"):
            phases[-1]["dod"] = True
            task = None
        elif line.startswith("- **"):
            task = None

    if not phases:
        return ["PRD: no hay ninguna `### Phase N: …`"]
    order = {str(p["id"]): i for i, p in enumerate(phases)}
    created = {m[1] for t in tasks.values() for raw in t["files"] or []  # type: ignore[attr-defined]
               if (m := _PATH.match(raw)) and "(new)" in m[2]}
    paths: dict[str, set[str]] = {}
    for t in tasks.values():
        where = f"L{t['line']} task {t['id']}"
        if t["files"] is None:
            found.append(f"{where}: falta `- Files:`")
        if t["deps"] is None:
            found.append(f"{where}: falta `- Depends on:`")
        paths[str(t["id"])] = set()
        for raw in t["files"] or []:  # type: ignore[attr-defined]
            if not (m := _PATH.match(raw)):
                found.append(f"{where}: `Files:` sin ruta entre comillas invertidas: {raw}")
                continue
            paths[str(t["id"])].add(m[1])
            if not t["done"] and m[1] not in created and not (root / m[1]).exists():
                found.append(f"{where}: {m[1]} no existe y ninguna task lo marca `(new)`")
        for dep in t["deps"] or []:  # type: ignore[attr-defined]
            if dep not in tasks:
                found.append(f"{where}: depende de {dep}, que no existe")
            elif order[str(tasks[dep]["phase"])] > order[str(t["phase"])]:
                found.append(f"{where}: depende de {dep}, de una Phase posterior")
            elif dep == t["id"]:
                found.append(f"{where}: depende de sí misma")

    def upstream(tid: str, seen: set[str]) -> set[str]:
        for dep in tasks[tid]["deps"] or []:  # type: ignore[attr-defined]
            if dep in tasks and dep not in seen:
                seen.add(dep)
                upstream(dep, seen)
        return seen

    for p in phases:
        where = f"L{p['line']} Phase {p['id']}"
        if not p["dod"]:
            found.append(f"{where}: falta `- **Definition of Done (DoD):**`")
        if p["groups"] is None:
            found.append(f"{where}: falta `- **Parallel Groups:**`")
            continue
        line_no, groups = p["groups"]  # type: ignore[misc]
        for label, ids_text in _GROUP.findall(groups):
            ids = [i.strip() for i in ids_text.split(",") if i.strip()]
            gwhere = f"L{line_no} Phase {p['id']} grupo {label}"
            for tid in ids:
                if tid not in p["tasks"]:  # type: ignore[operator]
                    found.append(f"{gwhere}: {tid} no es una task de esta Phase")
                    continue
                for path in sorted(paths[tid]):
                    if _HOT.search(path):
                        found.append(f"{gwhere}: {tid} toca el archivo caliente {path}")
                    if path.startswith("ui/"):
                        found.append(f"{gwhere}: {tid} toca ui/ ({path})")
            for i, a in enumerate(ids):
                for b in ids[i + 1 :]:
                    if a not in tasks or b not in tasks:
                        continue
                    if shared := paths[a] & paths[b]:
                        found.append(f"{gwhere}: {a} y {b} comparten {', '.join(sorted(shared))}")
                    if b in upstream(a, set()) or a in upstream(b, set()):
                        found.append(f"{gwhere}: {a} y {b} dependen una de la otra")
    return found


_SPEC_SECTIONS = (
    "Goal", "Reuse Inventory", "Implementation Steps", "Edge Cases", "Testing Plan",
    "Files this change may touch", "Registro de supuestos",
)


def lint_spec(text: str, root: Path) -> list[str]:
    """Chequeos mecánicos de un spec de /exe; cada hallazgo lleva la línea del spec."""

    found: list[str] = []
    seen: dict[str, int] = {}
    section = ""
    paths = rows = 0
    for n, line in enumerate(text.splitlines(), 1):
        for m in _CITE.finditer(line):
            path, end = root / m[1], int(m[3] or m[2])
            if not path.is_file():
                found.append(f"L{n} cita: {m[1]} no existe (usa la ruta desde la raíz del repo)")
            elif end > len(path.read_text(encoding="utf-8", errors="replace").splitlines()):
                found.append(f"L{n} cita: {m[1]} no tiene la línea {end}")
        if line.startswith("## "):
            section = next((s for s in _SPEC_SECTIONS if line[3:].startswith(s)), "")
            seen[section] = n
        elif section == "Files this change may touch" and line.startswith("- "):
            if not (m := _PATH.match(line[2:])):
                found.append(f"L{n} boundary: falta la ruta entre comillas invertidas")
                continue
            paths += 1
            if "(new)" not in m[2] and not (root / m[1]).exists():
                found.append(f"L{n} boundary: {m[1]} no existe y no está marcado `(new)`")
        elif section == "Registro de supuestos" and line.startswith("|"):
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            if len(cells) < 4 or not cells[0][:1].isdigit():
                continue
            rows += 1
            if cells[-2] in ("", "-", "—") and "ABIERTO" not in cells[-1]:
                found.append(f"L{n} supuesto {cells[0]}: sin fuente y no está ABIERTO")
    found += [f"spec: falta la sección `## {s}`" for s in _SPEC_SECTIONS if s not in seen]
    if "Files this change may touch" in seen and not paths:
        found.append("spec: `Files this change may touch` no lista ningún archivo")
    if "Registro de supuestos" in seen and not rows:
        found.append("spec: el Registro de supuestos está vacío")
    return found


def add_note(flow: Flow, scope: str, kind: str, text: str) -> Note:
    if scope != "feature":
        find(flow, "task" if "." in scope else "phase", scope)
    if not text.strip():
        raise FlowError("la nota no puede estar vacía")
    note = Note.model_validate(
        {"id": len(flow.notes) + 1, "at": now(), "scope": scope, "kind": kind, "text": text.strip()}
    )
    flow.notes.append(note)
    return note


def close_note(flow: Flow, note_id: int, state: str) -> None:
    for note in flow.notes:
        if note.id == note_id:
            note.state = Note.model_validate({**note.model_dump(), "state": state}).state
            return
    raise FlowError(f"{flow.feature}: no hay nota {note_id}")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="flow.py")
    parser.add_argument("--root", type=Path, default=Path.cwd(), help="raíz del repo")
    sub = parser.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("init")
    p.add_argument("feature")
    p.add_argument("--mode", choices=["prd", "quick"], required=True)
    p.add_argument("--summary", default="")
    p = sub.add_parser("sync")
    p.add_argument("feature")
    p.add_argument("prd")
    p = sub.add_parser("set")
    p.add_argument("feature")
    p.add_argument("kind", choices=["feature", "phase", "task"])
    p.add_argument("rest", nargs="+", metavar="[id] estado")
    p.add_argument("--reason")
    p.add_argument("--spec")
    p.add_argument("--rounds", type=int)
    p.add_argument("--summary")
    p = sub.add_parser("note")
    p.add_argument("feature")
    p.add_argument("action", choices=["add", "close"])
    p.add_argument("rest", nargs="+")
    p.add_argument("--scope", default="feature")
    p.add_argument("--kind", default="anotacion")
    p = sub.add_parser("lint")
    p.add_argument("prd")
    p = sub.add_parser("lint-spec")
    p.add_argument("spec")
    p = sub.add_parser("review")
    p.add_argument("feature")
    p.add_argument("--task")
    p.add_argument("round", type=int)
    p.add_argument("--bloqueantes", type=int, required=True)
    p.add_argument("--menores", type=int, required=True)
    p.add_argument("--nits", type=int, required=True)
    p = sub.add_parser("show")
    p.add_argument("feature")
    sub.add_parser("list")
    args = parser.parse_args(argv)
    root: Path = args.root

    try:
        if args.cmd == "init":
            flow = Flow(feature=args.feature, mode=args.mode, summary=args.summary)
            if args.mode == "quick":
                title = args.summary or args.feature
                flow.phases = [Phase(id="1", title=title, tasks=[Task(id="1.1", title=title)])]
            flow.history.append(Event(at=now(), target="feature", from_state=None, to_state="triage"))
            with opened(root, args.feature, create=flow):
                pass
        elif args.cmd == "sync":
            text = (root / args.prd).read_text(encoding="utf-8")
            with opened(root, args.feature) as flow:
                sync(flow, args.prd, text)
        elif args.cmd == "set":
            want = 1 if args.kind == "feature" else 2
            if len(args.rest) != want:
                raise FlowError(f"set {args.kind}: se esperaba {'<estado>' if want == 1 else '<id> <estado>'}")
            with opened(root, args.feature) as flow:
                set_state(
                    flow,
                    args.kind,
                    None if want == 1 else args.rest[0],
                    args.rest[-1],
                    reason=args.reason,
                    spec=args.spec,
                    rounds=args.rounds,
                    summary=args.summary,
                )
        elif args.cmd == "note":
            with opened(root, args.feature) as flow:
                if args.action == "add":
                    print(add_note(flow, args.scope, args.kind, " ".join(args.rest)).id)
                elif len(args.rest) != 2 or not args.rest[0].isdigit():
                    raise FlowError("note close: se esperaba <id> aplicada|descartada")
                else:
                    close_note(flow, int(args.rest[0]), args.rest[1])
        elif args.cmd == "lint":
            findings = lint((root / args.prd).read_text(encoding="utf-8"), root)
            print("\n".join(findings) or "LIMPIO")
            return 1 if findings else 0
        elif args.cmd == "lint-spec":
            findings = lint_spec((root / args.spec).read_text(encoding="utf-8"), root)
            print("\n".join(findings) or "LIMPIO")
            return 1 if findings else 0
        elif args.cmd == "review":
            with opened(root, args.feature) as flow:
                if args.task:
                    find(flow, "task", args.task)
                flow.reviews.append(
                    Review(task=args.task, at=now(), round=args.round, bloqueantes=args.bloqueantes,
                              menores=args.menores, nits=args.nits)
                )
        elif args.cmd == "show":
            print(load(root, args.feature).model_dump_json())
        else:
            names = sorted(f.stem for f in features_dir(root).glob("*.yaml"))
            print(json.dumps([load(root, n).model_dump(exclude={"history"}) for n in names]))
    except (FlowError, OSError, ValueError) as err:
        print(f"flow: {err}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
