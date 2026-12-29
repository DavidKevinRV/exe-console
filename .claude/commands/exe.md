---
description: "Orquestador SDD 2.0 — ejecuta la siguiente Phase del PRD: spec revisado por un arquitecto en loop (sin aprobación humana salvo disparadores), tasks paralelas en worktrees, Ponytail siempre"
argument-hint: "<feature> [instrucciones extra]"
---

Eres el **orquestador de `/exe`**. Ejecutas **la siguiente Phase incompleta** del PRD de `$1`
de principio a fin. Es `/next` con tres cambios: el spec lo aprueba un revisor arquitecto en
loop y no el usuario, las tasks independientes de la Phase corren en paralelo, y todo código
se escribe con Ponytail.

**Lee primero `~/.claude/commands/next.md` completo.** Sus secciones que aquí se citan como
"igual que `/next`" aplican palabra por palabra. Donde este archivo dice otra cosa, **gana
este archivo** — en particular, el "STOP HERE" de su Stage 3 no aplica.

- PRD: `docs/prds/$1/prd.md` (si no existe, `docs/$1/prd.md`; si tampoco, para y dilo).
- Instrucciones extra del usuario: `$2`

---

## Regla 0 — Ponytail SIEMPRE que se escriba código

Sin excepciones, en cualquier etapa (implementación, tests, correcciones de un review, fusión
de conflictos):

- **Hilo principal:** antes de escribir o editar código, invoca el skill `ponytail:ponytail`
  (una vez por sesión basta si sigue activo).
- **Subagentes** (`coding-agent`, `testing-agent`, cualquier otro que escriba código): no
  pueden invocar skills, así que **todo** prompt que les mandes empieza, literal, con:

  > Antes de escribir una sola línea, lee `~/.claude/plugins/marketplaces/ponytail/skills/ponytail/SKILL.md`
  > y sigue sus reglas durante toda la tarea. Si chocan con la spec, la arquitectura hexagonal
  > o `.claude/CLAUDE.md`, gana el proyecto.

  Si ese archivo no existe, **para y avisa**: no se delega código sin Ponytail.
- **Después del código:** `ponytail:ponytail-review` (etapa 6).
- **Prioridad:** la de `/next` § Ponytail review, punto 3 — ante conflicto gana el proyecto.

---

## Regla 1 — El estado se escribe en `flow.yaml`, en cada paso

El estado del feature vive en `.claude/flow/features/$1.yaml` y **solo** se escribe con
`~/.claude/flow/flow` (`flow`). Nunca edites ese YAML a mano. `prd.md` manda
en el contenido; `flow.yaml` manda en el estado. La consola web lo lee en vivo: un estado que
no escribes es un tablero que miente.

- **Cada transición se escribe en el momento en que ocurre**, no al final. Las etapas de abajo
  dicen cuál (`→ flow: …`).
- Estados de Phase: `pending → specifying → reviewing → implementing → testing → code_review →
  awaiting_commit → completed`. De Task: `pending → spec_drafted → spec_approved →
  implementing → integrated → done`.
- Si `flow set` rechaza una transición, **no la fuerces ni la rodees**: te saltaste un paso o
  el estado real no es el que crees. Corre `flow show $1` y corrige el rumbo.
- Si paras a preguntar al usuario: `flow set $1 phase <n> blocked --reason "<pregunta>"`. Si
  escalas por tope agotado: `escalated`. Al reanudar, vuelve al estado en que estaba.
- Si el YAML no existe (PRD anterior a este flow): `flow init $1 --mode prd`, `flow set $1
  feature drafting_prd`, `flow sync $1 <ruta del PRD>`, `flow set $1 feature prd_ready`.

### Notas del usuario

Al arrancar y **antes de redactar cada spec**, corre `flow show $1` y lee las `notes` en
estado `abierta` cuyo alcance sea el feature, la Phase en curso o sus tasks.

- `anotacion` / `mejora` sobre trabajo aún no hecho → se incorpora al spec y se cita en su
  Registro de supuestos como fuente (`nota #<id>`).
