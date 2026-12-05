// Pozycja obiektu w przestrzeni 3D (three.js, ładowane leniwie z okna „Pozycja 3D”). Odległości z Wikidata (mediana
// podanych wartości), kierunek ze współrzędnych galaktycznych. Jedna scena: Droga Mleczna liniowo (1 j. = 1000 lś),
// dalsze obiekty w skali logarytmicznej. Zakładki Droga Mleczna i Wszechświat lokalny przelatują kamerą bliżej lub dalej;
// warstwy drugiej skali wygasza odległość kamery. W tle wszystkie obiekty katalogu z odległością. Ustawienia z paska okna.
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { galacticVector, type Vec3 } from '../lib/astro'
import { fmtDistance } from '../lib/format'
import { measureSince, perfNow } from '../lib/perf'
import { DEFAULT_ANNOTATION_COLORS, TYPE_INFO, type DSO, type ObjectType } from '../lib/catalog'
import { useCatalog, useSelected } from '../state/data'
import { useStore } from '../state/store'
import type { PhotoProject } from '../lib/photo'
import { EARTH_GLOBE, EARTH_STOP, GALACTIC_LIMIT_LY, LOG_UNIT, UNIVERSE_GALAXY_SCALE, UNIVERSE_MIN_SPAN, blendFades, earthRadius, layerFades, pinScale, startFadeBlend, sunPosition, type FadeBlend, type SpaceScale } from '../lib/space3d'
import { constellationView, framePose, sideView, SPACE_FAR, SPACE_FOV, type CameraPose } from '../lib/spaceCamera'
import { ease, lerpPose, nearFar, zoomPose, type Pose } from '../lib/spaceDive'
import {
  LOCAL_GROUP_SHAPES, MILKY_WAY_DIAMETER_LY, addStarNameLabels, dotTexture, fixedSizeTextSprite, galaxyPointLook,
  galaxyTexture, localGroupModel, milkyWayNearness, milkyWayPointCount, milkyWayProgressive, position, textSprite, toThree, type LocalGroupModel, type StarNameLayout,
} from './space3d/galaxyModels'
import { buildBackgroundPoints, drawBackgroundLabels, hitBackgroundLabel, sameMatrix, showTypes, type BackgroundLabelHit, type BackgroundPoints } from './space3d/backgroundOverlay'
import { twoFingerTouch } from './space3d/touchControls'
import { GALAXY_LEVELS, type ConstellationStar, type SpaceSettings } from './space3d/spaceSettings'
import { beyondTexture, glyphSprite } from './space3d/markerGlyphs'
import { createEarthAssets, createEarthMesh, EARTH_FRAME_MS, type EarthRig } from './space3d/earthModel'

/** Grot obiektu spoza Drogi Mlecznej: tyle długości linii od Ziemi i taka wielkość (ułamek wysokości kadru) jak w photoGuide. */
const BEYOND = 1.22
const MARK_BEYOND = 0.034
const MARK_PROJECTION_Y = 1 / Math.tan(THREE.MathUtils.degToRad(SPACE_FOV / 2))
/** Kółko z kursorem tyle pikseli od tarczy Ziemi (lub bliżej) przybliża do globu. */
const EARTH_HIT_PX = 8
/** Przybliżanie do globu: szybszy krok kółka (OrbitControls: 0,95^zoomSpeed na ząbek), bo prowadzi przez kilka rzędów wielkości. */
const EARTH_ZOOM_SPEED = 3

interface Props {
  settings: SpaceSettings
  photo: PhotoProject | null
  /** Wywoływane przy kliknięciu obiektu katalogu w scenie 3D (dezaktywuje aktywne zdjęcie). */
  onSelectObject?(): void
  /** Kliknięcie kropki wybranego obiektu (widocznej tylko bez aktywnego zdjęcia). */
  onPinClick?(): void
  /** Dostęp do sceny dla znaczników zdjęcia i nurkowania (null przy przebudowie i odmontowaniu). */
  onHandle?(handle: Space3DHandle | null): void
}

/** Scena Space3D dla modułów okna: znaczniki zdjęcia i nurkowanie do Obserwatorium. Uchwyt nie zmienia się przy zmianie zakładki. */
export interface Space3DHandle {
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  controls: OrbitControls
  renderer: THREE.WebGLRenderer
  mount: HTMLDivElement
  /** Płótno podpisów obiektów tła nad sceną. */
  overlay: HTMLCanvasElement
  sunPos: THREE.Vector3
  earth: THREE.Mesh | null
  /** Wywoływane na początku każdej klatki z czasem requestAnimationFrame. */
  hooks: Set<(now: number) => void>
  /** Elementy modułów zdjęcia pod wskaźnikiem (piksele sceny): trafienie ma pierwszeństwo przed obiektami tła;
   *  click = true oznacza kliknięcie, które moduł sam obsługuje. */
  claims: Set<(x: number, y: number, click: boolean) => boolean>
  /** Wywoływane w każdej klatce po ustawieniu kamery: rzuty podpisów w DOM liczone z kamery tej klatki, nie poprzedniej. */
  layout: Set<(now: number) => void>
  /** Punkty zdjęcia w scenie (żywe referencje): prędkość lotu i przesuwania kamery zależy od odległości do najbliższego. */
  anchors: Set<THREE.Vector3>
  invalidate(): void
  /** Koniec przelotu kamery i obrotu poglądowego. */
  stopIntro(): void
  /** Wywołanie, gdy kamera stoi (bez przelotu, powrotu soczewki i przenikania kryć): cięższa praca modułów okna
   *  (np. tworzenie sceny Obserwatorium) nie trafia w ruch kamery. Zwraca anulowanie. */
  afterFlight(callback: () => void): () => void
  /** Płynny przelot kamery z bieżącej pozy (cięcie przy ograniczonym ruchu). */
  flyTo(pose: CameraPose, ms?: number, zoom?: boolean): void
  /** Wybrany obiekt bez zdjęcia: przelot blisko jego kropki (on) albo powrót do zwykłego kadru Ziemia–obiekt. */
  zoomObject(on: boolean): void
  viewConstellation(abbr: string): void
  /** Klatki z zewnątrz: własna pętla stoi, a klatkę liczy step(now) (nurkowanie; w stanie zdjęcia brak klatek). */
  setExternal(on: boolean): void
  step(now: number): void
  /** Nadpisania nurkowania: kamera bez OrbitControls, krycie warstw tła i promień Ziemi w jednostkach sceny
   *  (earthBlend: 0 – znacznik do 7 px, 1 – earthRadius; pośrednie wartości dają płynną zmianę wielkości). */
  override: { camera: boolean; layerFade: number; labelFade: number; earthRadius: number | null; earthBlend: number }
}

const UP: Vec3 = [0, 1, 0]
/** Przelot kamery: startowy znad Galaktyki i krótszy przy zmianie obiektu lub kadru. */
const INTRO_MS = 2200
const FLY_MS = 900
/** Przelot przy zmianie zakładki (zbliżenie albo oddalenie ok. 8 razy). */
const SWITCH_MS = 1600
/** Powrót pola widzenia i gwiazdozbioru z widoku nieba do 3D, gdy użytkownik przejmie kamerę. */
const LENS_MS = 600
const easeOut = (t: number) => 1 - (1 - t) ** 3

