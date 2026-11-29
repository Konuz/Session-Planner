# Uruchomienie produkcyjne

Repozytorium łączy frontend Vite oraz serwer Node.js obsługujący statyczny katalog `dist/` i API (`/api/astrobin-photo`, `/api/hips/*`, `/api/photo/*`). Sam hosting statyczny i `npm run preview` nie udostępniają endpointów API ani zapisu kafelków/zdjęć; repozytorium nie zawiera też gotowej konfiguracji reverse proxy.

Wymagany jest **Node.js 24**. Skopiuj `.env.example` do `.env.local` i uzupełnij `ASTROBIN_API_KEY` oraz `ASTROBIN_API_SECRET` z AstroBin (w środowisku produkcyjnym możesz też przekazać te zmienne wprost do procesu). Nigdy nie dodawaj prefiksu `VITE_` — klucze muszą zostać wyłącznie po stronie serwera.

```bash
npm ci
npm run build
npm start
```

Domyślnie serwer nasłuchuje na `http://127.0.0.1:4173` (zmienne `HOST` i `PORT`). W celu ochrony przed atakami DNS rebinding odpowiada wyłącznie na żądania z nagłówkiem `Host` będącym adresem IP, `localhost` albo domeną z `ALLOWED_HOSTS` (lista po przecinku, np. `ALLOWED_HOSTS=tracker.konuzastro.pl`); pozostałe dostają `403`. Jeśli reverse proxy nie przepisuje `Host` na `127.0.0.1`, ustaw `ALLOWED_HOSTS` i kieruj pod HTTPS cały ruch aplikacji oraz ścieżki `/api/astrobin-photo`, `/api/hips/` i `/api/photo/` (z limitem rozmiaru żądania co najmniej `40 MB` dla wysyłanych zdjęć).

Poza samym katalogiem `dist/` (jedynym udostępnianym przez HTTP) proces Node.js musi mieć obok dostęp do `server/`, współdzielonych modułów `src/lib/`, `public/data/catalog.json`, `package.json`, `package-lock.json` oraz produkcyjnych zależności w `node_modules/`.

Bez kluczy AstroBin endpoint `/api/astrobin-photo` zwraca `503`, brak zdjęcia dla obiektu daje `204`, a błąd lub timeout API daje `502` — w każdym z tych przypadków interfejs przełącza się automatycznie na `DSS2`. W trybie `npm run dev` działa ten sam kod backendu. Testy w `src/lib/productionServer.test.ts` sprawdzają serwer HTTP na lokalnym gnieździe z atrapą AstroBin.

Warstwy **NSNS** (kopuła nieba, kadrowanie, miniatury) przechodzą przez proxy `/api/hips/<zestaw>/…` w `server/hipsProxy.ts`. Źródłem jest serwer autora (`www.simg.de`): serwer pobiera kafelek PNG (650–800 KB) raz, przekodowuje go do JPEG (ok. 70–95 KB) i zapisuje w `HIPS_CACHE_DIR` (domyślnie `scripts/.cache/hips-proxy`), ograniczając ruch do 4 równoległych pobrań. Odpowiedzi `404` poza pokryciem są pamiętane do restartu.

