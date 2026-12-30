# exe-console

Consola local del flow `/flow` → `exe-prd` → `/exe`. Herramienta de desarrollo; no es parte de ningún producto.

## Instalación

Requisitos: macOS, Node 20+, Python 3.11+, [Claude Code](https://claude.com/claude-code) y `gh` (opcional, para PRs).

    git clone https://github.com/DavidKevinRV/exe-console.git
    cd exe-console
    npm install
    ./install.sh       # copia el flow (.claude) a ~/.claude y crea config.json
    npm run dev        # http://127.0.0.1:5199
    npm test

`install.sh` copia los comandos (`/flow`, `/exe`, `/next`, `sdd-*`), agentes, skills y `flow.py` del `.claude` de este repo a `~/.claude`, así funcionan en cualquier repo de la máquina. Para actualizar: `git pull && ./install.sh`. Nunca pisa un archivo tuyo con el mismo nombre (lo salta y avisa; `--force` lo reemplaza). Si un repo tiene su propio `.claude/commands/next.md`, Claude Code usa ese en ese repo.

- Cada repo tiene sus PRDs y terminales. Se agregan con «Abrir carpeta» (selector nativo de macOS) (quedan en `repos` de `config.json`). El menú lateral separa los **Activos** (con sesiones vivas) del resto.
- **Dispositivos** (debajo de Activos): icono de celular y un punto de salud del acceso remoto (la Mac se prueba a sí misma por `tailscale serve` cada minuto).
- **Preferencias** (ventana emergente; se abre con clic en Dispositivos, con el botón Settings o con ⌘,): pestaña *Apariencia* (tema Sistema/Oscuro/Claro, fuente del sistema/redondeada/serif/monoespaciada e idioma español/inglés; se guarda en cada navegador/app, no en `config.json`), pestaña *Dispositivos* (host, cuenta, quién está conectado, «Comprobar ahora», «Desactivar acceso remoto») y pestaña *Settings* (ver la configuración, quitar repos sin sesiones abiertas, editar los agentes y el umbral de relevo de contexto; escribe en `config.json`).
- `+ chat` abre una conversación con Claude (Agent SDK) con las preguntas como tarjetas. Corre como `claude --dangerously-skip-permissions`: ejecuta sin pedir permiso. Usa tu sesión de Claude Code: es para uso personal.
- La caja del chat muestra en gris el siguiente mensaje que sugiere Claude; Tab lo acepta.
- Los subagentes de un chat se ven como pestañas dentro de él (solo lectura) y se pueden detener.
- `/mcp` en el chat abre un panel para reconectar, activar o desactivar servidores; autenticar se hace en una terminal.
- «Chats anteriores» lista las conversaciones que Claude Code tiene guardadas del repo y permite retomarlas. La consola no guarda nada propio.
- Los chats arrancan con `opus` (el Opus más reciente de tu cuenta); los botones arriba de la caja cambian el modelo.
- La barra inferior empieza con la rama actual, su PR (con checks, review y conflictos) y el stack al que pertenece; «PRs abiertos» lista todos los del repo agrupados por stack. Usa `gh` (solo lectura); los enlaces abren GitHub en el navegador.
- La barra inferior muestra siempre chats, agentes en ejecución y, del chat activo, modelo, contexto, costo y límites del plan. Las terminales no reportan métricas.
- Textos de la UI: se escriben en español dentro de `t('…')` (`src/lib/ui.svelte.js`) y su inglés va en `src/lib/en.js`, con el texto español como clave; si falta, se ve el español. Los mensajes del servidor y la app de iOS siguen solo en español.
- `config.json` (no se versiona; parte de `config.example.json`): ruta del proyecto principal, repos y agentes que se pueden abrir. `python` es opcional: por defecto se usa el entorno que crea `install.sh`.
- El estado se lee y se escribe solo a través de `~/.claude/flow/flow.py` (los YAML viven en `<repo>/.claude/flow/features/`); la app nunca toca el YAML.
- Solo escucha en loopback y rechaza peticiones de otro origen: la terminal corre agentes con tus permisos.
- **Mis métricas** (debajo de Dispositivos): reporte diario o semanal de quien usa la consola con las fórmulas de engineering-insights (perfil Development v3). GitHub se lee de toda la org de `metrics.org` con `gh` y Jira de `metrics.jira` (`site`, `email`, `token`; los tickets asignados al dueño del token); todo solo lectura. Los botones Jr, Mid y Sr cambian la expectativa de líneas (10,500 · 11,800 · 13,800 por semana; el diario es ÷ 5) y el índice se recalcula para el nivel elegido. No entran Sonar, la complejidad (CCN) ni los bugs repetidos. El reporte se guarda 5 min; «Actualizar» lo vuelve a pedir.
- Las sesiones viven en el proceso de `npm run dev`: recargar la página no las mata, reiniciar el servidor sí.

## App de Mac

`mac/` es `ExeConsole.app`: la misma consola en una ventana propia (los enlaces a GitHub abren el navegador). El servidor no vive en la app; lo mantiene encendido un LaunchAgent, así cerrarla no mata las sesiones ni deja al iPhone sin servidor.

    # servidor siempre encendido (detén antes cualquier `npm run dev` abierto)
    cp mac/server.plist ~/Library/LaunchAgents/dev.keew.execonsole.server.plist
    launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/dev.keew.execonsole.server.plist
    # reiniciarlo (mata las sesiones): launchctl kickstart -k gui/$(id -u)/dev.keew.execonsole.server
    # log: ~/Library/Logs/exe-console.log

    # app: compilar e instalar en /Applications
    xcodebuild -project mac/ExeConsole.xcodeproj -scheme ExeConsole -configuration Release -derivedDataPath /tmp/exe-mac build
    cp -R /tmp/exe-mac/Build/Products/Release/ExeConsole.app /Applications/

El icono es el logo de la pantalla de bienvenida, dibujado por `mac/make-icon.swift` (si cambias el logo, regenera el PNG de 1024 y los tamaños de `AppIcon.appiconset`).

## iOS por Tailscale

`ios/` es una app aparte (SwiftUI + SwiftTerm) que usa las mismas sesiones que la Mac: repos, chats (preguntas, permisos, detener, modelo) y terminales. El servidor sigue escuchando solo en loopback; `tailscale serve` le pone HTTPS dentro de tu tailnet y solo entra el login de `remote.user`.

1. `config.json` → `"remote": { "host": "<tu-mac>.<tailnet>.ts.net", "user": "<tu login de Tailscale>" }` y reinicia el servidor.
2. Abre `ios/ExeConsole.xcodeproj`, elige tu equipo en Signing (Apple ID gratis: reinstalar cada 7 días), acepta el plugin de SwiftTerm y corre en tu iPhone. Tailscale debe estar activo en el iPhone.
3. En la app de Mac: menú ExeConsole → «Emparejar dispositivo móvil…». Activa `tailscale serve` (la primera vez pide permitir Serve en tu tailnet), prueba que el acceso remoto responde y muestra un QR. Escanéalo con la cámara del iPhone: abre la app ya configurada. El QR solo lleva el nombre de la Mac; el acceso lo decide tu login de Tailscale.

El menú de proyectos (Activos / Repositorios) y Settings son los mismos que en la web; en iPhone el menú es la primera pantalla, en iPad una barra lateral. Su icono sale del de Mac: `swiftc ios/make-icon.swift -o /tmp/mi && /tmp/mi mac/ExeConsole/Assets.xcassets/AppIcon.appiconset/icon_512x512@2x.png ios/ExeConsole/Assets.xcassets/AppIcon.appiconset/icon-1024.png`.

En iOS puedes consultar el resumen y el plan de cada PRD, desplegar fases y tareas y abrir un chat con el borrador de trabajo. Mantén pulsado un chat activo para ver su actividad. Las tarjetas de subagentes muestran el progreso y permiten consultar los resultados.

### Terminal en iOS

- Toca el nombre de la sesión para cambiar de terminal. El botón del teclado lo oculta o lo muestra. Desde el menú de opciones puedes buscar, copiar, pegar, abrir los ajustes o entrar a pantalla completa.
- Toca Ctrl o Alt para modificar la tecla siguiente. Un doble toque bloquea el modificador hasta volver a tocarlo. Mantén una flecha pulsada para repetir.
- Desliza sobre la barra de teclas para cambiar entre Inicio, Atajos, Mover, Símbolos, Fn y Comandos. La flecha hacia abajo de la barra activa el modo compacto y los puntos suspensivos lo expanden.
- En Ajustes → Teclado y terminal puedes cambiar el tamaño del texto, la respuesta háptica y seis comandos rápidos. Tocar un comando inserta el texto sin enviar Intro. La app pide confirmación antes de pegar varias líneas desde el portapapeles.
- Para comprobar las secuencias de teclado ejecuta `swiftc ios/ExeConsole/Terminal/TerminalKeys.swift ios/Tests/TerminalKeysTest.swift -o /tmp/exe-key-test && /tmp/exe-key-test`.

### Widgets de iOS

Firma ExeConsole y ConsoleWidgets con el mismo equipo. Abre la app una vez con la Mac vinculada para guardar la conexión en el llavero compartido. En la pantalla de inicio mantén pulsado un espacio vacío y elige Editar → Añadir widget → exe.

- **Chats activos** reúne los chats de todos los repositorios y da prioridad a los que esperan respuesta. Toca una fila para abrirla.
- **Acceso al chat** crea un chat en el proyecto principal. Mantén pulsado el widget y elige Editar widget para seleccionar otro proyecto o una sesión activa como favorita.
- **Estado de PRDs** muestra solo los PRDs del repositorio elegido. El porcentaje corresponde a las tareas terminadas. Sin tareas se muestra solo el estado.

La Mac y Tailscale deben estar disponibles para obtener datos nuevos. iOS decide cuándo actualizar las vistas. La flecha circular pide una actualización y el icono de wifi tachado indica que se conservan los últimos datos disponibles.

### Notificaciones en iOS

La cuenta personal de Xcode utiliza Web Push mediante la app web **exe Avisos**. La Mac entrega los avisos a Apple. Mantén el servidor activo y Tailscale disponible para vincular el dispositivo y abrir los detalles.

1. En la app nativa elige **Ajustes → Notificaciones** y activa **Recibir notificaciones**.
2. Abre **exe Avisos** en Safari y pulsa **Compartir → Añadir a pantalla de inicio**. Conserva la opción de abrir como app web.
3. En la app nativa genera el código. Abre el icono de exe Avisos, escribe los ocho dígitos antes de diez minutos y permite las notificaciones.
4. Vuelve a la app nativa y pulsa **Enviar aviso de prueba**. Puedes cambiar los avisos por tipo en cualquier momento. Tras pulsar una notificación, pulsa **Abrir en exe** para ir al chat o PRD.

Cada dispositivo guarda sus preferencias en la Mac. Sin conexión, vuelve a la pantalla de notificaciones al recuperar el acceso para sincronizar cambios. Por defecto el cuerpo del aviso oculta el nombre del proyecto y el texto del chat. El silencio del chat visible usa una señal temporal que vence en 35 segundos. Los enlaces a detalles caducan al reiniciar el servidor o al cabo de 24 horas.

La clave privada VAPID y las suscripciones se guardan fuera del proyecto en `~/Library/Application Support/ExeConsole/WebPush/push.json`. No publiques este archivo. Para eliminar una suscripción usa **Desvincular dispositivo** antes de borrar la app web.