export default function Space3D({ settings, photo, onSelectObject, onPinClick, onHandle }: Props) {
  const { scale, galaxyLevel, hiddenTypes, showConstellations, showStarNames, constellationChoice, constellations } = settings
  // Zakładka nie przebudowuje sceny: przy budowie wyznacza kadr startowy, potem zmienia ją efekt [o, scale, hasPhoto].
  const scaleRef = useRef(scale)
  scaleRef.current = scale
  const photoRef = useRef(photo)
  photoRef.current = photo
  const onSelectObjectRef = useRef(onSelectObject)
  onSelectObjectRef.current = onSelectObject
  const onHandleRef = useRef(onHandle)
  onHandleRef.current = onHandle
  const mountRef = useRef<HTMLDivElement>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  // OrbitControls zdejmuje listener klawisza Ctrl z getRootNode() płótna. React odłącza DOM przed sprzątaniem
  // useEffect, więc wtedy trafiłby w odłączony fragment i listener na document trzymałby całą scenę (audyt C01).
  useLayoutEffect(() => () => controlsRef.current?.disconnect(), [])
  const pinRef = useRef<HTMLDivElement>(null)
  // Punkty tła posortowane wg odległości: obiekty Galaktyki (filtr rodzajów) i galaktyki (suwak zmienia tylko zakres rysowania).
  const galacticRef = useRef<BackgroundPoints | null>(null)
  const extragalacticRef = useRef<BackgroundPoints | null>(null)
  const galaxyLevelRef = useRef(galaxyLevel)
  galaxyLevelRef.current = galaxyLevel
  const hiddenTypesRef = useRef(hiddenTypes)
  hiddenTypesRef.current = hiddenTypes
  const showConstellationsRef = useRef(showConstellations)
  showConstellationsRef.current = showConstellations
  const constellationGroupRef = useRef<THREE.Group | null>(null)
  const addConstellationsRef = useRef<(() => void) | null>(null)
  const constellationsRef = useRef(constellations)
  constellationsRef.current = constellations
  const showStarNamesRef = useRef(showStarNames)
  showStarNamesRef.current = showStarNames
  const screenTextSpritesRef = useRef<THREE.Sprite[]>([])
  const starNameLayoutsRef = useRef<StarNameLayout[]>([])
  const starNamesOverlayRef = useRef<HTMLDivElement>(null)
  const textLayoutDirty = useRef(true)
  /** Zmiana sceny poza pętlą (warstwy, filtry): następna klatka musi zostać wyrenderowana. */
  const sceneDirty = useRef(true)
  const scheduleFrameRef = useRef<(() => void) | null>(null)
  const showAnnotations = useStore((s) => s.show3DAnnotations)
  const annotationsRef = useRef(showAnnotations)
  annotationsRef.current = showAnnotations
  const showRegions = useStore((s) => s.showGalaxyRegions)
  const regionsRef = useRef(showRegions)
  regionsRef.current = showRegions
  const showGalaxyLines = useStore((s) => s.showGalaxyLines)
  const galaxyLinesRef = useRef(showGalaxyLines)
  galaxyLinesRef.current = showGalaxyLines
  const annotationColors = useStore((s) => s.annotationColors)
  const typeRGB = useMemo(() => Object.fromEntries(
    (Object.keys(TYPE_INFO) as ObjectType[]).map((type) => [type, Number.parseInt((annotationColors[type] ?? DEFAULT_ANNOTATION_COLORS[type]).slice(1), 16)]),
  ) as Record<ObjectType, number>, [annotationColors])
  const o = useSelected()
  const objectRef = useRef(o)
  objectRef.current = o
  const hasObject = !!o
  /** Zmiana wybranego obiektu, zakładki lub aktywności zdjęcia w istniejącej scenie (bez nowego renderera). */
  const showObjectRef = useRef<((object: DSO, scale: SpaceScale, force?: boolean) => void) | null>(null)
  const syncPhotoRef = useRef<(() => void) | null>(null)
  const constellationChoiceRef = useRef(constellationChoice)
  constellationChoiceRef.current = constellationChoice
  const { catalog } = useCatalog()
  const select = useStore((s) => s.select)
  const withDistance = useMemo(() => (catalog ? catalog.filter((c) => c.distLy !== null) : []), [catalog])

  useEffect(() => {
    const mount = mountRef.current
    const starNamesOverlay = starNamesOverlayRef.current
    if (!mount || !starNamesOverlay || !objectRef.current) return
    // Od budowy sceny (skala, obiekty tła, modele) do pierwszej narysowanej klatki.
    let sceneStart: number | null = perfNow()
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
    renderer.setPixelRatio(Math.min(1.5, devicePixelRatio))
    renderer.setSize(mount.clientWidth, mount.clientHeight)
    renderer.domElement.tabIndex = 0
    renderer.domElement.setAttribute('aria-label', 'Widok 3D. Lewy przycisk myszy: obrót wokół celu, prawy: rozglądanie, środkowy: przesuwanie, kółko: zbliżenie do kursora, WASD lub strzałki: lot, Q i E: w dół i w górę, Shift: szybciej.')
    mount.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(SPACE_FOV, mount.clientWidth / mount.clientHeight, 0.1, SPACE_FAR)
    const controls = new OrbitControls(camera, renderer.domElement)
    controlsRef.current = controls
    // PPM jest przechwytywany jako swobodne rozglądanie, bez obiegania celu przez OrbitControls.
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE }
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault()
    }
    renderer.domElement.addEventListener('mousedown', onMouseDown)
    // Kółko zbliża do miejsca pod kursorem (jak w grach i edytorach 3D), nie do środka kadru.
    controls.zoomToCursor = true
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.autoRotate = !reduced
    controls.autoRotateSpeed = 0.35
    // Zoom kółkiem kończy się, zanim najdalsze galaktyki wyjdą za płaszczyznę far.
    controls.maxDistance = 6000
    const disposables: { dispose(): void }[] = [renderer, controls, twoFingerTouch(controls)]
    constellationGroupRef.current = null
    addConstellationsRef.current = null
    screenTextSpritesRef.current = []
    starNameLayoutsRef.current = []
    const stars = galaxyTexture()
    disposables.push(stars)

    const sunPos = new THREE.Vector3(...sunPosition())
    // Podpisy mają stałą wielkość na ekranie; podpis punktu (anchor) trzyma też stały odstęp w pikselach od niego.
    const label = (text: string, color: string, anchor?: THREE.Vector3, offsetPx = 0) => {
      const sprite = textSprite(text, color)
      fixedSizeTextSprite(sprite, screenTextSpritesRef.current)
      sprite.renderOrder = 2
      if (anchor) {
        sprite.userData.anchor = anchor
        sprite.userData.offsetPx = offsetPx
        sprite.position.copy(anchor)
      }
      return sprite
    }

    // Zakładka sceny (zmienia ją showObjectRef) i krycia warstw z odległości kamery, liczone w każdej klatce.
    let tab: SpaceScale = scaleRef.current
    let fades = layerFades(Infinity, tab)
    // Tło: obiekty katalogu z odległością. Obiekty Galaktyki i galaktyki to osobne warstwy (filtr rodzajów, suwak galaktyk).
    const galactic = withDistance.filter((c) => c.distLy! < GALACTIC_LIMIT_LY).sort((a, b) => a.distLy! - b.distLy!)
    const extragalactic = withDistance.filter((c) => c.distLy! > GALACTIC_LIMIT_LY && !LOCAL_GROUP_SHAPES[c.id]).sort((a, b) => a.distLy! - b.distLy!)
    const localGroup = withDistance.filter((c) => LOCAL_GROUP_SHAPES[c.id])
    galacticRef.current = buildBackgroundPoints(scene, disposables, typeRGB, galactic, 5, GALAXY_LEVELS.map(() => galactic.length))
    showTypes(galacticRef.current, hiddenTypesRef.current)
    extragalacticRef.current = buildBackgroundPoints(scene, disposables, typeRGB, extragalactic, 2.5, GALAXY_LEVELS.map(({ maxLy }) => extragalactic.filter((c) => c.distLy! <= maxLy).length))
    extragalacticRef.current.geometry.setDrawRange(0, extragalacticRef.current.counts[galaxyLevelRef.current])
    const galacticPoints = galacticRef.current
    const extragalacticPoints = extragalacticRef.current

    const localGalaxyModels: LocalGroupModel[] = []
    /** Warstwy Wszechświata lokalnego (płaszczyzna, jej podpisy, linie do galaktyk): krycie z odległości kamery. */
    const extragalacticFaders: ((fade: number, labelFade: number) => void)[] = []
    const constellationPoints: { group: THREE.Group; position: THREE.Vector3 }[] = []
    const constellationFigures = new Map<string, { group: THREE.Group; lines: LineSegments2; dots: THREE.Points; segments: number[]; stars: THREE.Vector3[] }>()
    let skyView: { group: THREE.Group; forward: THREE.Vector3; amount: number; update(amount: number): void; project(star: Vec3): Vec3; restore(): void } | null = null
    let constellationReturn: { abbr: string; pose: CameraPose; fov: number; near: number } | null = null
    /** Przybliżanie do globu Ziemi (setEarthFocus): cel obrotu w środku Ziemi, bez przybliżania do kursora. */
    let earthFocus = false
    const clearSkyView = () => {
      if (!skyView) return
      skyView.restore()
      skyView = null
      controls.zoomToCursor = !earthFocus
      textLayoutDirty.current = sceneDirty.current = true
    }
    {
      // Dane mogą nadejść już w trakcie przelotu startowego: dołącz je bez nowego renderera i resetu kamery.
      addConstellationsRef.current = () => {
        const constellations = constellationsRef.current
        if (!constellations || constellationGroupRef.current) return
        const group = new THREE.Group()
        const material = new LineMaterial({ color: 0x00e0ff, linewidth: 1.6, transparent: true, opacity: 0.9, depthWrite: false })
        const dot = dotTexture()
        const starMaterial = new THREE.PointsMaterial({ color: 0xc5f7ff, size: 5, sizeAttenuation: false, map: dot, transparent: true, depthWrite: false })
        disposables.push(material, starMaterial, dot)
        for (const c of constellations.constellations) {
          const segments: number[] = []
          const points = new Map<string, THREE.Vector3>()
          for (const line of c.lines) {
            for (let i = 1; i < line.length; i++) {
              const a = line[i - 1], b = line[i]
              // Brak pomiaru przerywa linię; nie łączymy sąsiadów ponad brakującą gwiazdą.
              if (!a || !b) continue
              for (const s of [a, b]) {
                const p = position({ raDeg: s[0], decDeg: s[1] }, s[2])
                segments.push(p.x, p.y, p.z)
                points.set(s.join(','), p)
              }
            }
          }
          const figure = new THREE.Group()
          figure.name = c.abbr
          figure.visible = constellationChoiceRef.current === 'all' || constellationChoiceRef.current === c.abbr
          for (const point of points.values()) constellationPoints.push({ group: figure, position: point })
          const geometry = new LineSegmentsGeometry().setPositions(segments)
          const lines = new LineSegments2(geometry, material)
          const stars = [...points.values()]
          const starGeometry = new THREE.BufferGeometry().setFromPoints(stars)
          const dots = new THREE.Points(starGeometry, starMaterial)
          figure.add(lines, dots)
          constellationFigures.set(c.abbr, { group: figure, lines, dots, segments, stars })
          const nameGroup = new THREE.Group()
          nameGroup.name = 'star-names'
          nameGroup.visible = showStarNamesRef.current
          nameGroup.userData.stars = c.stars ?? []
          nameGroup.userData.labelsAdded = false
          if (showStarNamesRef.current) {
            starNameLayoutsRef.current.push(addStarNameLabels(nameGroup, c.stars ?? [], starNamesOverlay))
            nameGroup.userData.labelsAdded = true
          }
          figure.add(nameGroup)
          group.add(figure)
          disposables.push(geometry, starGeometry)
        }
        group.visible = showConstellationsRef.current && tab === 'galaxy'
        scene.add(group)
        constellationGroupRef.current = group
        textLayoutDirty.current = true
        sceneDirty.current = true
      }
      addConstellationsRef.current()
    }
    // Droga Mleczna na dopisywanym buforze: nowa klatka tylko wtedy, gdy dopisane punkty mieszczą się w bieżącej gęstości.
    const mwModel = milkyWayProgressive(stars, (from) => {
      if (from >= milkyWayPointCount(camera.position.length())) return
      sceneDirty.current = true
      scheduleFrameRef.current?.()
    })
    const mw = mwModel.points
    scene.add(mw)
    disposables.push(mw.geometry, mw.material, { dispose: mwModel.dispose })
    {
      // Płaszczyzna Galaktyki przez Ziemię jak na plakacie „The Closest Stars”: dysk z poświatą ku krawędzi (1 mld lś),
      // pierścienie 1, 10 i 100 mln lś, 12 szprych i podpisy pierścieni po jednej stronie; promienie w skali log. jak dotąd.
      const rings = [[1e6, '1 mln lś'], [1e7, '10 mln lś'], [1e8, '100 mln lś'], [1e9, '1 mld lś']] as const
      const ringRadius = (ly: number) => Math.log10(ly / 1e4) * LOG_UNIT
      const discR = ringRadius(1e9)
      const discMaterial = new THREE.ShaderMaterial({
        // Krycie w uniformie: wygaszanie warstw i nurkowanie zmieniają je jak przy liniach gwiazdozbiorów.
        uniforms: { radius: { value: discR }, opacity: { value: 1 } },
        vertexShader: 'varying vec2 vPos; void main() { vPos = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: `uniform float radius; uniform float opacity; varying vec2 vPos;
          void main() {
            float d = length(vPos) / radius;
            vec3 col = mix(vec3(0.02, 0.05, 0.16), vec3(0.0, 0.32, 0.62), smoothstep(0.25, 1.0, d));
            gl_FragColor = vec4(col, (0.14 + 0.3 * smoothstep(0.55, 1.0, d)) * opacity);
          }`,
        transparent: true, depthWrite: false, side: THREE.DoubleSide,
      })
      const disc = new THREE.Mesh(new THREE.CircleGeometry(discR, 192), discMaterial)
      disc.rotation.x = -Math.PI / 2
      disposables.push(disc.geometry, discMaterial)
      const circle = (r: number) => Array.from({ length: 256 }, (_, i) => {
        const a0 = (i / 256) * Math.PI * 2, a1 = ((i + 1) / 256) * Math.PI * 2
        return [r * Math.cos(a0), 0, r * Math.sin(a0), r * Math.cos(a1), 0, r * Math.sin(a1)]
      }).flat()
      const spokes = Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2
        return [110 * Math.cos(a), 0, 110 * Math.sin(a), discR * Math.cos(a), 0, discR * Math.sin(a)]
      }).flat()
      const planeLines = ([
        [circle(discR), 0x00e0ff, 2.2, 0.95],
        ...rings.slice(0, -1).map(([ly]) => [circle(ringRadius(ly)), 0x3aa8ff, 1.2, 0.55] as const),
        [spokes, 0x3aa8ff, 1, 0.32],
      ] as const).map(([positions, color, linewidth, opacity]) => {
        const material = new LineMaterial({ color, linewidth, transparent: true, opacity, depthWrite: false })
        const line = new LineSegments2(new LineSegmentsGeometry().setPositions(positions), material)
        disposables.push(line.geometry, material)
        return { line, material, opacity }
      })
      const plane = new THREE.Group()
      plane.position.copy(sunPos)
      plane.add(disc, ...planeLines.map((l) => l.line))
      scene.add(plane)
      // Podpis nad pierścieniem po stronie antycentrum (−x), w stałej odległości od niego na ekranie.
      const ringLabels = rings.map(([ly, text]) => label(text, '#6fdcf0', new THREE.Vector3(sunPos.x - ringRadius(ly), sunPos.y, sunPos.z), 10))
      scene.add(...ringLabels)
      extragalacticFaders.push((fade, labelFade) => {
        plane.visible = fade > 0
        discMaterial.uniforms.opacity.value = fade
        for (const { material, opacity } of planeLines) material.opacity = opacity * fade
        for (const t of ringLabels) {
          t.visible = labelFade > 0
          t.material.opacity = labelFade
        }
      })
      localGroup.forEach((c) => {
        // Zagęszczenie dopisywane w wolnych chwilach: nowa klatka, gdy dopisane punkty mieszczą się w bieżącej gęstości.
        const model = localGroupModel(c, LOCAL_GROUP_SHAPES[c.id], stars, () => { sceneDirty.current = true; scheduleFrameRef.current?.() })
        model.points.position.copy(position(c, c.distLy!))
        localGalaxyModels.push(model)
        scene.add(model.points)
        disposables.push(model, model.points.geometry, model.points.material)
      })
      // Linie do galaktyk (warstwa w „Warstwach”): pionowo od galaktyk Grupy Lokalnej (modele i punkty do 5 mln lś) do
      // płaszczyzny Galaktyki przez Ziemię, z kropką u podstawy. Dalsze galaktyki leżą za gęsto na linie.
      const segments: number[] = []
      const feet: number[] = []
      for (const c of [...localGroup, ...extragalactic.filter((c) => c.type === 'G' && c.distLy! <= GALAXY_LEVELS[0].maxLy)]) {
        const p = position(c, c.distLy!)
        segments.push(p.x, p.y, p.z, p.x, sunPos.y, p.z)
        feet.push(p.x, sunPos.y, p.z)
      }
      const lineMaterial = new LineMaterial({ color: 0x00e0ff, linewidth: 1, transparent: true, opacity: 0.55, depthWrite: false })
      const lines = new LineSegments2(new LineSegmentsGeometry().setPositions(segments), lineMaterial)
      const footMaterial = new THREE.PointsMaterial({ color: 0x00e0ff, size: 3, sizeAttenuation: false, transparent: true, opacity: 0.8, depthWrite: false })
      const footPoints = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(feet, 3)), footMaterial)
      const galaxyLines = new THREE.Group()
      galaxyLines.add(lines, footPoints)
      scene.add(galaxyLines)
      disposables.push(lines.geometry, lineMaterial, footPoints.geometry, footMaterial)
      extragalacticFaders.push((fade) => {
        galaxyLines.visible = fade > 0 && galaxyLinesRef.current
        lineMaterial.opacity = 0.55 * fade
        footMaterial.opacity = 0.8 * fade
      })
    }

    // Ziemia jako umowny znacznik naszego położenia (rozmiar poza skalą).
    let earth: THREE.Mesh
    let earthRig: EarthRig
    {
      const assets = createEarthAssets(import.meta.env.BASE_URL, renderer.capabilities.getMaxAnisotropy(), () => { sceneDirty.current = true; scheduleFrameRef.current?.() })
      // Kula jednostkowa: promień w scenie ustawia skala (znacznik do 7 px, nie więcej niż earthCap).
      earthRig = createEarthMesh(1, assets)
      earth = earthRig.mesh
      const axis = new THREE.Group()
      axis.position.copy(sunPos)
      // Biegun ziemski J2000: l = 122,932°, b = 27,128°; płaszczyzna Galaktyki to XZ.
      // https://asc.harvard.edu/ciao/ahelp/prop-coords.html
      axis.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), toThree(galacticVector({ raDeg: 0, decDeg: 90 })).normalize())
      axis.add(earth)
      scene.add(axis)
      scene.add(new THREE.AmbientLight(0xcfe4ff, 0.65))
      const light = new THREE.DirectionalLight(0xfff8ee, 2.1)
      light.position.copy(sunPos).add(new THREE.Vector3(10, 15, 10))
      light.target.position.copy(sunPos)
      scene.add(light, light.target)
      disposables.push(assets, ...earthRig.disposables)
    }
    const earthLabel = label('Ziemia', '#93cfff', sunPos, -30)
    const mwLabel = label('Droga Mleczna', '#e6edf7')
    mwLabel.position.set(0, -4.2 / UNIVERSE_GALAXY_SCALE, 0)
    scene.add(earthLabel, mwLabel)
    // Warstwy z przełącznikami jednej zakładki: gwiazdozbiory i podpisy Ziemi, centrum Galaktyki albo Drogi Mlecznej.
    const applyScale = () => {
      if (constellationGroupRef.current) constellationGroupRef.current.visible = showConstellationsRef.current && tab === 'galaxy'
      earthLabel.visible = tab === 'galaxy'
      mwLabel.visible = tab === 'universe'
      textLayoutDirty.current = sceneDirty.current = true
    }
    applyScale()
    // Krycia warstw: zakładka ma swoje warstwy w pełni, druga skala zależy od odległości kamery od początku układu, a po zmianie
    // zakładki krycia obu zakładek się przenikają, od kryć ostatniej klatki (własny zegar: przerwany przelot nie daje skoku).
    // Nurkowanie mnoży je przez swoje wygaszanie (podpisy gasną szybciej).
    let fadeBlend: (Omit<FadeBlend, 'start'> & { start: number | null }) | null = null
    const applyFades = (now: number) => {
      const distance = camera.position.length()
      fades = layerFades(distance, tab)
      if (fadeBlend) {
        fadeBlend.start ??= now
        const blended = blendFades(fadeBlend as FadeBlend, distance, tab, now, ease)
        fades = blended.fades
        if (blended.done) fadeBlend = null
      }
      const layer = override.layerFade, labels = override.labelFade
      galacticPoints.material.opacity = 0.8 * fades.galactic * layer
      galacticPoints.material.visible = fades.galactic * layer > 0
      extragalacticPoints.material.opacity = 0.8 * fades.extragalactic * layer
      extragalacticPoints.material.visible = fades.extragalactic * layer > 0
      for (const fader of extragalacticFaders) fader(fades.extragalactic * layer, fades.extragalactic * labels)
      earthLabel.material.opacity = fades.galactic * labels
      mwLabel.material.opacity = fades.extragalactic * labels
    }

    // Przelot kamery: jedna interpolacja pozy (cel liniowo, kamera po sferze wokół celu), startowa znad Galaktyki.
    camera.position.set(0, tab === 'galaxy' ? 120 : 200 / UNIVERSE_GALAXY_SCALE, 0.01)
    let flight: { from: Pose; to: Pose; start: number | null; ms: number; easing(t: number): number; zoom: boolean; fromFov: number; toFov: number; fromNear: number; toNear: number; fromSky: number; toSky: number } | null = null
    /** Powrót do zwykłego pola widzenia i gwiazdozbioru 3D po przejęciu kamery w widoku nieba (kamera zostaje u użytkownika). */
    let lens: { start: number | null; fov: number; sky: number } | null = null
    /** Płaszczyzna near widoku (przelot, widok nieba); przy globie Ziemi kamera dostaje mniejszą (step). */
    let baseNear = camera.near
    const setProjection = (fov: number, near: number) => {
      baseNear = near
      if (fov === camera.fov && near === camera.near) return
      camera.fov = fov
      camera.near = near
      camera.updateProjectionMatrix()
    }
    // Kółko z kursorem na Ziemi: cel obrotu dochodzi płynnie do środka Ziemi (step), przybliżanie prowadzi prosto do globu
    // i zatrzymuje się nad nim (minDistance), a lewy przycisk obraca kamerę wokół globu. Kółko obok Ziemi, przelot,
    // przesuwanie, rozglądanie i klawisze wracają do zwykłego przybliżania do kursora.
    const earthHit = { x: 0, y: 0, radius: 0, ahead: false }
    const setEarthFocus = (on: boolean) => {
      if (on === earthFocus) return
      earthFocus = on
      controls.zoomToCursor = !on && !skyView
      controls.zoomSpeed = on ? EARTH_ZOOM_SPEED : 1
      controls.minDistance = on ? Math.min(earthCap, EARTH_GLOBE) * EARTH_STOP : 0
    }
    const onWheel = (e: WheelEvent) => {
      if (override.camera) return
      const r = renderer.domElement.getBoundingClientRect()
      const over = earthHit.ahead && Math.hypot(e.clientX - r.left - earthHit.x, e.clientY - r.top - earthHit.y) <= Math.max(earthHit.radius, 7) + EARTH_HIT_PX
      if (over && !earthFocus) {
        // Cel na osi widoku na głębokości Ziemi: pierwszy krok kółka nie leci ku dawnemu celowi, a widok nie przeskakuje.
        const forward = camera.getWorldDirection(new THREE.Vector3())
        controls.target.copy(camera.position).addScaledVector(forward, camera.position.distanceTo(sunPos))
      }
      setEarthFocus(over)
    }
    /** zoom: przelot zakładek, odległość od celu zmienia się geometrycznie (zoomPose). */
    const fly = (pose: CameraPose, ms: number, fov = SPACE_FOV, near = 0.1, toSky = 0, easing = easeOut, zoom = false) => {
      setEarthFocus(false)
      // Wyzeruj bezwładność, zachowując pozę ostatniej widocznej klatki.
      const position = camera.position.toArray() as Vec3
      const target = controls.target.toArray() as Vec3
      const damping = controls.enableDamping
      controls.enableDamping = false
      controls.update()
      controls.enableDamping = damping
      camera.position.set(...position)
      controls.target.set(...target)
      camera.lookAt(controls.target)
      sceneDirty.current = true
      scheduleFrame()
      // Nowy przelot prowadzi pole widzenia i gwiazdozbiór od ich bieżących wartości.
      lens = null
      if (reduced) {
        flight = null
        camera.position.set(...pose.position)
        controls.target.set(...pose.target)
        setProjection(fov, near)
        if (toSky === 0) clearSkyView()
        else skyView?.update(toSky)
        return
      }
      flight = { from: { position, target, up: UP }, to: { ...pose, up: UP }, start: null, ms, easing, zoom, fromFov: camera.fov, toFov: fov, fromNear: camera.near, toNear: near, fromSky: skyView?.amount ?? 0, toSky }
    }
    /** Użytkownik przejął kamerę w widoku nieba lub w drodze do niego: pole widzenia i gwiazdozbiór wracają płynnie. */
    const settleLens = () => {
      if (lens || (camera.fov === SPACE_FOV && !skyView)) return
      lens = { start: null, fov: camera.fov, sky: skyView?.amount ?? 0 }
      scheduleFrame()
    }

    // Wybrany obiekt: linia od Ziemi, pion do płaszczyzny Galaktyki i podpis. Zmiana obiektu przebudowuje tylko
    // tę grupę i przestawia kamerę przelotem; scena, renderer i kontekst WebGL zostają.
    const objectGuide = new THREE.Group()
    scene.add(objectGuide)
    let current = objectRef.current!
    let target = sunPos.clone()
    let placed = false
    // Największy promień znacznika Ziemi: nie zasłania bliskiego obiektu.
    let earthCap = 0.35
    // Grot obiektu spoza Drogi Mlecznej (jak w photoGuide): stały ułamek wysokości kadru niezależnie od pola widzenia.
    let beyondSprite: THREE.Sprite | null = null
    const showObject = (object: DSO, ms: number, zoom = false) => {
      // Widok nieba gwiazdozbioru nie znika od razu: przelot (albo bez niego powrót soczewki) prowadzi go z powrotem do 3D.
      constellationReturn = null
      for (const child of [...objectGuide.children]) {
        objectGuide.remove(child)
        if (child instanceof THREE.Sprite) {
          screenTextSpritesRef.current = screenTextSpritesRef.current.filter((sprite) => sprite !== child)
          child.material.map?.dispose()
          child.material.dispose()
        } else {
          const line = child as THREE.Line
          line.geometry.dispose()
          ;(line.material as THREE.Material).dispose()
        }
      }
      beyondSprite = null
      current = object
      const dist = object.distLy ?? null
      // Obiekt dalszy niż zasięg skali Drogi Mlecznej pokazany jak bez odległości: tylko kierunek, bez oddalania kadru.
      placed = dist !== null && !(tab === 'galaxy' && dist > GALACTIC_LIMIT_LY)
      // Obiekt Galaktyki bez odległości w skali Wszechświata: zbliżenie na Drogę Mleczną, w której kończy się jego kierunek.
      const insideMilkyWay = dist === null && object.type !== 'G' && object.type !== 'GG'
      const minSpan = tab === 'galaxy' ? 8 : insideMilkyWay ? 16 / UNIVERSE_GALAXY_SCALE : UNIVERSE_MIN_SPAN
      const dir = toThree(galacticVector(object)).normalize()
      target = placed ? position(object, dist!) : sunPos.clone()
      // Rozmiar kadru wokół celu: kreski linii skalują się z nim, punkty i podpisy mają stały rozmiar w pikselach.
      const sep = sunPos.distanceTo(target)
      const k = Math.max(minSpan, sep * 2.2) / 40
      earthCap = (sep > 0 ? Math.min(0.5 * k, sep * 0.15) : 0.5 * k) * 0.7
      const dashes = { dashSize: 0.25 * k, gapSize: 0.18 * k }
      if (placed) {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([sunPos, target]), new THREE.LineDashedMaterial({ color: 0x00e0ff, ...dashes, transparent: true, opacity: 0.8 }))
        line.computeLineDistances()
        objectGuide.add(line)
        // We Wszechświecie lokalnym pion obiektu do płaszczyzny Galaktyki pokazuje wysokość nad nią; w Drodze Mlecznej tylko przerywana.
        if (tab === 'universe') {
          const foot = new THREE.Vector3(target.x, sunPos.y, target.z)
          objectGuide.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([target, foot]), new THREE.LineBasicMaterial({ color: 0x00e0ff, transparent: true, opacity: 0.6 })))
        }
        objectGuide.add(
          label(object.id, '#00e0ff', target, 26),
          label(`Od Ziemi ≈ ${fmtDistance(dist)}`, '#00e0ff', target, 42),
        )
      } else {
        // Tylko kierunek ze Słońca. Ta sama informacja w obu skalach: obiekt Galaktyki leży w Drodze Mlecznej
        // (promień kończy się na jej krawędzi), galaktyka poza nią (promień wychodzi poza Drogę Mleczną).
        // Przecięcie promienia ze sferą wokół centrum Galaktyki (krawędź dysku albo granica Drogi Mlecznej) lub Ziemi (1 mld lś).
        const radius = insideMilkyWay ? MILKY_WAY_DIAMETER_LY / 2000 : tab === 'galaxy' ? GALACTIC_LIMIT_LY / 1000 : Math.log10(1e9 / 1e4) * LOG_UNIT
        const b = sunPos.dot(dir)
        const length = !insideMilkyWay && tab === 'universe' ? radius : -b + Math.sqrt(b * b - sunPos.lengthSq() + radius * radius)
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([sunPos, sunPos.clone().addScaledVector(dir, length)]), new THREE.LineDashedMaterial({ color: 0x00e0ff, ...dashes }))
        line.computeLineDistances()
        objectGuide.add(line)
        if (!insideMilkyWay && tab === 'galaxy') {
          // Obiekt poza Drogą Mleczną: słabsze przedłużenie linii i grot za nim, jak dla obiektów zdjęcia.
          const end = sunPos.clone().addScaledVector(dir, length * BEYOND)
          const beyond = new THREE.Line(new THREE.BufferGeometry().setFromPoints([sunPos.clone().addScaledVector(dir, length), end]),
            new THREE.LineDashedMaterial({ color: 0x00e0ff, dashSize: 0.09 * k, gapSize: 0.25 * k, transparent: true, opacity: 0.45, depthWrite: false }))
          beyond.computeLineDistances()
          beyondSprite = glyphSprite(beyondTexture('#00e0ff'), MARK_BEYOND)
          beyondSprite.position.copy(end)
          objectGuide.add(beyond, beyondSprite)
        }
      }
      textLayoutDirty.current = true
      sceneDirty.current = true
      lastLabelW = 0
      frameReach = placed ? target : sunPos.clone().addScaledVector(dir, minSpan * 0.4)
      frameMinSpan = minSpan
      frameUnit = k
      // Kadr zdjęcia ustawiają jego moduły (linia widzenia w Drodze Mlecznej, okno we Wszechświecie lokalnym).
      if (photoRef.current) { settleLens(); return }
      frameObject(ms, zoom)
    }
    let frameReach = sunPos.clone(), frameMinSpan = 8, frameUnit = 0.2
    /** Kamera z boku linii Ziemia–obiekt; w Drodze Mlecznej po zewnętrznej stronie, żeby dysk Galaktyki był tłem. */
    const frameObject = (ms: number, zoom = false) => {
      const middle = sunPos.clone().lerp(frameReach, 0.5)
      const sight = frameReach.clone().sub(sunPos)
      fly(framePose([sunPos.toArray() as Vec3, frameReach.toArray() as Vec3], sideView(sight.toArray() as Vec3, tab === 'galaxy' ? [middle.x, 0, middle.z] : undefined),
        { fovDeg: SPACE_FOV, aspect: camera.aspect, room: [0.42, 0.42], minDistance: frameMinSpan * 1.08 }), ms, SPACE_FOV, 0.1, 0, zoom ? ease : easeOut, zoom)
    }
    // Zmiana zakładki (także razem z obiektem) to jeden przelot ze zmianą skali; sama zmiana obiektu – zwykły przelot.
    showObjectRef.current = (object, scale, force = false) => {
      if (scale !== tab) {
        // Start pierwszej klatki przenikania ustawia applyFades (czas rAF).
        fadeBlend = !reduced && !override.camera
          ? { ...startFadeBlend(fades, camera.position.length(), tab, 0, SWITCH_MS), start: null }
          : null
        tab = scale
        applyScale()
        showObject(object, SWITCH_MS, true)
      } else if (object !== current || force) showObject(object, FLY_MS)
    }
    syncPhotoRef.current = () => {
      lastLabelW = 0
      textLayoutDirty.current = true
      sceneDirty.current = true
    }
    let raf = 0
    let compiled = false
    let disposed = false
    let external = false
    let wantsFrame = false
    let lastTick = performance.now()
    let animNow = 0
    const pressedKeys = new Set<string>()
    let rightLook: { pointerId: number; x: number; y: number; distance: number; yaw: number; pitch: number; position: THREE.Vector3 } | null = null
    const moveKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'])
    let fast = false
    const scheduleFrame = () => {
      if (disposed || !compiled || raf || external || document.hidden) return
      lastTick = performance.now()
      raf = requestAnimationFrame(tick)
    }
    scheduleFrameRef.current = scheduleFrame
    const anchors: Space3DHandle['anchors'] = new Set()
    const origin = new THREE.Vector3()
    /** Odległość kamery od najbliższego obiektu sceny: Ziemi, wybranego obiektu, środka skali i punktów zdjęcia.
     *  Od niej zależy prędkość lotu i przesuwania: przy obiekcie ruch jest precyzyjny, z daleka szybki. */
    const nearest = () => {
      let d = Math.min(camera.position.distanceTo(sunPos), camera.position.distanceTo(origin))
      if (placed) d = Math.min(d, camera.position.distanceTo(target))
      for (const anchor of anchors) d = Math.min(d, camera.position.distanceTo(anchor))
      return Math.max(d, 0.02)
    }
    /** Przejęcie kamery (przeciąganie, klawisze, rozglądanie, przesuwanie): przelot staje w bieżącej pozie, a jego
     *  zmiana pola widzenia i gwiazdozbioru nie zostaje w połowie, tylko wraca płynnie do zwykłego widoku 3D. */
    const stopFly = () => {
      if (flight && (flight.toSky > 0 || flight.toFov !== SPACE_FOV || skyView)) settleLens()
      flight = null
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement
      if ((active !== renderer.domElement && !active?.classList.contains('constellation-select')) || !moveKeys.has(e.code) || e.altKey || e.ctrlKey || e.metaKey) return
      e.preventDefault()
      renderer.domElement.focus({ preventScroll: true })
      pressedKeys.add(e.code)
      fast = e.shiftKey
      stopFly()
      setEarthFocus(false)
      controls.autoRotate = false
      scheduleFrame()
    }
    const onKeyUp = (e: KeyboardEvent) => { pressedKeys.delete(e.code); fast = e.shiftKey }
    const clearPressedKeys = () => pressedKeys.clear()
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', clearPressedKeys)
    const textWorldPosition = new THREE.Vector3()
    const textCameraPosition = new THREE.Vector3()
    const nameScreenPosition = new THREE.Vector3()
    const earthScreenPosition = new THREE.Vector3()
    const starScreenPosition = new THREE.Vector3()
    const projectedAnchor = new THREE.Vector3()
    const constellationDirection = new THREE.Vector3()
    const cameraUp = new THREE.Vector3()
    const leaderEnd = new THREE.Vector3()
    controls.addEventListener('start', () => {
      stopFly()
      controls.autoRotate = false
      scheduleFrame()
    })
    controls.addEventListener('change', scheduleFrame)
    const moveForward = new THREE.Vector3()
    const moveRight = new THREE.Vector3()
    const moveDelta = new THREE.Vector3()
    const pinProjected = new THREE.Vector3()
    const labelCameraMatrix = new THREE.Matrix4()
    const labelProjMatrix = new THREE.Matrix4()
    const textCameraMatrix = new THREE.Matrix4()
    const textProjMatrix = new THREE.Matrix4()
    const constCamMatrix = new THREE.Matrix4()
    const constProjMatrix = new THREE.Matrix4()
    let constW = 0, constH = 0, constTab: SpaceScale | null = null, constShow = false, constChoice = '', constSky = -1, constCount = -1, constRadiusPx = 7
    let lastTextWidth = 0, lastTextHeight = 0, lastTextGuideVisible = false
    let lastLabelW = 0, lastLabelH = 0, lastLabelAnnotations: boolean | null = null, lastLabelLevel = -1
    let lastRegionAlpha = -1
    let lastLabelHidden: readonly ObjectType[] | null = null, lastLabelScale: SpaceScale | null = null, lastLabelPhoto = false
    // Renderowanie na żądanie: bez ruchu kamery i zmian sceny nie rysujemy co klatkę (GPU, bateria).
    const renderedCamera = new THREE.Matrix4()
    const renderedProjection = new THREE.Matrix4()
    let renderedWidth = 0, renderedHeight = 0, renderedGuide: boolean | null = null, lastRender = -Infinity
    sceneDirty.current = true
    const hooks = new Set<(now: number) => void>()
    const claims: Space3DHandle['claims'] = new Set()
    const layout: Space3DHandle['layout'] = new Set()
    /** Oczekujący na koniec ruchu kamery (afterFlight) i poza kamery z poprzedniej klatki. */
    const calm = new Set<() => void>()
    const calmCamera = new THREE.Matrix4()
    const override: Space3DHandle['override'] = { camera: false, layerFade: 1, labelFade: 1, earthRadius: null, earthBlend: 0 }
    let sizedW = mount.clientWidth, sizedH = mount.clientHeight
    const fitSize = () => {
      if (mount.clientWidth === sizedW && mount.clientHeight === sizedH) return
      sizedW = mount.clientWidth
      sizedH = mount.clientHeight
      sizeLabels()
      camera.aspect = sizedW / Math.max(1, sizedH)
      camera.updateProjectionMatrix()
      renderer.setSize(sizedW, sizedH)
    }
    const step = (now: number) => {
      fitSize()
      for (const hook of hooks) hook(now)
      // Pierwsza klatka bywa liczona z performance.now() (tick() wprost), następne z wcześniejszego czasu rAF: bez cofania.
      const delta = Math.min(Math.max(0, now - lastTick) / 1000, 0.05)
      lastTick = now
      // Zegar przelotów, powrotu soczewki i przenikania kryć: suma kroków klatek, każdy najwyżej 50 ms. Długa klatka
      // (kompilacja shaderów przy pierwszym rysowaniu, wysyłka tekstur) wstrzymuje ruch zamiast przeskoczyć część przelotu.
      animNow += delta * 1000
      if (!reduced) earthRig.spin(now)
      if (flight && !override.camera) {
        flight.start ??= animNow
        const t = Math.min(1, (animNow - flight.start) / flight.ms)
        const eased = flight.easing(t)
        const pose = (flight.zoom ? zoomPose : lerpPose)(flight.from, flight.to, eased)
        skyView?.update(THREE.MathUtils.lerp(flight.fromSky, flight.toSky, eased))
        setProjection(THREE.MathUtils.lerp(flight.fromFov, flight.toFov, eased), THREE.MathUtils.lerp(flight.fromNear, flight.toNear, eased))
        camera.position.set(...pose.position)
        controls.target.set(...pose.target)
        if (t >= 1) {
          if (flight.toSky === 0) clearSkyView()
          flight = null
        }
      }
      if (lens && !flight && !override.camera) {
        lens.start ??= animNow
        const t = Math.min(1, (animNow - lens.start) / LENS_MS)
        const eased = ease(t)
        setProjection(THREE.MathUtils.lerp(lens.fov, SPACE_FOV, eased), baseNear)
        skyView?.update(lens.sky * (1 - eased))
        if (t >= 1) {
          lens = null
          clearSkyView()
        }
      }
      if (!flight && !override.camera && pressedKeys.size) {
        const forward = camera.getWorldDirection(moveForward)
        const right = moveRight.set(1, 0, 0).applyQuaternion(camera.quaternion)
        const movement = moveDelta.set(0, 0, 0)
        if (pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp')) movement.add(forward)
        if (pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown')) movement.sub(forward)
        if (pressedKeys.has('KeyD') || pressedKeys.has('ArrowRight')) movement.add(right)
        if (pressedKeys.has('KeyA') || pressedKeys.has('ArrowLeft')) movement.sub(right)
        if (pressedKeys.has('KeyE')) movement.y += 1
        if (pressedKeys.has('KeyQ')) movement.y -= 1
        if (movement.lengthSq()) {
          // 60% odległości do najbliższego obiektu na sekundę; z Shiftem cztery razy szybciej.
          const speed = nearest() * 0.6 * (fast ? 4 : 1)
          movement.normalize().multiplyScalar(speed * delta)
          camera.position.add(movement)
          controls.target.add(movement)
          rightLook?.position.add(movement)
        }
      }
      if (earthFocus && !flight && !override.camera) {
        // Cel obrotu dochodzi do środka Ziemi w ok. 0,25 s: kamera stoi, widok obraca się ku Ziemi.
        const gap = controls.target.distanceTo(sunPos)
        if (gap < EARTH_GLOBE * 1e-3) controls.target.copy(sunPos)
        else controls.target.lerp(sunPos, 1 - Math.exp(-delta / 0.08))
      }
      const controlsMoved = !rightLook && !override.camera && controls.update()
      if (!override.camera) {
        // Kamera nie wchodzi w glob, a płaszczyzna near maleje przy Ziemi (jak w nurkowaniu): kamera tuż nad globem go nie przycina.
        const stop = Math.min(earthCap, EARTH_GLOBE) * EARTH_STOP
        const toEarth = camera.position.distanceTo(sunPos)
        if (!flight && fades.galactic > 0 && toEarth > 0 && toEarth < stop) camera.position.sub(sunPos).setLength(stop).add(sunPos)
        const near = Math.min(baseNear, nearFar(Math.max(toEarth, stop)).near)
        if (near !== camera.near) {
          camera.near = near
          camera.updateProjectionMatrix()
        }
      }
      let earthSpinning = false
      if (photoRef.current) controls.autoRotate = false
      camera.updateMatrixWorld()
      applyFades(animNow)
      // Ukryty gwiazdozbiór znika od razu; obrót kamery poza kierunek widoku nieba rozkłada go płynnie z powrotem do 3D.
      if (skyView && (tab !== 'galaxy' || !showConstellationsRef.current || constellationChoiceRef.current !== skyView.group.name)) {
        lens = null
        clearSkyView()
      } else if (skyView && !flight && !override.camera && camera.getWorldDirection(constellationDirection).dot(skyView.forward) < 0.999999) settleLens()
      for (const hook of layout) hook(now)
      {
        textCameraPosition.copy(sunPos).applyMatrix4(camera.matrixWorldInverse)
        const depth = -textCameraPosition.z
        const width = renderer.domElement.clientWidth
        const height = Math.max(1, renderer.domElement.clientHeight)
        const unitsPerPixel = 2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2) / height
        earthScreenPosition.copy(sunPos).project(camera)
        // Ziemia jest znacznikiem: promień do 7 px, z odstępem od widocznych gwiazd.
        let radiusPixels = 7
        const skyAmount = skyView?.amount ?? 0
        // Gwiazdozbiory 3D są tylko w zakładce Droga Mleczna: ukryte nie zmniejszają znacznika Ziemi.
        if (showConstellationsRef.current && tab === 'galaxy' && skyAmount < 1) {
          if (
            constCount !== constellationPoints.length || constTab !== tab
            || !constShow || constChoice !== constellationChoiceRef.current || constSky !== skyAmount
            || constW !== width || constH !== height
            || !sameMatrix(constCamMatrix, camera.matrixWorld) || !sameMatrix(constProjMatrix, camera.projectionMatrix)
          ) {
            constCamMatrix.copy(camera.matrixWorld)
            constProjMatrix.copy(camera.projectionMatrix)
            constW = width
            constH = height
            constTab = tab
            constShow = true
            constChoice = constellationChoiceRef.current
            constSky = skyAmount
            constCount = constellationPoints.length
            let minR = 7
            for (const star of constellationPoints) {
              if (!star.group.visible) continue
              if (skyView?.group === star.group) starScreenPosition.set(...skyView.project(star.position.toArray() as Vec3))
              else starScreenPosition.copy(star.position)
              starScreenPosition.project(camera)
              if (starScreenPosition.z < -1 || starScreenPosition.z > 1) continue
              const gap = Math.hypot((starScreenPosition.x - earthScreenPosition.x) * width / 2, (starScreenPosition.y - earthScreenPosition.y) * height / 2)
              minR = Math.min(minR, Math.max(0, gap - 7))
            }
            constRadiusPx = minR
          }
          radiusPixels = constRadiusPx
        } else {
          constShow = false
        }
        radiusPixels = THREE.MathUtils.lerp(radiusPixels, 8, skyAmount)
        // Z bliska znacznik przechodzi w glob, który rośnie przy zbliżaniu i obraca się (earthSpinning). Z daleka
        // (Wszechświat lokalny) Ziemia maleje do zera razem z warstwami Galaktyki.
        const marker = earthRadius(radiusPixels, depth > 0 ? unitsPerPixel : null, earthCap) * fades.galactic
        const earthScale = override.earthRadius === null ? marker : marker + (override.earthRadius - marker) * override.earthBlend
        earth.scale.setScalar(earthScale)
        if (!override.camera) earth.visible = earthScale > 1e-6
        const earthPx = depth > 0 ? earthScale / unitsPerPixel : 0
        const earthInView = earth.visible && earthPx > 0
          && Math.abs(earthScreenPosition.x) <= 1 + 2 * earthPx / Math.max(1, width)
          && Math.abs(earthScreenPosition.y) <= 1 + 2 * earthPx / height
        earthSpinning = earthInView && earthPx >= 10 && !reduced
        earthHit.x = (earthScreenPosition.x + 1) / 2 * width
        earthHit.y = (1 - earthScreenPosition.y) / 2 * height
        // Kontur kuli w płaszczyźnie jej środka jest z bliska większy niż promień (r·d / √(d² − r²)): podpis
        // przy samym promieniu chował się za przodem globu.
        const nearness = earthScale / Math.max(earthScale * 1.01, camera.position.distanceTo(sunPos))
        const outlinePx = earthPx / Math.sqrt(1 - nearness * nearness)
        earthHit.radius = outlinePx
        earthHit.ahead = depth > 0 && earth.visible
        // Podpis pod globem: odstęp od jego krawędzi jak pod znacznikiem 7 px.
        earthLabel.userData.offsetPx = -(Math.max(7, outlinePx) + 23)
      }
      {
        // Gęstość Drogi Mlecznej z odległości kamery od jej centrum: z daleka punkty jak modele M31 i M33 z daleka
        // (rozmiar 2,4 px, krycie 0,1), z bliska do 600 tys. drobniejszych gwiazd.
        const distance = camera.position.length()
        const look = galaxyPointLook(milkyWayNearness(distance))
        mw.geometry.setDrawRange(0, Math.min(milkyWayPointCount(distance), mwModel.filled()))
        mw.material.size = look.size
        mw.material.opacity = look.opacity * override.layerFade
      }
      for (const model of localGalaxyModels) {
        // Ta sama gęstość co Droga Mleczna, z odległości kamery w jednostkach modelu (zgaszony model się nie zagęszcza).
        const galaxyFade = fades.extragalactic * override.layerFade
        const material = model.points.material
        material.visible = galaxyFade > 0
        if (!material.visible) continue
        const near = model.density(camera.position.distanceTo(model.points.position))
        material.opacity = galaxyPointLook(near).opacity * galaxyFade
      }
      objectGuide.visible = !photoRef.current
      const textViewportHeight = renderer.domElement.clientHeight
      const textViewportWidth = renderer.domElement.clientWidth
      starNamesOverlay.style.opacity = String(override.layerFade)
      // Zgaszone w nurkowaniu napisy (krycie 0) nie potrzebują układu; wraca, gdy znów są widoczne.
      if (override.layerFade === 0) textLayoutDirty.current = true
      else if (textViewportHeight > 0 && screenTextSpritesRef.current.length && (
        textLayoutDirty.current || textViewportWidth !== lastTextWidth || textViewportHeight !== lastTextHeight
        || objectGuide.visible !== lastTextGuideVisible || !sameMatrix(textCameraMatrix, camera.matrixWorld)
        || !sameMatrix(textProjMatrix, camera.projectionMatrix)
      )) {
        textLayoutDirty.current = false
        textCameraMatrix.copy(camera.matrixWorld)
        textProjMatrix.copy(camera.projectionMatrix)
        lastTextWidth = textViewportWidth
        lastTextHeight = textViewportHeight
        lastTextGuideVisible = objectGuide.visible
        const fovScale = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2)
        cameraUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize()
        for (const sprite of screenTextSpritesRef.current) {
          let visible = sprite.visible
          for (let parent = sprite.parent; visible && parent; parent = parent.parent) visible = parent.visible
          if (!visible) continue
          const anchor = sprite.userData.anchor as THREE.Vector3 | undefined
          textCameraPosition.copy(anchor ?? sprite.getWorldPosition(textWorldPosition)).applyMatrix4(camera.matrixWorldInverse)
          const depth = -textCameraPosition.z
          if (depth <= 0) continue
          const unitsPerPixel = 2 * depth * fovScale / textViewportHeight
          const height = unitsPerPixel * (sprite.userData.fixedPixelHeight as number)
          sprite.scale.set(height * (sprite.userData.aspectRatio as number), height, 1)
          if (anchor) sprite.position.copy(anchor).addScaledVector(cameraUp, (sprite.userData.offsetPx as number) * unitsPerPixel)
        }
        const nameBoxes: { left: number; right: number; top: number; bottom: number }[] = []
        for (const layout of starNameLayoutsRef.current) {
          layout.root.hidden = !layout.group.visible || !layout.group.parent?.visible || !layout.group.parent.parent?.visible
          if (layout.root.hidden) continue
          for (let i = 0; i < layout.anchors.length; i++) {
            const anchor = layout.anchors[i]
            const position = skyView?.group === layout.group.parent
              ? projectedAnchor.set(...skyView.project(anchor.position.toArray() as Vec3))
              : anchor.position
            textCameraPosition.copy(position).applyMatrix4(camera.matrixWorldInverse)
            const depth = -textCameraPosition.z
            nameScreenPosition.copy(position).project(camera)
            const pixelHeight = anchor.height
            const halfWidth = anchor.width / 2
            const x = (nameScreenPosition.x + 1) * textViewportWidth / 2
            const y = (1 - nameScreenPosition.y) * textViewportHeight / 2
            const box = { left: x - halfWidth - 2, right: x + halfWidth + 2, top: y - pixelHeight - 6, bottom: y - 4 }
            const overlaps = () => nameBoxes.some((b) => box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top)
            while (y - box.bottom < 48 && overlaps()) {
              box.top -= pixelHeight + 2
              box.bottom -= pixelHeight + 2
            }
            anchor.el.hidden = depth <= 0 || Math.abs(nameScreenPosition.z) > 1 ||
              box.top < 0 || box.bottom > textViewportHeight || box.right < 0 || box.left > textViewportWidth || overlaps()
            if (!anchor.el.hidden) {
              nameBoxes.push(box)
              anchor.el.style.transform = `translate(${Math.round(x - halfWidth)}px, ${Math.round(box.bottom - pixelHeight)}px)`
            }
            const gap = anchor.el.hidden ? 0 : 2 * depth * fovScale * (y - box.bottom) / textViewportHeight
            leaderEnd.copy(position).addScaledVector(cameraUp, gap)
            layout.connectors.setXYZ(i * 2, position.x, position.y, position.z)
            layout.connectors.setXYZ(i * 2 + 1, leaderEnd.x, leaderEnd.y, leaderEnd.z)
          }
          layout.connectors.needsUpdate = true
        }
      }
      const canvas = renderer.domElement
      if (sceneDirty.current || !sameMatrix(renderedCamera, camera.matrixWorld) || !sameMatrix(renderedProjection, camera.projectionMatrix)
        || canvas.width !== renderedWidth || canvas.height !== renderedHeight || objectGuide.visible !== renderedGuide
        || (earthSpinning && now - lastRender >= EARTH_FRAME_MS)) {
        beyondSprite?.scale.setScalar(MARK_BEYOND * MARK_PROJECTION_Y / camera.projectionMatrix.elements[5])
        renderer.render(scene, camera)
        if (sceneStart !== null) {
          measureSince('space3d:scene→first-frame', sceneStart)
          sceneStart = null
        }
        sceneDirty.current = false
        renderedCamera.copy(camera.matrixWorld)
        renderedProjection.copy(camera.projectionMatrix)
        renderedWidth = canvas.width
        renderedHeight = canvas.height
        renderedGuide = objectGuide.visible
        lastRender = now
      }
      drawLabels()
      // Pinezka obiektu (HTML nad sceną) przypięta do rzutu jego położenia ze skalowaniem od odległości.
      const pin = pinRef.current
      if (pin) {
        const v = pinProjected.copy(target).project(camera)
        const show = !photoRef.current && placed && v.z < 1
        pin.style.display = show ? '' : 'none'
        if (show) {
          // Skala tylko kropki i pierścieni (zmienna CSS): przycisk pod nimi ma stały rozmiar do trafienia.
          pin.style.setProperty('--pin-scale', pinScale(camera.position.distanceTo(target), tab).toFixed(3))
          pin.style.transform = `translate(${((v.x + 1) / 2) * mount.clientWidth}px, ${((1 - v.y) / 2) * mount.clientHeight}px)`
        }
      }
      // Kamera stoi także po ruchu od użytkownika (przeciąganie, bezwładność): ta sama poza co w poprzedniej klatce.
      const still = sameMatrix(calmCamera, camera.matrixWorld)
      calmCamera.copy(camera.matrixWorld)
      if (calm.size && still && !flight && !lens && !fadeBlend) {
        const waiting = [...calm]
        calm.clear()
        for (const callback of waiting) callback()
      }
      wantsFrame = Boolean(
        (flight && !override.camera)
        || (lens && !override.camera)
        || fadeBlend
        || (!override.camera && (pressedKeys.size > 0 || rightLook !== null || controls.autoRotate || controlsMoved))
        || sceneDirty.current
        || !still
        || calm.size > 0
        || earthSpinning
        || (earthFocus && !controls.target.equals(sunPos))
      )
    }
    const tick = (now = performance.now()) => {
      // Podczas step() OrbitControls może zgłosić zmianę. Zajęty raf blokuje wtedy uruchomienie drugiej pętli.
      step(now)
      raf = wantsFrame && !disposed && !external && !document.hidden ? requestAnimationFrame(tick) : 0
    }
    // Podpisy obiektów tła (przełącznik „Opisy”): najbliższe kamerze najpierw, bez nakładania się.
    const labels = document.createElement('canvas')
    labels.style.cssText = 'position:absolute;inset:0;pointer-events:none'
    mount.appendChild(labels)
    const labelCtx = labels.getContext('2d')!
    const galacticPos = galactic.map((c) => position(c, c.distLy!))
    const extragalacticPos = extragalactic.map((c) => position(c, c.distLy!))
    const localGroupPos = localGroup.map((c) => position(c, c.distLy!))
    const projected = new THREE.Vector3()
    const sizeLabels = () => {
      const r = Math.min(2, devicePixelRatio)
      labels.width = mount.clientWidth * r
      labels.height = mount.clientHeight * r
      labelCtx.setTransform(r, 0, 0, r, 0, 0)
    }
    sizeLabels()
    let hits: BackgroundLabelHit[] = []
    function drawLabels() {
      const w = mount!.clientWidth
      const h = mount!.clientHeight
      const hasPhoto = !!photoRef.current
      const regionAlpha = regionsRef.current && tab === 'galaxy' ? override.labelFade * fades.galactic : 0
      // Nurkowanie zgasiło warstwy tła: podpisy i kliknięcia zdjęte raz, bez rzutowania wszystkich obiektów w każdej klatce.
      if (override.layerFade === 0) {
        if (lastLabelW !== 0) {
          labelCtx.clearRect(0, 0, w, h)
          hits = []
          lastLabelW = 0
        }
        return
      }
      if (
        w === lastLabelW &&
        h === lastLabelH &&
        annotationsRef.current === lastLabelAnnotations &&
        regionAlpha === lastRegionAlpha &&
        galaxyLevelRef.current === lastLabelLevel &&
        hiddenTypesRef.current === lastLabelHidden &&
        tab === lastLabelScale &&
        hasPhoto === lastLabelPhoto &&
        sameMatrix(labelCameraMatrix, camera.matrixWorld) &&
        sameMatrix(labelProjMatrix, camera.projectionMatrix)
      ) {
        return
      }
      lastLabelW = w
      lastLabelH = h
      lastLabelAnnotations = annotationsRef.current
      lastRegionAlpha = regionAlpha
      lastLabelLevel = galaxyLevelRef.current
      lastLabelHidden = hiddenTypesRef.current
      lastLabelScale = tab
      lastLabelPhoto = hasPhoto
      labelCameraMatrix.copy(camera.matrixWorld)
      labelProjMatrix.copy(camera.projectionMatrix)
      const galaxy = tab === 'galaxy'
      const fade = galaxy ? fades.galactic : fades.extragalactic
      hits = drawBackgroundLabels({
        ctx: labelCtx,
        width: w,
        height: h,
        camera,
        projected,
        galaxy,
        fade,
        list: galaxy ? galactic : extragalactic,
        listPos: galaxy ? galacticPos : extragalacticPos,
        limit: fade === 0 ? 0 : galaxy ? galactic.length : extragalacticPoints.counts[galaxyLevelRef.current],
        localGroup,
        localGroupPos,
        hasPhoto,
        currentIndex: current.i,
        hidden: hiddenTypesRef.current,
        annotations: annotationsRef.current,
        regionAlpha,
        sunPos,
        anchors,
        target,
        typeRGB,
      })
    }
    const hitAt = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect()
      return hitBackgroundLabel(hits, e.clientX - r.left, e.clientY - r.top)
    }
    let down: [number, number] | null = null
    const onDown = (e: PointerEvent) => {
      down = [e.clientX, e.clientY]
      renderer.domElement.focus({ preventScroll: true })
    }
    const claimed = (e: PointerEvent, click: boolean) => {
      const r = renderer.domElement.getBoundingClientRect()
      for (const claim of claims) if (claim(e.clientX - r.left, e.clientY - r.top, click)) return true
      return false
    }
    const onUp = (e: PointerEvent) => {
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5 && !claimed(e, true)) {
        const c = hitAt(e)
        if (c) {
          if (photoRef.current) onSelectObjectRef.current?.()
          select(c.i, false)
        }
      }
      down = null
    }
    const lookEuler = new THREE.Euler(0, 0, 0, 'YXZ')
    const lookDirection = new THREE.Vector3()
    const onRightLookDown = (e: PointerEvent) => {
      if (e.button === 1 && !override.camera) {
        // Środkowy przycisk przesuwa kamerę w płaszczyźnie ekranu. OrbitControls skaluje to odległością do celu obrotu,
        // więc na czas przesuwania cel staje przed kamerą w odległości najbliższego obiektu.
        stopFly()
        setEarthFocus(false)
        controls.autoRotate = false
        controls.target.copy(camera.position).addScaledVector(camera.getWorldDirection(lookDirection), nearest())
        return
      }
      if (e.button !== 2) return
      e.preventDefault()
      e.stopImmediatePropagation()
      stopFly()
      setEarthFocus(false)
      controls.autoRotate = false
      renderer.domElement.focus({ preventScroll: true })
      lookEuler.setFromQuaternion(camera.quaternion, 'YXZ')
      rightLook = {
        pointerId: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        distance: camera.position.distanceTo(controls.target),
        yaw: lookEuler.y,
        pitch: lookEuler.x,
        position: camera.position.clone(),
      }
      renderer.domElement.setPointerCapture(e.pointerId)
      scheduleFrame()
    }
    const onRightLookMove = (e: PointerEvent) => {
      if (!rightLook || e.pointerId !== rightLook.pointerId) return
      e.preventDefault()
      e.stopImmediatePropagation()
      rightLook.yaw -= (e.clientX - rightLook.x) * 0.003
      rightLook.pitch = THREE.MathUtils.clamp(rightLook.pitch - (e.clientY - rightLook.y) * 0.003, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01)
      rightLook.x = e.clientX
      rightLook.y = e.clientY
      lookEuler.set(rightLook.pitch, rightLook.yaw, 0, 'YXZ')
      camera.position.copy(rightLook.position)
      camera.quaternion.setFromEuler(lookEuler)
      controls.target.copy(rightLook.position).addScaledVector(camera.getWorldDirection(lookDirection), rightLook.distance)
      scheduleFrame()
    }
    const onRightLookEnd = (e: PointerEvent) => {
      if (!rightLook || e.pointerId !== rightLook.pointerId) return
      e.preventDefault()
      e.stopImmediatePropagation()
      const look = rightLook
      rightLook = null
      const damping = controls.enableDamping
      controls.enableDamping = false
      controls.update()
      camera.position.copy(look.position)
      lookEuler.set(look.pitch, look.yaw, 0, 'YXZ')
      camera.quaternion.setFromEuler(lookEuler)
      controls.target.copy(look.position).addScaledVector(camera.getWorldDirection(lookDirection), look.distance)
      controls.update()
      controls.enableDamping = damping
      scheduleFrame()
    }
    const onContextMenu = (e: MouseEvent) => e.preventDefault()
    const onMove = (e: PointerEvent) => (renderer.domElement.style.cursor = !e.buttons && (claimed(e, false) || hitAt(e)) ? 'pointer' : '')
    renderer.domElement.addEventListener('wheel', onWheel, { capture: true, passive: true })
    renderer.domElement.addEventListener('pointerdown', onRightLookDown, true)
    renderer.domElement.addEventListener('pointermove', onRightLookMove, true)
    renderer.domElement.addEventListener('pointerup', onRightLookEnd, true)
    renderer.domElement.addEventListener('pointercancel', onRightLookEnd, true)
    renderer.domElement.addEventListener('contextmenu', onContextMenu)
    renderer.domElement.addEventListener('pointerdown', onDown)
    renderer.domElement.addEventListener('pointerup', onUp)
    renderer.domElement.addEventListener('pointermove', onMove)
    showObject(current, INTRO_MS)
    // Shadery kompilowane równolegle (KHR_parallel_shader_compile) przed pierwszą klatką: kompilacja przy pierwszym
    // rysowaniu wstrzymywała otwarcie okna (ok. 150–220 ms). Do tego czasu scena jest pusta, a przelot czeka na zegar klatek.
    const start = () => { compiled = true; scheduleFrame() }
    void renderer.compileAsync(scene, camera).then(start, start)
    // Wstrzymana scena (klatki z zewnątrz) dopasowuje rozmiar dopiero w step(): panele okna zmieniają go co klatkę.
    const ro = new ResizeObserver(() => { if (!external) { fitSize(); scheduleFrame() } })
    ro.observe(mount)
    // Inny monitor albo powiększenie strony zmienia devicePixelRatio bez zmiany rozmiaru CSS (ResizeObserver milczy).
    let dprQuery = matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
    const onDpr = () => {
      renderer.setPixelRatio(Math.min(1.5, devicePixelRatio))
      sizeLabels()
      lastLabelW = 0
      sceneDirty.current = true
      scheduleFrame()
      dprQuery.removeEventListener('change', onDpr)
      dprQuery = matchMedia(`(resolution: ${devicePixelRatio}dppx)`)
      dprQuery.addEventListener('change', onDpr)
    }
    dprQuery.addEventListener('change', onDpr)
    const onVis = () => {
      cancelAnimationFrame(raf)
      raf = 0
      if (!document.hidden && !external) scheduleFrame()
    }
    document.addEventListener('visibilitychange', onVis)
    onHandleRef.current?.({
      scene, camera, controls, renderer, mount, overlay: labels, sunPos, earth, hooks, claims, layout, anchors, override, step,
      invalidate: () => { sceneDirty.current = true; scheduleFrame() },
      // Nurkowanie przejmuje kamerę: niedokończony powrót soczewki nie może dokończyć się skokiem po powrocie.
      stopIntro: () => { flight = null; lens = null; controls.autoRotate = false },
      afterFlight: (callback) => {
        calm.add(callback)
        scheduleFrame()
        return () => { calm.delete(callback) }
      },
      flyTo: (pose, ms, zoom = false) => {
        constellationReturn = null
        controls.autoRotate = false
        fly(pose, ms ?? (zoom ? SWITCH_MS : FLY_MS), SPACE_FOV, 0.1, 0, zoom ? ease : easeOut, zoom)
      },
      zoomObject: (on) => {
        if (photoRef.current) return
        constellationReturn = null
        controls.autoRotate = false
        if (!on) { frameObject(FLY_MS); return }
        if (!placed) return
        // Z kierunku obecnego widoku, z odległości zależnej od kadru obiektu (jak przybliżenie wycinka zdjęcia).
        const v = camera.position.clone().sub(controls.target).normalize()
        const d = Math.max(frameUnit * 1.5, sunPos.distanceTo(target) * 0.05)
        fly({ target: target.toArray() as Vec3, position: target.clone().addScaledVector(v, d).toArray() as Vec3 }, FLY_MS, SPACE_FOV, 0.1, 0, easeOut)
      },
      viewConstellation: (abbr) => {
        if (constellationReturn?.abbr === abbr) {
          const { pose, fov, near } = constellationReturn
          constellationReturn = null
          controls.autoRotate = false
          fly(pose, FLY_MS, fov, near, 0, ease)
          return
        }
        const figure = constellationFigures.get(abbr)
        if (!figure) return
        const { group, lines, dots, segments, stars } = figure
        const view = constellationView(stars.map((star) => star.toArray() as Vec3), sunPos.toArray() as Vec3, camera.aspect)
        if (!view) return
        constellationReturn = constellationReturn ? { ...constellationReturn, abbr } : {
          abbr,
          pose: flight?.to ?? { position: camera.position.toArray() as Vec3, target: controls.target.toArray() as Vec3 },
          fov: flight?.toFov ?? camera.fov,
          near: flight?.toNear ?? baseNear,
        }
        if (skyView?.group !== group) {
          clearSkyView()
          const lineGeometry = new LineSegmentsGeometry().setPositions(segments)
          const dotGeometry = new THREE.BufferGeometry().setFromPoints(stars)
          const originalLines = lines.geometry, originalDots = dots.geometry
          const lineBuffer = (lineGeometry.attributes.instanceStart as THREE.InterleavedBufferAttribute).data
          const dotsBuffer = dotGeometry.getAttribute('position')
          const dotPositions = stars.flatMap((star) => star.toArray())
          const projectBuffer = (source: number[]) => {
            const projected: number[] = []
            for (let i = 0; i < source.length; i += 3) projected.push(...view.project([source[i], source[i + 1], source[i + 2]]))
            return projected
          }
          const projectedSegments = projectBuffer(segments), projectedDots = projectBuffer(dotPositions)
          lines.geometry = lineGeometry
          dots.geometry = dotGeometry
          skyView = { group, forward: new THREE.Vector3(...view.forward), amount: 0,
            project(star) {
              const target = view.project(star)
              return [THREE.MathUtils.lerp(star[0], target[0], this.amount), THREE.MathUtils.lerp(star[1], target[1], this.amount), THREE.MathUtils.lerp(star[2], target[2], this.amount)]
            },
            update(amount) {
              if (amount === this.amount) return
              this.amount = amount
              for (let i = 0; i < segments.length; i++) lineBuffer.array[i] = THREE.MathUtils.lerp(segments[i], projectedSegments[i], amount)
              for (let i = 0; i < dotPositions.length; i++) dotsBuffer.array[i] = THREE.MathUtils.lerp(dotPositions[i], projectedDots[i], amount)
              lineBuffer.needsUpdate = dotsBuffer.needsUpdate = true
              lineGeometry.computeBoundingBox()
              lineGeometry.computeBoundingSphere()
              dotGeometry.computeBoundingSphere()
              textLayoutDirty.current = sceneDirty.current = true
            },
            restore() {
              lines.geometry = originalLines
              dots.geometry = originalDots
              lineGeometry.dispose()
              dotGeometry.dispose()
            },
          }
        }
        controls.zoomToCursor = false
        controls.autoRotate = false
        fly(view, FLY_MS, view.fov, 0.001, 1, ease)
      },
      setExternal: (on) => {
        if (on === external) return
        external = on
        cancelAnimationFrame(raf)
        raf = 0
        if (!on && !document.hidden) scheduleFrame()
      },
    })
    return () => {
      disposed = true
      scheduleFrameRef.current = null
      clearSkyView()
      addConstellationsRef.current = null
      onHandleRef.current?.(null)
      showObjectRef.current = null
      cancelAnimationFrame(raf)
      raf = 0
      ro.disconnect()
      dprQuery.removeEventListener('change', onDpr)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', clearPressedKeys)
      renderer.domElement.removeEventListener('mousedown', onMouseDown)
      renderer.domElement.removeEventListener('wheel', onWheel, true)
      renderer.domElement.removeEventListener('pointerdown', onRightLookDown, true)
      renderer.domElement.removeEventListener('pointermove', onRightLookMove, true)
      renderer.domElement.removeEventListener('pointerup', onRightLookEnd, true)
      renderer.domElement.removeEventListener('pointercancel', onRightLookEnd, true)
      renderer.domElement.removeEventListener('contextmenu', onContextMenu)
      renderer.domElement.removeEventListener('pointerdown', onDown)
      renderer.domElement.removeEventListener('pointerup', onUp)
      renderer.domElement.removeEventListener('pointermove', onMove)
      for (const child of objectGuide.children) {
        if (child instanceof THREE.Sprite) continue
        const line = child as THREE.Line
        line.geometry.dispose()
        ;(line.material as THREE.Material).dispose()
      }
      scene.traverse((obj) => {
        if (obj instanceof THREE.Sprite) {
          obj.material.map?.dispose()
          obj.material.dispose()
        }
        if (obj instanceof THREE.LineSegments && obj.userData.starNameConnector) {
          obj.geometry.dispose()
          if (Array.isArray(obj.material)) obj.material.forEach((material) => material.dispose())
          else obj.material.dispose()
        }
      })
      screenTextSpritesRef.current = []
      starNameLayoutsRef.current = []
      starNamesOverlay.replaceChildren()
      disposables.forEach((d) => d.dispose())
      // Bez tego kontekst WebGL żyje do odśmiecenia płótna; szybkie przeglądanie obiektów wyczerpuje limit kontekstów.
      renderer.forceContextLoss()
      renderer.domElement.remove()
      labels.remove()
    }
  }, [hasObject, withDistance, select, typeRGB])

  const hasPhoto = !!photo
  const hadPhotoRef = useRef(hasPhoto)
  useEffect(() => {
    const hadPhoto = hadPhotoRef.current
    hadPhotoRef.current = hasPhoto
    if (hadPhoto !== hasPhoto) syncPhotoRef.current?.()
    if (o) showObjectRef.current?.(o, scale, hadPhoto && !hasPhoto)
  }, [o, scale, hasPhoto])

  useEffect(() => { addConstellationsRef.current?.(); scheduleFrameRef.current?.() }, [constellations])

  useEffect(() => {
    if (constellationGroupRef.current) constellationGroupRef.current.visible = showConstellations && scaleRef.current === 'galaxy'
    textLayoutDirty.current = true
    sceneDirty.current = true
    scheduleFrameRef.current?.()
  }, [showConstellations])

  useEffect(() => {
    constellationGroupRef.current?.children.forEach((c) => { c.visible = constellationChoice === 'all' || constellationChoice === c.name })
    textLayoutDirty.current = true
    sceneDirty.current = true
    scheduleFrameRef.current?.()
  }, [constellationChoice])

  useEffect(() => {
    const overlay = starNamesOverlayRef.current
    if (!overlay) return
    constellationGroupRef.current?.children.forEach((c) => {
      const names = c.getObjectByName('star-names')
      if (!names) return
      if (showStarNames && !names.userData.labelsAdded) {
        starNameLayoutsRef.current.push(addStarNameLabels(names as THREE.Group, names.userData.stars as ConstellationStar[], overlay))
        names.userData.labelsAdded = true
      }
      names.visible = showStarNames
    })
    textLayoutDirty.current = true
    sceneDirty.current = true
    scheduleFrameRef.current?.()
  }, [showStarNames])

  useEffect(() => {
    const bg = extragalacticRef.current
    if (bg) bg.geometry.setDrawRange(0, bg.counts[galaxyLevel])
    sceneDirty.current = true
    scheduleFrameRef.current?.()
  }, [galaxyLevel])

  useEffect(() => {
    if (galacticRef.current) showTypes(galacticRef.current, hiddenTypes)
    sceneDirty.current = true
    scheduleFrameRef.current?.()
  }, [hiddenTypes])

  useEffect(() => {
    sceneDirty.current = true
    scheduleFrameRef.current?.()
  }, [showAnnotations, showRegions, showGalaxyLines])

  if (!o) return <div className="space-layer space-empty">Wybierz obiekt.</div>
  return (
    <div className="space-layer">
      <div ref={mountRef} style={{ position: 'absolute', inset: 0 }}>
        <div ref={starNamesOverlayRef} className="obs-labels space-star-labels" aria-hidden />
      </div>
      <div className="obs-hint space-hint faint" aria-hidden>LPM: obrót · PPM: rozglądanie · ŚPM: przesuwanie · kółko: zbliżenie do kursora · WASD + Q/E: lot · Shift: szybciej</div>
      <div ref={pinRef} className="pin" style={{ display: 'none' }}>
        <span className="pin-ring" aria-hidden />
        <span className="pin-ring pin-ring-delay" aria-hidden />
        <span className="pin-dot" aria-hidden />
        {/* Kółko nad pinezką trafia do sceny: przycisk leży dokładnie tam, gdzie kursor wskazuje obiekt (lub Ziemię
            za nim), więc inaczej przybliżanie do obiektu nic nie robiło. Kopia zdarzenia ma te same pola (kursor, kroki, klawisze). */}
        {onPinClick && <button type="button" className="pin-hit" aria-label={`Okno obiektu ${o.id}`} title={`${o.id}: odległość i opis`} onClick={onPinClick}
          onWheel={(e) => mountRef.current?.querySelector('canvas')?.dispatchEvent(new WheelEvent('wheel', e.nativeEvent))} />}
      </div>
    </div>
  )
}