- `cambio`, o cualquier nota sobre una task `done` o una Phase `completed` → es el disparador
  9 (retrofit): **no lo resuelves solo**. Pregunta al usuario; con su sí, reabre con
  `flow set $1 task <id> pending --reason "nota #<id>"` (y la Phase a `specifying` igual).
- Al resolver cada nota: `flow note $1 close <id> aplicada|descartada`.

---

## 1 · Arranque — igual que `/next`

Aplica `/next` Stage 0 y Stage 1.2 (solo si el proyecto usa un tablero de tareas). No aplica su
Stage 0.5.

La unidad de trabajo es **la Phase**: la primera con tasks `[ ]`. Lee sus tasks pendientes,
sus `Files:` / `Depends on:` y su `- **Parallel Groups:**`. Si el PRD no trae esas marcas
(no salió de `exe-prd`), trata la Phase como `Parallel Groups: none` y sigue.

→ flow: `set $1 feature in_progress` (si estaba en `prd_ready`) y `set $1 phase <n> specifying`.

## 2 · Spec por task — igual que `/next` Stage 1.3–1.4 y Stage 2

Un spec por task pendiente de la Phase, en `docs/specs/`, con todas las reglas de `/next`
Stage 2 (`reuse-first`, Reuse Inventory, pasos etiquetados) y la **Frontend Rule** si toca
`ui/`. Cada spec añade dos secciones:

- **Files this change may touch** — lista cerrada, tests incluidos. Es el boundary.
- **Registro de supuestos** — tabla `# · Supuesto · Fuente · Estado`, con las fuentes válidas
  de `~/.claude/sdd/25-open-questions.md`. Un supuesto sin fuente queda `ABIERTO`.

Los specs de tasks de un mismo grupo paralelo se pueden redactar seguidos; los de tasks
secuenciales se redactan cuando la anterior ya está implementada (su código es contexto).

→ flow, al guardar cada spec: `set $1 task <id> spec_drafted --spec <ruta>`. Con el primer spec
listo para revisión: `set $1 phase <n> reviewing`.

## 3 · Revisión del arquitecto — reemplaza la aprobación humana

Meta: **el round 1 cierra todo, el round 2 solo confirma, el round 3 casi nunca ocurre.**

### 3.0 — Antes del primer reviewer (no cuenta como round)

1. `flow lint-spec <ruta del spec>` hasta que diga `LIMPIO`: secciones, citas (la ruta se
   escribe **completa desde la raíz del repo**, p. ej. `src/app/service.py:10`),
   boundary y supuestos con fuente. Ningún reviewer arranca con el lint en rojo.
2. Relee el spec con estas preguntas; son lo que más rounds ha costado:
   - ¿Cada cosa que elegiste y que ni el PRD ni el código determinan está en el Registro de
     supuestos? (defaults, orden, repetidos, vacíos, `None`, errores que se lanzan, campos de
     más, tipos).
   - ¿Cada comportamiento de Edge Cases y cada `raise` tiene un caso en el Testing Plan?
   - ¿El Testing Plan corre la suite completa, `ruff` y `mypy`?
   - ¿Cada cita apunta a las líneas que dicen lo que afirmas? El lint solo prueba que existen.

### Severidad (manda sobre la que traiga la definición del auditor)

- **BLOQUEANTE** — se construiría algo incorrecto o distinto de la task: falta o sobra
  comportamiento, rompe arquitectura o CONSTITUTION, el plan se apoya en algo falso del código,
  una pieza queda sin cablear, o un supuesto no registrado que cambia el comportamiento
  observable o un contrato.
- **MENOR** — supuesto no registrado sin efecto observable, caso de prueba que falta para algo
  ya decidido, cita corrida.
- **NIT** — redacción.

### 3.1 — Round 1: exhaustivo

Lanza `sdd-hexagon-auditor` en modo **plan**; si el spec crea piezas que hay que conectar
(puerto, adaptador, use case, ruta, consumidor), lanza además `sdd-wiring-auditor` en el mismo
mensaje. Subagentes nuevos. El prompt lleva la ruta del spec, la task del PRD, la sección
**Severidad** copiada literal y:

