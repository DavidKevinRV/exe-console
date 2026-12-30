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
   junto a las Open Questions, muestra los grupos paralelos por Phase, lo que corrigió el
   rectificador y los hallazgos por round (bloqueantes · menores · nits). Al final, si el proyecto sincroniza PRDs con un tablero de tareas, ofrécelo; después ofrece **`/exe`** (no `/next`).
5. **Paso C — Estado en `flow.yaml`** (abajo), justo después de guardar el PRD.

Como el spec de cada task ya no pasa por revisión humana en `/exe`, este PRD es el último
punto donde el usuario decide. Toda regla de negocio que quede a criterio del autor del spec
es un GAP de la entrevista, no un detalle.

**Tamaño de Phase:** cada Phase de `/exe` termina en un commit y un PR. Dimensiónala para un PR de
**≤ 400 líneas** (adiciones + borrados, sin lockfiles ni archivos generados): es el umbral de "PR grande"
de la métrica de calidad del equipo. Si una Phase pasaría de ahí, pártela en dos Phases con su propio
entregable; nunca la partas solo para bajar el número sin que cada parte se sostenga sola.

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

Meta: **el round 1 cierra todo, el round 2 solo confirma, el round 3 casi nunca ocurre.** Para
eso, lo mecánico lo prueba un script, el round 1 es exhaustivo y el criterio de salida son los
bloqueantes, no "cero hallazgos".

### B.0 — Lint (no cuenta como round)

```bash
flow lint docs/prds/<feature>/prd.md
```

Revisa rutas de `Files:` (existen o alguna task las marca `(new)`), citas `ruta:línea` (el
archivo existe desde la raíz del repo y tiene esa línea), `Files:` / `Depends on:` en cada
task, dependencias hacia tasks inexistentes o de Phases posteriores, DoD y `Parallel Groups:`
en cada Phase, y las cuatro condiciones de cada grupo paralelo. Corrige hasta que diga
`LIMPIO`. **Ningún revisor arranca con el lint en rojo**, y a ningún revisor se le pide lo
que el lint ya prueba.

### Severidad (la misma para todos los rounds)

- **BLOQUEANTE** — `/exe` o el implementador fallaría o construiría algo distinto: una
  afirmación sobre el código que es falsa, una dependencia semántica sin declarar (símbolo,
  tabla, evento, endpoint), un grupo paralelo con dependencia semántica, una task cuyos `Files:`
  no incluyen un caller o test que su cambio rompe, un DoD que no se puede comprobar, un Goal
  sin task que lo cubra, una regla de negocio que queda a criterio del autor del spec.
- **MENOR** — impreciso, pero el spec de `/exe` lo resuelve sin decidir nada de negocio.
- **NIT** — redacción o estilo.

Un hallazgo sin `archivo:línea` de evidencia no cuenta.

### B.1 — Round 1: exhaustivo, tres revisores en paralelo

Lanza **tres subagentes nuevos** (`general-purpose`, solo lectura) **en un solo mensaje**, uno
por dimensión. Cada prompt lleva la ruta del PRD, la sección **Severidad** de arriba copiada
literal, y:

> Verifica este PRD contra el código. No confíes en lo que el PRD afirma: abre los archivos.
> `flow lint` ya pasó: no reportes rutas, citas, marcas faltantes ni las condiciones
> mecánicas de los grupos. No edites nada. Revisa **todo** el PRD en tu dimensión en esta
> pasada: no habrá otra para encontrar lo que dejes. Devuelve `LIMPIO` o una tabla:
> # · Severidad · Clase · Sección del PRD · Archivo:línea · Qué está mal.
> `Clase` es una etiqueta corta del tipo de error (p. ej. `files-sin-caller`), para corregir
> el mismo error en todo el PRD.

Dimensiones:

1. **Código.** Cada afirmación sobre lo que el código hace hoy es cierta. Para cada símbolo
   que una task borra, renombra o cambia de firma, busca sus usos (`grep`) y confirma que
   esos archivos están en `Files:` de alguna task. Solo esos símbolos: no audites el repo.
2. **Dependencias y paralelismo.** Cada `Depends on:` está completo: ninguna task usa algo
   que crea otra sin declararlo. Ningún grupo de `Parallel Groups:` tiene una dependencia
   semántica entre sus tasks.
3. **Plan.** Cada Phase deja el sistema funcionando, ninguna usa algo de una Phase
   posterior, cada DoD es un comando o aserción comprobable, cada Goal tiene una task, ningún
   Non-Goal se viola, y no queda ninguna regla de negocio sin decidir.

Corrige así: **cada BLOQUEANTE y cada MENOR, y por cada `Clase` barre todo el PRD** buscando
el mismo error donde nadie lo reportó. Los NIT se corrigen si cuestan una línea; si no, van
al resumen. Vuelve a correr `flow lint`. Registra el round:
`flow review <feature> 1 --bloqueantes n --menores n --nits n`.

Si el round 1 no tuvo bloqueantes y el lint sigue `LIMPIO`, **termina aquí**: no hace falta
round 2.

### B.2 — Round 2: verificar, no volver a revisar

Antes de corregir el round 1, guarda una copia del PRD en el scratchpad. Después lanza **un
subagente nuevo** con el PRD, `diff -u <copia> <prd>` y la tabla de hallazgos del round 1:

> 1. Para cada hallazgo de la tabla, di `CERRADO` o `ABIERTO`, con archivo:línea.
> 2. Revisa cada parte del diff: ¿alguna corrección introdujo un error nuevo?
> 3. Lee el PRD completo y reporta **solo BLOQUEANTES** (la sección **Severidad**, copiada literal en el prompt). Los menores y
>    nits no se reportan en este round.

Esto rompe a propósito el "nunca le digas qué se corrigió": ese anti-anclaje es lo que hacía
que cada round encontrara cosas nuevas y el loop no cerrara. La lectura completa del punto 3
mantiene la independencia donde importa: en los bloqueantes.

Sin bloqueantes ni hallazgos `ABIERTO` → **listo**. Registra el round con `flow review`.

### B.3 — Round 3: solo si el round 2 encontró bloqueantes

Mismo encargo que el round 2, con la tabla del round 2. Si después de corregir quedan
bloqueantes, no lo escondas: presenta el PRD al usuario con los hallazgos vivos al principio
del resumen. Un round 3 casi siempre significa que el PRD es demasiado grande o tiene una
decisión de diseño abierta: dilo así.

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
