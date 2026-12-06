# Uruchomienie produkcyjne

Repozytorium łączy frontend Vite oraz serwer Node.js obsługujący statyczny katalog `dist/` i API (`/api/hips/*`, `/api/photo/*`). Sam hosting statyczny i `npm run preview` nie udostępniają endpointów API ani zapisu kafelków/zdjęć; repozytorium nie zawiera też gotowej konfiguracji reverse proxy.

Wymagany jest **Node.js 24**. Zmienne środowiska opisane niżej można przekazać wprost do procesu albo zapisać w opcjonalnym pliku `.env.local`, który `npm start` wczytuje z katalogu repozytorium.

```bash
npm ci
npm run build
npm start
```

Domyślnie serwer nasłuchuje na `http://127.0.0.1:4173` (zmienne `HOST` i `PORT`). W celu ochrony przed atakami DNS rebinding odpowiada wyłącznie na żądania z nagłówkiem `Host` będącym adresem IP, `localhost` albo domeną z `ALLOWED_HOSTS` (lista po przecinku, np. `ALLOWED_HOSTS=tracker.konuzastro.pl`); pozostałe dostają `403`. Jeśli reverse proxy nie przepisuje `Host` na `127.0.0.1`, ustaw `ALLOWED_HOSTS` i kieruj pod HTTPS cały ruch aplikacji oraz ścieżki `/api/hips/` i `/api/photo/` (z limitem rozmiaru żądania co najmniej `40 MB` dla wysyłanych zdjęć).

Poza samym katalogiem `dist/` (jedynym udostępnianym przez HTTP) proces Node.js musi mieć obok dostęp do `server/`, współdzielonych modułów `src/lib/`, `public/data/catalog.json`, `package.json`, `package-lock.json` oraz produkcyjnych zależności w `node_modules/`.

W trybie `npm run dev` działa ten sam kod backendu. Testy w `src/lib/productionServer.test.ts` sprawdzają serwer HTTP na lokalnym gnieździe.

Warstwy **NSNS** (kopuła nieba, kadrowanie, miniatury) przechodzą przez proxy `/api/hips/<zestaw>/…` w `server/hipsProxy.ts`. Źródłem jest serwer autora (`www.simg.de`): serwer pobiera kafelek PNG (650–800 KB) raz, przekodowuje go do JPEG (ok. 70–95 KB) i zapisuje w `HIPS_CACHE_DIR` (domyślnie `scripts/.cache/hips-proxy`), ograniczając ruch do 4 równoległych pobrań. Odpowiedzi `404` poza pokryciem są pamiętane do restartu.

