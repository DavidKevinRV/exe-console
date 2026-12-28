#!/usr/bin/env python3
"""Codebase discovery index — what already exists, and where.

Answers, mechanically, the questions that must be answered before writing new
code:

    search   does something already do this?      (concept -> symbols)
    similar  is that name already taken?           (name -> near-duplicates)
    body     where is this literal used?           (grep with context)
    deps     do we already have this library?      (declared + actual usage)
    map      where does everything live?           (layers and conventions)
    show     what does that symbol actually do?    (source at file:line)

Stdlib only: runs with the system `python3`. The index is cached and invalidated
by mtime, so every run after the first is instant.
"""

from __future__ import annotations

import argparse
import ast
import difflib
import json
import os
import re
import subprocess
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Dict, Iterable, Iterator, List, Optional, Sequence, Set, Tuple

IGNORE_DIRS: Set[str] = {
    ".git", ".hg", ".svn", "node_modules", ".venv", "venv", "env",
    "__pycache__", ".mypy_cache", ".pytest_cache", ".ruff_cache", ".tox",
    "dist", "build", ".next", ".turbo", "site-packages", ".eggs",
    ".idea", ".vscode", "htmlcov", "coverage",
    ".claude", ".gemini", ".cursor",
}
# Data/artifact dirs: never code, always huge.
IGNORE_DIRS_SOFT: Set[str] = {"input", "output", "logs", "tmp", ".cache"}

PY_EXT = {".py", ".pyi"}
TS_EXT = {".ts", ".tsx", ".js", ".jsx"}
GO_EXT = {".go"}

CACHE_REL = Path(".claude") / ".cache" / "reuse_first_index.json"
CACHE_VERSION = 3

# Layer names used by the hexagonal convention in this codebase.
LAYER_HINTS = (
    "domain", "application", "adapters", "adapter", "bootstrap", "ports",
    "infrastructure", "shared", "services", "strategies", "models",
    "parsers", "interfaces", "utils", "config", "tests",
)

# Names that mark an extension point worth extending instead of duplicating.
EXTENSION_BASES = (
    "Protocol", "ABC", "ABCMeta", "BaseModel", "Enum", "StrEnum", "IntEnum",
    "TypedDict", "Exception", "NamedTuple", "Generic",
)

STOPWORDS: Set[str] = {
    "the", "a", "an", "and", "or", "of", "to", "for", "with", "from", "in",
    "on", "by", "is", "are", "be", "que", "de", "la", "el", "los", "las",
    "un", "una", "para", "por", "con", "y", "o", "en", "del", "al",
    "get", "set", "new", "make", "do", "run", "data", "value", "self",
}


# --------------------------------------------------------------------------- #
# model
# --------------------------------------------------------------------------- #
@dataclass
class Symbol:
    name: str
    kind: str                     # function | method | class | const | react | go_func | go_type
    file: str
    line: int
    signature: str = ""
    doc: str = ""
    qualname: str = ""
    bases: List[str] = field(default_factory=list)
    decorators: List[str] = field(default_factory=list)
    is_private: bool = False
    is_async: bool = False

    @property
    def where(self) -> str:
        return f"{self.file}:{self.line}"


# --------------------------------------------------------------------------- #
# walking
# --------------------------------------------------------------------------- #
def iter_code_files(root: Path, include_soft: bool = False) -> Iterator[Path]:
    for dirpath, dirnames, filenames in os.walk(root):
        rel_parts = Path(dirpath).relative_to(root).parts
        dirnames[:] = [
            d for d in dirnames
            if d not in IGNORE_DIRS
            and not (d in IGNORE_DIRS_SOFT and not include_soft and len(rel_parts) == 0)
        ]
        for fname in filenames:
            ext = Path(fname).suffix
            if ext in PY_EXT or ext in TS_EXT or ext in GO_EXT:
                yield Path(dirpath) / fname


