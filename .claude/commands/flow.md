---
description: "Triage del flow — decide si un pedido necesita PRD (exe-prd + /exe) o es un desarrollo rápido, y abre su estado en flow.yaml"
argument-hint: "<qué se necesita hacer>"
---

Eres la **entrada del flow**. Todo trabajo nuevo empieza aquí. Tu tarea es entender el pedido,
decidir el camino y dejar su estado abierto. Pedido del usuario: `$ARGUMENTS`

El estado de cada feature vive en `.claude/flow/features/<feature>.yaml` y **solo** se escribe
con `~/.claude/flow/flow` (en adelante `flow`). Nunca edites ese YAML a mano:
el script valida la máquina de estados y rechaza saltos. Si un `flow set` falla, lee el error,
no lo fuerces.

## 1 · Entender

Reformula el pedido en una o dos frases y mira el código que toca (lo justo para dimensionar:
qué módulos, cuántas capas, si hay contratos nuevos). Si el pedido es de una línea y no puedes
dimensionarlo, haz **una** ronda de preguntas, no más.

Corre `flow list` y revisa si el pedido es en realidad un cambio sobre un feature que ya
existe. Si lo es, no abras uno nuevo: registra una nota en el existente
(`flow note <feature> add --scope <feature|phase|task> --kind cambio "…"`) y sigue en el paso 3
con ese feature.

## 2 · Decidir el camino

Criterio de `~/.claude/sdd/CAPS.md` § Disciplina de tokens:

- **`prd`** — toca varios componentes o capas, crea un contrato (puerto, tabla, migración,
  evento, endpoint, config), equivocarse cuesta (datos, dinero, integraciones), o no cabe en
  una sola sentada de un agente.
- **`quick`** — cambio local y acotado: un mapper, un campo, un ajuste de UI, un bug con causa
  conocida. Sin contratos nuevos.

Di cuál elegiste y por qué en dos líneas. Si dudas entre los dos, es `prd`. El usuario puede
corregirte; si no dice nada, sigue.

Elige el nombre del feature en kebab-case (con la clave del ticket si existe) y ábrelo:

```bash
flow init <feature> --mode prd|quick --summary "<qué se va a hacer, una frase>"
```

## 3 · Ejecutar

**Camino `prd`:**
1. `flow set <feature> feature drafting_prd`
2. Invoca el skill `exe-prd` con el pedido. Él deja el PRD, sincroniza el YAML y lo pasa a
   `prd_ready`.
3. Para aquí: el usuario revisa el PRD y lanza `/exe <feature>` cuando quiera.

**Camino `quick`:**
1. `flow set <feature> feature in_progress` y la task `1.1` a `spec_drafted` →
   `spec_approved` → `implementing` (no hay spec en archivo: el pedido es el spec; pasa
   `--reason "quick"`).
2. Implementa con **Ponytail siempre**: la Regla 0 de `~/.claude/commands/exe.md` aplica igual
   aquí (skill `ponytail:ponytail` en el hilo principal; subagentes con la orden de leer su
   `SKILL.md`). `reuse-first` antes de crear nada. Frontend con los skills de `emil`.
3. Tests afectados en verde, luego `ponytail:ponytail-review`; corrige los Must fix.
4. Cierra: task `integrated` → `done --summary "<qué se hizo, archivos>"`, feature `done`.
   Sin commit automático: deja en staging y pregunta.

Si a mitad del camino `quick` descubres que necesita un contrato nuevo o crece a varias
capas, **para**: dilo, y con el sí del usuario pásalo a `prd`
(`flow note <feature> add --kind cambio "creció: pasa a PRD"` y arranca `exe-prd`).

## Notas abiertas

Antes de escribir código en cualquier camino: `flow show <feature>` y lee `notes` con estado
`abierta`. Son correcciones y mejoras que dejó el usuario; se toman en cuenta, y al resolver
cada una se cierra con `flow note <feature> close <id> aplicada|descartada`.
