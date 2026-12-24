import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { CITIES, NODES, NODE_BY_ID } from '@/game/mapData';
import { GRID_COLS, GRID_ROWS } from '@/game/boardData';
import { formOf, isLucky, type AkajinForm } from '@/game/akajin';
import { AkajinShow, idleImp } from './akajin';
import { Imp } from './imp';
import { onMapCommand, type MapCommand } from '@/game/mapControl';
import { stepOrBack } from '@/game/moveInput';
import { neighborsOf, shortestDirections, shortestPath } from '@/game/pathfind';
import { tollOf, useGameStore, type GameStore } from '@/store/gameStore';
import { monthOf, seasonOf, type Season } from '@/game/calendar';
import { useSettingsStore, type Quality } from '@/store/settingsStore';
import { useViewStore, type Flow } from '@/store/viewStore';
import type { GamePhase } from '@/game/types';
import { sfx } from '@/audio/sfx';
import { Assets, place } from './assets';
import { Terrain } from './terrain';
import { Train } from './Train';
import type { Act } from './boss';
import { TextSprite, mergeLabels } from './labels';
import { Daylight } from './daylight';
import { Life, Rain } from './life';
import { Money, Sparks } from './effects';
import { DuelShow } from './duel';
import { Net, SHOP } from './net';
import { Post } from './post';
import { env } from './shading';
import { skipping } from '@/store/narrator';
import { lineFor, type LineKind } from '@/game/quotes';
import { formatMan } from '@/game/format';
import { UNIT, nodeAt, nodeX, nodeZ, hash2 } from './coords';

const STEP_MS = 260;
/** おまかせ長押し（早送り）の速度倍率。 */
const FAST_FORWARD = 2.6;
/** CPU の移動の速度倍率。ライバルの番を待たせない。 */
const CPU_SPEED = 1.05;
/** ふだんのカメラの見下ろし角（ラジアン）。 */
const PITCH = 0.91;
type Shot = {
  pitch: number;
  yaw: number;
  dist?: number;
  /** 線を収める構え。注視点まで決まっていて、画面の縦横比も計算ずみ。 */
  focus?: THREE.Vector3;
};
type Level = Exclude<Quality, 'auto'>;
const LEVELS: Record<
  Level,
  { ratio: number; samples: number; shadow: number; post: boolean }
> = {
  high: { ratio: 2, samples: 4, shadow: 4096, post: true },
  normal: { ratio: 1.5, samples: 2, shadow: 2048, post: true },
  light: { ratio: 1, samples: 0, shadow: 1024, post: false },
};
const ZOOM = { min: 12, max: 118, follow: 21.5, map: 42 };

const PARTICLE: Record<Season, { color: string; fall: number; size: number }> =
  {
    spring: { color: '#ffc4da', fall: 0.9, size: 0.17 },
    summer: { color: '#fff6b0', fall: -0.25, size: 0.09 },
    autumn: { color: '#e8772e', fall: 1.1, size: 0.2 },
    winter: { color: '#ffffff', fall: 1.5, size: 0.15 },
  };

/** ライバルの番でも、吹き出しと声を出すせりふ。 */
const LOUD = new Set<LineKind>(['goal', 'hurt', 'block', 'morph', 'akajin']);

/** せりふの種類ごとの、社長の芝居。 */
const ACT_FOR: Record<LineKind, [Act, number?]> = {
  build: ['point'],
  grow: ['proud'],
  fee: ['cry'],
  plus: ['cheer'],
  minus: ['cry'],
  goal: ['cheer', 5],
  link: ['wave'],
  hurt: ['angry'],
  block: ['proud'],
  lucky: ['cheer'],
  morph: ['shock'],
  akajin: ['shock'],
};

/** れんしゅう中は、盤面を動かさない（教えている場所から目を離させない）。 */
const inLesson = () => {
  const s = useGameStore.getState();
  return s.started && !!s.config.lesson;
};

/**
 * 3D 盤面。Zustand の gameStore を購読して表示に反映し、移動中は
 * pendingSteps を 1 歩ずつアニメーションして store.commitStep() で確定する。
 */
