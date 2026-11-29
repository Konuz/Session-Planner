#!/usr/bin/env bash
# Instalacja i aktualizacja serwera domowego (Arch Linux / CachyOS): usługa użytkownika systemd za Cloudflare
# Tunnel. Uruchamiaj z własnego konta, nie przez sudo: bash deploy/install.sh
# Ponowne uruchomienie aktualizuje kod i restartuje usługę. Opis: docs/uruchomienie.md.
#
# Zmienne:
#   TRACKER_HOST     publiczna nazwa aplikacji (domyślnie tracker.konuzastro.pl), trafia do ALLOWED_HOSTS
#   CF_TUNNEL_TOKEN  token tunelu z panelu Cloudflare do instalacji usługi cloudflared; bez niego skrypt pyta
#                    o token, jeśli usługi jeszcze nie ma (zmienna wpisana w wierszu poleceń trafia do historii)
#
# Dane spoza git (kopię NSNS i indeks Skyshota) przenosi się ręcznie; skrypt tylko sprawdza, czy są.

set -euo pipefail

step() { printf '\n== %s\n' "$1"; }
info() { printf '%s\n' "$1"; }
warn() { printf 'Uwaga: %s\n' "$1" >&2; }
die() { printf 'Błąd: %s\n' "$1" >&2; exit 1; }
node_ok() { command -v node >/dev/null && (( $(node -p 'process.versions.node.split(".")[0]') >= 24 )); }
find_pixi() {
  local candidate
  for candidate in "${PIXI:-}" "$(command -v pixi || true)" "$HOME/.pixi/bin/pixi"; do
    if [[ -n $candidate && -x $candidate ]]; then printf '%s\n' "$candidate"; return 0; fi
  done
  return 1
}
http_code() { curl -s -m 15 -o /dev/null -w '%{http_code}' "$@" || true; }

# Całość w funkcji: bash czyta plik w trakcie wykonania, a git pull może go podmienić.
main() {
  local repo host pixi unit_dir lid lid_conf code status
  [[ $EUID -ne 0 ]] || die 'uruchom skrypt bez sudo: usługa działa na koncie użytkownika.'
  repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
  host=${TRACKER_HOST:-tracker.konuzastro.pl}
  cd "$repo"

  step 'Pakiety'
  local pkgs=(npm git base-devel cloudflared curl)
  node_ok || pkgs+=(nodejs-lts-krypton)
  command -v cargo >/dev/null || pkgs+=(rust)
  sudo pacman -S --needed "${pkgs[@]}" || die 'pacman nie zainstalował pakietów. Zaktualizuj system (sudo pacman -Syu) i uruchom skrypt ponownie.'

  step 'Kod i zależności'
  if git rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then git pull --ff-only; fi
  npm ci
  node -e "import('sharp').then(() => console.log('sharp: OK'))"

  step 'Dane spoza repozytorium'
  local survey
  for survey in nsns-tc8 nsns-rgb8 nsns-ohs8; do
    [[ -f scripts/.cache/hips-proxy/$survey/mirror-complete.json ]] \
      || warn "brak pełnej kopii $survey w scripts/.cache/hips-proxy: kafelki będą pobierane z serwera autora NSNS."
  done

  step 'Skyshot'
  if [[ -d scripts/.cache/skyshot-data/index ]]; then
    npm run setup:skyshot
  else
    warn 'brak indeksu scripts/.cache/skyshot-data: rozwiązywanie zdjęć będzie niedostępne. Buduję tylko most.'
    node scripts/setup-skyshot.mjs --bridge-only
  fi

  step 'Regresor'
  if pixi=$(find_pixi); then
    "$pixi" install --manifest-path astro-regressor-main/pixi.toml
  else
    pixi=$HOME/.pixi/bin/pixi
    warn 'brak pixi: regresor odległości będzie niedostępny (instalacja: https://pixi.sh).'
  fi

  step 'Budowanie'
  npm run build

  step 'Usługa aplikacji'
  unit_dir=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
  mkdir -p "$unit_dir"
  # Node.js z nvm/fnm/mise nie leży w /usr/bin; usługa bierze ten sam, który przeszedł node_ok.
  sed -e "s|%h/Session-Planner|$repo|" \
    -e "s|/usr/bin/node|$(command -v node)|" \
    -e "s|^Environment=ALLOWED_HOSTS=.*|Environment=ALLOWED_HOSTS=$host|" \
    -e "s|^Environment=PIXI=.*|Environment=PIXI=$pixi|" \
    deploy/konuzastro-tracker.service > "$unit_dir/konuzastro-tracker.service"
  systemctl --user daemon-reload
  systemctl --user enable konuzastro-tracker
  systemctl --user restart konuzastro-tracker
  # Bez tego usługa użytkownika nie wystartuje po restarcie systemu, dopóki nikt się nie zaloguje.
  [[ $(loginctl show-user "$(id -un)" -p Linger --value) == yes ]] || sudo loginctl enable-linger "$(id -un)"

  step 'Pokrywa laptopa'
  lid=/etc/systemd/logind.conf.d/50-konuzastro-lid.conf
  lid_conf=$'[Login]\nHandleLidSwitch=ignore\nHandleLidSwitchExternalPower=ignore\n'
  if cmp -s "$lid" <(printf '%s' "$lid_conf"); then
    info 'Zamknięcie pokrywy już nie usypia systemu.'
  else
    sudo mkdir -p "$(dirname "$lid")"
    printf '%s' "$lid_conf" | sudo tee "$lid" >/dev/null
    info 'Zamknięcie pokrywy nie uśpi systemu po ponownym uruchomieniu. Sprawdź też ustawienia zasilania pulpitu.'
  fi

  step 'Cloudflare Tunnel'
  if systemctl cat cloudflared.service >/dev/null 2>&1; then
    info 'Usługa cloudflared jest zainstalowana.'
  else
    local token=${CF_TUNNEL_TOKEN:-}
    if [[ -z $token && -t 0 ]]; then
      read -rsp 'Token tunelu Cloudflare (Enter pomija): ' token || true
      echo
    fi
    if [[ -n $token ]]; then
      sudo cloudflared service install "$token"
    else
      warn 'brak usługi cloudflared. Utwórz tunel w panelu Cloudflare i uruchom skrypt ponownie.'
    fi
  fi

  step 'Sprawdzenie'
  code=000
  for _ in {1..30}; do
    code=$(http_code -H "Host: $host" http://127.0.0.1:4173/)
    [[ $code == 200 ]] && break
    sleep 1
  done
  [[ $code == 200 ]] || die "aplikacja nie odpowiada (HTTP $code). Log: journalctl --user -u konuzastro-tracker -e"
  info "Aplikacja odpowiada na 127.0.0.1:4173 dla Host: $host."
  status=$(curl -s -m 15 http://127.0.0.1:4173/api/photo/status || true)
  if [[ $status == *'"ready":true'* ]]; then info 'Astrometria: gotowa.'; else warn "astrometria niedostępna ($status)."; fi
  status=$(curl -s -m 15 http://127.0.0.1:4173/api/photo/regressor || true)
  if [[ $status == *'"ready":true'* ]]; then info 'Regresor: gotowy.'; else warn "regresor niedostępny ($status)."; fi
  if systemctl cat cloudflared.service >/dev/null 2>&1; then
    info "https://$host/ odpowiada HTTP $(http_code "https://$host/") (200 bez Access, 302 z logowaniem Access)."
  fi
}

main "$@"
