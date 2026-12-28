---
name: reuse-first
description: Investigate the codebase BEFORE writing or modifying code, so that what already exists gets reused instead of duplicated. Use before creating a function, class, service, component, model, helper, endpoint or utility; before adding a new dependency; and whenever the question is "does this already exist?", "where is the one that already does this?", "do we already have this library?", "can I reuse something here?" — including the Spanish phrasings "¿esto ya existe?", "¿ya tenemos esta librería?", "no dupliques código". Also use when asked to keep the project's conventions, or to check whether something can be extended instead of rewritten.
---

# Reuse First — discover before you create

Writing new code is the **last** option, not the first. Your job here is to
answer, with `file:line` evidence, what of the existing code covers the need —
and only then write whatever is genuinely missing.

**The rule:**

```
SEARCH → UNDERSTAND → REUSE → EXTEND → CREATE
```

Each arrow is a gate: you do not move to the next one until the previous one
failed for a reason you can name.

The `scripts/discover.py` script does the mechanical search (symbol index,
near-duplicates, declared dependencies, layer map). You do what no script can:
**read what it found and decide whether it fits.**

---

## MANDATORY RULES — non-negotiable

| # | Rule |
|---|---|
| R1 | **You search before you write.** No new function, class, component, model, helper, endpoint or script is written without running `search` and `similar` on the concept first. |
| R2 | **Every claim carries `file:line`.** "There's already something similar" without a path is not a finding, it's a hunch. If you can't cite it, you didn't find it. |
| R3 | **What you find, you read.** An index match is not evidence that it fits. Open it (`show`, or read the file) before claiming either that it can be reused *or* that it falls short. |
| R4 | **Creating something new demands an explicit justification.** State what you searched for, what you found, and why it isn't enough. "I found nothing" only counts after R1. |
| R5 | **No new dependency without `deps --check`.** If it's already declared, use the one that's there. If an equivalent is installed, use that. Adding a library is the user's call, not yours: propose it with the already-installed alternative next to it. |
| R6 | **A new pattern is justified or it isn't introduced.** If the project already solves something one way (Result pattern, `Protocol` ports, `BaseModel` at the boundaries, retry decorators in `utils/`), you follow it. Diverging is a proposal to the user, not an implementation detail. |
| R7 | **Extending beats cloning.** If an abstraction exists (Protocol, ABC, `BaseModel`, Enum, error hierarchy, strategy) that covers the case with one more member, extend it. Copying the class to change two lines is forbidden. |
| R8 | **The verdict goes to the chat before the code.** The user sees what is reused, what is extended and what is created — *before* the first diff exists. Format below. |
| R9 | **Do not inflate the scope.** Reusing something does not authorize refactoring it. If the existing code is poor, point it out; don't rewrite it along the way. |

---

## You run the script

**You execute everything yourself with Bash.** Never hand the user commands to
run. It's pure stdlib: the system `python3` is enough.

```bash
D=~/.claude/skills/reuse-first/scripts/discover.py
```

| Command | Answers |
|---|---|
| `python3 $D search <terms...>` | does something already do this? → ranked symbols, extension points, hot files |
| `python3 $D similar <name>` | is the name already taken, or is there a near-duplicate? |
| `python3 $D show <name>` | what does it actually do? → source from `file:line` |
| `python3 $D body '<regex>'` | where is this literal, decorator or pattern used? |
| `python3 $D deps --check <lib>` | do we already declare this library, or an equivalent? |
| `python3 $D map --extension-points` | where does everything live, and what can be extended? |

Useful flags: `--kind class`, `--path services/text_extraction`, `--limit`,
`--include-tests`, `--mentions` (force the grep), `--refresh` (rebuild the index
if you just moved files). The index is cached in
`.claude/.cache/reuse_first_index.json` and invalidated by mtime — the first run
takes ~1s, the rest are instant.

`search` takes natural language, in English or Spanish: it tokenizes, splits
`snake_case`/`camelCase` and ranks by relevance. Search by **concept**, not by
the name you would have given it.

---

## Procedure

### 1. SEARCH — sweep, don't guess

Name the concept in **2 or 3 different vocabularies** before concluding it
doesn't exist. What you'd call `fetch_order_totals` may live as
`get_summary`, `resumen`, `totals_extractor` or `OrderSummary`.

```bash
python3 $D search "retry policy failed page"
python3 $D search "reintento página fallida"
python3 $D similar "retry_failed_page"
python3 $D deps --check tenacity
```

Required minimum: **one `search` per vocabulary, plus one `similar` for every
name you plan to create.** If you're working inside a specific area, add
`--path <that area>` to see the local code first.

When `search` returns nothing useful, that is not the final answer: change the
terms, drop the most specific one, or use `body` with the exact pattern (a
decorator, a config string, a field name).