export class World {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.5, 400);
  private readonly day = new Daylight();
  private readonly sun = this.day.sun;
  private readonly lamp = new THREE.SpotLight('#ffd9a0', 0, 11, 0.5, 0.7, 1.2);
  private post: Post | null = null;
  private level: Level = 'normal';
  private slow = 0;
  private life!: Life;
  private money!: Money;
  private net!: Net;
  private duels!: DuelShow;
  /** 攻防の両者を収めるカメラと、その前に見ていた場所。 */
  private duelShot: Shot | null = null;
  private readonly duelWas = new THREE.Vector3();
  private duelId: number | null = null;
  /** 攻防の材質を、最初の 1 コマで用意したか。 */
  private warmed = false;
  private readonly sparks = new Sparks();
  private readonly rain = new Rain();
  private readonly floats: {
    s: TextSprite;
    t: number;
    x: number;
    z: number;
  }[] = [];
  private readonly talks: { s: TextSprite; t: number; train: Train }[] = [];
  /** 建った・育った店の飛び出しアニメ。 */
  private readonly pops: { g: THREE.Object3D; t: number }[] = [];
  private shopKey = new Map<string, string>();
  private shake = 0;
  private gray = 0;
  private fireworksUntil = 0;
  private nextRocket = 0;
  private prevCash = new Map<string, number>();
  private pitch = 0.6;
  private yaw = 0;
  private readonly viewDir = new THREE.Vector3(0, 1, 0.78).normalize();
  private assets!: Assets;
  private terrain!: Terrain;

  private readonly trains = new Map<string, Train>();
  private trainKey = '';
  private readonly dynamic = new THREE.Group();
  private readonly branches = new THREE.Group();
  private readonly highlights = new THREE.Group();
  private readonly arrows = new THREE.Group();
  private readonly labels: TextSprite[] = [];
  private specialLabels!: THREE.Mesh;
  private stepsLabel!: TextSprite;
  /** 目的地まで線路の上に並べる、光る道しるべ。 */
  private guide: THREE.InstancedMesh | null = null;
  private readonly guideAt: THREE.Matrix4[] = [];
  /** 目的地が画面の外にあるとき、ふちで方向を指す札。 */
  private readonly compass = document.createElement('div');
  private readonly compassAt = new THREE.Vector3();
  /** 他社の駅に止まったときに払う額の札。 */
  private readonly tolls = new Map<string, TextSprite>();
  private goal!: THREE.Group;
  private goalBeam!: THREE.Mesh;
  private imp!: Imp;
  private show!: AkajinShow;
  /** 芝居の見せ場まで取っておく、お金の表示。 */
  private unpaid: (() => void) | null = null;
  /** 道づれの全員を収めるカメラ。 */
  private showShot: Shot | null = null;
  private particles!: THREE.Points;
  private readonly puffs: { mesh: THREE.Mesh; life: number }[] = [];

  /** アニメ中の 1 歩。 */
  private step: {
    train: Train;
    from: string;
    to: string;
    t: number;
    /** 1 マス戻る動き（store は更新済みなので確定処理をしない）。 */
    back?: boolean;
  } | null = null;

  // カメラ
  private readonly focus = new THREE.Vector3();
  private readonly focusTo = new THREE.Vector3();
  private dist = 60;
  private distTo = ZOOM.follow;
  private peekUntil = 0;
  /** 線を見せるカメラ（集金日の演出・線の相手選び）。 */
  private frameShot: Shot | null = null;
  private frameAspect = 0;
  /** 演出の前に見ていた場所。 */
  private readonly focusWas = new THREE.Vector3();

  private readonly cleanups: (() => void)[] = [];
  private raf = 0;
  private last = 0;
  private time = 0;
  private prev: GameStore = useGameStore.getState();
  private disposed = false;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    host.appendChild(this.renderer.domElement);

    this.scene.background = this.day.bg;
    this.scene.fog = new THREE.Fog('#5fb4ee', 100, 300);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.32;
    pm.dispose();
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.035;
    this.scene.add(this.day.hemi, this.lamp, this.lamp.target);
    this.scene.add(this.sun, this.sun.target);
  }

  async init(): Promise<void> {
    const names = NODES.map((n) => n.name ?? '')
      .concat(CITIES.map((c) => c.name))
      .join('');
    const [assets] = await Promise.all([
      Assets.load(),
      // 駅名札を描く前に丸ゴシックを待つ（オフラインでも 3 秒で諦めて進む）
      Promise.race([
        document.fonts.load('800 40px "M PLUS Rounded 1c"', names),
        new Promise((r) => setTimeout(r, 3000)),
      ]).catch(() => undefined),
    ]);
    if (this.disposed) {
      assets.dispose();
      return;
    }
    this.assets = assets;
    assets.reflect(this.scene.environment!);
    this.terrain = new Terrain(assets);
    this.scene.add(
      this.terrain.group,
      this.dynamic,
      this.sparks.points,
      this.rain.lines,
    );
    this.money = new Money(assets);
    this.life = new Life(assets, this.terrain.spots, (x, z) =>
      this.sparks.burst(x, -0.2, z, ['#ffffff', '#bfeaff'], 40, 2.6, 8, 0.24),
    );
    this.net = new Net(assets, this.sparks);
    this.net.onSnap = () => (this.shake = Math.max(this.shake, 0.6));
    this.duels = new DuelShow(this.sparks, this.money);
    this.duels.onImpact = (power, color) => {
      this.shake = Math.max(this.shake, power);
      if (!isCalm() && power > 0.5) this.post?.flash(color, 0.16);
    };
    this.duels.onLand = (id) => this.landTrain(id);
    this.duels.preload();
    this.scene.add(this.duels.group);
    this.show = new AkajinShow(assets, this.sparks, this.money);
    this.show.onImpact = this.duels.onImpact;
    this.show.onMoney = () => {
      this.unpaid?.();
      this.unpaid = null;
    };
    this.show.onLand = (id) => this.landTrain(id);
    this.show.onShop = () => this.syncBranches(useGameStore.getState(), false);
    this.show.onGray = () => (this.gray = 1.6);
    this.show.onText = (text, good, x, z) => this.float(text, good, x, z);
    this.scene.add(this.show.group);
    this.scene.add(this.money.group, this.life.group, this.net.group);
    this.dynamic.add(this.branches, this.highlights, this.arrows);
    this.buildLabels();
    // 動かない物の行列を、毎フレーム作り直させない
    for (const o of [this.terrain.group, ...this.labels.map((l) => l.sprite)])
      o.traverse((c) => {
        c.updateMatrix();
        c.matrixAutoUpdate = false;
      });
    this.buildActors();
    this.buildParticles();

    this.sync(useGameStore.getState(), true);
    this.cleanups.push(
      useGameStore.subscribe((s) => this.sync(s)),
      useViewStore.subscribe((v, p) => {
        if (v.mode !== p.mode)
          this.distTo = v.mode === 'map' ? ZOOM.map : ZOOM.follow;
        if (v.rolling) this.peekUntil = 0; // ふる前に自分の列車へ戻る
        if (v.cinema !== p.cinema) this.onCinema(v.cinema);
        if (v.linkPreview !== p.linkPreview) this.syncPreview();
        if (v.flow !== p.flow) this.onFlow(p.flow);
      }),
      onMapCommand((c) => this.command(c)),
      useSettingsStore.subscribe((v, p) => {
        if (v.quality !== p.quality) this.setLevel(startLevel(v.quality));
      }),
    );
    this.compass.className = 'goal-compass';
    this.compass.style.display = 'none';
    this.compass.innerHTML =
      '<i></i><img src="/img/ic_goal.webp" alt="目的地の方向">';
    this.host.append(this.compass);
    this.bindPointer();
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(this.host);
    this.cleanups.push(() => ro.disconnect());
    this.setLevel(startLevel(useSettingsStore.getState().quality));
    this.syncPreview();
    if (useViewStore.getState().flow) this.onFlow(null);
    if (!this.prev.started) {
      this.tour();
      this.distTo = 24;
      this.dist = 70;
    } else this.focusTo.set(...this.playerSpot());
    this.focus.copy(this.focusTo);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ============================================================ 組み立て
  private buildLabels(): void {
    for (const c of CITIES) {
      const l = new TextSprite({
        px: 44,
        height: 0.62,
        color: '#ffffff',
        plate: '#23408e',
      }).set(c.name);
      l.sprite.position.set(c.x * UNIT, 0.25, c.y * UNIT + 1.12);
      this.labels.push(l);
      this.scene.add(l.sprite);
    }
    // 特別なマスの名前は、駅名より小さく、種類ごとの色で
    const special = this.terrain.plan.special.map(({ node, at }) => {
      const l = new TextSprite({
        px: 34,
        height: 0.38,
        color: '#ffffff',
        plate: SPECIAL_PLATE[node.kind as 'airport'],
        rim: '#fff3c9',
      }).set(node.name ?? '');
      // 建物が手前にあるときは、名札を反対側へ寄せる
      const x = at.row > node.row ? (node.col - at.col) * 1.1 : 0;
      l.sprite.position.set(node.col * UNIT + x, 0.25, node.row * UNIT + 0.93);
      return l;
    });
    this.specialLabels = mergeLabels(special);
    this.specialLabels.renderOrder = 9;
    this.scene.add(this.specialLabels);
    this.stepsLabel = new TextSprite({
      px: 120,
      height: 1.35,
      color: '#ffe14a',
      stroke: '#c0261d',
      font: '"Mochiy Pop One", sans-serif',
    });
    this.stepsLabel.sprite.renderOrder = 20;
    this.stepsLabel.sprite.visible = false;
    this.dynamic.add(this.stepsLabel.sprite);
  }

  private buildActors(): void {
    this.goal = this.assets.make('goal');
    this.goalBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.8, 9, 32, 1, true),
      // 上へいくほど消える光の柱
      new THREE.ShaderMaterial({
        uniforms: { uTime: env.uTime },
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: `varying vec2 vUv; void main(){ vUv=uv;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
        fragmentShader: `varying vec2 vUv; uniform float uTime;
          void main(){ float a=pow(max(0.,1.-vUv.y),2.2);
            a*=.34+.2*step(.5,fract(vUv.x*8.+uTime*.25))+.16*sin(vUv.y*26.-uTime*5.);
            gl_FragColor=vec4(vec3(1.,.78,.25)*a,1.); }`,
      }),
    );
    this.goalBeam.position.y = 4.6;
    this.goal.add(this.goalBeam);
    this.dynamic.add(this.goal);

    this.imp = new Imp(this.assets);
    this.dynamic.add(this.imp.group);

    const puffGeo = new THREE.IcosahedronGeometry(0.2, 1);
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(
        puffGeo,
        new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true }),
      );
      mesh.visible = false;
      this.dynamic.add(mesh);
      this.puffs.push({ mesh, life: 0 });
    }
  }

  private buildParticles(): void {
    const n = 260;
    const pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = Math.random() * 40;
      pos[i * 3 + 1] = Math.random() * 12;
      pos[i * 3 + 2] = Math.random() * 30;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.particles = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        size: 0.15,
        map: dotTexture(),
        transparent: true,
        depthWrite: false,
      }),
    );
    this.particles.frustumCulled = false;
    this.scene.add(this.particles);
  }

  // ============================================================ 状態の反映
  private sync(s: GameStore, first = false): void {
    const p = this.prev;
    this.prev = s;

    this.syncDuel(s, p, first);
    this.syncMischief(s, p, first);
    this.syncTrains(s, first);
    if ((first || s.branches !== p.branches) && !this.show.holdsShops)
      this.syncBranches(s, first);
    this.syncLines(s, p, first);
    if (first || s.destination !== p.destination) {
      this.goal.visible = !!s.destination;
      if (s.destination)
        this.goal.position.set(nodeX(s.destination), 0, nodeZ(s.destination));
    }
    if (first || s.turn !== p.turn) {
      const season = seasonOf(s.turn);
      this.terrain.setSeason(season);
      const m = this.particles.material as THREE.PointsMaterial;
      m.color.set(PARTICLE[season].color);
      m.size = PARTICLE[season].size;
    }
    this.syncMoveHints(s);

    // 自分の番が回ってきたら列車へ戻す。CPU の番にマップを見ていても邪魔しない
    const me = s.players[s.currentPlayerIndex];
    if (
      me &&
      !me.isCpu &&
      (s.currentPlayerIndex !== p.currentPlayerIndex ||
        (s.phase === 'move' && p.phase === 'roll'))
    )
      useViewStore.getState().setMode('follow');
    if (s.currentPlayerIndex !== p.currentPlayerIndex) this.peekUntil = 0;
    if (p.started !== s.started) this.distTo = s.started ? ZOOM.follow : 24;
    if (!first && s.started && p.started && !skipping.on) this.react(s, p);
    for (const q of s.players) this.prevCash.set(q.id, q.cash);

    if (s.pendingSteps.length > 0 && s.phase === 'move' && !this.step)
      this.beginStep(s);
  }

  /** 新しい攻防が始まったら、列車が動く前の場所で演出を組む。 */
  private syncDuel(s: GameStore, p: GameStore, first: boolean): void {
    const d = s.duel;
    if ((d?.id ?? null) === this.duelId) return;
    this.duelId = d?.id ?? null;
    if (!d || first || !s.started || skipping.on) return;
    const actor = (id: string) => {
      const train = this.trains.get(id);
      const was = p.players.find((q) => q.id === id);
      if (!train || !was || was.bankrupt) return null;
      const { x, z } = train.group.position;
      return { id, train, x, z };
    };
    const from = actor(d.from);
    if (!from) return;
    const to = d.to
      .filter((id) => id !== d.from)
      .map(actor)
      .filter((a) => a !== null);
    const shot = this.fitShot(
      [from, ...to].map((a) => new THREE.Vector3(a.x, 0.9, a.z)),
      true,
    );
    if (!this.duelShot) this.duelWas.copy(this.focusTo);
    this.duelShot = this.frameShot ? null : shot;
    this.duels.start(d, from, to, shot.dist ?? 20, isCalm());
  }

  /** アカジンの悪さが始まったら芝居を組み、番が進んだら片づける。 */
  private syncMischief(s: GameStore, p: GameStore, first: boolean): void {
    if (s.mischief === p.mischief && !first) return;
    if (this.show.active) {
      this.show.finish();
      this.showShot = null;
      this.day.setHold(null);
    }
    const m = s.mischief;
    const train = m && this.trains.get(m.playerId);
    if (!m || !train || first || !s.started || skipping.on) return;
    const was: AkajinForm = p.akajin ? formOf(p.akajin) : 'normal';
    const hits = m.hits.flatMap((h) => this.trains.get(h.id) ?? []);
    const at = (id: string | null, dx = 0, dz = 0) =>
      id && NODE_BY_ID[id] ? { x: nodeX(id) + dx, z: nodeZ(id) + dz } : null;
    if (hits.length > 0)
      this.showShot = this.fitShot(
        [train, ...hits].flatMap((t) => [
          new THREE.Vector3(t.head.x, 0, t.head.y),
          new THREE.Vector3(t.head.x, 3.4, t.head.y),
        ]),
        true,
      );
    this.show.start(m, was, {
      imp: this.imp,
      train,
      hits,
      shop: at(m.soldCity, SHOP.dx, SHOP.dz),
      to: at(m.to),
      dist: this.showShot?.dist,
    });
    for (const t of this.talks) t.t = 99;
    if (this.show.dark) this.day.setHold(0.86);
  }

  /** 光になって飛んだ列車を、新しい場所に置く。 */
  private landTrain(id: string): void {
    const s = useGameStore.getState();
    const p = s.players.find((q) => q.id === id);
    const t = this.trains.get(id);
    if (!p || !t) return;
    t.teleport(nodeX(p.position), nodeZ(p.position));
    this.syncTrains(s, false);
  }

  private syncTrains(s: GameStore, first: boolean): void {
    const key = s.players.map((p) => p.id + p.color).join();
    if (key !== this.trainKey) {
      this.trainKey = key;
      for (const t of this.trains.values()) this.dynamic.remove(t.group);
      this.trains.clear();
      for (const [i, p] of s.players.entries()) {
        const t = new Train(this.assets, p.color, i);
        t.teleport(nodeX(p.position), nodeZ(p.position));
        this.trains.set(p.id, t);
        this.dynamic.add(t.group);
      }
    }
    const count = new Map<string, number>();
    const order = s.players
      .map((p, i) => ({ p, active: i === s.currentPlayerIndex }))
      .sort((a, b) => +b.active - +a.active);
    for (const { p, active } of order) {
      const t = this.trains.get(p.id)!;
      t.group.visible = !p.bankrupt;
      if (p.bankrupt || this.duels.holds(p.id) || this.show.holds(p.id))
        continue;
      const slot = count.get(p.position) ?? 0;
      count.set(p.position, slot + 1);
      t.setSlot(slot, active);
      if (this.step?.train === t) continue;
      const x = nodeX(p.position);
      const z = nodeZ(p.position);
      if (first || Math.hypot(t.head.x - x, t.head.y - z) > UNIT * 1.5)
        t.teleport(x, z);
      else if (t.head.x !== x || t.head.y !== z) {
        // 1 マス戻った：store は先に戻っているので、見た目だけ追いつかせる
        const from = nodeAt(
          Math.round(t.head.x / UNIT),
          Math.round(t.head.y / UNIT),
        );
        t.mark();
        if (from)
          this.step = { train: t, from, to: p.position, t: 0, back: true };
        else t.moveTo(x, z);
      }
    }
  }

  private syncBranches(s: GameStore, first: boolean): void {
    this.branches.clear();
    this.pops.length = 0;
    const next = new Map<string, string>();
    const color = new Map(s.players.map((p) => [p.id, p.color]));
    for (const cid in s.branches) {
      const b = s.branches[cid];
      if (!NODE_BY_ID[cid]) continue;
      const g = this.assets.make(`shop_${b.level}`, color.get(b.ownerId));
      g.position.set(nodeX(cid) + SHOP.dx, 0, nodeZ(cid) + SHOP.dz);
      g.scale.setScalar(SHOP.scale);
      this.branches.add(g);
      const key = `${b.ownerId}:${b.level}`;
      next.set(cid, key);
      // 新しく建った・育った・持ち主が変わった店は飛び出す
      if (
        this.shopKey.get(cid) !== key &&
        s.started &&
        this.prev.started &&
        !first
      ) {
        g.scale.setScalar(0.01);
        this.pops.push({ g, t: 0 });
        this.sparks.dust(g.position.x, g.position.z);
        this.sparks.burst(
          g.position.x,
          0.9,
          g.position.z,
          ['#ffe36b', '#ffffff', color.get(b.ownerId) ?? '#fff'],
          34,
        );
      }
    }
    this.shopKey = next;
  }

  /** 線。次の集金日で切れそうな線は、関係する値が変わったときだけ調べる。 */
  private syncLines(s: GameStore, p: GameStore, first: boolean): void {
    const moved =
      first ||
      s.lines !== p.lines ||
      s.branches !== p.branches ||
      s.players !== p.players;
    if (moved) this.net.sync(s.lines, s.branches, s.players, first);
    if (
      !moved &&
      s.turn === p.turn &&
      s.credits === p.credits &&
      s.economy === p.economy &&
      s.started === p.started
    )
      return;
    const cut =
      s.started && s.lines.length > 0
        ? s.forecast().failures.flatMap((f) => f.cut)
        : [];
    this.net.setDanger(new Set(cut));
  }

  /** 線の相手選び：仮の線を引き、両端が見えるように引く。 */
  private syncPreview(): void {
    const s = useGameStore.getState();
    const p = useViewStore.getState().linkPreview;
    this.net.setPreview(p, s.branches, s.players);
    if (useViewStore.getState().flow) return;
    this.setFrame(p ? this.net.previewPoints() : null);
  }

  /** 集金日の演出の進みに合わせる。 */
  private onFlow(was: Flow | null): void {
    const f = useViewStore.getState().flow;
    this.net.setFlow(f);
    if (!f) {
      this.setFrame(null);
      this.day.setHold(null);
      this.syncPreview();
      return;
    }
    if (!was) this.day.setHold(0.745); // 光が映える夕暮れに
    if (was && was.frame.join() === f.frame.join()) return;
    const pts = this.net.pointsOf(f.frame);
    if (pts.length > 0) this.setFrame(pts);
    else if (!this.frameShot)
      this.setFrame([], {
        pitch: this.pitch,
        yaw: 0,
        dist: this.dist,
        focus: this.focus.clone(),
      });
  }

  private framePts: THREE.Vector3[] = [];
  private setFrame(pts: THREE.Vector3[] | null, keep?: Shot): void {
    if (pts && !this.frameShot) this.focusWas.copy(this.focusTo);
    if (!pts && this.frameShot) this.focusTo.copy(this.focusWas);
    this.framePts = pts ?? [];
    this.frameShot = keep ?? (pts && pts.length > 0 ? this.fitShot(pts) : null);
    this.frameAspect = this.camera.aspect;
  }

  /**
   * 全部の点が画面の上 6 割ほどに収まる、いちばん近いカメラを求める。
   * 下は文字の枠、上は会社の一覧が覆う。
   */
  private fitShot(pts: THREE.Vector3[], duel = false): Shot {
    const ty = Math.tan((this.camera.fov * Math.PI) / 360);
    // 攻防の当事者は、端の表示にかくれないよう内側に収める
    const tx = ty * this.camera.aspect * (duel ? 0.6 : 0.84);
    // 縦長の画面は、上の会社一覧が 2 割を占める
    const tall = this.camera.aspect < 0.8;
    const solve = (
      pitch: number,
      low = tall ? -0.3 : -0.2,
      high = tall ? 0.54 : 0.7,
    ) => {
      const [lo, hi] = [low * ty, high * ty];
      const up = new THREE.Vector3(0, Math.cos(pitch), -Math.sin(pitch));
      const back = new THREE.Vector3(0, Math.sin(pitch), Math.cos(pitch));
      const q = pts.map((p) => ({
        x: p.x,
        y: p.dot(up),
        z: p.dot(back),
      }));
      // 距離 d のとき、注視点が動ける範囲（空なら入りきらない）
      const range = (d: number) => {
        let [x0, x1, y0, y1] = [-1e9, 1e9, -1e9, 1e9];
        for (const p of q) {
          const w = d - p.z;
          if (w < 1) return null;
          x0 = Math.max(x0, p.x - w * tx);
          x1 = Math.min(x1, p.x + w * tx);
          y0 = Math.max(y0, p.y - w * hi);
          y1 = Math.min(y1, p.y - w * lo);
        }
        return x0 <= x1 && y0 <= y1
          ? { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
          : null;
      };
      // カメラの奥行きは原点からの長さ。二分探索で詰める
      let near = Math.max(...q.map((p) => p.z)) + 1;
      let far = near + 600;
      for (let i = 0; i < 30; i++) {
        const mid = (near + far) / 2;
        if (range(mid)) far = mid;
        else near = mid;
      }
      // 近すぎるときは、まわりの街も見えるところまで引く
      const mean = q.reduce((t, p) => t + p.z, 0) / q.length;
      const d = Math.max(
        far,
        mean + 17 * Math.max(1, 0.8 / this.camera.aspect),
      );
      const c = range(d)!;
      // カメラの位置から、視線が地面と交わる点を注視点にする
      const eye = new THREE.Vector3(c.x, 0, 0)
        .addScaledVector(up, c.y)
        .addScaledVector(back, d);
      const dist = eye.y / Math.sin(pitch);
      return {
        pitch,
        yaw: 0,
        dist,
        focus: eye.clone().addScaledVector(back, -dist),
      };
    };
    if (duel) return solve(PITCH, -0.2, 0.6);
    const first = solve(PITCH);
    // 相手選びの窓は背が高いので、横長の画面では窓より上に線を出す
    if (!tall && !useViewStore.getState().flow) {
      const above = solve(PITCH, 0.36, 0.86);
      return above.dist < 85 ? above : solve(PITCH, 0.12, 0.86);
    }
    // 広い範囲は、全国図のように上から見る
    const lift = THREE.MathUtils.smoothstep(first.dist, 45, 95) * 0.3;
    if (lift < 0.02) return first;
    // 日本じゅうに広がる網は、余白をけずって少しでも大きく見せる
    return first.dist > 110
      ? solve(PITCH + lift, -0.32, tall ? 0.54 : 0.84)
      : solve(PITCH + lift);
  }

  // ============================================================ 出来事への反応
  private react(s: GameStore, p: GameStore): void {
    const cur = s.players[s.currentPlayerIndex];
    // 悪さで動いたお金は、芝居の見せ場に合わせて出す
    if (s.phase === 'mischief' && p.phase !== 'mischief') {
      const was = new Map(this.prevCash);
      this.unpaid = () => this.showMoney(s, was, false);
    } else if (s.phase !== 'gameover')
      this.showMoney(s, this.prevCash, p.phase === 'pay');
    if (s.phase !== p.phase) {
      if (s.phase === 'arrival') {
        this.fireworksUntil = this.time + 9;
        this.day.setHold(0.82);
        this.trains.get(cur.id)?.joy();
      }
      if (p.phase === 'arrival') this.day.setHold(null);
      if (s.phase === 'square' && s.square?.kind === 'minus') this.shake = 0.35;
      if (s.phase === 'gameover') {
        const w = s.players.find((q) => q.id === s.winnerId);
        if (w && !w.isCpu) {
          this.fireworksUntil = this.time + 40;
          this.day.setHold(0.82);
        }
      }
      if (p.phase === 'gameover') this.day.setHold(null);
    }
    const down = s.players.filter(
      (q, i) => q.bankrupt && !p.players[i]?.bankrupt,
    );
    if (down.length > 0) {
      // 集金日の倒産は、演出でもう見せている
      if (p.phase !== 'closing') {
        this.shake = 1.2;
        this.gray = 2.4;
      }
      for (const q of down) {
        const t = this.trains.get(q.id);
        if (t)
          this.sparks.burst(
            t.head.x,
            0.8,
            t.head.y,
            ['#555', '#888', '#ff7a3a'],
            70,
            4.5,
            6,
            0.3,
          );
      }
    }
    if (s.akajin?.holderId !== p.akajin?.holderId && s.akajin) {
      const t = this.trains.get(s.akajin.holderId);
      if (t)
        this.sparks.burst(
          t.head.x,
          0.9,
          t.head.y,
          ['#e8402f', '#7a1020'],
          46,
          3.4,
        );
    }
    const said = lineFor(s, p);
    // ライバルの番は、下の実況とかぶらないよう、大事なせりふだけ
    const rival = s.players[s.currentPlayerIndex]?.isCpu;
    if (said && rival && !LOUD.has(said.kind))
      this.trains.get(said.playerId)?.act(...ACT_FOR[said.kind]);
    else if (said) {
      this.talk(said.playerId, said.text);
      this.trains.get(said.playerId)?.act(...ACT_FOR[said.kind]);
      sfx.voice(
        s.players.findIndex((q) => q.id === said.playerId),
        said.text.length,
      );
    }
  }

  /** お金の増減：コインとお札、数字を列車の上に出す。 */
  private showMoney(
    s: GameStore,
    was: Map<string, number>,
    paying: boolean,
  ): void {
    const plus: { t: Train; d: number }[] = [];
    const minus: { t: Train; d: number }[] = [];
    for (const [i, q] of s.players.entries()) {
      const d = q.cash - (was.get(q.id) ?? q.cash);
      const t = this.trains.get(q.id);
      if (!t || Math.abs(d) < 10_000) continue;
      (d > 0 ? plus : minus).push({ t, d });
      const { x, z } = t.group.position;
      this.float(
        `${d > 0 ? '+' : '−'}${formatMan(Math.abs(d))}`,
        d > 0,
        x,
        z + i * 0.02,
      );
      if (!t.boss.busy) t.act(d > 0 ? 'cheer' : 'cry');
    }
    const fee = paying && minus.length === 1;
    if (fee && plus.length === 1)
      this.money.fly(
        minus[0].t.group.position.clone(),
        plus[0].t.group.position.clone(),
        12,
      );
    else {
      for (const { t, d } of plus)
        this.money.burst(
          'coin',
          t.group.position.x,
          t.group.position.z,
          d > 2e6 ? 26 : 14,
        );
      for (const { t, d } of minus)
        this.money.burst(
          'bill',
          t.group.position.x,
          t.group.position.z,
          d < -2e6 ? 20 : 9,
        );
    }
  }

  private float(text: string, good: boolean, x: number, z: number): void {
    const s = new TextSprite({
      px: 72,
      height: 0.78,
      color: good ? '#2f7bff' : '#e8262f',
      stroke: '#ffffff',
      font: '"Mochiy Pop One", sans-serif',
    }).set(text);
    s.sprite.renderOrder = 22;
    this.scene.add(s.sprite);
    this.floats.push({ s, t: 0, x, z });
  }

  private talk(id: string, text: string): void {
    const train = this.trains.get(id);
    if (!train) return;
    for (const t of this.talks) if (t.train === train) t.t = 99;
    const s = new TextSprite({
      px: 40,
      height: 0.62,
      color: '#1d2b57',
      plate: '#ffffff',
      rim: '#1d2b57',
    }).set(text);
    s.sprite.renderOrder = 21;
    this.scene.add(s.sprite);
    // 攻防の最中のせりふは、決着がついてから
    this.talks.push({ s, t: this.duels.active ? -1.5 : 0, train });
  }

  private onCinema(c: null | 'spin' | 'show'): void {
    if (c == null) this.peekUntil = 0; // 発表が終わったら（飛ばしても）列車へ戻る
    if (c !== 'show') return;
    const dest = useGameStore.getState().destination;
    if (!dest) return;
    this.peek(dest, 1900);
    this.fireworksUntil = 0;
    for (let i = 0; i < 3; i++)
      this.sparks.burst(
        nodeX(dest),
        1.4 + i * 0.6,
        nodeZ(dest),
        ['#ffe14a', '#ff5a6e', '#6bd0ff', '#ffffff'],
        50,
        4.6,
        6,
        0.2,
      );
  }

  /** 人間の移動中：進める方向の矢印と、ちょうど止まれるマスの光る輪。 */
  private syncMoveHints(s: GameStore): void {
    this.guide = null;
    for (const g of [this.highlights, this.arrows]) {
      g.traverse((o) => {
        if (o instanceof THREE.InstancedMesh) o.dispose();
      });
      g.clear();
    }
    const me = s.players[s.currentPlayerIndex];
    const moving = s.phase === 'move' && s.stepsRemaining > 0;
    this.stepsLabel.sprite.visible = moving;
    if (moving) this.stepsLabel.set(String(s.stepsRemaining));
    if (
      me &&
      !me.isCpu &&
      s.destination &&
      s.pendingSteps.length === 0 &&
      (moving || s.phase === 'roll')
    )
      this.layGuide(s, me.position, moving);
    if (!moving || !me || me.isCpu || s.pendingSteps.length > 0) return;

    const from = NODE_BY_ID[me.position];
    const back = s.movePath[s.movePath.length - 2];
    const best = s.destination
      ? shortestDirections(me.position, s.destination, back ?? null)
      : [];
    for (const n of neighborsOf(me.position)) {
      const to = NODE_BY_ID[n];
      const near = best.includes(n);
      // れんしゅうでは、進む向きの矢印だけを出す
      if (s.config.lesson && !near) continue;
      const m = new THREE.Mesh(
        ARROW_GEO,
        near ? ARROW_GOAL : n === back ? ARROW_BACK : ARROW_FWD,
      );
      if (near) m.scale.setScalar(1.45);
      const dc = to.col - from.col;
      const dr = to.row - from.row;
      m.position.set(
        (from.col + dc * 0.5) * UNIT,
        0.75,
        (from.row + dr * 0.5) * UNIT,
      );
      m.rotation.y = Math.atan2(-dr, dc);
      m.renderOrder = 15;
      m.userData.dir = [dc, dr];
      this.arrows.add(m);
    }
    const opts = s
      .reachableNow()
      .filter((o) => !s.config.lesson || o.dest === s.destination);
    if (opts.length === 0) return;
    const rings = new THREE.InstancedMesh(RING_GEO, RING_MAT, opts.length);
    opts.forEach((o, i) =>
      rings.setMatrixAt(
        i,
        place(
          nodeX(o.dest),
          0.3,
          nodeZ(o.dest),
          0,
          o.dest === s.destination ? 1.35 : 1,
        ),
      ),
    );
    rings.frustumCulled = false;
    this.highlights.add(rings);
    // 他社の駅には、止まると払う額を出しておく
    for (const o of opts) {
      const b = s.branches[o.dest];
      if (!b || b.ownerId === me.id) continue;
      const owner = s.players.find((q) => q.id === b.ownerId);
      const text = `−${formatMan(tollOf(b.level, !!owner?.saas))}`;
      let l = this.tolls.get(text);
      if (!l) {
        l = new TextSprite({
          px: 44,
          height: 0.46,
          color: '#ffffff',
          plate: '#d3222f',
        }).set(text);
        this.tolls.set(text, l);
      }
      const tag = l.sprite.clone();
      tag.position.set(nodeX(o.dest), 0.95, nodeZ(o.dest));
      tag.renderOrder = 14;
      this.highlights.add(tag);
    }
  }

  /** 目的地までの最短の線路に、山形の道しるべを並べる（マスの記号は隠さない）。 */
  private layGuide(s: GameStore, from: string, moving: boolean): void {
    const goal = s.destination!;
    const back = moving ? (s.movePath[s.movePath.length - 2] ?? null) : null;
    const seen = new Set<string>();
    this.guideAt.length = 0;
    const phases: number[] = [];
    // 同じ長さの道がいくつかあれば、全部に置く
    for (const first of shortestDirections(from, goal, back)) {
      const rest = first === goal ? [goal] : shortestPath(first, goal, from);
      const path = [from, ...(rest ?? [])];
      for (let i = moving ? 1 : 0; i < path.length - 1; i++) {
        const key = `${path[i]}>${path[i + 1]}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const [ax, az] = [nodeX(path[i]), nodeZ(path[i])];
        const [bx, bz] = [nodeX(path[i + 1]), nodeZ(path[i + 1])];
        for (const [j, k] of [0.4, 0.6].entries()) {
          this.guideAt.push(
            place(
              ax + (bx - ax) * k,
              0.3,
              az + (bz - az) * k,
              Math.atan2(-(bz - az), bx - ax),
            ),
          );
          phases.push(i * 2 + j);
        }
      }
    }
    if (this.guideAt.length === 0) return;
    const m = new THREE.InstancedMesh(
      CHEVRON_GEO,
      CHEVRON_MAT,
      this.guideAt.length,
    );
    m.userData.phases = phases;
    m.frustumCulled = false;
    this.guide = m;
    this.highlights.add(m);
  }

  /** 道しるべを目的地へ向かって順に光らせ、画面の外の目的地をふちで指す。 */
  private updateGuide(s: GameStore): void {
    const { guide } = this;
    if (guide) {
      const phases = guide.userData.phases as number[];
      this.guideAt.forEach((m, i) => {
        const wave = Math.max(0, Math.cos(this.time * 5 - phases[i] * 0.8));
        guide.setMatrixAt(
          i,
          GUIDE_M.copy(m).scale(GUIDE_S.setScalar(1 + wave * wave * 0.55)),
        );
      });
      guide.instanceMatrix.needsUpdate = true;
    }
    const el = this.compass;
    const show =
      !!guide &&
      !!s.destination &&
      !this.show.active &&
      useViewStore.getState().cinema == null;
    if (show) {
      const v = this.compassAt
        .set(nodeX(s.destination!), 0.3, nodeZ(s.destination!))
        .applyMatrix4(this.camera.matrixWorldInverse);
      const ty = Math.tan((this.camera.fov * Math.PI) / 360);
      const w = Math.max(0.01, Math.abs(v.z));
      const flip = v.z > 0 ? -1 : 1; // カメラのうしろ
      const x = (v.x / w / (ty * this.camera.aspect)) * flip;
      const y = (v.y / w / ty) * flip;
      if (Math.abs(x) > 0.94 || Math.abs(y) > 0.9 || flip < 0) {
        // 上は会社の一覧、下は文字の欄をよける
        const { clientWidth: W, clientHeight: H } = this.host;
        const k = Math.min(
          (1 - 110 / W) / Math.abs(x),
          (y > 0 ? 0.84 : 0.6) / Math.abs(y),
        );
        let [px, py] = [x * k, y * k];
        if (Math.abs(px) > 0.42) py = Math.min(py, 0.28);
        if (py < -0.2) px = Math.min(px, 0.64); // 右下は全体の地図
        el.style.transform = `translate(${(0.5 + px / 2) * W}px,${(0.5 - py / 2) * H}px) translate(-50%,-50%)`;
        (el.firstElementChild as HTMLElement).style.transform =
          `rotate(${Math.atan2(-y * H, x * W)}rad)`;
        el.style.display = '';
        return;
      }
    }
    el.style.display = 'none';
  }

  // ============================================================ 移動アニメ
  private beginStep(s: GameStore): void {
    const me = s.players[s.currentPlayerIndex];
    const train = this.trains.get(me.id);
    if (!train) return;
    this.duels.finish(); // 列車が動きだしたら、演出は切り上げる
    train.mark();
    this.step = { train, from: me.position, to: s.pendingSteps[0], t: 0 };
    this.peekUntil = 0;
    sfx.step();
  }

  private advanceStep(dt: number): void {
    const st = this.step;
    if (!st) return;
    const s = useGameStore.getState();
    const speed =
      (useSettingsStore.getState().gameSpeed || 1) *
      (s.fastForward ? FAST_FORWARD : 1) *
      (this.isCpu(s) ? CPU_SPEED : 1);
    const before = st.t;
    st.t = Math.min(1, st.t + (dt * 1000 * speed) / STEP_MS);
    // 続けて走るときは等速、最後の 1 歩だけブレーキをかける
    const last = !st.back && s.pendingSteps.length <= 1;
    const e = last ? 1 - (1 - st.t) ** 1.7 : st.t;
    st.train.moveTo(
      THREE.MathUtils.lerp(nodeX(st.from), nodeX(st.to), e),
      THREE.MathUtils.lerp(nodeZ(st.from), nodeZ(st.to), e),
    );
    if (before < 0.4 && st.t >= 0.4) this.puff(st.train);
    if (st.t < 1) return;
    this.step = null;
    if (st.back) {
      if (s.pendingSteps.length > 0) this.beginStep(s);
      return;
    }
    // ここで store が更新され、sync() が次の 1 歩を始めることがある
    s.commitStep();
    if (useGameStore.getState().phase !== 'move') st.train.bounce();
  }

  private puff(t: Train): void {
    const p = this.puffs.find((x) => x.life <= 0);
    if (!p) return;
    p.life = 1;
    p.mesh.visible = true;
    const yaw = t.loco.rotation.y;
    p.mesh.position.set(
      t.group.position.x + Math.cos(yaw) * 0.36,
      1.35,
      t.group.position.z - Math.sin(yaw) * 0.36,
    );
  }

  // ============================================================ カメラと入力
  private isCpu(s: GameStore): boolean {
    return !!s.players[s.currentPlayerIndex]?.isCpu;
  }

  private playerSpot(): [number, number, number] {
    const s = useGameStore.getState();
    const id = s.players[s.currentPlayerIndex].position;
    return [nodeX(id), 0, nodeZ(id)];
  }

  /** タイトル画面のうしろで日本をひとめぐりする。 */
  private tour(): void {
    const id = TOUR[Math.floor(this.time / 9) % TOUR.length];
    this.focusTo.set(nodeX(id), 0, nodeZ(id));
  }

  private peek(id: string, ms: number): void {
    this.focusTo.set(nodeX(id), 0, nodeZ(id));
    this.peekUntil = performance.now() + ms;
  }

  private command(c: MapCommand): void {
    const view = useViewStore.getState();
    if (inLesson() && c.type !== 'peek') return;
    if (c.type === 'zoom') this.zoomBy(c.delta > 0 ? 0.8 : 1.25);
    else if (c.type === 'pan') {
      view.setMode('map');
      this.pan(c.dx, c.dy);
    } else if (c.type === 'peek') this.peek(c.cityId, c.ms);
    else if (c.type === 'centerCity') {
      view.setMode('map');
      this.focusTo.set(nodeX(c.cityId), 0, nodeZ(c.cityId));
    } else if (c.type === 'inspectCenter') {
      // 画面中央の照準にいちばん近い駅
      let best: string | null = null;
      let min = 3.2;
      for (const city of CITIES) {
        const d = Math.hypot(
          city.x * UNIT - this.focus.x,
          city.y * UNIT - this.focus.z,
        );
        if (d < min) {
          min = d;
          best = city.id;
        }
      }
      useGameStore.getState().inspectCity(best);
    } else {
      this.peekUntil = 0;
      view.setMode('follow');
    }
  }

  private pan(dx: number, dz: number): void {
    this.focusTo.x = THREE.MathUtils.clamp(
      this.focusTo.x + dx,
      0,
      GRID_COLS * UNIT,
    );
    this.focusTo.z = THREE.MathUtils.clamp(
      this.focusTo.z + dz,
      0,
      GRID_ROWS * UNIT,
    );
  }

  private zoomBy(k: number): void {
    this.distTo = THREE.MathUtils.clamp(this.distTo * k, ZOOM.min, ZOOM.max);
  }

  private bindPointer(): void {
    const el = this.renderer.domElement;
    const pts = new Map<number, { x: number; y: number }>();
    let moved = 0;
    let pinch = 0;
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      opt?: AddEventListenerOptions,
    ) => {
      el.addEventListener(type, fn, opt);
      this.cleanups.push(() => el.removeEventListener(type, fn, opt));
    };
    const spread = () => {
      const [a, b] = [...pts.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    on('pointerdown', (e) => {
      el.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 1) moved = 0;
      if (pts.size === 2) pinch = spread();
    });
    on('pointermove', (e) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (pts.size === 2 && !inLesson()) {
        const d = spread();
        if (pinch > 0 && d > 0) this.zoomBy(pinch / d);
        pinch = d;
        return;
      }
      if (moved < 8 || this.frameShot || this.duelShot || inLesson()) return;
      useViewStore.getState().setMode('map');
      // 指の下の地面がついてくる換算（奥行き方向は見下ろし角のぶん伸ばす）
      const perPx =
        (2 * this.dist * Math.tan((this.camera.fov * Math.PI) / 360)) /
        el.clientHeight;
      this.pan(-dx * perPx, (-dy * perPx) / Math.sin(this.pitch));
      this.focus.copy(this.focusTo);
    });
    const up = (e: PointerEvent) => {
      if (!pts.delete(e.pointerId)) return;
      if (e.type === 'pointerup' && pts.size === 0 && moved < 8) this.tap(e);
    };
    on('pointerup', up);
    on('pointercancel', up);
    on(
      'wheel',
      (e) => {
        e.preventDefault();
        if (inLesson()) return;
        this.zoomBy(e.deltaY > 0 ? 1.12 : 0.89);
      },
      { passive: false },
    );
  }

  private readonly ray = new THREE.Raycaster();
  private tap(e: PointerEvent): void {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(
      new THREE.Vector2(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        -((e.clientY - r.top) / r.height) * 2 + 1,
      ),
      this.camera,
    );
    const s = useGameStore.getState();
    const me = s.players[s.currentPlayerIndex];
    const human = me && !me.isCpu && s.phase === 'move';

    // 矢印 → 隣のマスへ（来た方向なら 1 マス戻る）
    const hitArrow = this.ray.intersectObjects(this.arrows.children, false)[0];
    if (human && hitArrow) {
      const from = NODE_BY_ID[me.position];
      const [dc, dr] = hitArrow.object.userData.dir as [number, number];
      const to = nodeAt(from.col + dc, from.row + dr);
      if (to) stepOrBack(to);
      return;
    }
    const hit = this.ray.ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
      new THREE.Vector3(),
    );
    if (!hit) return;
    const id = nodeAt(Math.round(hit.x / UNIT), Math.round(hit.z / UNIT));
    if (!id) {
      s.inspectCity(null);
      return;
    }
    if (human) {
      if (neighborsOf(me.position).includes(id)) {
        stepOrBack(id);
        return;
      }
      const opt = s.reachableNow().find((o) => o.dest === id);
      if (opt) {
        s.moveAlongPath(opt.path.slice(1));
        return;
      }
    }
    s.inspectCity(NODE_BY_ID[id].kind === 'station' ? id : null);
  }

  private setLevel(l: Level): void {
    this.level = l;
    this.slow = 0;
    const q = LEVELS[l];
    this.post?.dispose();
    this.post = q.post
      ? new Post(this.renderer, this.scene, this.camera, q.samples)
      : null;
    this.net.setQuality(l === 'light');
    const sh = this.sun.shadow;
    sh.mapSize.set(q.shadow, q.shadow);
    sh.map?.dispose();
    sh.map = null;
    this.resize();
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    const ratio = Math.min(window.devicePixelRatio, LEVELS[this.level].ratio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h);
    this.post?.resize(w, h, ratio);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** 自動画質：重い状態が続いたら 1 段ずつ下げる。 */
  private watchSpeed(raw: number): void {
    if (useSettingsStore.getState().quality !== 'auto') return;
    if (this.level === 'light' || document.hidden || raw > 0.4) return;
    this.slow = Math.max(0, this.slow + (raw > 1 / 38 ? 1 : -1.5));
    if (this.slow > 90)
      this.setLevel(this.level === 'high' ? 'normal' : 'light');
  }

  // ============================================================ 毎フレーム
  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    // 最初のフレームの時刻は init 完了より前になることがある
    const raw = (now - this.last) / 1000;
    const dt = THREE.MathUtils.clamp(raw, 0, 0.05);
    this.watchSpeed(raw);
    this.last = now;
    this.time += dt;
    this.update(dt, now);
    this.renderer.info.reset();
    const first = !this.warmed;
    if (first) this.duels.warm(this.focus);
    if (this.post) {
      const s = useGameStore.getState();
      const map = useViewStore.getState().mode === 'map';
      this.post.render(dt, {
        night: this.day.night,
        tilt: !s.started
          ? 1.25
          : this.frameShot || this.duelShot || this.show.active
            ? 0
            : map
              ? 0.25
              : this.shotFor(s)
                ? 1.3
                : 0.8,
        gray: this.gray > 0 ? 0.75 : 0,
      });
    } else this.renderer.render(this.scene, this.camera);
    if (first) this.duels.cool();
    this.warmed = true;
  };

  /** 場面ごとのカメラの構え。なければふだんの見下ろし。 */
  private shotFor(s: GameStore): Shot | null {
    if (!s.started)
      return { pitch: 0.5, yaw: Math.sin(this.time * 0.09) * 0.7 };
    if (this.frameShot) return this.frameShot;
    if (this.duelShot) return this.duelShot;
    if (useViewStore.getState().mode === 'map') return null;
    if (useViewStore.getState().cinema === 'show')
      return { pitch: 0.62, yaw: 0.35, dist: 17 };
    if (s.phase === 'arrival')
      return { pitch: 0.46, yaw: 0.5 + this.time * 0.16, dist: 15 };
    if (s.phase === 'gameover')
      return { pitch: 0.5, yaw: this.time * 0.1, dist: 20 };
    if (this.show.active)
      return (
        this.showShot ?? {
          pitch: this.show.pitch,
          yaw: 0,
          dist: this.show.zoom,
        }
      );
    return null;
  }

  private update(dt: number, now: number): void {
    const s = useGameStore.getState();
    this.advanceStep(dt);
    this.duels.update(
      dt *
        (useSettingsStore.getState().gameSpeed || 1) *
        (s.fastForward ? FAST_FORWARD : 1),
      this.camera,
    );
    this.show.update(
      dt *
        (useSettingsStore.getState().gameSpeed || 1) *
        (s.fastForward ? FAST_FORWARD : 1),
    );
    if (this.duelShot && !this.duels.active) {
      this.duelShot = null;
      this.focusTo.copy(this.duelWas);
    }
    const me = this.trains.get(s.players[s.currentPlayerIndex]?.id ?? '');
    // 番の社長はこちらを向き、ほかの社長は番の列車を目で追う
    for (const t of this.trains.values())
      t.update(
        dt,
        this.time,
        this.step?.train === t,
        t === me ? null : (me?.head ?? null),
        t === me ? 1 : 0.35,
      );

    // カメラ
    const mode = useViewStore.getState().mode;
    if (this.frameShot && this.frameAspect !== this.camera.aspect) {
      this.frameAspect = this.camera.aspect;
      if (this.framePts.length > 0)
        this.frameShot = this.fitShot(this.framePts);
    }
    if (!s.started) this.tour();
    else if (this.frameShot?.focus) this.focusTo.copy(this.frameShot.focus);
    else if (this.duelShot?.focus) this.focusTo.copy(this.duelShot.focus);
    else if (mode === 'follow' && this.show.active)
      this.focusTo.copy(this.showShot?.focus ?? this.show.focus);
    else if (mode === 'follow' && now > this.peekUntil && me)
      // 駅のメニューが下半分を覆うので、列車が上に見えるようにずらす
      this.focusTo.set(
        me.head.x,
        0,
        me.head.y +
          (MENU.has(s.phase) && !this.isCpu(s) ? this.dist * 0.24 : 0),
      );
    const follow =
      1 -
      Math.exp(
        -dt *
          (!s.started
            ? 0.5
            : this.step || this.duelShot || this.show.active
              ? 9
              : this.frameShot
                ? 2.4
                : 4.5),
      );
    this.focus.lerp(this.focusTo, follow);
    // 縦長画面では横の見える幅が狭くなるので引く
    const wide = Math.max(1, 1.05 / this.camera.aspect);
    const shot = this.shotFor(s);
    const ease =
      1 - Math.exp(-dt * (this.duelShot ? 8 : s.started ? 2.6 : 1.1));
    const aimDist = (shot?.dist ?? this.distTo) * (shot?.focus ? 1 : wide);
    this.dist +=
      (aimDist - this.dist) *
      (1 - Math.exp(-dt * (this.duelShot ? 9 : shot ? 2.4 : 4)));
    // 引くほど真上から。全国図として見やすくする
    const lift = THREE.MathUtils.smoothstep(this.dist, 45, 95) * 0.3;
    this.pitch += ((shot?.pitch ?? PITCH + lift) - this.pitch) * ease;
    const turn = (shot?.yaw ?? 0) - this.yaw;
    this.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * ease;
    this.viewDir.set(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    );
    this.camera.position
      .copy(this.focus)
      .addScaledVector(this.viewDir, this.dist);
    this.shake = Math.max(0, this.shake - dt * 1.6);
    this.gray = Math.max(0, this.gray - dt);
    if (this.shake > 0 && !isCalm()) {
      const k = this.shake * this.shake * 0.35;
      this.camera.position.x += Math.sin(this.time * 61) * k;
      this.camera.position.y += Math.sin(this.time * 53) * k;
    }
    this.camera.lookAt(this.focus);
    this.net.update(dt, now, {
      camera: this.camera,
      height: this.host.clientHeight,
      dist: this.dist,
      calm: isCalm(),
      closing: s.phase === 'closing',
    });

    // 光
    this.day.update(dt, useSettingsStore.getState().dayNight && s.started);
    // 天気：6月（梅雨）はよく降り、夏と秋はときどき降る
    const month = monthOf(s.turn);
    const wet = month === 6 ? 0.75 : month >= 7 && month <= 10 ? 0.2 : 0;
    const rain = this.rain.update(
      dt,
      this.time,
      s.started && s.phase !== 'arrival' && hash2(s.turn, 77) < wet,
      this.focus,
    );
    this.sun.intensity *= 1 - rain * 0.45;
    this.day.bg.lerp(GRAY, rain * 0.45);
    env.uCloud.value = 0.28 * (1 - rain);
    env.uWind.value = 1 + rain * 1.4;
    env.uTime.value = this.time;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(this.day.bg);
    fog.near = this.dist * 1.25 + 14;
    fog.far = this.dist * 2.6 + 60;
    this.assets.setNight(this.day.night);
    this.terrain.update({
      sun: this.day.dir,
      sunColor: this.sun.color,
      sky: this.day.bg,
      light: 1 - this.day.night * 0.72,
      night: this.day.night,
      fog: [fog.near, fog.far],
    });
    if (me) {
      const yaw = me.loco.rotation.y;
      const { x, z } = me.group.position;
      this.lamp.position.set(
        x + Math.cos(yaw) * 0.6,
        1.15,
        z - Math.sin(yaw) * 0.6,
      );
      this.lamp.target.position.set(
        x + Math.cos(yaw) * 5,
        0,
        z - Math.sin(yaw) * 5,
      );
      this.lamp.intensity = this.day.night * 9;
    }
    this.fireworks();
    this.sparks.update(this.time, this.renderer.domElement.height);
    this.money.update(dt);
    this.life.update(dt, this.time, {
      focus: this.focus,
      dist: this.dist,
      night: this.day.night,
      height: this.renderer.domElement.height,
    });
    this.terrain.squares.update(this.time, this.focus, this.dist);
    this.updateNotes(dt);

    // 影は見ている範囲だけに使う
    const span = THREE.MathUtils.clamp(this.dist * 0.8, 12, 50);
    const cam = this.sun.shadow.camera;
    if (Math.abs(cam.right - span) > 1) {
      cam.left = cam.bottom = -span;
      cam.right = cam.top = span;
      cam.near = 1;
      cam.far = 160;
      cam.updateProjectionMatrix();
    }
    // 影の格子の刻みに合わせて動かし、ふちのちらつきを抑える
    const grid = (span * 2) / this.sun.shadow.mapSize.x;
    const snap = (v: number) => Math.round(v / (grid * 8)) * grid * 8;
    this.sun.target.position.set(snap(this.focus.x), 0, snap(this.focus.z));
    this.sun.position
      .copy(this.sun.target.position)
      .addScaledVector(this.day.dir, 70);

    // 目的地・矢印・輪のゆれ
    const wave = Math.sin(this.time * 4);
    this.goalBeam.scale.setScalar(1 + wave * 0.06);
    const near = this.dist < 45 && !this.show.active;
    this.specialLabels.visible = near;
    if (near !== this.labels[0].sprite.visible)
      for (const l of this.labels) l.sprite.visible = near;
    this.goal.scale.setScalar(
      near ? 1 : 1 + (Math.min(this.dist, 95) - 45) / 25,
    );
    for (const a of this.arrows.children) {
      a.position.y = 0.75 + wave * 0.1;
      // 近道の矢印は、進む向きへ押し出すように動く
      if ((a as THREE.Mesh).material === ARROW_GOAL)
        a.scale.setScalar(1.45 + wave * 0.14);
    }
    this.updateGuide(s);
    RING_MAT.opacity = 0.75 + wave * 0.25;

    if (me && this.stepsLabel.sprite.visible)
      this.stepsLabel.sprite.position.set(
        me.group.position.x,
        3.9 + Math.abs(wave) * 0.1,
        me.group.position.z,
      );

    // アカジンは客車のうしろをふわふわついてくる
    const holder = s.akajin ? this.trains.get(s.akajin.holderId) : undefined;
    this.imp.group.visible = !!holder || this.show.active;
    if (holder && s.akajin && !this.show.active) {
      const { group } = this.imp;
      const k = holder.group.scale.x;
      const tx =
        holder.group.position.x + holder.car.position.x * k * 1.55 - 0.1;
      const tz =
        holder.group.position.z + holder.car.position.z * k * 1.55 + 0.35;
      const far = Math.hypot(group.position.x - tx, group.position.z - tz) > 12;
      const f = far ? 1 : 1 - Math.exp(-dt * 6);
      group.position.x += (tx - group.position.x) * f;
      group.position.z += (tz - group.position.z) * f;
      group.position.y = 0.3 + Math.abs(Math.sin(this.time * 3.2)) * 0.28;
      group.rotation.set(0, Math.sin(this.time * 1.6) * 0.35, 0);
      group.scale.setScalar(0.85);
      this.imp.setForm(formOf(s.akajin));
      idleImp(this.imp, this.time, isLucky(s.akajin));
    }
    this.imp.update(dt, this.time);

    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt * 1.3;
      p.mesh.position.y += dt * 1.5;
      p.mesh.scale.setScalar(1 + (1 - p.life) * 1.8);
      (p.mesh.material as THREE.MeshLambertMaterial).opacity = Math.max(
        0,
        p.life,
      );
      p.mesh.visible = p.life > 0;
    }
    this.updateParticles(dt, s.turn);
  }

  private fireworks(): void {
    if (this.time > this.fireworksUntil || this.time < this.nextRocket) return;
    this.nextRocket = this.time + 0.28 + Math.random() * 0.35;
    // カメラの奥、列車の向こうの空に上げる
    const a = this.yaw + Math.PI + (Math.random() - 0.5) * 1.5;
    const d = 5 + Math.random() * 7;
    this.sparks.firework(
      this.focus.x + Math.sin(a) * d,
      4 + Math.random() * 3.5,
      this.focus.z + Math.cos(a) * d,
      Math.random(),
      0.6,
    );
  }

  /** 金額の数字・ふきだし・店の飛び出し。 */
  private updateNotes(dt: number): void {
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t += dt / 1.7;
      f.s.sprite.position.set(f.x, 2.4 + f.t * 1.9, f.z);
      f.s.sprite.material.opacity = Math.min(1, (1 - f.t) * 3);
      if (f.t < 1) continue;
      this.scene.remove(f.s.sprite);
      f.s.dispose();
      this.floats.splice(i, 1);
    }
    for (let i = this.talks.length - 1; i >= 0; i--) {
      const f = this.talks[i];
      f.t += dt;
      const { x, z } = f.train.group.position;
      const k = THREE.MathUtils.clamp(f.t * 6, 0, 1);
      f.s.sprite.position.set(x, 2.15 + Math.sin(k * Math.PI) * 0.2, z);
      f.s.sprite.material.opacity = Math.min(1, (2.6 - f.t) * 4);
      f.s.sprite.visible = this.dist < 45 && f.t > 0;
      if (f.t < 2.6) continue;
      this.scene.remove(f.s.sprite);
      f.s.dispose();
      this.talks.splice(i, 1);
    }
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i];
      p.t += dt * 1.7;
      const e =
        p.t >= 1 ? 1 : 1 + 2 ** (-9 * p.t) * Math.sin((p.t * 9 - 0.75) * 2.1);
      p.g.scale
        .set(0.92 * (2 - e), 0.92 * e, 0.92 * (2 - e))
        .clampScalar(0.05, 1.5);
      if (p.t >= 1) this.pops.splice(i, 1);
    }
  }

  /** 季節の粒子。画面のまわりの箱の中を循環させる。 */
  private updateParticles(dt: number, turn: number): void {
    this.particles.visible = this.dist < 45;
    if (!this.particles.visible) return;
    const { fall } = PARTICLE[seasonOf(turn)];
    const attr = this.particles.geometry.attributes.position;
    const pos = attr.array as Float32Array;
    const wrap = (v: number, min: number, size: number) =>
      min + ((((v - min) % size) + size) % size);
    for (let i = 0; i < pos.length; i += 3) {
      const sway = Math.sin(this.time * 1.4 + i) * 0.5;
      pos[i] = wrap(pos[i] + (0.5 + sway) * dt, this.focus.x - 20, 40);
      pos[i + 1] = wrap(pos[i + 1] - fall * dt, 0, 12);
      pos[i + 2] = wrap(pos[i + 2] + sway * 0.4 * dt, this.focus.z - 15, 30);
    }
    attr.needsUpdate = true;
  }

  /** 時刻を変える（動作確認・撮影用）。 */
  setTime(t: number): void {
    this.day.jump(t);
  }

  /** 自動テスト・調査用の内部状態。 */
  debug() {
    const { render, memory } = this.renderer.info;
    return {
      level: this.level,
      night: +this.day.night.toFixed(2),
      drawCalls: render.calls,
      triangles: render.triangles,
      geometries: memory.geometries,
      textures: memory.textures,
      focus: this.focus.toArray().map((v) => +v.toFixed(2)),
      dist: +this.dist.toFixed(1),
      stepping: !!this.step,
      trains: Object.fromEntries(
        [...this.trains].map(([id, t]) => [
          id,
          [+(t.head.x / UNIT).toFixed(2), +(t.head.y / UNIT).toFixed(2)],
        ]),
      ),
    };
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.cleanups.forEach((f) => f());
    this.labels.forEach((l) => l.dispose());
    this.tolls.forEach((l) => l.dispose());
    this.compass.remove();
    if (this.specialLabels) {
      const m = this.specialLabels.material as THREE.MeshBasicMaterial;
      this.specialLabels.geometry.dispose();
      m.map?.dispose();
      m.dispose();
    }
    this.life?.dispose();
    this.net?.dispose();
    this.duels?.dispose();
    this.sparks.dispose();
    this.post?.dispose();
    this.scene.environment?.dispose();
    this.terrain?.dispose();
    this.assets?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

const SPECIAL_PLATE = {
  airport: '#0b7f9e',
  spa: '#c93a6c',
  shop: '#6a35bf',
  lottery: '#c85a00',
};

const TOUR = CITIES.filter((c) =>
  ['tokyo', 'nagoya', 'osaka', 'fukuoka', 'sendai', 'sapporo'].includes(c.id),
).map((c) => c.id);

const GRAY = new THREE.Color('#6d8296');
/** 駅のメニューが画面の下半分を覆う場面。 */
const MENU = new Set<GamePhase>(['action', 'pay', 'link', 'sos']);
/** 動きを減らす設定（端末・ゲームのどちらか）の人には、揺れと点滅を見せない。 */
const CALM = window.matchMedia('(prefers-reduced-motion: reduce)');
const isCalm = (): boolean =>
  CALM.matches || !!(useSettingsStore.getState() as { calm?: boolean }).calm;

const startLevel = (q: Quality): Level =>
  q !== 'auto'
    ? q
    : window.matchMedia('(pointer: coarse)').matches
      ? 'normal'
      : 'high';

const ARROW_GEO = (() => {
  const s = new THREE.Shape();
  s.moveTo(0.42, 0);
  s.lineTo(-0.02, 0.36);
  s.lineTo(-0.02, 0.15);
  s.lineTo(-0.34, 0.15);
  s.lineTo(-0.34, -0.15);
  s.lineTo(-0.02, -0.15);
  s.lineTo(-0.02, -0.36);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, {
    depth: 0.12,
    bevelSize: 0.04,
    bevelThickness: 0.04,
    bevelSegments: 2,
  });
  g.rotateX(-Math.PI / 2);
  return g;
})();
const arrowMat = (color: string) =>
  new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.35,
    depthTest: false,
    transparent: true,
  });