# --------------------------------------------------------------------------- #
# python extraction
# --------------------------------------------------------------------------- #
def _sig(node: ast.AST) -> str:
    try:
        args = node.args  # type: ignore[attr-defined]
    except AttributeError:
        return ""
    parts: List[str] = []
    posonly = getattr(args, "posonlyargs", [])
    for a in list(posonly) + list(args.args):
        parts.append(_arg(a))
    if args.vararg:
        parts.append("*" + _arg(args.vararg))
    for a in args.kwonlyargs:
        parts.append(_arg(a))
    if args.kwarg:
        parts.append("**" + _arg(args.kwarg))
    ret = ""
    returns = getattr(node, "returns", None)
    if returns is not None:
        ret = " -> " + _src(returns)
    return f"({', '.join(parts)}){ret}"


def _arg(a: ast.arg) -> str:
    if a.annotation is not None:
        return f"{a.arg}: {_src(a.annotation)}"
    return a.arg


def _src(node: ast.AST) -> str:
    try:
        return ast.unparse(node)
    except Exception:
        return "?"


def _first_doc_line(node: ast.AST) -> str:
    doc = ast.get_docstring(node) or ""  # type: ignore[arg-type]
    for line in doc.strip().splitlines():
        if line.strip():
            return line.strip()[:200]
    return ""


def extract_python(path: Path, rel: str) -> List[Symbol]:
    try:
        tree = ast.parse(path.read_text(encoding="utf-8", errors="replace"))
    except (SyntaxError, ValueError):
        return []
    out: List[Symbol] = []

    def decorators(node: ast.AST) -> List[str]:
        return [_src(d) for d in getattr(node, "decorator_list", [])]

    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            out.append(Symbol(
                name=node.name, kind="function", file=rel, line=node.lineno,
                signature=_sig(node), doc=_first_doc_line(node),
                qualname=node.name, decorators=decorators(node),
                is_private=node.name.startswith("_"),
                is_async=isinstance(node, ast.AsyncFunctionDef),
            ))
        elif isinstance(node, ast.ClassDef):
            bases = [_src(b) for b in node.bases]
            out.append(Symbol(
                name=node.name, kind="class", file=rel, line=node.lineno,
                doc=_first_doc_line(node), qualname=node.name, bases=bases,
                decorators=decorators(node),
                is_private=node.name.startswith("_"),
            ))
            for sub in node.body:
                if isinstance(sub, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    out.append(Symbol(
                        name=sub.name, kind="method", file=rel, line=sub.lineno,
                        signature=_sig(sub), doc=_first_doc_line(sub),
                        qualname=f"{node.name}.{sub.name}",
                        decorators=decorators(sub),
                        is_private=sub.name.startswith("_"),
                        is_async=isinstance(sub, ast.AsyncFunctionDef),
                    ))
        elif isinstance(node, (ast.Assign, ast.AnnAssign)):
            targets = node.targets if isinstance(node, ast.Assign) else [node.target]
            for t in targets:
                if isinstance(t, ast.Name) and t.id.isupper() and len(t.id) > 2:
                    out.append(Symbol(
                        name=t.id, kind="const", file=rel, line=node.lineno,
                        signature=_src(node.value)[:120] if node.value is not None else "",
                        qualname=t.id,
                    ))
    return out


# --------------------------------------------------------------------------- #
# ts / go extraction (regex — enough to answer "does this exist?")
# --------------------------------------------------------------------------- #
TS_PATTERNS: Sequence[Tuple[str, re.Pattern[str]]] = (
    ("function", re.compile(r"^\s*export\s+(?:default\s+)?(?:async\s+)?function\s+(\w+)\s*(\([^\n{]*)")),
    ("class", re.compile(r"^\s*export\s+(?:default\s+)?(?:abstract\s+)?class\s+(\w+)([^\n{]*)")),
    ("interface", re.compile(r"^\s*export\s+interface\s+(\w+)([^\n{]*)")),
    ("type", re.compile(r"^\s*export\s+type\s+(\w+)\s*=\s*(.{0,100})")),
    ("enum", re.compile(r"^\s*export\s+(?:const\s+)?enum\s+(\w+)")),
    ("const", re.compile(r"^\s*export\s+(?:const|let|var)\s+(\w+)\s*(?::\s*[^=\n]{0,60})?=\s*(.{0,80})")),
    ("hook", re.compile(r"^\s*(?:export\s+)?(?:const|function)\s+(use[A-Z]\w+)")),
)

GO_PATTERNS: Sequence[Tuple[str, re.Pattern[str]]] = (
    ("go_func", re.compile(r"^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)\s*(\([^\n{]*)")),
    ("go_type", re.compile(r"^type\s+([A-Za-z_]\w*)\s+(\w+)")),
)


def extract_regex(path: Path, rel: str, patterns: Sequence[Tuple[str, re.Pattern[str]]]) -> List[Symbol]:
    try:
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return []
    out: List[Symbol] = []
    seen: Set[Tuple[str, int]] = set()
    for i, line in enumerate(lines, start=1):
        for kind, rx in patterns:
            m = rx.match(line)
            if not m:
                continue
            name = m.group(1)
            if (name, i) in seen:
                continue
            seen.add((name, i))
            extra = (m.group(2) if m.lastindex and m.lastindex >= 2 else "") or ""
            is_component = kind in {"function", "const"} and name[:1].isupper() and path.suffix == ".tsx"
            out.append(Symbol(
                name=name,
                kind="react" if is_component else kind,
                file=rel, line=i,
                signature=extra.strip()[:120],
                qualname=name,
                is_private=name.startswith("_"),
            ))
            break
    return out


# --------------------------------------------------------------------------- #
# index
# --------------------------------------------------------------------------- #
@dataclass
class Index:
    root: Path
    symbols: List[Symbol]
    files: Dict[str, float]

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "version": CACHE_VERSION,
            "files": self.files,
            "symbols": [asdict(s) for s in self.symbols],
        }
        path.write_text(json.dumps(payload), encoding="utf-8")


