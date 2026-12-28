<script>
  import { FONTS, LANGS, THEMES, t, ui } from './ui.svelte.js'

  const THEME = { system: 'Sistema', dark: 'Oscuro', light: 'Claro' }
  const FONT = { system: 'Sistema', rounded: 'Redondeada', serif: 'Serif', mono: 'Monoespaciada' }
  const LANG = { es: 'Español', en: 'English' } // cada idioma se nombra en sí mismo
</script>

<section aria-label={t('Apariencia')}>
  <h3 class="group-title">{t('Tema')}</h3>
  <div class="cards" role="radiogroup" aria-label={t('Tema')}>
    {#each THEMES as value (value)}
      <label class="card">
        <input type="radio" name="theme" {value} bind:group={ui.theme} />
        <span class="preview" data-preview={value} aria-hidden="true"><span></span><span></span></span>
        {t(THEME[value])}
      </label>
    {/each}
  </div>
  <p class="group-hint">{t('«Sistema» sigue el modo claro u oscuro de macOS.')}</p>

  <h3 class="group-title">{t('Fuente')}</h3>
  <div class="cards" role="radiogroup" aria-label={t('Fuente')}>
    {#each FONTS as value (value)}
      <label class="card">
        <input type="radio" name="font" {value} bind:group={ui.font} />
        <span class="sample" data-font={value} aria-hidden="true">Aa</span>
        {t(FONT[value])}
      </label>
    {/each}
  </div>
  <p class="group-hint">{t('Fuentes de macOS: no se descarga nada. Las terminales siguen en monoespaciada.')}</p>

  <h3 class="group-title">{t('Idioma')}</h3>
  <div class="group">
    <div class="row">
      <span class="value">{t('Idioma de la interfaz')}</span>
      <div class="segmented" role="radiogroup" aria-label={t('Idioma')}>
        {#each LANGS as value (value)}
          <label lang={value}><input type="radio" name="lang" {value} bind:group={ui.lang} />{LANG[value]}</label>
        {/each}
      </div>
    </div>
  </div>
  <p class="group-hint">{t('Los mensajes que manda el servidor siguen en español.')}</p>
</section>

<style>
  input { position: absolute; opacity: 0; pointer-events: none; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 10px; }
  .card {
    position: relative; display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 10px 10px 9px;
    border: 1px solid var(--border); border-radius: 10px; background: var(--surface); color: var(--muted); cursor: pointer;
    transition: transform 160ms var(--ease-out), border-color 120ms ease, color 120ms ease;
  }
  .card:active { transform: scale(0.98); }
  .card:has(:checked) { border-color: var(--accent); color: var(--text); box-shadow: 0 0 0 1px var(--accent); }
  .card:has(:focus-visible), .segmented label:has(:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
  @media (hover: hover) and (pointer: fine) { .card:hover:not(:has(:checked)) { color: var(--text); border-color: var(--faint); } }

  /* miniatura de la ventana con cada tema; «Sistema» mitad y mitad */
  .preview { display: flex; width: 100%; height: 54px; overflow: hidden; border-radius: 6px; border: 1px solid var(--border); }
  .preview span { flex: 1; }
  .preview[data-preview=dark] span, .preview[data-preview=system] span:first-child { background: linear-gradient(#15171c 0 26%, #0d0e10 26%); }
  .preview[data-preview=light] span, .preview[data-preview=system] span:last-child { background: linear-gradient(#f3f1ec 0 26%, #fbfaf7 26%); }
  .preview[data-preview=dark] span:first-child { flex: 0 0 34%; background: #15171c; border-right: 1px solid #2c3038; }
  .preview[data-preview=light] span:first-child { flex: 0 0 34%; background: #f3f1ec; border-right: 1px solid #e2ddd3; }

  .sample { display: grid; place-items: center; width: 100%; height: 54px; border-radius: 6px; background: var(--raised); color: var(--text); font-size: 24px; }
  .sample[data-font=system] { font-family: var(--font-system); }
  .sample[data-font=rounded] { font-family: var(--font-rounded); }
  .sample[data-font=serif] { font-family: var(--font-serif); }
  .sample[data-font=mono] { font-family: var(--mono); font-size: 21px; }

  .segmented { display: inline-flex; flex: none; padding: 2px; border-radius: 8px; background: var(--raised); }
  .segmented label {
    position: relative; padding: 4px 12px; border-radius: 6px; color: var(--muted); cursor: pointer; font-size: 12.5px;
    transition: background-color 120ms ease, color 120ms ease;
  }
  .segmented label:has(:checked) { background: var(--bg); color: var(--text); box-shadow: 0 1px 2px #0003; }
</style>
