#!/bin/sh
# Instala el flow de exe-console (.claude del repo) en ~/.claude: comandos, skills, agentes, sdd y flow.py.
# Copia; para actualizar, haz `git pull` y vuelve a correrlo. Nunca pisa un archivo que no instaló él:
# lo salta y avisa (--force lo reemplaza). Lo instalado queda listado en ~/.claude/.exe-console-manifest.
set -eu

force=0
[ "${1:-}" = "--force" ] && force=1
repo=$(cd "$(dirname "$0")" && pwd)
src="$repo/.claude"
dst="$HOME/.claude"
manifest="$dst/.exe-console-manifest"
mkdir -p "$dst"
touch "$manifest"

installed=0 skipped=0
for rel in $(cd "$src" && find commands skills agents sdd flow -type f \
    ! -name '*.pyc' ! -path '*/__pycache__/*' ! -path 'flow/features/*' ! -name '.DS_Store' | sort); do
  target="$dst/$rel"
  if [ -e "$target" ] && ! grep -qxF "$rel" "$manifest" && ! cmp -s "$src/$rel" "$target" && [ "$force" -eq 0 ]; then
    echo "  saltado (ya existe y no es de exe-console): ~/.claude/$rel"
    skipped=$((skipped + 1))
    continue
  fi
  mkdir -p "$(dirname "$target")"
  cp -p "$src/$rel" "$target"
  grep -qxF "$rel" "$manifest" || echo "$rel" >> "$manifest"
  installed=$((installed + 1))
done
echo "flow: $installed archivos instalados en ~/.claude, $skipped saltados"

# flow.py necesita pyyaml y pydantic: entorno propio, sin tocar el Python del sistema
python3 -m venv "$dst/flow/.venv"
"$dst/flow/.venv/bin/pip" install --quiet --upgrade pip
"$dst/flow/.venv/bin/pip" install --quiet -r "$dst/flow/requirements.txt"
echo "flow: entorno listo ($("$dst/flow/.venv/bin/python" --version))"

# la consola lee config.json al arrancar
if [ ! -f "$repo/config.json" ]; then
  cp "$repo/config.example.json" "$repo/config.json"
  echo "consola: creé config.json desde config.example.json; pon ahí la ruta de tu proyecto"
fi
[ "$skipped" -eq 0 ] || echo "Revisa los saltados: si quieres reemplazarlos, ./install.sh --force"