def build_index(root: Path, cache: Optional[Path], refresh: bool = False) -> Index:
    cached_syms: Dict[str, List[Symbol]] = {}
    cached_mtimes: Dict[str, float] = {}
    if cache and cache.exists() and not refresh:
        try:
            payload = json.loads(cache.read_text(encoding="utf-8"))
            if payload.get("version") == CACHE_VERSION:
                cached_mtimes = payload.get("files", {})
                for raw in payload.get("symbols", []):
                    sym = Symbol(**raw)
                    cached_syms.setdefault(sym.file, []).append(sym)
        except (json.JSONDecodeError, TypeError, OSError):
            cached_syms, cached_mtimes = {}, {}

    symbols: List[Symbol] = []
    mtimes: Dict[str, float] = {}
    for path in iter_code_files(root):
        rel = str(path.relative_to(root))
        try:
            mtime = path.stat().st_mtime
        except OSError:
            continue
        mtimes[rel] = mtime
        if cached_mtimes.get(rel) == mtime and rel in cached_syms:
            symbols.extend(cached_syms[rel])
            continue
        ext = path.suffix
        if ext in PY_EXT:
            symbols.extend(extract_python(path, rel))
        elif ext in TS_EXT:
            symbols.extend(extract_regex(path, rel, TS_PATTERNS))
        elif ext in GO_EXT:
            symbols.extend(extract_regex(path, rel, GO_PATTERNS))

    idx = Index(root=root, symbols=symbols, files=mtimes)
    if cache:
        try:
            idx.save(cache)
        except OSError:
            pass
    return idx


# --------------------------------------------------------------------------- #
# scoring
# --------------------------------------------------------------------------- #
def tokenize(text: str) -> List[str]:
    parts = re.split(r"[^A-Za-z0-9]+", text)
    out: List[str] = []
    for p in parts:
        if not p:
            continue
        for piece in re.findall(r"[A-Z]+(?![a-z])|[A-Z][a-z0-9]*|[a-z0-9]+", p) or [p]:
            low = piece.lower()
            if len(low) > 1:
                out.append(low)
    return out


def query_tokens(terms: Sequence[str]) -> List[str]:
    toks: List[str] = []
    for t in terms:
        toks.extend(tokenize(t))
    return [t for t in dict.fromkeys(toks) if t not in STOPWORDS] or list(dict.fromkeys(toks))


