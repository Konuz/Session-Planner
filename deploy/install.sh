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
# Brakujące kopie NSNS i mapy gwiazd Gaia DR4 oraz indeks Skyshota (razem ok. 28 GB) skrypt pobiera
# z wydania v0.1.0 na GitHubie.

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

# Dane z wydania v0.1.0: rozmiary i SHA-256 z API GitHuba (pole digest zasobów).
RELEASE_URL=https://github.com/Konuz/Session-Planner/releases/download/v0.1.0
DOWNLOADS=scripts/.cache/release-download
declare -A ASSET_SIZE=(
  [hips-proxy-nsns-tc8.tar]=924541440
  [hips-proxy-nsns-rgb8.tar]=632866816
  [hips-proxy-nsns-ohs8-part1.tar]=1453854720
  [hips-proxy-nsns-ohs8-part2.tar]=1561169920
  [skyshot-data.tar]=882988544
  [hips-proxy-gaia-dr4-rgb8-part01.tar]=1954191360
  [hips-proxy-gaia-dr4-rgb8-part02.tar]=2023444480
  [hips-proxy-gaia-dr4-rgb8-part03.tar]=1855600640
  [hips-proxy-gaia-dr4-rgb8-part04.tar]=1674926080
  [hips-proxy-gaia-dr4-rgb8-part05.tar]=2005452800
  [hips-proxy-gaia-dr4-rgb8-part06.tar]=2061035520
  [hips-proxy-gaia-dr4-rgb8-part07.tar]=1617111040
  [hips-proxy-gaia-dr4-rgb8-part08.tar]=1695539200
  [hips-proxy-gaia-dr4-rgb8-part09.tar]=2026004480
  [hips-proxy-gaia-dr4-rgb8-part10.tar]=1800376320
  [hips-proxy-gaia-dr4-rgb8-part11.tar]=1764935680
  [hips-proxy-gaia-dr4-rgb8-part12.tar]=1952788480
  [hips-proxy-gaia-dr4-rgb8-part13.tar]=236308480
)
declare -A ASSET_SHA=(
  [hips-proxy-nsns-tc8.tar]=47d5981498b95059fcc416d872ebb2fb6fba1ad26e3c3e23255af2b5e735001c
  [hips-proxy-nsns-rgb8.tar]=5b835ad1ff58f8d71f0532fde06f82e6cff21fe8db95c7e8ccd061a0c32f38a9
  [hips-proxy-nsns-ohs8-part1.tar]=992d9613e1bc84c6997ef202225dbae2a1bebc20db7789da0fdaccd0f234622e
  [hips-proxy-nsns-ohs8-part2.tar]=e7558c17cdce53d9f49039df261b6072fad163558df1ca354b2bf573e51b9243
  [skyshot-data.tar]=3676a975eaf3ad1a3a7c497faa32cf4942abe2d13d498f3c6f24ddcddeba26c6
  [hips-proxy-gaia-dr4-rgb8-part01.tar]=a445fded3ff19ebebe73d1bc74321d0f4275a0da033b5dd5646099aa13508a92
  [hips-proxy-gaia-dr4-rgb8-part02.tar]=e303a18c8cee08928acd6845e9e87cbc8034f6f033b8450bb76a5ffc5c11a0c1
  [hips-proxy-gaia-dr4-rgb8-part03.tar]=53ec02c045d8e180f884bb25e9159bd8110296e56059c8afa2ee5428ddb8a721
  [hips-proxy-gaia-dr4-rgb8-part04.tar]=ea315f9b3ff596f1eb7a5b54323befe7ada4ca6f506ac2ef3d059adcabf45cd7
  [hips-proxy-gaia-dr4-rgb8-part05.tar]=b80c2ecc55ad67f6a389f862270875f62c24779c9fd699548d5d3d5a5c078295
  [hips-proxy-gaia-dr4-rgb8-part06.tar]=0a0f1907bd23014211d57057541ce18e3e97be3d3905201a3c19bedb9878b38a
  [hips-proxy-gaia-dr4-rgb8-part07.tar]=390273ea0afaad50b79ad88af549fe307928e58c5a70b4a7e984fcac3a03655e
  [hips-proxy-gaia-dr4-rgb8-part08.tar]=fd24ffc6680d1cd4d3a1923c4b784339fb29d81777d983c01b2a8d6a280e3cfd
  [hips-proxy-gaia-dr4-rgb8-part09.tar]=48aa22f0cb9383f86ff19c77640b0869fa433831ba958ef91fe35ca58e27c57a
  [hips-proxy-gaia-dr4-rgb8-part10.tar]=f495882b608e601a74bda20f4f3ee29d26fda79b4887500e44a37a5886b4b466
  [hips-proxy-gaia-dr4-rgb8-part11.tar]=473c0d98100f291a95bd5f3887a546b25c409cf8cb8770aafb917a96a33ef088
  [hips-proxy-gaia-dr4-rgb8-part12.tar]=49796072af9ed7e3293f0745886f40f6c6839e1368c0eb3571f436e5d97ea0cc
  [hips-proxy-gaia-dr4-rgb8-part13.tar]=5289406a4cc7e44e78fcbe62cdd1823cc4e93128b2319d91468cf222196b0989
)
# Katalog docelowy w scripts/.cache → archiwa wydania, rozpakowywane w tej kolejności.
release_assets() {
  case $1 in
    skyshot-data) echo skyshot-data.tar ;;
    hips-proxy/nsns-ohs8) echo hips-proxy-nsns-ohs8-part1.tar hips-proxy-nsns-ohs8-part2.tar ;;
    hips-proxy/gaia-dr4-rgb8) printf 'hips-proxy-gaia-dr4-rgb8-part%02d.tar\n' {1..13} ;;
    hips-proxy/*) echo "hips-proxy-${1#hips-proxy/}.tar" ;;
  esac
}
# Katalog rozpakowywania obok celu; zostaje między uruchomieniami, żeby wznowić od pierwszej nierozpakowanej części.
staging_dir() { printf '%s/.rozpakowanie-%s\n' "$(dirname "scripts/.cache/$1")" "$(basename "$1")"; }
# Pobiera archiwum (przerwane pobieranie wznawia) i sprawdza jego SHA-256.
fetch_asset() {
  local name=$1 file=$DOWNLOADS/$1
  if [[ $(stat -c %s "$file" 2>/dev/null || echo 0) -ne ${ASSET_SIZE[$name]} ]]; then
    info "Pobieranie $name ($(( ASSET_SIZE[$name] / 1000000 )) MB)…"
    curl -fL -C - --retry 3 -o "$file" "$RELEASE_URL/$name" \
      || die "nie udało się pobrać $name; ponowne uruchomienie skryptu wznowi pobieranie."
  fi
  [[ $(sha256sum "$file" | cut -d' ' -f1) == "${ASSET_SHA[$name]}" ]] \
    || { rm -f "$file"; die "suma SHA-256 $name się nie zgadza; plik usunięty, uruchom skrypt ponownie."; }
}
# Rozpakowuje archiwa do katalogu tymczasowego obok celu i dopiero na końcu go podmienia: archiwa NSNS mają
# mirror-complete.json na początku, więc przerwane rozpakowanie w miejscu wyglądałoby na pełną kopię.
# Znacznik po każdej rozpakowanej części: ponowne uruchomienie nie pobiera jej drugi raz (Gaia ma 13 części).
install_release_dir() {
  local target=scripts/.cache/$1 staging name
  staging=$(staging_dir "$1")
  mkdir -p "$staging"
  for name in $(release_assets "$1"); do
    [[ -f $staging/.$name.gotowe ]] && continue
    fetch_asset "$name"
    tar -xf "$DOWNLOADS/$name" -C "$staging"
    touch "$staging/.$name.gotowe"
    rm -f "$DOWNLOADS/$name"
  done
  rm -rf "$target"
  mv "$staging/$(basename "$target")" "$target"
  rm -rf "$staging"
}

# Całość w funkcji: bash czyta plik w trakcie wykonania, a git pull może go podmienić.
main() {
  local repo host pixi unit_dir lid lid_conf code status
  [[ $EUID -ne 0 ]] || die 'uruchom skrypt bez sudo: usługa działa na koncie użytkownika.'
  repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
  host=${TRACKER_HOST:-tracker.konuzastro.pl}
  cd "$repo"

  step 'Kod'
  if git rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then
    local before
    before=$(git rev-parse HEAD)
    git fetch
    # Regresor na serwerze zapisuje wyniki pod tymi samymi nazwami co bufor w repozytorium
    # (skrót wejścia). Nieśledzona kopia blokowałaby pull, a wersja z repozytorium ma ten sam wynik.
    local cached
    while IFS= read -r cached; do
      if [[ -f $cached ]]; then
        rm -- "$cached"
        info "Usunięto lokalny wynik regresora zastępowany przez repozytorium: $cached"
      fi
    done < <(git diff --name-only --diff-filter=A HEAD '@{u}' -- scripts/.cache/regressor)
    git pull --ff-only
    # Nowa wersja skryptu działa od razu, nie dopiero przy następnym uruchomieniu.
    if [[ $(git rev-parse HEAD) != "$before" && -z ${TRACKER_REEXEC:-} ]]; then
      info 'Pobrano nową wersję, uruchamiam zaktualizowany skrypt.'
      TRACKER_REEXEC=1 exec bash "$repo/deploy/install.sh" "$@"
    fi
  fi

  step 'Pakiety'
  local pkgs=(npm git base-devel cloudflared curl)
  node_ok || pkgs+=(nodejs-lts-krypton)
  command -v cargo >/dev/null || pkgs+=(rust)
  find_pixi >/dev/null || pkgs+=(pixi)   # regresor odległości (pakiet w repozytorium extra)
  sudo pacman -S --needed "${pkgs[@]}" || die 'pacman nie zainstalował pakietów. Zaktualizuj system (sudo pacman -Syu) i uruchom skrypt ponownie.'

  step 'Zależności'
  # Systemowa libvips (np. z pakietów pulpitu) każe sharp budować się ze źródeł; bierzemy gotową binarkę.
  SHARP_IGNORE_GLOBAL_LIBVIPS=1 npm ci
  node -e "import('sharp').then(() => console.log('sharp: OK'))"

  step 'Dane z wydania (kopie NSNS i Gaia DR4, indeks Skyshota)'
  local dir name missing=() need=0 largest=0 free
  mkdir -p "$DOWNLOADS" scripts/.cache/hips-proxy
  for dir in hips-proxy/nsns-tc8 hips-proxy/nsns-rgb8 hips-proxy/nsns-ohs8 hips-proxy/gaia-dr4-rgb8; do
    [[ -f scripts/.cache/$dir/mirror-complete.json ]] || missing+=("$dir")
  done
  [[ -d scripts/.cache/skyshot-data/index ]] || missing+=(skyshot-data)
  if (( ${#missing[@]} == 0 )); then
    info 'Kopie NSNS i Gaia DR4 oraz indeks Skyshota są na miejscu.'
  else
    # Szczyt zajętości: wszystkie rozpakowane dane plus największe archiwum przed jego usunięciem.
    # Części rozpakowane w przerwanym uruchomieniu już zajmują miejsce, więc się ich nie liczy.
    for dir in "${missing[@]}"; do
      for name in $(release_assets "$dir"); do
        [[ -f $(staging_dir "$dir")/.$name.gotowe ]] && continue
        (( need += ASSET_SIZE[$name], largest = ASSET_SIZE[$name] > largest ? ASSET_SIZE[$name] : largest ))
      done
    done
    free=$(df --output=avail -B1 scripts/.cache | tail -1)
    (( free > need + largest )) \
      || die "za mało miejsca na dysku: potrzeba ok. $(( (need + largest) / 1000000000 + 1 )) GB, wolne $(( free / 1000000000 )) GB."
    for dir in "${missing[@]}"; do install_release_dir "$dir"; done
  fi

  step 'Allsky mapy gwiazd Gaia DR4'
  # ESASky nie ma obrazu Allsky, a bez niego kopuła w wyglądzie „Gaia DR4” zgłasza błąd pobierania. Archiwa
  # z wydania go zawierają; ten krok działa, gdy katalog Gai powstał inaczej (pośrednik, hips-mirror). Skrypt składa
  # go z 768 kafelków rzędu 3: bierze je z dysku, a brakujące pobiera z ESA. Awaria ESA nie zatrzymuje instalacji.
  if [[ -f scripts/.cache/hips-proxy/gaia-dr4-rgb8/Norder3/Allsky.jpg ]]; then
    info 'Allsky mapy Gaia jest na miejscu.'
  else
    node scripts/hips-allsky.ts gaia-dr4-rgb8       || warn 'nie udało się złożyć Allsky mapy Gaia (wygląd „Gaia DR4” zgłosi błąd); ponowne uruchomienie skryptu spróbuje znowu.'
  fi

  step 'Skyshot'
  npm run setup:skyshot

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
