<script>
  let { name, size = 18 } = $props()
  const paths = {
    folder: 'M2 7V5a1 1 0 0 1 1-1h6l3 3h9a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z',
    shell: 'm4 5 7 7-7 7 M13 19h7',
    chat: 'M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-6 4V6a2 2 0 0 1 2-2Z M8 9h8 M8 13h5',
    claude: 'M12 2v20M2 12h20M7 3l10 18M3 7l18 10M3 17 21 7M7 21 17 3',
    gemini: 'M12 2Q13 11 22 12Q13 13 12 22Q11 13 2 12Q11 11 12 2Z',
    arrow: 'M5 12h14m-6-6 6 6-6 6',
    settings: 'M4 6h9m4 0h3M4 12h3m4 0h9M4 18h11m4 0h1M15 4v4M9 10v4M17 16v4',
    palette: 'M12 3a9 9 0 1 0 0 18c1.1 0 1.6-.8 1.6-1.6 0-.5-.2-.8-.4-1.1-.3-.3-.4-.6-.4-1 0-.9.7-1.6 1.6-1.6H16a5 5 0 0 0 5-5c0-4.3-4-7.7-9-7.7Z M7.5 11.5h.01 M10.5 7.5h.01 M15 8h.01',
    phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z M11 18h2'
  }
</script>
<svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  <path d={paths[name] ?? paths.shell} />
</svg>