def score_symbol(sym: Symbol, q: Sequence[str]) -> int:
    name_toks = set(tokenize(sym.name))
    qual_toks = set(tokenize(sym.qualname))
    doc_toks = set(tokenize(sym.doc))
    sig_toks = set(tokenize(sym.signature))
    path_toks = set(tokenize(sym.file))
    name_low = sym.name.lower()

    score = 0
    for t in q:
        if t in name_toks:
            score += 12
        elif t in qual_toks:
            score += 8
        elif t in name_low:
            score += 6
        elif difflib.get_close_matches(t, list(name_toks), n=1, cutoff=0.82):
            score += 4
        if t in doc_toks:
            score += 3
        if t in sig_toks:
            score += 2
        if t in path_toks:
            score += 2
    if score == 0:
        return 0
    # Extension points and public API first: they are what you should reuse.
    if sym.kind == "class" and any(b.split("[")[0].split(".")[-1] in EXTENSION_BASES for b in sym.bases):
        score += 5
    if sym.is_private:
        score -= 4
    if sym.file.startswith("tests") or "/tests/" in sym.file or "test_" in Path(sym.file).name:
        score -= 6
    if sym.kind in {"function", "class", "react", "interface", "go_func", "go_type"}:
        score += 2
    return score


# --------------------------------------------------------------------------- #
# rendering
# --------------------------------------------------------------------------- #
KIND_TAG = {
    "function": "fn", "method": "m", "class": "cls", "const": "const",
    "react": "cmp", "interface": "iface", "type": "type", "enum": "enum",
    "hook": "hook", "go_func": "fn", "go_type": "type",
}


def render(sym: Symbol, show_doc: bool = True) -> str:
    tag = KIND_TAG.get(sym.kind, sym.kind)
    head = f"  [{tag}] {sym.qualname or sym.name}{sym.signature}"
    if sym.kind == "class" and sym.bases:
        head += f"({', '.join(sym.bases)})"
    if sym.is_async:
        head = head.replace(f"[{tag}]", f"[{tag} async]")
    lines = [head, f"        {sym.where}"]
    if show_doc and sym.doc:
        lines.append(f"        → {sym.doc}")
    return "\n".join(lines)


def print_group(title: str, syms: Iterable[Symbol]) -> None:
    syms = list(syms)
    if not syms:
        return
    print(f"\n{title}")
    print("-" * len(title))
    for s in syms:
        print(render(s))


# --------------------------------------------------------------------------- #
# grep helper
# --------------------------------------------------------------------------- #
def grep(root: Path, pattern: str, globs: Sequence[str], limit: int, context: int = 0) -> List[str]:
    cmd: List[str] = ["grep", "-rn", "-I", "-E", pattern]
    if context:
        cmd += ["-C", str(context)]
    for d in sorted(IGNORE_DIRS | IGNORE_DIRS_SOFT):
        cmd += [f"--exclude-dir={d}"]
    for g in globs:
        cmd += [f"--include={g}"]
    cmd.append(".")
    try:
        proc = subprocess.run(cmd, cwd=root, capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.TimeoutExpired):
        return []
    lines = [ln for ln in proc.stdout.splitlines() if ln.strip()]
    return lines[:limit]


# --------------------------------------------------------------------------- #
# commands
# --------------------------------------------------------------------------- #
def cmd_search(idx: Index, args: argparse.Namespace) -> int:
    q = query_tokens(args.terms)
    if not q:
        print("nada que buscar", file=sys.stderr)
        return 2
    print(f"# search: {' '.join(args.terms)}   (tokens: {', '.join(q)})")

    scored: List[Tuple[int, Symbol]] = []
    for sym in idx.symbols:
        if args.kind and sym.kind not in args.kind:
            continue
        if args.path and args.path not in sym.file:
            continue
        if not args.include_tests and (sym.file.startswith("tests") or "/tests/" in sym.file):
            continue
        s = score_symbol(sym, q)
        if s > 0:
            scored.append((s, sym))
    scored.sort(key=lambda p: (-p[0], p[1].file, p[1].line))

    top = scored[: args.limit]
    if top:
        exts = [s for _, s in top if s.kind == "class" and any(
            b.split("[")[0].split(".")[-1] in EXTENSION_BASES for b in s.bases)]
        rest = [s for _, s in top if s not in exts]
        print_group("EXTENSION POINTS (extend these, do not clone)", exts)
        print_group("EXISTING SYMBOLS (most relevant first)", rest)
    else:
        print("\nNo matching symbols in the index.")

    files: Dict[str, int] = {}
    for s, sym in scored:
        files[sym.file] = files.get(sym.file, 0) + s
    if files:
        print("\nHOT FILES (read these before writing anything)")
        print("-" * 45)
        for f, s in sorted(files.items(), key=lambda p: -p[1])[:10]:
            print(f"  {f}   (score {s})")

    # Grep is the fallback for concepts that are not symbol names: noisy when the
    # index already answered, so it only runs when it can add something.
    hits: List[str] = []
    if args.mentions or len(top) < 5:
        pattern = "|".join(re.escape(t) for t in q[:6])
        hits = grep(idx.root, pattern,
                    ["*.py", "*.ts", "*.tsx", "*.go", "*.yaml", "*.yml"], args.grep_limit)
    if hits:
        print(f"\nMENTIONS IN CODE (grep, first {len(hits)}) — use `body` for a precise pattern")
        print("-" * 45)
        for h in hits:
            print(f"  {h[:200]}")

    print(f"\n{len(scored)} symbol(s) matched; showing {len(top)}. "
          f"Index: {len(idx.symbols)} symbols across {len(idx.files)} files.")
    return 0


