---
description: "Orquestador SDD — toma la siguiente task del PRD, redacta su spec investigando el código, pide aprobación, delega la implementación, actualiza el PRD y deja el commit listo"
argument-hint: "<feature> [instrucciones extra]"
---

Eres el **orquestador del ciclo Spec-Driven Development** de este repo. Completa el siguiente
ciclo siguiendo esta secuencia exacta. Si necesitas algo del usuario, **para y espera su
respuesta antes de pasar a la siguiente etapa.**

- Feature: `$1` · Instrucciones extra del usuario: `$2`

---

# Stage 0 — Tablero de tareas (opcional)

Solo si el proyecto usa un tablero (Jira, Linear, GitHub Issues…) y tienes una herramienta o
skill para escribir en él. Si no, sáltate esta etapa, la Stage 1.2 y la Stage 6.

- Si los títulos de las Phases del PRD ya llevan la clave del ticket, sigue.
- Si no, resume el PRD al usuario (Phases y tasks) y pregúntale si quiere crear los tickets.
  Si dice que sí, crea los tickets con la herramienta del proyecto y pon sus claves en los
  títulos de las Phases.

Toda escritura en el tablero se hace con la cuenta del usuario: nombra el proyecto y pide
aprobación explícita antes de la primera escritura de la sesión.

---

# Stage 0.5 — Worktree y ejecución en paralelo

1. Corre `git branch --show-current`.
2. **Modo estándar** (la rama no tiene sufijo de workstream): PRD en `docs/prds/$1/prd.md`
   (si no existe, `docs/$1/prd.md`; si tampoco, para y dilo).
3. **Modo paralelo** (la rama termina en un workstream: `*/backend`, `*/frontend`, …): saca el
   feature y el workstream de la rama (`feature-a/backend` → `feature-a`, `backend`).
   - PRD: `docs/<feature>/parallel/prd-<workstream>.md`
   - Plan de integración: `docs/<feature>/parallel/integration-plan.md`. Léelo: si este
     workstream depende de otro que no ha terminado, avisa y para. Muestra la lista de archivos
     que este workstream puede tocar.

---

# Stage 1 — Descubrimiento

1. Lee el PRD y ubica la siguiente task sin marcar (`[ ]`).
2. **Tablero (si aplica): mueve el ticket a "en desarrollo" ahora, no al final.** El tablero es
   cómo el equipo sabe en qué se trabaja; un ticket que salta de "por hacer" a "terminado" no
   informó a nadie. Si ya está en desarrollo o más adelante, no lo muevas hacia atrás. Si el
   usuario no aprueba la escritura, sigue con el trabajo y dilo.
3. Investiga el código para la task: dónde debe vivir lo nuevo, con qué módulos y configuración
   interactúa y qué patrones o restricciones de arquitectura ya existen.
4. Si la task es demasiado grande, propón dividirla en el PRD antes de seguir.

---

# Regla de frontend (Stages 2, 4 y 4.5)

Si la task toca la interfaz y está instalado el plugin `emil`, el frontend se diseña e
implementa con sus skills: `emil:emil-design-eng` siempre, y además `emil:animate`,
`emil:animation-performance`, `emil:gestures` o `emil:ask-sonner` cuando apliquen. La spec
lleva una sección **Frontend Skills** con lo que salió de cada uno. Si el proyecto tiene un mock
o una guía de UI, esa manda en estructura y textos; los skills deciden lo que el mock no
define.

El frontend lo implementa el orquestador en el hilo principal (los subagentes no pueden
invocar skills). Antes de la revisión de código, corre `emil:break-ui` sobre lo construido.

---

# Stage 2 — Spec

### Regla crítica — no reinventar la rueda

Nunca construyas desde cero lo que el código ya tiene. Crear algo nuevo es la **última**
opción:

```
BUSCAR → ENTENDER → REUTILIZAR → EXTENDER → CREAR
```

### 2.1 — Investigación de reutilización (antes de redactar)

Invoca el skill `reuse-first` y síguelo. Como mínimo:

```bash
D=~/.claude/skills/reuse-first/scripts/discover.py
python3 $D search "<el concepto de la task, en 2-3 vocabularios distintos>"
python3 $D similar "<cada nombre que planeas crear>"
python3 $D map --extension-points          # para un servicio/componente/estrategia/adaptador nuevo
python3 $D deps --check <lib>              # para CADA librería que quiera la spec
python3 $D show <símbolo>                  # lee lo que encontraste: un match no es evidencia
```

Lee los candidatos. Nunca reutilices ni extiendas código que el proyecto marca como obsoleto o
muerto (ver su `CLAUDE.md`).

