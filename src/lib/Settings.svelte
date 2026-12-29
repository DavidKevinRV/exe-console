<script>
  import { onMount } from 'svelte'
  import { t } from './ui.svelte.js'
  import { ask } from './confirm.svelte.js'

  let { sessions, call, onchange } = $props()

  let cfg = $state(null)
  let agents = $state([]) // [{ name, command }] mientras se edita
  let relayAt = $state(0)
  let sound = $state(null)
  let error = $state('')
  let saved = $state(false)
  let busy = $state(false)

  // shortcut: el comando se parte por espacios, sin comillas; si hace falta un argumento con espacios, edita config.json
  const toRows = (a) => Object.entries(a).map(([name, argv]) => ({ name, command: argv.join(' ') }))
  const toAgents = (rows) => Object.fromEntries(rows.map((r) => [r.name.trim(), r.command.trim().split(/\s+/).filter(Boolean)]))

  async function load() {
    try {
      const res = await fetch('/api/settings')
      cfg = await res.json()
      if (!res.ok) throw new Error(cfg.error)
      agents = toRows(cfg.agents)
      relayAt = cfg.relayAt
      sound = cfg.sound
    } catch (e) {
      error = t('No se pudo leer la configuración: {e}', { e: e.message })
    }
  }

  async function run(fn) {
    busy = true
    error = ''
    saved = false
    try {
      await fn()
      await load()
      onchange()
      saved = true
    } catch (e) {
      error = e.message
    } finally {
      busy = false
    }
  }

  const save = () => run(() => call('PUT', '/api/settings', { agents: toAgents(agents), relayAt: Number(relayAt), sound }))
  const removeRepo = async (repo) =>
    (await ask({ title: t('¿Quitar {repo} de la consola? No se borra la carpeta.', { repo }), action: t('Quitar') })) &&
    run(() => call('DELETE', '/api/repos', { repo }))
  const live = (repo) => sessions.some((s) => s.repo === repo && s.alive)

  onMount(load)
</script>

<section class="settings" aria-label="Settings">
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  {#if cfg}
    <h3 class="group-title">{t('Configuración')}</h3>
    <div class="group">
      <div class="row"><span class="label">{t('Proyecto principal')}</span><span class="value mono">{cfg.project}</span></div>
      <div class="row"><span class="label">Python</span><span class="value mono">{cfg.python}</span></div>
      <div class="row"><span class="label">{t('Acceso remoto')}</span>
        <span class="value mono">{cfg.remote ? `${cfg.remote.host} · ${cfg.remote.user}` : t('Solo loopback')}</span></div>
    </div>
    <p class="group-hint">{t('Se cambian en')} <code>config.json</code> {t('y requieren reiniciar el servidor.')}</p>

    <h3 class="group-title">{t('Repos agregados')} <span class="n">{cfg.repos.length}</span></h3>
    <ul class="group">
      {#each cfg.repos as r (r)}
        <li class="row">
          <span class="value mono path" title={r}>{r}</span>
          <button class="btn sm ghost" disabled={busy || live(r)} title={t(live(r) ? 'Cierra antes sus sesiones' : 'Quitar de la consola')}
            onclick={() => removeRepo(r)}>{t('Quitar')}</button>
        </li>
      {:else}
        <li class="row muted">{t('Solo el proyecto principal.')}</li>
      {/each}
    </ul>
    <p class="group-hint">{t('Quitar un repo no borra la carpeta.')}</p>

    <h3 class="group-title">{t('Agentes')}</h3>
    <ul class="group">
      {#each agents as a, i}
        <li class="row">
          <input class="field name" bind:value={a.name} placeholder={t('nombre')} aria-label={t('Nombre del agente')} />
          <input class="field mono value" bind:value={a.command} placeholder={t('comando y argumentos')} aria-label={t('Comando de {name}', { name: a.name })} />
          <button class="btn sm ghost" aria-label={t('Quitar {name}', { name: a.name })} title={t('Quitar')} onclick={() => agents.splice(i, 1)}>×</button>
        </li>
      {/each}
      <li class="row"><button class="btn sm ghost add" onclick={() => agents.push({ name: '', command: '' })}>{t('+ Agente')}</button></li>
    </ul>
    <p class="group-hint">{t('Cada agente abre una terminal con este comando, con tus permisos.')} <code>chat</code> {t('es fijo.')}</p>

    <h3 class="group-title">{t('Relevo de contexto')}</h3>
    <div class="group">
      <label class="row">
        <span class="value">{t('Tokens antes de relevar un chat')}</span>
        <input class="field relay mono" type="number" min="50000" max="1000000" step="10000" bind:value={relayAt} />
      </label>
    </div>
    <p class="group-hint">{t('Aplica a los chats nuevos.')}</p>

    <h3 class="group-title">{t('Sonidos')}</h3>
    <div class="group">
      <label class="row">
        <span class="value">{t('Perfil de sonido')}</span>
        <select bind:value={sound}>
          <option value={null}>{t('Sin sonido')}</option>
          <option value="terminal">Terminal</option>
          <option value="walnut">Walnut</option>
        </select>
      </label>
    </div>
    <p class="group-hint">{t('Suena en la Mac cuando Claude necesita tu respuesta, termina o se bloquea.')}</p>

    <div class="actions">
      {#if saved}<span class="muted" role="status">{t('Guardado en config.json')}</span>{/if}
      <button class="btn primary" disabled={busy} onclick={save}>{t('Guardar')}</button>
    </div>
  {:else if !error}
    <p class="muted" role="status">{t('Leyendo…')}</p>
  {/if}
</section>

<style>
  .path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .name { flex: none; width: 120px; }
  .add { margin-left: -6px; }
  .relay { flex: none; width: 130px; text-align: right; }
  /* Guardar siempre a la vista al fondo del panel */
  .actions { position: sticky; bottom: -18px; display: flex; align-items: center; justify-content: flex-end; gap: 12px;
    margin: 0 -18px -18px; padding: 12px 18px; border-top: 1px solid var(--border); background: var(--bg); }
  .error { margin: 0 0 14px; color: var(--alert); }
</style>