def cmd_similar(idx: Index, args: argparse.Namespace) -> int:
    target = args.name
    t_toks = set(tokenize(target)) - STOPWORDS
    t_low = target.lower()
    print(f"# similar to: {target}")

    out: List[Tuple[float, Symbol]] = []
    for sym in idx.symbols:
        if not args.include_tests and (sym.file.startswith("tests") or "/tests/" in sym.file):
            continue
        s_toks = set(tokenize(sym.name))
        ratio = difflib.SequenceMatcher(None, t_low, sym.name.lower()).ratio()
        overlap = len(t_toks & s_toks) / max(1, len(t_toks))
        # Token overlap alone never reaches 1.0 — that is reserved for an exact name.
        score = max(ratio, overlap * 0.95)
        if sym.name.lower() == t_low:
            score = 1.0
        if score >= args.cutoff:
            out.append((score, sym))
    out.sort(key=lambda p: -p[0])

    if not out:
        print(f"\nNothing close (cutoff {args.cutoff}). The name is free.")
        return 0
    exact = [s for r, s in out if s.name.lower() == t_low]
    if exact:
        print(f"\n!! NAME ALREADY TAKEN ({len(exact)}x) — reuse or pick another name")
        print("-" * 60)
        for s in exact:
            print(render(s))
    near = [(r, s) for r, s in out if s.name.lower() != t_low][: args.limit]
    if near:
        print("\nNEAR-DUPLICATE CANDIDATES")
        print("-" * 25)
        for r, s in near:
            print(f"  ~{r:.2f}")
            print(render(s))
    return 0


def cmd_body(idx: Index, args: argparse.Namespace) -> int:
    pattern = args.pattern
    globs = args.include or ["*.py", "*.ts", "*.tsx", "*.go", "*.yaml", "*.yml"]
    hits = grep(idx.root, pattern, globs, args.limit, context=args.context)
    print(f"# grep -E '{pattern}'  ({len(hits)} line(s) shown, limit {args.limit})")
    for h in hits:
        print(h[:300])
    if not hits:
        print("(no hits)")
    return 0


DEP_FILES = ("requirements.txt", "requirements-services.txt", "requirements-dev.txt",
             "pyproject.toml", "setup.py", "setup.cfg", "Pipfile", "package.json", "go.mod")


