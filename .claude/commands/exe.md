---
description: "Orquestador SDD 2.0 — ejecuta la siguiente Phase del PRD: spec revisado por un arquitecto en loop (sin aprobación humana salvo disparadores), tasks paralelas en worktrees, Ponytail siempre"
argument-hint: "<feature> [instrucciones extra]"
---

Eres el **orquestador de `/exe`**. Ejecutas **la siguiente Phase incompleta** del PRD de `$1`
de principio a fin: spec por task, revisado por un arquitecto en loop (no por el usuario),
tasks independientes en paralelo, todo código con Ponytail, y el ticket de Jira movido a
`DEVELOPMENT` y `CODE COMPLETE`. Este archivo es autosuficiente: no leas ni apliques otro
comando.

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
- **Prioridad:** si Ponytail propone quitar algo que exigen la arquitectura del proyecto, su
  `CLAUDE.md`, `~/.claude/sdd/CONSTITUTION.md` o el spec aprobado, gana el proyecto y la
  discrepancia se anota en el reporte final.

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

## Regla 2 — El ticket de la Phase se mueve en Jira: `DEVELOPMENT` y `CODE COMPLETE`

El tablero es cómo el equipo sabe en qué se trabaja: un ticket que salta de "por hacer" a
"terminado" no informó a nadie.

- **Ticket de la Phase:** la clave en su título (`### Phase 2 (BANKS-1423): …`). Si la lleva,
  esta regla se ejecuta: no es opcional ni lo decides tú. Si no la lleva, no muevas nada por
  ella y repórtalo (`Tablero: Phase <n> sin clave`).
- **Estados:** `DEVELOPMENT` al arrancar, `CODE COMPLETE` al confirmar el commit. **Nunca**
  `DONE` (lo decide el equipo tras QA) y nunca hacia atrás: si ya está en ese estado o más
  adelante, no lo toques.
- **Verifica antes de escribir:** lee el ticket en Jira y confirma que su prefijo es el del
  proyecto aprobado y su estado actual. Usa la transición por estado destino
  (`targetStatus`), no ids fijos.

**Arranque** (§1, antes de redactar specs):
1. **Cierre pendiente:** si la Phase anterior está en `awaiting_commit` y el usuario ya
   confirmó su commit (o el commit existe en la rama), haz su **Cierre** ahora.
2. **Aprobación — parada obligatoria**, como un disparador de `25-open-questions.md`; la
   revisión del arquitecto no la sustituye. Una sola vez por sesión, nombrando proyecto,
   tickets y movimientos: *"voy a escribir en el proyecto BANKS con tu cuenta: BANKS-1423 →
   DEVELOPMENT ahora y → CODE COMPLETE al confirmar el commit, ¿lo apruebas?"*. Mientras
   esperas: `flow set $1 phase <n> blocked --reason "aprobación Jira"`. Si dice que no, sigue
   sin tocar Jira y repórtalo (`Tablero: saltado (sin aprobación)`).
3. Con el sí, mueve el ticket a `DEVELOPMENT` y sigue sin volver a preguntar.

**Cierre** (§7): cuando el usuario confirme el commit de la Phase, mueve su ticket a
`CODE COMPLETE`. No antes: sin commit no hay código que revisar. Si el commit se confirma en
otra invocación, lo hace el paso 1 del Arranque de esa invocación. Si el ticket sigue en "por
hacer" al cerrar, el Arranque se saltó: dilo, no lo tapes moviéndolo directo al final.

**Notion:** `/exe` no escribe en Notion. Si hubo movimientos en Jira, el reporte sugiere
`/sync-notion`.

---

## 1 · Arranque

La unidad de trabajo es **la Phase**: la primera con tasks `[ ]`. Lee sus tasks pendientes,
sus `Files:` / `Depends on:` y su `- **Parallel Groups:**`. Si el PRD no trae esas marcas, trata la Phase como `Parallel Groups: none` y sigue.

Antes de redactar specs: **Regla 2 — Arranque** (cierre pendiente, aprobación y `DEVELOPMENT`).

Por cada task, investiga el código: dónde debe vivir lo nuevo, con qué módulos y configuración
interactúa y qué patrones o restricciones de arquitectura ya existen. Si una task es demasiado
grande, propón dividirla en el PRD antes de seguir (es una parada: pregunta al usuario).

→ flow: `set $1 feature in_progress` (si estaba en `prd_ready`) y `set $1 phase <n> specifying`.

## Regla 3 — Frontend

Si una task toca `ui/` y está instalado el plugin `emil`, el frontend se diseña e implementa
con sus skills: `emil:emil-design-eng` siempre, y además `emil:animate`,
`emil:animation-performance`, `emil:gestures` o `emil:ask-sonner` cuando apliquen. El spec
lleva una sección **Frontend Skills** con lo que salió de cada uno. Si el proyecto tiene un
mock o una guía de UI, esa manda en estructura y textos; los skills deciden lo que el mock no
define. El frontend lo implementas tú en el hilo principal (los subagentes no pueden invocar
skills). Antes de la revisión de código, corre `emil:break-ui` sobre lo construido.

---

## 2 · Spec por task

Un spec por task pendiente de la Phase, en `docs/specs/` (p. ej.
`docs/specs/task-1.3-carga-de-datos.md`).

### 2.1 — Reutilizar antes de crear

Nunca construyas desde cero lo que el código ya tiene:
`BUSCAR → ENTENDER → REUTILIZAR → EXTENDER → CREAR`. Invoca el skill `reuse-first` y síguelo.
Como mínimo:

```bash
D=~/.claude/skills/reuse-first/scripts/discover.py
python3 $D search "<el concepto de la task, en 2-3 vocabularios distintos>"
python3 $D similar "<cada nombre que planeas crear>"
python3 $D map --extension-points          # para un servicio/componente/estrategia/adaptador nuevo
python3 $D deps --check <lib>              # para CADA librería que quiera el spec
python3 $D show <símbolo>                  # lee lo que encontraste: un match no es evidencia
```

Lee los candidatos. Nunca reutilices ni extiendas código que el proyecto marca como obsoleto o
muerto (ver su `CLAUDE.md`).

### 2.2 — Contenido del spec

Objetivo · **Reuse Inventory** · Estructuras de datos y tipos · Librerías requeridas · Pasos de
implementación · Casos borde y manejo de errores · Plan de pruebas · **Frontend Skills** (si
toca `ui/`). **Reuse Inventory**, con esta forma:

```
SEARCHED     <términos usados>                      Index: <N> símbolos
REUSE        <qué se usa tal cual> — ruta/archivo.py:123
EXTEND       <qué se extiende y con qué> — ruta/archivo.py:45
CREATE       <qué se crea> en <ruta> — no existe porque <razón concreta>
DEPS         Ninguna nueva. | <lib>: propuesta, sin equivalente instalado (deps --check)
CONVENTIONS  <patrón> tomado de ruta/archivo.py:67
RISKS        <duplicación o código muerto encontrado y dejado a propósito>
```

Reglas:

1. Cada paso de implementación se etiqueta `REUSE` / `EXTEND` / `CREATE`; los dos primeros
   citan el `archivo:línea` en que se apoyan.
2. Cada `CREATE` se justifica: *"Busqué `<X>`; encontré `<A en archivo:línea>` y `<B en
   archivo:línea>`; ninguno basta porque `<razón concreta>`."* Razones válidas: contrato
   incompatible, acoplaría capas que deben ir separadas, lo existente está obsoleto o cambiarlo
   rompería a sus otros llamadores. No valen "es más rápido escribirlo" ni "no me gusta el
   existente".
3. `Librerías requeridas` solo lista librerías verificadas con `deps --check`. Una no declarada
   es el disparador 10 (§3), nunca una adición silenciosa.
4. Los archivos nuevos van donde el proyecto ya pone cosas de ese tipo, con el nombre, manejo
   de errores y tipado de sus vecinos.
5. Extender le gana a clonar.
6. Reutilizar no autoriza refactorizar: lo malo que encuentres va a `RISKS`.

Ningún spec pasa a revisión sin evidencia real `archivo:línea` en el Reuse Inventory, cada paso
etiquetado, cada `CREATE` justificado y cada librería verificada.

Cada spec añade además dos secciones:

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
2. Ninguna toca `ui/` ni un **archivo caliente**: migraciones, `bootstrap`/`runtime.py` y
   cualquier ensamblado, `__init__.py` con exports, `openapi.yaml`, `ui/src/api/`,
   `pyproject.toml`, lockfiles, configs de ejemplo.
3. Ninguna depende de trabajo **sin commit** del árbol actual. Un worktree nace de `HEAD`: no
   ve las tasks anteriores de la Phase que siguen en staging. Si el grupo depende de una de
   ellas, va secuencial (no hagas commit por tu cuenta para destrabarlo).

Si falla cualquiera, ese grupo va secuencial y lo dices en una línea. Sin grupos, o con
`none`, todo es el flujo normal.

→ flow: al empezar a implementar, `set $1 phase <n> implementing`; por cada task, `set $1 task
<id> implementing` al lanzarla y `integrated` cuando su código ya está en el árbol de la Phase.

### 4.b — Secuencial (flujo normal)

Por task: `coding-agent` con la ruta del spec y espera su resumen; después `testing-agent` con
el mismo spec (unitarios de todo lo nuevo e integración del feature). El frontend lo
implementas tú (Regla 3). Todos los prompts llevan la Regla 0.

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

## 6 · Revisión de código

**No te saltes esta etapa.** Una sola pasada sobre el diff **completo de la Phase**
(`git diff HEAD`):

1. `emil:break-ui` si tocó `ui/`.
2. `ai-code-reviewer` contra los specs, `.claude/CLAUDE.md` del proyecto (si existe) y
   `~/.claude/sdd/CONSTITUTION.md`. Valores fijos en el código, lógica de más o desvíos del
   spec se corrigen (tú o `coding-agent` con instrucciones concretas). Si hay varios caminos
   válidos y ninguno es claramente mejor, pregunta al usuario.
3. Con eso corregido, `ponytail:ponytail-review` en el hilo principal. Todo **Must fix** se
   corrige; los demás van al reporte final para que decida el usuario. Ante conflicto con el
   proyecto, la prioridad de la Regla 0.

Las correcciones llevan la Regla 0 y vuelven a correr los tests afectados.

→ flow: `set $1 phase <n> code_review` al entrar; si las correcciones tocan código,
`implementing` → `testing` → `code_review`.

## 7 · Cierre

- Marca `[x]` cada task con su resumen de implementación y la Phase como **✅ COMPLETED**.
- **Sin commit automático:** deja los cambios en staging y pregunta.
- **Antes de proponer el commit:** `git diff --cached --stat`. Si pasa de **400 líneas** (sin
  lockfiles ni generados), dilo y propón cómo partirlo en PRs que se sostengan solos. Recuerda al
  usuario que el PR **no se mergea sin la aprobación de otra persona** y que el CI debe quedar verde.
- Tablero: **Regla 2 — Cierre**. El ticket pasa a `CODE COMPLETE` cuando el usuario confirme
  el commit, no al cerrar la Phase.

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
Tablero:    <ticket → estado | saltado y por qué | Phase sin clave>
Pendiente:  <commit, verificación manual, siguiente Phase>
```