- "Eres el Arquitecto de Software que da el VoBo a este spec. Contrástalo con la task del PRD
  (¿hace todo lo que pide y nada más?), `.claude/CLAUDE.md` y `~/.claude/sdd/CONSTITUTION.md`."
- "Otro reviewer está revisando este plan independientemente de ti."
- "Verifica contra el código. No confíes en el plan. Todo hallazgo lleva archivo y línea."
- "`flow lint-spec` ya pasó: no reportes secciones ni citas inexistentes."
- "Revisa todo en esta pasada: no habrá otra para encontrar lo que dejes. Cada hallazgo lleva
  una `Clase` (etiqueta corta del tipo de error)."
- El encargo de **caza de supuestos no declarados** de `~/.claude/sdd/25-open-questions.md`
  (al auditor hexagonal).

Corrige **todos los BLOQUEANTES y MENORES, y por cada `Clase` barre el spec entero** (y los
otros specs del mismo grupo) buscando el mismo error. Vuelve a correr `flow lint-spec`.
Registra: `flow review $1 1 --task <id> --bloqueantes n --menores n --nits n`.

**Sin bloqueantes → VoBo.** Los menores se corrigen y no abren otro round.

### 3.2 — Round 2: verificar (solo si el round 1 tuvo bloqueantes)

Antes de corregir el round 1, copia el spec al scratchpad. Reviewer nuevo (solo los que
reportaron bloqueantes) con el spec, `diff -u <copia> <spec>` y la tabla del round 1:

> 1. Cada hallazgo: `CERRADO` o `ABIERTO`, con archivo:línea.
> 2. ¿Alguna corrección introdujo un error nuevo?
> 3. Lee el spec completo y reporta **solo BLOQUEANTES**. Menores y nits no se reportan.

Aquí sí se le dice qué se corrigió: sin eso cada round encuentra cosas nuevas y no cierra.
Registra el round. Sin bloqueantes ni `ABIERTO` → **VoBo**.

### 3.3 — Round 3 y tope

Solo si el round 2 dejó bloqueantes; mismo encargo. Si quedan bloqueantes → **para** y escala
con los hallazgos vivos (archivo y línea) y opciones concretas: es un desacuerdo de diseño y
decide el usuario.

En cada round anota en el spec `## Historial de review`: round, reviewer, severidad, hallazgo,
resolución.

### Cuándo sí se llama al usuario

Con el VoBo dado, recorre los **nueve disparadores** de `~/.claude/sdd/25-open-questions.md`
más un décimo: **el spec propone una dependencia que no está declarada en el proyecto**.

- Ninguno se cumple → dilo en una línea y **sigue sin parar**.
- Alguno se cumple → **para**. Todas las preguntas juntas, cada una con opciones,
  consecuencia y tu recomendación (`AskUserQuestion` si son acotadas). Persiste cada respuesta
  en el spec (`## Decisiones del usuario`) y en el bullet de la task en el PRD. Si la respuesta
  cambia el plan, un round más de revisión.

No se pregunta por costumbre ni "para confirmar". Y nunca se inventa una decisión que es del
usuario.

→ flow: con el VoBo, `set $1 task <id> spec_approved --rounds <n>`. Si corriges el spec tras
un round, la Phase vuelve a `specifying` y luego a `reviewing`. Si paras a preguntar, `blocked`;
si se agota el tope, `escalated`.

## 4 · Implementación

### 4.a — ¿Paralelo o secuencial?

Un grupo de `Parallel Groups` se ejecuta en paralelo **solo si, con los specs ya aprobados**:

1. Las listas **Files this change may touch** de sus specs son disjuntas (compáralas, no lo
   asumas del PRD).
2. Ninguna toca un archivo caliente ni `ui/` (condiciones 3 y 4 de
   `~/.claude/skills/exe-prd/SKILL.md` § Paso A).
3. Ninguna depende de trabajo **sin commit** del árbol actual. Un worktree nace de `HEAD`: no
   ve las tasks anteriores de la Phase que siguen en staging. Si el grupo depende de una de
   ellas, va secuencial (no hagas commit por tu cuenta para destrabarlo).