def collect_deps(root: Path) -> Dict[str, List[str]]:
    """dep name -> list of 'file (spec)' where it is declared."""
    found: Dict[str, List[str]] = {}

    def add(name: str, where: str) -> None:
        key = name.strip().lower()
        if key:
            found.setdefault(key, []).append(where)

    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in IGNORE_DIRS | IGNORE_DIRS_SOFT]
        for fname in filenames:
            if fname not in DEP_FILES and not re.fullmatch(r"requirements.*\.txt", fname):
                continue
            path = Path(dirpath) / fname
            rel = str(path.relative_to(root))
            try:
                text = path.read_text(encoding="utf-8", errors="replace")
            except OSError:
                continue
            if fname == "package.json":
                try:
                    pkg = json.loads(text)
                except json.JSONDecodeError:
                    continue
                for section in ("dependencies", "devDependencies", "peerDependencies"):
                    for name, spec in (pkg.get(section) or {}).items():
                        add(name, f"{rel} [{section}] {spec}")
            elif fname == "go.mod":
                for line in text.splitlines():
                    m = re.match(r"\s*([\w./-]+)\s+v[\d.]", line)
                    if m and not line.strip().startswith("module"):
                        add(m.group(1), rel)
            elif fname.endswith(".txt") or fname == "Pipfile":
                for line in text.splitlines():
                    line = line.split("#", 1)[0].strip()
                    if not line or line.startswith("-"):
                        continue
                    m = re.match(r"([A-Za-z0-9_.\-\[\]]+)\s*([=<>!~].*)?$", line)
                    if m:
                        add(m.group(1).split("[")[0], f"{rel} {m.group(2) or ''}".strip())
            else:  # pyproject.toml / setup.*
                for m in re.finditer(r"[\"']([A-Za-z0-9_.\-]+)\s*(?:[=<>!~][^\"']*)?[\"']", text):
                    token = m.group(1)
                    if len(token) > 1 and not token.startswith("."):
                        add(token, rel)
    return found


def cmd_deps(idx: Index, args: argparse.Namespace) -> int:
    deps = collect_deps(idx.root)
    if args.check:
        for raw in args.check:
            name = raw.lower()
            print(f"\n# dependency check: {raw}")
            aliases = {name, name.replace("-", "_"), name.replace("_", "-")}
            declared = {k: v for k, v in deps.items() if k in aliases}
            fuzzy = [k for k in deps if k not in aliases and (
                name in k or k in name
                or difflib.SequenceMatcher(None, name, k).ratio() >= 0.75)]
            if declared:
                print("  DECLARED ALREADY — do not add it again:")
                for k, wheres in declared.items():
                    for w in wheres:
                        print(f"    {k}  <-  {w}")
            else:
                print("  NOT declared in any manifest.")
            if fuzzy:
                print("  Similar/related already present:")
                for k in sorted(fuzzy)[:10]:
                    print(f"    {k}  <-  {deps[k][0]}")
            mod = re.split(r"[-_.]", name)[0]
            sp = "[[:space:]]"
            pattern = (rf"^{sp}*(import{sp}+{mod}|from{sp}+{mod}[[:space:].]"
                       rf"|require\(['\"]{re.escape(name)}"
                       rf"|from{sp}+['\"]{re.escape(name)})")
            hits = grep(idx.root, pattern, ["*.py", "*.ts", "*.tsx"], 8)
            print(f"  Imported in code: {len(hits)} line(s)" + (" (first shown)" if hits else ""))
            for h in hits:
                print(f"    {h[:160]}")
        return 0

    print(f"# declared dependencies ({len(deps)})")
    for name in sorted(deps):
        print(f"  {name:<32} {deps[name][0]}")
    return 0


def cmd_map(idx: Index, args: argparse.Namespace) -> int:
    per_dir: Dict[str, Tuple[int, int]] = {}
    for sym in idx.symbols:
        parts = Path(sym.file).parent.parts[: args.depth]
        key = str(Path(*parts)) if parts else "."
        files, syms = per_dir.get(key, (0, 0))
        per_dir[key] = (files, syms + 1)
    for f in idx.files:
        parts = Path(f).parent.parts[: args.depth]
        key = str(Path(*parts)) if parts else "."
        files, syms = per_dir.get(key, (0, 0))
        per_dir[key] = (files + 1, syms)

    print(f"# code map (depth {args.depth}) — where things live")
    print(f"{'path':<52}{'files':>7}{'symbols':>9}")
    for key in sorted(per_dir):
        files, syms = per_dir[key]
        marker = "  <- layer" if Path(key).name in LAYER_HINTS else ""
        print(f"{key:<52}{files:>7}{syms:>9}{marker}")

    kinds: Dict[str, int] = {}
    for sym in idx.symbols:
        kinds[sym.kind] = kinds.get(sym.kind, 0) + 1
    print("\nsymbols by kind: " + ", ".join(f"{k}={v}" for k, v in sorted(kinds.items(), key=lambda p: -p[1])))

    proto = [s for s in idx.symbols
             if s.kind == "class"
             and any(b.split("[")[0].split(".")[-1] in EXTENSION_BASES for b in s.bases)
             and not s.is_private
             and not s.file.startswith("tests") and "/tests/" not in s.file]
    print(f"\nextension points (Protocol/ABC/BaseModel/Enum/Exception subclasses): {len(proto)}")
    if args.extension_points:
        for s in sorted(proto, key=lambda s: (s.file, s.line)):
            print(render(s, show_doc=False))
    else:
        print("  (re-run with --extension-points to list them)")
    return 0