### 2. UNDERSTAND — read what you found

Open the candidates. For each one, answer three things:

1. **What does it actually do?** (signature, contract, errors it raises)
2. **Who already uses it?** — `body '<name>'` gives you the call sites; changing
   something with 12 callers is not the same as with 1.
3. **Is it alive?** This repo has code marked dead or deprecated (e.g. the
   page-level path: see `CLAUDE.md`). **Never reuse or extend deprecated code** —
   it counts as non-existent, and you say so.

Also look at the conventions of the neighbourhood your change lands in: how
dependencies are injected, how errors are returned, where models live, how
repositories are named. That's what you're going to imitate.

### 3. REUSE — use what's there

If something covers the case, use it as-is. Importing and calling it is the
complete deliverable; there is no merit in writing your own version.

If it covers 80%, the right question is **which parameter it's missing**, not
whether a different function would be nicer. A new argument with a default that
preserves current behaviour beats a twin function — as long as it doesn't turn
the function into a switch between two different behaviours (that's case 5).

### 4. EXTEND — hang off the existing abstraction

Look for the extension point before inventing one:

```bash
python3 $D map --extension-points
python3 $D search "<concept>" --kind class
```

Extending means: one more member in an Enum, a subclass of the error hierarchy,
another implementation of an already-defined `Protocol`/strategy, a new field on
a `BaseModel`, another entry in an existing registry or config.

Respect the project's dependency direction: `adapters → application → domain`.
If "extending" forces the domain to import infrastructure, that's not the right
extension — the missing port is the answer.

### 5. CREATE — the last resort, declared

Only when you can complete this sentence with facts:

> I searched `<terms>`; I found `<X at file:line>` and `<Y at file:line>`; they
> don't cover it because `<concrete reason>`; so I'm creating `<Z>` in `<where>`,
> following the pattern in `<file:line>`.

Valid reasons: the contract is incompatible; forcing it would couple layers that
must stay separate; the existing one is deprecated; the existing one has other
callers and the change would break their behaviour. Invalid reasons: "it's
faster to write", "I don't like the existing one", "the name doesn't fit", "I
prefer my signature".

New code lives **where the project already puts things of that kind** (`map`
tells you) and looks like its neighbours: same naming style, same error
handling, same typing style.

---

## The verdict (goes to the chat before the first diff)

```
SEARCHED     <terms used>                          Index: <N> symbols

REUSE        <what is used as-is> — path/file.py:123

EXTEND       <what is extended, and with what> — path/file.py:45

CREATE       <what is created> in <path> — doesn't exist because <concrete reason>

DEPS         None new. | <lib>: proposed, no equivalent installed (see deps --check)

CONVENTIONS  <pattern> taken from path/file.py:67

RISKS        <duplication or dead code you found and are deliberately leaving alone>
```

Empty sections are omitted, except **REUSE** and **CREATE**: if REUSE is empty,
the `SEARCHED` line has to explain why.

### Scaling the effort

| Change | Minimum discovery |
|---|---|
| Editing existing code, fixing a bug | `similar` on anything you're about to add as a helper; nothing more |
| New function/helper/model | 1-2 `search` + `similar` on the name + a 3-line verdict |
| New service, component, endpoint, strategy, adapter | `search` in 2-3 vocabularies + `map` of the area + `--extension-points` + full verdict |
| New dependency | `deps --check` is mandatory + the already-existing alternative |

Don't turn a three-line change into an investigation. The gate is that what you
deliver duplicates nothing, not that the report is long.

---

## What this skill prevents

If any of these exist when you're done, the skill failed:

- Two functions doing the same thing under different names.
- A helper or utility rewritten because nobody looked for the existing one.
- A redundant service or component next to one that already covered the case.
- A class copied and modified where extending the abstraction was enough.
- A dependency added while an equivalent one was already installed.
- A new pattern (another way to handle errors, to inject, to validate)
  introduced without saying so.
- A file placed outside where the project puts things of its kind.
- Technical complexity nobody asked for: a layer, an abstraction or a config
  knob that solves no real, present problem.

---

## Index notes

- Covers `.py/.pyi` (AST: functions, methods, classes with bases, constants),
  `.ts/.tsx/.js/.jsx` (exported symbols, hooks, components) and `.go`.
- Excludes `node_modules`, virtualenvs, caches, `input/`, `output/` and the
  skill directories themselves.
- Tests are excluded from the ranking by default (`--include-tests` brings them
  back). Even so, an existing test is the best documentation of the contract of
  whatever you're reusing: when you reuse something, read its test.
- `search` reads **names, signatures, docstrings and paths** — not function
  bodies. To search inside bodies, use `body` with a regex (grep ERE: use
  `[[:space:]]`, not `\s`).
