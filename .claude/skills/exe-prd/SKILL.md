---
name: exe-prd
description: Generador de PRDs para el comando `/exe`. Úsalo cuando el usuario pida "un PRD para exe", "PRD con tasks paralelas", "exe-prd", o quiera un PRD que `/exe` pueda ejecutar con menos intervención humana. Produce el mismo PRD que `agentic-prd-writer` (misma entrevista, misma plantilla) y le añade el análisis de qué tasks pueden correr en paralelo y una verificación independiente contra el código antes de presentarlo.
---

# exe-prd — PRD con paralelismo verificado

Este skill **no reemplaza** a `agentic-prd-writer`: lo ejecuta y le añade tres pasos. La
plantilla, las etiquetas (`### Phase N:`, `- **Description:**`, `- **QA Testing Required:**`,
`- **Tasks:**`, `- **Definition of Done (DoD):**`) y la ruta de guardado no cambian, para que
`/next` y `flow sync` sigan leyendo el PRD igual.

## Flujo

1. **Lee `~/.claude/skills/agentic-prd-writer/SKILL.md` y ejecuta sus Stages 0 a 4 completas**
   (encuadre, investigación del código, entrevista, borrador, auto-revisión). Todas sus reglas
   aplican tal cual.
2. **Paso A — Marcas de paralelismo** (abajo).
3. **Paso B — Rectificación independiente** (abajo).
4. Sigue con sus Stages 5 y 6 (revisión con el usuario y guardado). En el resumen al usuario,
   junto a las Open Questions, muestra los grupos paralelos por Phase y lo que corrigió el
   rectificador. Al final, si el proyecto sincroniza PRDs con un tablero de tareas, ofrécelo; después ofrece **`/exe`** (no `/next`).
5. **Paso C — Estado en `flow.yaml`** (abajo), justo después de guardar el PRD.

Como el spec de cada task ya no pasa por revisión humana en `/exe`, este PRD es el último
punto donde el usuario decide. Toda regla de negocio que quede a criterio del autor del spec
es un GAP de la entrevista, no un detalle.

## Paso A — Marcas de paralelismo

Añade a **cada Task** dos sub-bullets, y a **cada Phase** una etiqueta nueva después de
`- **Tasks:**`:

```markdown
- **Tasks:**
  - [ ] Task 2.1: …
    - Files: `src/…/ports/x.py` (new), `src/…/application/y.py`
    - Depends on: none
  - [ ] Task 2.2: …
    - Files: `src/…/adapters/z.py` (new), `tests/unit/test_z.py` (new)
    - Depends on: none
  - [ ] Task 2.3: …
    - Files: `src/…/entrypoints/runtime.py`
    - Depends on: 2.1, 2.2
- **Parallel Groups:** A: 2.1, 2.2 — después, secuencial: 2.3
```

`Files:` lista **todos** los archivos que la task crea o modifica, tests incluidos. Si no
puedes listarlos, la task no está lo bastante definida: vuelve a la entrevista.

Dos tasks van en el mismo grupo **solo si se cumplen las cuatro**:

1. Sus `Files:` no comparten ningún archivo.
2. Ninguna depende de la otra, ni directa ni transitivamente (una consume un símbolo, tabla,
   evento o endpoint que la otra crea).
3. Ninguna toca un **archivo caliente**: migraciones, `bootstrap`/`runtime.py` y cualquier
   ensamblado, `__init__.py` con exports, `openapi.yaml`, `ui/src/api/`, `pyproject.toml`,
   lockfiles, configs de ejemplo. Una task que toca uno de esos va secuencial.
4. Ninguna toca `ui/`: el frontend lo implementa el orquestador en el hilo principal, no un
   `coding-agent`.

Si ninguna pareja de la Phase cumple, escribe `- **Parallel Groups:** none`. **`none` es un
resultado normal**: en una Phase hexagonal típica (contratos → dominio → caso de uso →
adaptador → cableado) casi todo es secuencial. No fuerces grupos para "ganar velocidad".

Estas marcas son **candidatas**: `/exe` las confirma con la lista cerrada de archivos de cada
spec antes de lanzar nada en paralelo.

## Paso B — Rectificación independiente

Quien escribió el PRD no lo valida. Lanza **un subagente nuevo** (`general-purpose`, solo
lectura) con la ruta del borrador y este encargo, literal:

> Verifica este PRD contra el código. No confíes en lo que el PRD afirma: abre los archivos.
> Todo hallazgo lleva archivo y línea; sin eso no cuenta. No edites nada. Comprueba:
> 1. Cada ruta y cada `file:line` citado existe y dice lo que el PRD afirma, o está marcado `(new)`.
> 2. Cada task tiene `Files:` y `Depends on:`, y sus `Files:` cubren lo que la task describe
>    (busca callers, tests y exports que el cambio obliga a tocar y no están listados).
> 3. Los `Depends on:` están completos: ninguna task usa algo que crea otra sin declararlo.
> 4. Cada `Parallel Groups:` cumple las cuatro condiciones de `~/.claude/skills/exe-prd/SKILL.md`
>    § Paso A. Un grupo que no las cumple es un hallazgo bloqueante.
> 5. Ninguna Phase depende de una Phase posterior, y cada DoD es un comando o aserción comprobable.
> Devuelve `LIMPIO` o una tabla: # · Severidad · Sección del PRD · Archivo:línea · Qué está mal.

Corrige el PRD con los hallazgos y lanza **otro subagente nuevo** (nunca el mismo, nunca le
digas que es el segundo round ni qué se corrigió). Limpio = un round sin hallazgos.
**Tope: 3 rounds.** Si se agota, no lo escondas: presenta el PRD al usuario con los hallazgos
vivos al principio del resumen.

Un hallazgo que solo se resuelve con una decisión de negocio no lo decides tú: va a la
entrevista (o a **Open Questions** si depende de alguien fuera de la conversación).

## Paso C — Estado en `flow.yaml`

El estado del feature vive en `.claude/flow/features/<feature>.yaml` y solo se escribe con
`~/.claude/flow/flow` (`flow`). Nunca edites ese YAML a mano.

```bash
flow init <feature> --mode prd --summary "<una frase>"   # solo si /flow no lo creó ya
flow set <feature> feature drafting_prd                   # idem
flow sync <feature> docs/prds/<feature>/prd.md            # Phases, Tasks, Files, grupos
flow set <feature> feature prd_ready
```

`<feature>` es el nombre de la carpeta del PRD. `flow sync` lee el PRD con expresiones
regulares sobre la plantilla: si reporta que no encontró Phases, o `flow show <feature>` no
trae todas las tasks con sus `files`, el PRD se salió del formato — corrige el PRD, no el YAML.

Cada vez que el PRD cambie después (correcciones del usuario, títulos con clave de ticket),
vuelve a correr `flow sync`: conserva el estado de lo que ya existía.