def cmd_show(idx: Index, args: argparse.Namespace) -> int:
    name = args.name.lower()
    matches = [s for s in idx.symbols
               if s.name.lower() == name or s.qualname.lower() == name]
    if not matches:
        matches = [s for s in idx.symbols if name in s.qualname.lower()][: args.limit]
    if not matches:
        print(f"no symbol named {args.name!r} in the index")
        return 1
    for sym in matches[: args.limit]:
        path = idx.root / sym.file
        print(f"\n===== {sym.qualname or sym.name}  ({sym.where}) =====")
        try:
            lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            print("  (unreadable)")
            continue
        start = max(0, sym.line - 1)
        end = min(len(lines), start + args.lines)
        for i in range(start, end):
            print(f"{i + 1:>6}  {lines[i]}")
    return 0


# --------------------------------------------------------------------------- #
# cli
# --------------------------------------------------------------------------- #
def main(argv: Optional[Sequence[str]] = None) -> int:
    ap = argparse.ArgumentParser(
        prog="discover.py",
        description="Codebase discovery index: find what exists before writing new code.",
    )
    ap.add_argument("--root", default=".", help="repo root (default: cwd)")
    ap.add_argument("--refresh", action="store_true", help="rebuild the index from scratch")
    ap.add_argument("--no-cache", action="store_true", help="do not read or write the cache")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("search", help="concept -> existing symbols, hot files, mentions")
    p.add_argument("terms", nargs="+")
    p.add_argument("--kind", action="append", help="filter by kind (function/class/method/const/react/...)")
    p.add_argument("--path", help="only files whose path contains this substring")
    p.add_argument("--limit", type=int, default=25)
    p.add_argument("--grep-limit", type=int, default=15)
    p.add_argument("--include-tests", action="store_true")
    p.add_argument("--mentions", action="store_true",
                   help="always grep for the terms too (default: only when few symbols match)")
    p.set_defaults(func=cmd_search)

    p = sub.add_parser("similar", help="name -> already-taken / near-duplicate names")
    p.add_argument("name")
    p.add_argument("--cutoff", type=float, default=0.6)
    p.add_argument("--limit", type=int, default=20)
    p.add_argument("--include-tests", action="store_true")
    p.set_defaults(func=cmd_similar)

    p = sub.add_parser("body", help="grep the code for a literal/regex")
    p.add_argument("pattern")
    p.add_argument("--include", action="append", help="glob, repeatable (default: code files)")
    p.add_argument("--context", type=int, default=0)
    p.add_argument("--limit", type=int, default=40)
    p.set_defaults(func=cmd_body)

    p = sub.add_parser("deps", help="declared dependencies; --check NAME before adding one")
    p.add_argument("--check", action="append", help="dependency name, repeatable")
    p.set_defaults(func=cmd_deps)

    p = sub.add_parser("map", help="where code lives: dirs, layers, extension points")
    p.add_argument("--depth", type=int, default=2)
    p.add_argument("--extension-points", action="store_true")
    p.set_defaults(func=cmd_map)

    p = sub.add_parser("show", help="print the source of a symbol by name")
    p.add_argument("name")
    p.add_argument("--lines", type=int, default=40)
    p.add_argument("--limit", type=int, default=3)
    p.set_defaults(func=cmd_show)

    args = ap.parse_args(argv)
    root = Path(args.root).resolve()
    if not root.is_dir():
        print(f"root not a directory: {root}", file=sys.stderr)
        return 2
    cache = None if args.no_cache else root / CACHE_REL
    idx = build_index(root, cache, refresh=args.refresh)
    return int(args.func(idx, args))


if __name__ == "__main__":
    sys.exit(main())
