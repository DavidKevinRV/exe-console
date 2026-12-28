<script>
  import Icon from './Icon.svelte'
  import { locale, t } from './ui.svelte.js'
  import { ask } from './confirm.svelte.js'

  let { status, call, onchange } = $props()

  let busy = $state(false)
  let error = $state('')

  const healthText = { ok: 'Activo', down: 'Caído', off: 'Sin configurar', unknown: 'Comprobando…' }
  const time = (iso) => (iso ? new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : '—')

  async function run(path) {
    busy = true
    error = ''
    try {
      onchange(await call('POST', `/api/remote/${path}`))
    } catch (e) {
      error = e.message
    } finally {
      busy = false
    }
  }

  const turnOff = async () =>
    (await ask({
      title: t('¿Desactivar el acceso remoto?'),
      message: t('Los dispositivos se desconectan hasta que vuelvas a emparejar desde la app de Mac.'),
      action: t('Desactivar'),
      danger: true,
    })) && run('off')
</script>

<section aria-label={t('Dispositivos remotos')}>
  {#if error}<p class="error" role="alert">{error}</p>{/if}

  {#if !status}
    <p class="muted" role="status">{t('Leyendo…')}</p>
  {:else if !status.remote}
    <div class="empty">
      <span class="badge"><Icon name="phone" size={20} /></span>
      <p><strong>{t('El acceso remoto no está configurado')}</strong></p>
      <p class="muted">{t('Solo entra esta Mac. Agrega')} <code>"remote": {'{'} "host", "user" {'}'}</code> {t('en')} <code>config.json</code>,
        {t('reinicia el servidor y empareja desde el menú ExeConsole → «Emparejar dispositivo móvil…».')}</p>
    </div>
  {:else}
    <h3 class="group-title">{t('Conectados')} <span class="n">{status.devices.length}</span></h3>
    <ul class="group">
      {#each status.devices as d (d.id)}
        <li class="row">
          <span class="badge"><Icon name="phone" size={16} /></span>
          <span class="value">
            <span class="name">{d.name ?? d.id}</span>
            <span class="sub mono" title={d.agent}>{d.name ? `${d.id} · ` : ''}{t('desde {at}', { at: time(d.since) })}</span>
          </span>
          {#if d.connections > 1}<span class="pill">{t('{n} conexiones', { n: d.connections })}</span>{/if}
        </li>
      {:else}
        <li class="row muted">{t('Ningún dispositivo conectado.')}</li>
      {/each}
    </ul>
    <p class="group-hint">{t('Para agregar otro: menú ExeConsole → «Emparejar dispositivo móvil…».')}</p>

    <h3 class="group-title">{t('Acceso remoto')}</h3>
    <div class="group">
      <div class="row">
        <span class="label">{t('Estado')}</span>
        <span class="value state">
          <span class="status-dot" data-health={status.health.state}></span>{t(healthText[status.health.state])}
          {#if status.health.error}<span class="muted mono">{status.health.error}</span>{/if}
        </span>
        <button class="btn sm" disabled={busy} onclick={() => run('check')}>{t(busy ? 'Comprobando…' : 'Comprobar')}</button>
      </div>
      <div class="row"><span class="label">Host</span><span class="value mono">{status.remote.host}</span></div>
      <div class="row"><span class="label">{t('Cuenta')}</span><span class="value mono">{status.remote.user}</span></div>
      <div class="row"><span class="label">{t('Última prueba')}</span><span class="value">{time(status.health.at)}</span></div>
    </div>
    <p class="group-hint">{t('Cada minuto la Mac recorre el mismo camino que el iPhone: Mac → Tailscale Serve → consola.')}</p>

    <div class="group">
      <div class="row">
        <span class="value">
          <span class="name">{t('Desactivar acceso remoto')}</span>
          <span class="sub">{t('Apaga')} <code>tailscale serve</code>. {t('Para volver, empareja de nuevo.')}</span>
        </span>
        <button class="btn sm danger" disabled={busy} onclick={turnOff}>{t('Desactivar')}</button>
      </div>
    </div>
  {/if}
</section>

<style>
  .name { display: block; font-weight: 550; }
  .sub { display: block; margin-top: 1px; color: var(--muted); font-size: 12px; }
  .badge { display: grid; place-items: center; flex: none; width: 30px; height: 30px; border-radius: 8px; background: var(--raised); color: var(--accent); }
  .pill { flex: none; padding: 2px 8px; border-radius: 999px; background: var(--raised); color: var(--muted); font-size: 11.5px; }
  .state { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .empty { display: grid; justify-items: center; gap: 4px; max-width: 420px; margin: 48px auto; text-align: center; }
  .empty .badge { width: 44px; height: 44px; border-radius: 12px; margin-bottom: 8px; }
  .empty p { margin: 0; line-height: 1.6; }
  .error { margin: 0 0 14px; color: var(--alert); }
</style>