Pełną kopię lokalną można pobrać poleceniem `node scripts/hips-mirror.ts [nsns-tc8] [nsns-rgb8] [nsns-ohs8]`. Bez argumentów skrypt pobiera wszystkie zestawy. OHS i SHO współdzielą `nsns-ohs8`, który zawiera też kafelki rzędu 6 (6,4″/piksel). [Wydanie v0.1.0](https://github.com/Konuz/Session-Planner/releases/tag/v0.1.0) zawiera gotowe archiwa dla wszystkich zestawów. Dla OHS/SHO rozpakuj kolejno `hips-proxy-nsns-ohs8-part1.tar` i `hips-proxy-nsns-ohs8-part2.tar` do tego samego katalogu `HIPS_CACHE_DIR`. Druga część zawiera `mirror-complete.json`. Po jego zapisaniu proxy odczytuje kafelki z dysku i pomija zapytania do źródła. Dane NSNS autorstwa S. Ziegenbalga podlegają licencji **CC BY-NC-SA 4.0** (podpis wyświetlany w interfejsie).

W przeglądarce obrazy HiPS trafiają do ograniczonego magazynu Cache Storage (128 gotowych obrazów i 512 kafelków), z zapisem serializowanym przez Web Locks między kartami. W przeglądarkach bez Web Locks odczyt istniejącego bufora oraz pobieranie działają normalnie, bez zapisu nowych wpisów.

## Serwer domowy z Linuksem i Cloudflare Tunnel

Przykład: laptop z CachyOS (Arch Linux) pod adresem `tracker.konuzastro.pl`. DNS domeny `konuzastro.pl` obsługuje Cloudflare (serwery nazw `*.ns.cloudflare.com`), więc rekordy zmienia się w panelu Cloudflare, nie u rejestratora. Cloudflare Tunnel łączy serwer z Cloudflare od środka: nie są potrzebne publiczny adres IP, przekierowanie portów ani DDNS, a HTTPS zapewnia certyfikat Cloudflare dla `*.konuzastro.pl`. HTTPS jest konieczny: bez niego przeglądarka wyłącza service worker, Cache Storage, Web Locks i geolokalizację.

### 1. Pakiety i kod

```bash
sudo pacman -S --needed nodejs-lts-krypton npm git base-devel rust python cloudflared
git clone https://github.com/Konuz/Session-Planner.git ~/Session-Planner
cd ~/Session-Planner
npm ci
node -e "import('sharp').then(s => console.log(s.default.versions))"
```

`nodejs-lts-krypton` to Node.js 24 (wyklucza się z pakietem `nodejs`). `npm ci` uruchamiaj na serwerze, bo `node_modules` z Windows zawiera binarki `sharp` dla innego systemu. Ostatnie polecenie sprawdza, czy `sharp` ładuje się na Linuksie.

### 2. Dane spoza repozytorium

Katalog `scripts/.cache` nie jest w git. Na serwer trzeba przenieść `scripts/.cache/hips-proxy` (pełna kopia NSNS, ok. 4,2 GB; zamiast niej można rozpakować archiwa z wydania v0.1.0, jak wyżej), `scripts/.cache/skyshot-data` (indeks Skyshota, ok. 0,8 GB) i `.env.local`. Z Windows najprościej jednym archiwum przez SSH (na serwerze najpierw `sudo systemctl enable --now sshd`), uruchamiając polecenia w katalogu repozytorium:

```powershell
tar -cf $env:TEMP\tracker-cache.tar -C scripts\.cache hips-proxy skyshot-data
scp $env:TEMP\tracker-cache.tar .env.local <użytkownik>@<serwer>:Session-Planner/
```

```bash
cd ~/Session-Planner
tar -xf tracker-cache.tar -C scripts/.cache
rm tracker-cache.tar
chmod 600 .env.local
```

Przy dostępie publicznym pełna kopia NSNS ze znacznikiem `mirror-complete.json` jest ważna: bez niej kafelki dla każdego odwiedzającego pośrednik pobiera z prywatnego serwera autora NSNS.

### 3. Skyshot i regresor

```bash
npm run setup:skyshot
```

Przy skopiowanym indeksie skrypt tylko kompiluje most `tracker-skyshot` dla Linuksa (plik `.exe` z Windows tu nie działa). Regresor jest opcjonalny: po instalacji pixi (pixi.sh) wystarczy `pixi install --manifest-path astro-regressor-main/pixi.toml`.

### 4. Usługa aplikacji

```bash
npm run build
mkdir -p ~/.config/systemd/user
cp deploy/konuzastro-tracker.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now konuzastro-tracker
sudo loginctl enable-linger $USER
journalctl --user -u konuzastro-tracker -f
```

[`deploy/konuzastro-tracker.service`](../deploy/konuzastro-tracker.service) to usługa użytkownika: zakłada repozytorium w `~/Session-Planner`, nasłuchuje tylko na `127.0.0.1:4173` i ustawia `ALLOWED_HOSTS=tracker.konuzastro.pl`. Przy innym katalogu, subdomenie albo ścieżce pixi (`command -v pixi`) popraw kopię w `~/.config/systemd/user/`. `enable-linger` uruchamia usługę przy starcie systemu, bez logowania. Bez `WorkingDirectory` nie wczyta się `.env.local` (AstroBin odpowie `503`), a bez `PIXI` regresor jest niedostępny.

### 5. Cloudflare Tunnel

Trasa dodana w kroku 2 publikuje aplikację od razu i bez logowania, dlatego najpierw skonfiguruj Access (sekcja 6).

1. W panelu Cloudflare: **Networking → Tunnels → Create Tunnel**, nazwa np. `t430`. Polecenie instalacji z panelu (`sudo cloudflared service install <token>`) uruchom na serwerze; tworzy ono usługę systemd `cloudflared`.
2. W tunelu: **Routes → Add route → Published application**. Hostname: `tracker` w domenie `konuzastro.pl`, Service URL: `http://127.0.0.1:4173`. Rekord DNS dla subdomeny Cloudflare dodaje sam.

Adres `127.0.0.1` zamiast `localhost`, bo serwer nasłuchuje tylko na IPv4. cloudflared przekazuje oryginalny nagłówek `Host`, stąd `ALLOWED_HOSTS` w usłudze; kontrola `Origin` w `/api/photo/*` przepuszcza wtedy `https://tracker.konuzastro.pl` bez zmian w kodzie.

### 6. Logowanie przez Cloudflare Access

Serwer nie ma własnego logowania, a rozwiązywanie zdjęć, regresor i zapytania z kluczem AstroBin obciążają serwer i limity właściciela. Do użytku prywatnego: **Zero Trust → Access controls → Applications → Create new application → Self-hosted and private**, publiczna nazwa `tracker.konuzastro.pl`, polityka Allow z regułą Include → Emails → własny adres i logowanie kodem jednorazowym (One-time PIN). Nie używaj reguły Include → Login Methods → One-time PIN: wpuszcza każdego, kto poda dowolny adres e-mail.

Service worker podaje interfejs z pamięci także po wygaśnięciu sesji Access; zapytania `/api/*` są wtedy przekierowywane do logowania i kończą się błędem. Ustaw długi czas sesji (Session Duration) i w razie błędów API przeładuj stronę z pominięciem service workera (Ctrl+Shift+R), co pokaże logowanie. Manifest PWA jest pobierany bez ciasteczek, więc za Access instalacja jako aplikacja wymaga `useCredentials: true` w konfiguracji `VitePWA` (teraz go nie ma).

### 7. Laptop jako serwer

W `/etc/systemd/logind.conf` ustaw `HandleLidSwitch=ignore` i `HandleLidSwitchExternalPower=ignore` (działa po ponownym uruchomieniu systemu), a w ustawieniach zasilania pulpitu wyłącz usypianie po zamknięciu pokrywy. Przy stale podłączonym zasilaczu warto ograniczyć ładowanie baterii, np. przez TLP.

### 8. Ograniczenia za Cloudflare

- Cloudflare zrywa żądanie, gdy serwer nie odpowie w ciągu 125 s (błąd `524`, na planie Free bez możliwości zmiany). `/api/photo/solve` wykonuje w jednym żądaniu podgląd FITS (limit 60 s), rozwiązanie (90 s) i siatkę (20 s). Typowe zdjęcie mieści się z zapasem, ale po wdrożeniu warto próbnie rozwiązać duży plik FITS.
- Plan Free przyjmuje żądania do 100 MB, więc limit zdjęć 40 MB wystarcza.
- Kafelki `/api/hips/*` (`max-age` 30 dni) i pliki `assets/` trafiają do pamięci podręcznej Cloudflare. Warunki CDN dla planów bez Enterprise pozwalają ograniczyć strony serwujące nieproporcjonalnie dużo obrazów; przy ruchu prywatnym nie ma to znaczenia.
- Każdy adres to osobny magazyn przeglądarki: plany i ustawienia z innego adresu przenosi „Kopia zapasowa” w widoku Sprzęt, a własne zdjęcia trzeba dodać ponownie.

### Aktualizacja

```bash
cd ~/Session-Planner
git pull
npm ci
npm run build
systemctl --user restart konuzastro-tracker
```

Po zmianie w `scripts/skyshot-bridge` dodatkowo `npm run setup:skyshot`.
