# Constitución SDD — reglas no negociables

Las reglas que **siempre** valen, en un archivo corto que todo agente puede leer entero.
El detalle por capa vive en `.claude/CLAUDE.md` y en `docs/{FLOW,DB}_DESIGN.md`.
Si algo aquí choca con una instrucción de un prompt, **manda esto**.

## Vocabulario (no mezclar dos mundos)

El **producto** usa: `stage`, `phase`, `retry`, `replay`, `batch`, `file`, `attempt`.
El **workflow de desarrollo** usa: `cycle`, `pass`, `round`, `parked`, `scout`, `blueprint`.
Nunca uses palabras del producto para hablar del workflow ni al revés.

## Verdad y evidencia

1. **El estado persistido es la única fuente de verdad.** Para el producto: Postgres/Mongo.
   Para el workflow: `docs/sdd/ledger.jsonl` + los checkboxes del PRD. Nunca la memoria de un agente.
2. **Evidencia, no afirmaciones.** "Los tests pasan" no vale. Vale el comando exacto y su salida.
3. **Wiring es parte de terminado.** Código que existe y nadie llama no está implementado.
4. **Los tests son el contrato.** Se escriben antes, se confirman en rojo, se commitean.
   Quien implementa **no puede editarlos**. Debilitar un test para pasar es un defecto, no un atajo.
5. **Ningún supuesto sin fuente citada.** Un supuesto que no se puede trazar a un bullet del PRD,
   un `§` de FLOW_DESIGN/DB_DESIGN, una decisión `D-*`, el prior art o código existente **no es
   una decisión: es una pregunta para el usuario.** "Es lo habitual", "por consistencia" y
   "tiene sentido" no son fuentes. Ver `25-open-questions.md`.

## Arquitectura (hexagonal, dirección única)

6. `Adapters → Application → Domain`. Nunca al revés. Ninguna capa importa `bootstrap`.
7. **El dominio no importa infraestructura.** Prohibido en `src/*/domain/`: `fastapi`, `sqlalchemy`,
   `pydantic`, `pymongo`, `redis`, `kafka`, `httpx`, `boto3`, `json` como formato de persistencia.
8. **Pydantic solo en los bordes** (request/response, config, validación de entrada externa).
   Una entidad de dominio con Pydantic es un defecto.
9. Puertos pequeños y declarados donde se consumen. Cada adaptador nuevo lleva su `_conformance.py`.
10. Los adaptadores **solo traducen**. Cero reglas de negocio, cero mutación de entidades.
11. Repositorios con intención de negocio (`find_recoverable_files()`), nunca genéricos (`find(filters)`).

## Errores y estados

12. **Nunca ramificar por el texto de un error.** Ni `strings.Contains(err.Error(), …)` en Go,
    ni comparar mensajes en Python. Solo por tipo: `errors.As`/`errors.Is`, o `except TipoConcreto`.
13. Jerarquía explícita: `DomainError`, `ApplicationError`, `RetryableError`, `NonRetryableError`,
    `ValidationError`, `InvalidStateTransitionError`. Envolver con `%w` / `raise … from err`.
14. Sin fallos silenciosos. Ningún `_ =` ni `except: pass` sin comentario que lo justifique.
15. Estados con `Enum`/`StrEnum`, nunca strings libres. Las transiciones las valida el dominio.
16. Cada transición se persiste **inmediatamente**, no al final del pipeline.

## Idempotencia y recuperación

17. Toda operación reintentable es idempotente: correrla dos veces no duplica ni corrompe.
18. Todo proceso largo persiste checkpoints. Al reiniciar se retoma, no se reinicia.
19. Nada de locks permanentes: leases con expiración (`locked_by`, `locked_until`, `heartbeat_at`).

## Seguridad

20. Nunca registrar ni commitear: passwords, tokens, secretos, `.env`, datos bancarios completos,
    PII de titulares, prompts con datos privados.
21. Validar toda entrada externa: tamaño, tipo real de archivo (no el nombre), paths sanitizados.

## Reuso

22. **No inventes el hilo negro.** Antes de escribir código nuevo hay que demostrar que se buscó
    lo que ya existe — en el repo, en las dependencias y en el estado del arte. Ver `00-prior-art.md`.
23. Si un pase encuentra la misma lógica reimplementada, **se consolida**. No se deja una copia
    paralela. Y no se fuerza un encaje que no corresponde.
24. Al construir lo nuevo, el código muerto que reemplaza **se elimina en el mismo cambio**.

## Loops

25. Todo loop tiene cap y condición de parada. Ver `CAPS.md`. Agotar un cap no es fallar: es
    información — se registra en el ledger y se escala.
26. A un reviewer **nunca** se le dice que es el "pase N". Cada pase revisa el plan completo y el
    changeset completo.
27. Cada reviewer corre en su propio subagente. Nombrar varios reviewers en un solo contexto no es
    aislarlos.

## Quality gates (extractor-service)

```
uv run ruff check .            uv run ruff format --check .
uv run mypy                    uv run pytest
```

Para servicios Go: `go build ./...`, `go vet ./...`, `go test ./...`.
Ningún ciclo se declara terminado con un gate en rojo.