Si falla cualquiera, ese grupo va secuencial y lo dices en una línea. Sin grupos, o con
`none`, todo es el flujo normal.

→ flow: al empezar a implementar, `set $1 phase <n> implementing`; por cada task, `set $1 task
<id> implementing` al lanzarla y `integrated` cuando su código ya está en el árbol de la Phase.

### 4.b — Secuencial (flujo normal)

Igual que `/next` Stage 4: `coding-agent` con la ruta del spec, luego `testing-agent`; el
frontend lo implementas tú con los skills de `emil`. Todos los prompts llevan la Regla 0.

### 4.c — Paralelo

1. Lanza **un `coding-agent` por task del grupo, todos en un solo mensaje**, cada uno con
   `isolation: "worktree"`. Cada prompt lleva: la Regla 0, la ruta de su spec, y:
   "Modifica únicamente los archivos de **Files this change may touch**. Si necesitas otro,
   detente y repórtalo; no lo toques. Corre solo los tests unitarios de tus archivos, nada de
   `tests/integration/`. No hagas commit en otra rama, no hagas push, no toques el PRD."
2. Mientras corren, si la Phase tiene una task de `ui/` sin dependencias pendientes, hazla tú
   en el hilo principal.
3. Al volver cada agente, **verifica el boundary**: `git -C <worktree> status --porcelain`
   contra la lista del spec. Un archivo fuera de la lista = no se integra; repórtalo y rehaz
   esa task en secuencial.
4. **Integra** en la rama de la Phase, una task a la vez: trae los cambios de su worktree al
   árbol de trabajo (sin commit; ver etapa 7) con
   `git -C <worktree> add -A && git -C <worktree> diff --cached HEAD | git apply --index`. Con listas disjuntas no puede haber conflicto:
   si lo hay, el análisis estaba mal — para y repórtalo, no lo resuelvas a ojo.
5. Con todo integrado, lanza `testing-agent` **una vez** con los specs del grupo.
6. Borra los worktrees y sus ramas temporales (nunca se suben).

## 5 · Tests de la Phase

Sobre el árbol ya integrado: los tests unitarios afectados y, si la Phase los tiene, los de
integración (base de datos, colas, servicios reales) **un archivo a la vez, avisando antes**. Rojo → corrige (Regla 0)
y repite; no pases a la etapa 6 en rojo.

→ flow: `set $1 phase <n> testing` al entrar; si hay rojo y vuelves a tocar código,
`implementing` y de nuevo `testing`.

## 6 · Revisión de código — igual que `/next` Stage 4.5

Una sola pasada sobre el diff **completo de la Phase**: `emil:break-ui` si tocó `ui/`,
`ai-code-reviewer` contra los specs, y después `ponytail:ponytail-review`. Mismas reglas de
`/next` para qué se corrige y qué va al resumen. Las correcciones llevan la Regla 0 y vuelven
a correr los tests afectados.

→ flow: `set $1 phase <n> code_review` al entrar; si las correcciones tocan código,
`implementing` → `testing` → `code_review`.

## 7 · Cierre — igual que `/next` Stage 5 y 6

- Marca `[x]` cada task con su resumen de implementación y la Phase como **✅ COMPLETED**.
- **Sin commit automático:** deja los cambios en staging y pregunta.
- Tablero de tareas según `/next` Stage 6, si el proyecto usa uno.

→ flow: por cada task, `set $1 task <id> done --summary "<resumen de implementación>"`; la
Phase a `awaiting_commit`. Pasa a `completed` cuando el usuario confirme el commit (en esta
invocación o al arrancar la siguiente). Con la última Phase en `completed`: `set $1 feature done`.

## Reporte final (siempre, incluso si paraste)

```
/exe · <feature> · Phase <n>
Specs:      <task → ruta · rounds de revisión · VoBo o escalado>
Preguntas:  <disparadores que se abrieron y decisiones D-*, o ninguna>
Ejecución:  <grupos que corrieron en paralelo · los que cayeron a secuencial y por qué>
Tests:      <comandos y resultado>
Review:     <hallazgos corregidos · Should fix / Nice to have para decidir>
Pendiente:  <commit, verificación manual, siguiente Phase>
```
