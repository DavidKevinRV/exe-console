<script>
  import Chip from './Chip.svelte'
  import { md } from './md.js'
  import { FEATURE_STEPS, label, openNotes } from './states.js'
  import { locale, t } from './ui.svelte.js'

  let { feature, hasSession, send, call, onchange } = $props()

  const TABS = ['Resumen', 'Plan', 'Notas', 'Historial']
  let tab = $state(feature.phases.length ? 'Plan' : 'Resumen')
  let scope = $state('feature')
  let kind = $state('anotacion')
  let text = $state('')
  let saving = $state(false)
  let noteError = $state('')

  // el camino rápido no pasa por el PRD
  let steps = $derived(feature.mode === 'quick' ? FEATURE_STEPS.filter((s) => !s.includes('prd')) : FEATURE_STEPS)
  let step = $derived(steps.indexOf(feature.state))
  let open = $derived(openNotes(feature))
  let notes = $derived([...feature.notes].sort((a, b) => (a.state === 'abierta' ? 0 : 1) - (b.state === 'abierta' ? 0 : 1) || b.id - a.id))
  let scopes = $derived([
    ['feature', t('Todo el feature')],
    ...feature.phases.flatMap((p) => [[p.id, `Phase ${p.id}`], ...p.tasks.map((task) => [task.id, `Task ${task.id}`])]),
  ])
  let command = $derived(
    feature.mode === 'prd' && ['prd_ready', 'in_progress'].includes(feature.state) ? `/exe ${feature.feature}` : null,
  )

  const base = $derived(`/api/features/${encodeURIComponent(feature.feature)}/notes`)

  function annotate(target) {
    scope = target
    tab = 'Notas'
  }

  async function addNote(event) {
    event.preventDefault()
    if (!text.trim()) return
    saving = true
    noteError = ''
    try {
      await call('POST', base, { scope, kind, text })
      text = ''
      onchange()
    } catch (e) {
      noteError = e.message
    } finally {
      saving = false
    }
  }

  async function closeNote(id, state) {
    await call('POST', `${base}/${id}`, { state }).catch((e) => (noteError = e.message))
    onchange()
  }

  const when = (iso) => new Date(iso).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })
  const KIND = { anotacion: 'Anotación', mejora: 'Mejora', cambio: 'Cambio' }
  const STATE = { abierta: 'Abierta', aplicada: 'Aplicada', descartada: 'Descartada' }
  const scopeLabel = (s) => (s === 'feature' ? 'Feature' : s.includes('.') ? `Task ${s}` : `Phase ${s}`)
</script>