/** 目的地へ最短の方向。 */
const ARROW_GOAL = arrowMat('#f0251f');
const ARROW_FWD = arrowMat('#ffffff');
const ARROW_BACK = arrowMat('#8fa3b8');
/** 線路に並べる山形（+X 向き）。 */
const CHEVRON_GEO = (() => {
  const s = new THREE.Shape();
  s.moveTo(0.2, 0);
  s.lineTo(-0.02, 0.27);
  s.lineTo(-0.2, 0.27);
  s.lineTo(0.02, 0);
  s.lineTo(-0.2, -0.27);
  s.lineTo(-0.02, -0.27);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, {
    depth: 0.06,
    bevelEnabled: false,
  }).rotateX(-Math.PI / 2);
})();
const CHEVRON_MAT = new THREE.MeshBasicMaterial({ color: '#ff3326' });
const GUIDE_M = new THREE.Matrix4();
const GUIDE_S = new THREE.Vector3();
const RING_GEO = new THREE.TorusGeometry(0.78, 0.075, 8, 32).rotateX(
  Math.PI / 2,
);
const RING_MAT = new THREE.MeshBasicMaterial({
  color: '#ffe14a',
  transparent: true,
});

function dotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const x = c.getContext('2d')!;
  x.fillStyle = '#fff';
  x.beginPath();
  x.arc(16, 16, 14, 0, Math.PI * 2);
  x.fill();
  return new THREE.CanvasTexture(c);
}