Pełną kopię lokalną można pobrać poleceniem `node scripts/hips-mirror.ts [nsns-tc8] [nsns-rgb8] [nsns-ohs8]`. Bez argumentów skrypt pobiera wszystkie zestawy NSNS; mapę gwiazd Gaia DR4 tylko po podaniu nazwy (niżej). OHS i SHO współdzielą `nsns-ohs8`, który zawiera też kafelki rzędu 6 (6,4″/piksel). [Wydanie v0.1.0](https://github.com/Konuz/Session-Planner/releases/tag/v0.1.0) zawiera gotowe archiwa dla wszystkich zestawów. Dla OHS/SHO rozpakuj kolejno `hips-proxy-nsns-ohs8-part1.tar` i `hips-proxy-nsns-ohs8-part2.tar` do tego samego katalogu `HIPS_CACHE_DIR`. Druga część zawiera `mirror-complete.json`. Po jego zapisaniu proxy odczytuje kafelki z dysku i pomija zapytania do źródła. Dane NSNS autorstwa S. Ziegenbalga podlegają licencji **CC BY-NC-SA 4.0** (podpis wyświetlany w interfejsie).

Wygląd nieba **Gaia DR4 (mapa gwiazd)** korzysta z zestawu `gaia-dr4-rgb8`: HiPS „Gaia DR4 star map” z ESASky (`https://skies.esac.esa.int/Gaia/dr4/RGB`; S. Moreira, A. Moitinho, Uniwersytet Lizboński; ESA/Gaia/DPAC, licencja **CC BY-SA 3.0 IGO**, podpis wyświetlany w interfejsie), rząd 8 (1,6″/px), siatka w układzie galaktycznym. Pośrednik pobiera kafelki na żądanie jak NSNS; pełna kopia `node scripts/hips-mirror.ts gaia-dr4-rgb8` to ok. 1,05 mln kafelków, ok. 100 GB pobrania i ok. 22 GB na dysku (JPEG 4:4:4), ok. 1 doby przy 4 pobraniach naraz; przerwaną kopię wznawia ponowne uruchomienie. Zamiast kopii można rozpakować do `HIPS_CACHE_DIR` kolejno 13 archiwów `hips-proxy-gaia-dr4-rgb8-part01.tar`…`part13.tar` z wydania v0.1.0 (ok. 22 GB, z obrazem Allsky; ostatnia część zawiera `mirror-complete.json`; archiwa na tej samej licencji CC BY-SA 3.0 IGO). Źródło nie ma obrazu Allsky: po kopii (albo gdy są już wszystkie 768 kafelków rzędu 3) złóż go poleceniem `node scripts/hips-allsky.ts gaia-dr4-rgb8`; uruchomiony serwer poda go od razu (brak Allsky pośrednik odsyła jako 404 `no-store` i go nie pamięta). Bez Allsky kopuła pokazuje komunikat o błędzie pobierania. Inne kafelki zestawu wymagają nowego identyfikatora przeglądu w `src/lib/hips.ts`, bo przeglądarki trzymają kafelki 30 dni i w Cache Storage pod identyfikatorem przeglądu. Katalogi poprzednich wersji (`hips-proxy/gaia-dr4`, `hips-proxy/gaia-dr4-v2`, `scripts/.cache/gaia-dr4`) można usunąć.

W przeglądarce obrazy HiPS trafiają do ograniczonego magazynu Cache Storage (128 gotowych obrazów i 512 kafelków), z zapisem serializowanym przez Web Locks między kartami. W przeglądarkach bez Web Locks odczyt istniejącego bufora oraz pobieranie działają normalnie, bez zapisu nowych wpisów.

## Serwer domowy z Linuksem i Cloudflare Tunnel

Przykład: laptop z CachyOS (Arch Linux) pod adresem `tracker.konuzastro.pl`. DNS domeny `konuzastro.pl` obsługuje Cloudflare (serwery nazw `*.ns.cloudflare.com`), więc rekordy zmienia się w panelu Cloudflare, nie u rejestratora. Cloudflare Tunnel łączy serwer z Cloudflare od środka: nie są potrzebne publiczny adres IP, przekierowanie portów ani DDNS, a HTTPS zapewnia certyfikat Cloudflare dla `*.konuzastro.pl`. HTTPS jest konieczny: bez niego przeglądarka wyłącza service worker, Cache Storage, Web Locks i geolokalizację.

Ręcznie robi się trzy rzeczy: klon repozytorium, jednorazową konfigurację w panelu Cloudflare i uruchomienie skryptu [`deploy/install.sh`](../deploy/install.sh). Resztę, także pobranie danych i późniejsze aktualizacje, wykonuje skrypt.

### 1. Kod i dane spoza repozytorium

```bash
git clone https://github.com/Konuz/Session-Planner.git ~/Session-Planner
```

Katalog `scripts/.cache` nie jest w git. Brakujące kopie NSNS i mapy gwiazd Gaia DR4 oraz indeks Skyshota skrypt pobiera z wydania v0.1.0 (ok. 28 GB, sumy SHA-256 wpisane w skrypt; przerwane pobieranie wznawia przy ponownym uruchomieniu, a części już rozpakowane pomija). Na dysku potrzeba ok. 2 GB więcej niż dane, bo skrypt usuwa każde archiwum dopiero po rozpakowaniu. Gdy katalogowi Gai powstałemu inaczej (pośrednik, `hips-mirror.ts`) brakuje obrazu Allsky, skrypt składa go sam (`scripts/hips-allsky.ts`, 768 kafelków rzędu 3; gdy ESA nie odpowiada, tylko ostrzega). Zamiast pobierania można przenieść `scripts/.cache/hips-proxy` (pełna kopia NSNS, ok. 4,2 GB, i zestaw `gaia-dr4-rgb8`, ok. 22 GB) i `scripts/.cache/skyshot-data` (indeks Skyshota, ok. 0,8 GB). Z Windows najprościej jednym archiwum przez SSH (na serwerze najpierw `sudo systemctl enable --now sshd`), uruchamiając polecenia w katalogu repozytorium:

```powershell
tar -cf $env:TEMP\tracker-cache.tar -C scripts\.cache hips-proxy skyshot-data
scp $env:TEMP\tracker-cache.tar <użytkownik>@<serwer>:Session-Planner/
```

```bash
cd ~/Session-Planner
tar -xf tracker-cache.tar -C scripts/.cache
rm tracker-cache.tar
```

Przy dostępie publicznym pełna kopia NSNS ze znacznikiem `mirror-complete.json` jest ważna: bez niej kafelki dla każdego odwiedzającego pośrednik pobiera z prywatnego serwera autora NSNS. Bez indeksu Skyshota aplikacja działa, ale nie rozwiązuje zdjęć.

### 2. Cloudflare: Access i tunel (raz, w panelu)

Serwer nie ma własnego logowania, a rozwiązywanie zdjęć i regresor obciążają serwer. Trasa tunelu publikuje aplikację od razu, dlatego Access konfiguruje się przed nią.

1. **Zero Trust → Access controls → Applications → Create new application → Self-hosted and private**, publiczna nazwa `tracker.konuzastro.pl`, polityka Allow z regułą Include → Emails → własny adres i logowanie kodem jednorazowym (One-time PIN). Nie używaj reguły Include → Login Methods → One-time PIN: wpuszcza każdego, kto poda dowolny adres e-mail.
2. **Networking → Tunnels → Create Tunnel**, nazwa np. `t430`. Z polecenia instalacji pokazanego w panelu skopiuj tylko token (ciąg po `service install`); samą usługę zainstaluje skrypt.
3. W tunelu: **Routes → Add route → Published application**. Hostname: `tracker` w domenie `konuzastro.pl`, Service URL: `http://127.0.0.1:4173`. Rekord DNS dla subdomeny Cloudflare dodaje sam.

Adres `127.0.0.1` zamiast `localhost`, bo serwer nasłuchuje tylko na IPv4. cloudflared przekazuje oryginalny nagłówek `Host`, stąd `ALLOWED_HOSTS` w usłudze; kontrola `Origin` w `/api/photo/*` przepuszcza wtedy `https://tracker.konuzastro.pl` bez zmian w kodzie.

### 3. Skrypt instalacji

```bash
cd ~/Session-Planner
bash deploy/install.sh
```

Skrypt uruchamia się z własnego konta (o hasło `sudo` pyta sam) i przez `bash`, także gdy domyślną powłoką jest fish. Kolejno: wykonuje `git pull --ff-only` (przedtem usuwa nieśledzone wyniki regresora z `scripts/.cache/regressor`, które pull przynosi z repozytorium pod tą samą nazwą; gdy pobierze zmiany, uruchamia od razu nową wersję skryptu), instaluje brakujące pakiety (`nodejs-lts-krypton`, jeśli nie ma Node.js ≥ 24, `npm`, `base-devel`, `rust`, jeśli nie ma `cargo`, `pixi`, jeśli go nie ma, `cloudflared`, `curl`), wykonuje `npm ci` ze sprawdzeniem `sharp`, pobiera z wydania brakujące dane (po sprawdzeniu wolnego miejsca; rozpakowuje do katalogu tymczasowego i podmienia dopiero gotowy), kompiluje most Skyshota dla Linuksa, instaluje środowisko regresora przez pixi, buduje `dist/`, instaluje i restartuje usługę użytkownika [`konuzastro-tracker`](../deploy/konuzastro-tracker.service) (z bieżącym katalogiem repozytorium, `ALLOWED_HOSTS` i ścieżką pixi) z `loginctl enable-linger`, ustawia ignorowanie zamknięcia pokrywy (`/etc/systemd/logind.conf.d/50-konuzastro-lid.conf`, działa po ponownym uruchomieniu systemu), instaluje usługę `cloudflared` (o token pyta, dopóki tej usługi nie ma; `cloudflared` zapisuje go w swoim pliku usługi), a na końcu sprawdza odpowiedź aplikacji, astrometrię, regresor i adres publiczny. Inną nazwę publiczną ustawia zmienna `TRACKER_HOST`, a token bez pytania zmienna `CF_TUNNEL_TOKEN` (wpisana w wierszu poleceń trafia jednak do historii powłoki).

Log aplikacji: `journalctl --user -u konuzastro-tracker -f`. Zamknięcie pokrywy trzeba też wyłączyć w ustawieniach zasilania pulpitu, a przy stale podłączonym zasilaczu warto ograniczyć ładowanie baterii, np. przez TLP.

Service worker podaje interfejs z pamięci także po wygaśnięciu sesji Access; zapytania `/api/*` są wtedy przekierowywane do logowania i kończą się błędem. Ustaw długi czas sesji (Session Duration) i w razie błędów API przeładuj stronę z pominięciem service workera (Ctrl+Shift+R), co pokaże logowanie. Manifest PWA jest pobierany bez ciasteczek, więc za Access instalacja jako aplikacja wymaga `useCredentials: true` w konfiguracji `VitePWA` (teraz go nie ma).

### 4. Ograniczenia za Cloudflare

- Cloudflare zrywa żądanie, gdy serwer nie odpowie w ciągu 125 s (błąd `524`, na planie Free bez możliwości zmiany). `/api/photo/solve` wykonuje w jednym żądaniu podgląd FITS (limit 60 s), rozwiązanie (90 s) i siatkę (20 s). Typowe zdjęcie mieści się z zapasem, ale po wdrożeniu warto próbnie rozwiązać duży plik FITS.
- Plan Free przyjmuje żądania do 100 MB, więc limit zdjęć 40 MB wystarcza.
- Kafelki `/api/hips/*` (`max-age` 30 dni) i pliki `assets/` trafiają do pamięci podręcznej Cloudflare. Warunki CDN dla planów bez Enterprise pozwalają ograniczyć strony serwujące nieproporcjonalnie dużo obrazów; przy ruchu prywatnym nie ma to znaczenia.
- Każdy adres to osobny magazyn przeglądarki: plany i ustawienia z innego adresu przenosi „Kopia zapasowa” w widoku Sprzęt, a własne zdjęcia trzeba dodać ponownie.

### Aktualizacja

```bash
bash ~/Session-Planner/deploy/install.sh
```

Ponowne uruchomienie skryptu pobiera kod, przebudowuje zależności, most Skyshota i `dist/`, a potem restartuje usługę.