<header class="head">
  <div class="title">
    <h2 title={feature.feature}>{feature.feature}</h2>
    <span class="mode">{feature.mode === 'prd' ? 'PRD' : t('Rápido')}</span>
    {#if feature.ticket}<span class="mono muted ticket">{feature.ticket}</span>{/if}
  </div>

  <ol class="steps" aria-label={t('Estado del feature')}>
    {#each steps as s, i}
      <li class:past={i < step} class:now={i === step} aria-current={i === step ? 'step' : undefined}>
        {label('feature', s)}
      </li>
    {/each}
  </ol>

  {#if command}
    <button class="btn primary" disabled={!hasSession} onclick={() => send(command, true)}
      title={t(hasSession ? 'Lo escribe en la consola y lo envía' : 'Abre una sesión primero')}>
      <span>{t(feature.state === 'prd_ready' ? 'Ejecutar' : 'Siguiente Phase')}</span> <span class="mono cmd">{command}</span>
    </button>
  {/if}
</header>

<div class="tabs" role="tablist">
  {#each TABS as name}
    <button role="tab" aria-selected={tab === name} onclick={() => (tab = name)}>
      {t(name)}{#if name === 'Notas' && open.length}<span class="count">{open.length}</span>{/if}
    </button>
  {/each}
</div>

<div class="body" role="tabpanel">
  {#if tab === 'Resumen'}
    {#if feature.summary}
      <p class="summary">{@html md(feature.summary)}</p>
    {:else}
      <p class="muted">{t('Sin resumen todavía.')}</p>
    {/if}
    {#if feature.goals.length}
      <h3>{t('Qué se va a hacer')}</h3>
      <ul>{#each feature.goals as g}<li>{@html md(g)}</li>{/each}</ul>
    {/if}
    {#if feature.non_goals.length}
      <h3>{t('Qué no')}</h3>
      <ul class="muted">{#each feature.non_goals as g}<li>{@html md(g)}</li>{/each}</ul>
    {/if}
    {#if feature.prd}<p class="mono muted path">{feature.prd}</p>{/if}

  {:else if tab === 'Plan'}
    {#each feature.phases as phase (phase.id)}
      {@const done = phase.tasks.filter((t) => t.state === 'done').length}
      <details class="phase" open={phase.state !== 'completed'}>
        <summary>
          <span class="id">Phase {phase.id}</span>
          <span class="ptitle">{@html md(phase.title)}</span>
          {#if feature.mode === 'prd'}<Chip kind="phase" state={phase.state} />{/if}
        </summary>
        <div class="progress" aria-label={t('{done} de {total} tasks hechas', { done, total: phase.tasks.length })}>
          <span class="bar"><span style:transform="scaleX({phase.tasks.length ? done / phase.tasks.length : 0})"></span></span>
          <span class="muted">{done}/{phase.tasks.length}</span>
          {#if phase.ticket}<span class="mono muted">{phase.ticket}</span>{/if}
          {#if phase.parallel_groups !== 'none'}<span class="parallel" title={t('Grupos paralelos')}>∥ {phase.parallel_groups}</span>{/if}
        </div>
        {#each phase.tasks as task (task.id)}
          {@const taskNotes = openNotes(feature, task.id)}
          <details class="task">
            <summary>
              <span class="id mono">{task.id}</span>
              <span class="ttitle">{@html md(task.title)}</span>
              {#if taskNotes.length}<span class="count" title={t('Notas abiertas')}>{taskNotes.length}</span>{/if}
              <Chip kind="task" state={task.state} />
            </summary>
            <dl>
              <dt>{t('Qué')}</dt><dd>{@html md(task.title)}</dd>
              {#if task.files.length}<dt>{t('Archivos')}</dt><dd>{#each task.files as file}<span class="file">{@html md(file)}</span>{/each}</dd>{/if}
              {#if task.depends_on.length}<dt>{t('Depende de')}</dt><dd class="mono">{task.depends_on.join(', ')}</dd>{/if}
              {#if task.spec}<dt>Spec</dt><dd class="mono">{task.spec}{#if task.review_rounds} · {t(task.review_rounds > 1 ? '{n} rounds de revisión' : '{n} round de revisión', { n: task.review_rounds })}{/if}</dd>{/if}
              {#if task.summary}<dt>{t('Hecho')}</dt><dd>{@html md(task.summary)}</dd>{/if}
              {#each taskNotes as n}<dt>{t('Nota #{id}', { id: n.id })}</dt><dd>{n.text}</dd>{/each}
            </dl>
            <button class="btn ghost" onclick={() => annotate(task.id)}>{t('Anotar esta task')}</button>
          </details>
        {/each}
      </details>
    {:else}
      <p class="muted">{t('Las Phases aparecen cuando el PRD queda guardado.')}</p>
    {/each}

  {:else if tab === 'Notas'}
    <form class="composer" onsubmit={addNote}>
      <textarea bind:value={text} rows="3" placeholder={t('Una mejora, una corrección o algo que el agente debe tener en cuenta…')}
        aria-label={t('Texto de la nota')}></textarea>
      <div class="row">
        <select bind:value={scope} aria-label={t('Sobre qué')}>
          {#each scopes as [value, name]}<option {value}>{name}</option>{/each}
        </select>
        <select bind:value={kind} aria-label={t('Tipo')}>
          {#each Object.entries(KIND) as [value, name]}<option {value}>{t(name)}</option>{/each}
        </select>
        <button class="btn primary" disabled={saving || !text.trim()}>{t('Guardar')}</button>
      </div>
      {#if kind === 'cambio'}<p class="hint">{t('Un cambio sobre trabajo ya hecho no se aplica solo:')} <code>/exe</code> {t('te pregunta antes de reabrirlo.')}</p>{/if}
      {#if noteError}<p class="err" role="alert">{noteError}</p>{/if}
    </form>

    {#each notes as n (n.id)}
      <article class="note" class:closed={n.state !== 'abierta'}>
        <header>
          <span class="mono">#{n.id}</span>
          <span>{scopeLabel(n.scope)}</span>
          <span class="kind" data-kind={n.kind}>{t(KIND[n.kind] ?? n.kind)}</span>
          <span class="muted date">{when(n.at)}</span>
        </header>
        <p>{n.text}</p>
        {#if n.state === 'abierta'}
          <div class="row">
            <button class="btn ghost" onclick={() => closeNote(n.id, 'aplicada')}>{t('Marcar aplicada')}</button>
            <button class="btn ghost" onclick={() => closeNote(n.id, 'descartada')}>{t('Descartar')}</button>
          </div>
        {:else}
          <span class="muted state">{t(STATE[n.state] ?? n.state)}</span>
        {/if}
      </article>
    {:else}
      <p class="muted">{t('Sin notas. Lo que escribas aquí lo lee')} <code>/exe</code> {t('antes de redactar cada spec.')}</p>
    {/each}

  {:else}
    <ol class="history">
      {#each feature.history.toReversed() as e}
        <li>
          <span class="muted date">{when(e.at)}</span>
          <span><strong>{e.target}</strong> {e.from_state ?? '∅'} → {e.to_state}</span>
          {#if e.reason}<span class="muted reason">{e.reason}</span>{/if}
        </li>
      {/each}
    </ol>
  {/if}
</div>

<style>
  .head { padding: 20px 18px 16px; display: flex; flex-direction: column; gap: 12px; align-items: flex-start; }
  .title { display: flex; align-items: baseline; gap: 10px; max-width: 100%; }
  h2 { margin: 0; font-size: 17px; letter-spacing: -0.015em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .ticket { white-space: nowrap; flex: none; }
  .head .btn { max-width: 100%; }
  .cmd { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .mode { font-size: 11px; padding: 1px 7px; border: 1px solid var(--border); border-radius: 5px; color: var(--muted); flex: none; }

  .steps { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 0; padding: 0; list-style: none; font-size: 12px; color: var(--faint); }
  .steps li { display: flex; align-items: center; gap: 6px; transition: color 200ms ease; }
  .steps li::before { content: ''; width: 7px; height: 7px; border-radius: 50%; border: 1.5px solid currentColor; transition: background-color 200ms ease; }
  .steps .past { color: var(--muted); }
  .steps .past::before { background: currentColor; }
  .steps .now { color: var(--accent); font-weight: 600; }
  .steps .now::before { background: currentColor; }

  .tabs { overflow-x: auto; display: flex; gap: 2px; padding: 0 12px; border-bottom: 1px solid var(--border); position: sticky; top: 0; background: var(--surface); z-index: 1; }
  .tabs button { display: flex; align-items: center; gap: 6px; padding: 8px; border: 0; background: none; color: var(--muted); cursor: pointer; border-bottom: 2px solid transparent; margin-bottom: -1px; }
  .tabs button[aria-selected='true'] { color: var(--text); border-bottom-color: var(--accent); }
  .tabs button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; border-radius: 4px; }
  .count { min-width: 17px; padding: 0 5px; border-radius: 9px; background: var(--accent); color: var(--on-accent); font-size: 11px; font-weight: 700; text-align: center; line-height: 17px; flex: none; }

  .body { padding: 16px 18px 40px; overflow-wrap: anywhere; }
  .summary { white-space: pre-line; margin: 0; }
  h3 { margin: 20px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); font-weight: 600; }
  ul { margin: 0; padding-left: 18px; }
  li + li { margin-top: 4px; }
  .path { margin-top: 20px; }

  details > summary { list-style: none; cursor: pointer; }
  details > summary::-webkit-details-marker { display: none; }
  .phase { overflow: hidden; border: 1px solid var(--border); border-radius: 10px; margin-bottom: 10px; background: var(--bg); }
  .phase > summary { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; }
  .id { color: var(--muted); flex: none; font-size: 12px; }
  .ptitle { flex: 1; min-width: 0; font-weight: 600; }
  .progress { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; padding: 0 12px 10px; font-size: 12px; }
  .bar { flex: 1; min-width: 60px; height: 3px; border-radius: 2px; background: var(--border); overflow: hidden; }
  .bar span { display: block; height: 100%; background: var(--ok); transform-origin: left; transition: transform 250ms var(--ease-out); }
  .parallel { overflow-wrap: anywhere; min-width: 0; color: var(--review); }

  .task { border-top: 1px solid var(--border); }
  .task > summary { min-height: 44px; display: flex; align-items: center; gap: 10px; padding: 8px 12px; }
  .ttitle { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: var(--task-wrap, nowrap); }
  .task[open] > summary .ttitle { white-space: normal; overflow-wrap: anywhere; }
  @media (hover: hover) and (pointer: fine) {
    .task > summary:hover, .phase > summary:hover { background: var(--surface); }
  }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 6px 14px; margin: 0; padding: 4px 12px 8px; }
  dt { color: var(--muted); font-size: 12px; padding-top: 1px; }
  dd { margin: 0; min-width: 0; }
  .file { display: block; }
  .task > .btn { margin: 0 6px 8px; }

  .composer { display: flex; flex-direction: column; gap: 8px; margin-bottom: 18px; }
  textarea { width: 100%; resize: vertical; padding: 9px 11px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg); }
  select { height: 28px; padding: 0 6px; border: 1px solid var(--border); border-radius: 7px; background: var(--raised); min-width: 0; }
  .row { display: flex; gap: 8px; flex-wrap: wrap; }
  .row .primary { margin-left: auto; }
  .hint, .err { margin: 0; font-size: 12px; color: var(--muted); }
  .err { color: var(--alert); }

  .note {
    padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; margin-bottom: 8px; background: var(--bg);
    transition: opacity 200ms var(--ease-out), transform 200ms var(--ease-out);
    @starting-style { opacity: 0; transform: translateY(6px); }
  }
  .note.closed { opacity: 0.55; }
  .note header { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; font-size: 12px; }
  .note p { margin: 6px 0; white-space: pre-wrap; }
  .kind { text-transform: capitalize; color: var(--muted); }
  .kind[data-kind='cambio'] { color: var(--wait); }
  .date { margin-left: auto; }
  .state { font-size: 12px; text-transform: capitalize; }
  .note .row { margin-left: -10px; }

  .history { list-style: none; margin: 0; padding: 0; font-size: 12.5px; }
  .history li { display: grid; grid-template-columns: 1fr; gap: 1px; padding: 7px 0; border-bottom: 1px solid var(--border); margin: 0; }
  .history .date { margin: 0; font-size: 11.5px; }
  .reason { font-style: italic; }

  @media (prefers-reduced-motion: reduce) {
    .note { @starting-style { transform: none; } }
    .bar span { transition: none; }
  }
</style>