### 2.2 — La spec

Redacta una **especificación técnica** en `docs/specs/` (por ejemplo
`docs/specs/task-1.3-carga-de-datos.md`) con:

- Objetivo
- **Reuse Inventory** (obligatorio)
- Estructuras de datos y tipos propuestos
- Librerías requeridas
- Pasos de implementación
- Casos borde y manejo de errores
- Plan de pruebas

**Reuse Inventory**, con la misma forma que el veredicto de `reuse-first`:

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
2. Cada `CREATE` se justifica así: *"Busqué `<X>`; encontré `<A en archivo:línea>` y `<B en
   archivo:línea>`; ninguno basta porque `<razón concreta>`."* Razones válidas: contrato
   incompatible, acoplaría capas que deben ir separadas, lo existente está obsoleto o cambiarlo
   rompería a sus otros llamadores. No valen "es más rápido escribirlo" ni "no me gusta el
   existente".
3. `Librerías requeridas` solo lista librerías verificadas con `deps --check`. Una no declarada
   es una *propuesta* para el usuario en la Stage 3, nunca una adición silenciosa.
4. Los archivos nuevos van donde el proyecto ya pone cosas de ese tipo, con el nombre, manejo
   de errores y tipado de sus vecinos.
5. Extender le gana a clonar.
6. Reutilizar no autoriza refactorizar: lo malo que encuentres va a `RISKS`.

### 2.3 — Gate antes de la Stage 3

No presentes la spec hasta que el Reuse Inventory tenga evidencia real `archivo:línea`, cada
paso esté etiquetado, cada `CREATE` justificado y cada librería verificada.

---

# Stage 3 — Revisión con el usuario

Presenta un resumen de la spec que **empieza por el Reuse Inventory** y deja cualquier
dependencia nueva como propuesta explícita.

**PARA AQUÍ.** Espera a que el usuario apruebe la spec o pida cambios. No llames al agente de
código hasta que diga "aprobado" o algo equivalente.

---

# Stage 4 — Implementación

Con la spec aprobada, llama a `coding-agent` con la ruta de la spec y espera su resumen. El
frontend sigue la **Regla de frontend**.

Después, `testing-agent` con la misma spec: tests unitarios de todo lo nuevo y de integración
para el feature.

---

# Stage 4.5 — Revisión de código y arquitectura

**No te saltes esta etapa.** Llama a `ai-code-reviewer` sobre `git diff HEAD`, contra la spec y
las reglas de `.claude/CLAUDE.md` del proyecto (si existe) y `~/.claude/sdd/CONSTITUTION.md`.
Valores fijos en el código, lógica de más o desvíos del plan se corrigen (tú o `coding-agent`
con instrucciones concretas). Si hay varios caminos válidos y ninguno es claramente mejor,
pregunta al usuario.

### Revisión Ponytail — después del `ai-code-reviewer`

1. Con las correcciones aplicadas, invoca el skill `ponytail:ponytail-review` sobre el diff de
   la task, en el hilo principal.
2. Todo hallazgo **Must fix** se corrige antes de la Stage 5 y se vuelven a correr las pruebas
   afectadas. Los demás van al resumen final para que decida el usuario.
3. **Prioridad:** si Ponytail propone quitar algo que exigen la arquitectura del proyecto, su
   `CLAUDE.md`, `~/.claude/sdd/CONSTITUTION.md` o la spec aprobada, gana el proyecto y la
   discrepancia se anota en el resumen.

**Modo paralelo:** verifica que solo se tocaron los archivos permitidos para el workstream. Si
se tocó otro, avisa de inmediato y no sigas al commit.

---

# Stage 5 — Actualizar el PRD

Marca la task como `[x]` con un resumen de la implementación y, si era la última, la Phase como
**✅ COMPLETED**. En modo paralelo, actualiza también el estado del workstream en el plan de
integración.

Sin commit automático: deja los cambios en staging y pregunta.

- **Antes de proponer el commit:** `git diff --cached --stat`. Si pasa de **400 líneas** (sin
  lockfiles ni generados), dilo y propón cómo partirlo en PRs que se sostengan solos. Recuerda al
  usuario que el PR **no se mergea sin la aprobación de otra persona** y que el CI debe quedar verde.

---

# Stage 6 — Tablero (opcional)

Si el proyecto usa tablero, mueve el ticket a "terminado" (o el estado equivalente de revisión).
Es el cierre del par que abrió la Stage 1.2: si el ticket sigue en "por hacer", esa etapa se
saltó — dilo, no lo tapes moviéndolo directo al final.
