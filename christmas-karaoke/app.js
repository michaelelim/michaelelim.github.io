import qrcode from './vendor/qrcode.mjs'
import { SONGS } from './songs.js'

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const MAX_PLAYERS = 20
const STALE_MS = 60000
const RATING_BANDS = [
  { max: 24, label: 'Rough', emoji: '😬' },
  { max: 49, label: 'Wobbly', emoji: '😅' },
  { max: 74, label: 'Not bad', emoji: '🙂' },
  { max: 99, label: 'Great', emoji: '🎉' },
  { max: 100, label: 'Perfect', emoji: '🏆' }
]
const REACTION_NOTES = [
  [[196, 0, .3, 'sine'], [165, .26, .35, 'sine'], [131, .57, .6, 'sine']],
  [[220, 0, .25, 'sine'], [196, .24, .5, 'sine']],
  [[262, 0, .3, 'triangle'], [330, .15, .3, 'triangle'], [392, .3, .45, 'triangle']],
  [[392, 0, .2, 'triangle'], [494, .14, .2, 'triangle'], [587, .28, .2, 'triangle'], [784, .42, .5, 'triangle']],
  [[523, 0, .18, 'triangle'], [659, .14, .18, 'triangle'], [784, .28, .2, 'triangle'], [1047, .42, .7, 'triangle'], [1319, .6, .5, 'sine']]
]
const bandFor = score => {
  if (score == null) return null
  const i = RATING_BANDS.findIndex(b => score <= b.max)
  return i < 0 ? null : { ...RATING_BANDS[i], index: i }
}
const VOTE_MS = 20000
const RATING_MS = 20000
const ANNOUNCE_MS = 3000
const COUNTDOWN_MS = 3000
const SNAP_MS = 200
const BEATS_PER_LINE = 8
const lineSecondsForBpm = bpm => Math.max(1.5, Math.min(9, Math.round((BEATS_PER_LINE * 60 / Math.max(40, bpm)) * 10) / 10))
const lineWords = (song, i) => String(song?.lyrics?.[i] || '').trim().split(/\s+/).filter(Boolean)
const wordDurationMs = (st, song) => {
  const n = lineWords(song, st.line).length
  return n ? Math.max(200, (st.lineSeconds * 1000) / n) : Math.max(400, st.lineSeconds * 1000)
}

const app = document.getElementById('app')
const toastEl = document.getElementById('toast')
const songById = id => SONGS.find(s => s.id === id) || null
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const shuffle = a => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[x[i], x[j]] = [x[j], x[i]] } return x }
const idOf = p => typeof p === 'string' ? p : (p && (p.peerId || p.id) ? (p.peerId || p.id) : String(p))

let session = null
let hostTimer = null
let uiTimer = null
let lastRenderKey = ''
let lastSongKey = ''
let historySheetKey = ''
let toastTimer = null
let lyricScale = 1
try {
  const savedScale = Number(localStorage.getItem('karaoke-lyric-scale'))
  if (Number.isFinite(savedScale) && savedScale >= 0.8 && savedScale <= 1.6) lyricScale = savedScale
} catch (e) {}
function applyLyricScale() {
  document.documentElement.style.setProperty('--lyric-scale', String(lyricScale))
}
const meta = { on: false, bpm: 80, ctx: null, timer: null }

/* ------------------------------------------------------------------ */
/* small utilities                                                     */
/* ------------------------------------------------------------------ */

function toast(msg) {
  toastEl.textContent = msg
  toastEl.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => { toastEl.hidden = true }, 2200)
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/)
  return ((parts[0] || '?')[0] + (parts[1] ? parts[1][0] : '')).toUpperCase()
}

function genCode() {
  let out = ''
  for (let i = 0; i < 6; i++) out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]
  return out
}

function roomUrl(code) {
  return location.origin + location.pathname + '?room=' + encodeURIComponent(code)
}

function saveName(name) {
  try { localStorage.setItem('karaoke-name', name) } catch (e) {}
}
function loadName() {
  try { return localStorage.getItem('karaoke-name') || '' } catch (e) { return '' }
}

function playerKey(code) { return 'karaoke-player-' + String(code).toUpperCase() }
function loadPlayerRecord(code) {
  try {
    const rec = JSON.parse(localStorage.getItem(playerKey(code)) || 'null')
    return rec && typeof rec.id === 'string' && rec.id ? rec : null
  } catch (e) { return null }
}
function savePlayerRecord(code, name, id) {
  try { localStorage.setItem(playerKey(code), JSON.stringify({ name, id, at: Date.now() })) } catch (e) {}
}

/* ------------------------------------------------------------------ */
/* home                                                                */
/* ------------------------------------------------------------------ */

function renderHome() {
  document.body.classList.remove('singing')
  closeScanner()
  if (hostTimer) { clearInterval(hostTimer); hostTimer = null }
  if (meta.on) stopMetronome()
  const params = new URLSearchParams(location.search)
  const prefill = (params.get('room') || '').toUpperCase()
  lastRenderKey = 'home'
  app.innerHTML = `
    <div class="screen home">
      <div class="home-top">
        <div class="brand">
          <div class="mark">🎄</div>
          <div class="kicker">A living-room singalong</div>
          <h1>Christmas Karaoke</h1>
          <p>Pick a carol, then sing it together. Acapella, straight from your phones.</p>
        </div>
        <div class="panel home-panel">
          <div class="field">
            <label for="name">Your name</label>
            <input id="name" type="text" maxlength="24" autocomplete="nickname" placeholder="e.g. Alex" value="${esc(loadName())}">
          </div>
          <div class="divider">Join a room</div>
          <div class="field">
            <label for="code">Room code</label>
            <input id="code" class="code" type="text" maxlength="6" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="ABC123" value="${esc(prefill)}">
          </div>
          <button class="btn primary big" data-action="join-room">Join room</button>
          <button class="btn scan-btn" data-action="scan-qr">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/>
              <path d="M8 12h8"/>
            </svg>
            Scan QR code
          </button>
          <p class="hint scan-hint">Point your camera at the host’s screen.</p>
        </div>
      </div>
      <div class="host-cta">
        <div class="divider">Starting the party?</div>
        <button class="btn host-btn big" data-action="create-room">🎤 Host a room</button>
        <p class="hint">The host keeps the room open. Closing their tab ends the session.</p>
      </div>
    </div>`
  const nameEl = document.getElementById('name')
  if (prefill) document.getElementById('code').focus()
  else nameEl.focus()
  document.getElementById('code').addEventListener('keydown', e => {
    if (e.key === 'Enter') handleAction('join-room')
  })
  nameEl.addEventListener('keydown', e => {
    if (e.key === 'Enter') document.getElementById('code').focus()
  })
}

/* ------------------------------------------------------------------ */
/* QR scanner (camera)                                                 */
/* ------------------------------------------------------------------ */

const scan = { active: false, stream: null, raf: 0, last: 0 }

function codeFromScan(text) {
  const raw = String(text || '').trim()
  if (!raw) return ''
  try {
    const u = new URL(raw, location.href)
    const room = u.searchParams.get('room')
    if (room) return room.toUpperCase()
  } catch (e) {}
  const m = raw.match(/[?&]room=([A-Za-z0-9]+)/)
  if (m) return m[1].toUpperCase()
  const plain = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  return plain.length >= 4 && plain.length <= 8 ? plain : ''
}

async function openScanner() {
  if (scan.active) return
  if (!window.jsQR) { toast('QR scanning is not available here. Type the room code instead.'); return }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast('This browser cannot open the camera. Type the room code instead.'); return
  }
  scan.active = true
  const el = document.createElement('div')
  el.id = 'scanner'
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', 'Scan a room QR code')
  el.innerHTML = `
    <video id="scan-video" playsinline muted autoplay></video>
    <div class="scan-overlay">
      <div class="scan-copy">
        <strong>Scan the host’s QR code</strong>
        <span>Line the code up inside the frame</span>
      </div>
      <div class="scan-frame" aria-hidden="true"></div>
      <button class="btn scan-cancel" data-scan-cancel>Cancel</button>
    </div>
    <canvas id="scan-canvas" hidden></canvas>`
  el.addEventListener('click', e => {
    if (e.target.closest('[data-scan-cancel]')) closeScanner()
  })
  document.body.appendChild(el)
  document.body.classList.add('scan-open')
  const onKey = e => { if (e.key === 'Escape') closeScanner() }
  document.addEventListener('keydown', onKey)
  scan.onKey = onKey
  try {
    scan.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    })
    if (!scan.active) { scan.stream.getTracks().forEach(t => t.stop()); return }
    const video = document.getElementById('scan-video')
    video.srcObject = scan.stream
    await video.play()
    scan.raf = requestAnimationFrame(scanTick)
  } catch (err) {
    closeScanner()
    toast('Camera not available. Type the room code instead.')
  }
}

function scanTick() {
  if (!scan.active) return
  const now = Date.now()
  if (now - scan.last < 120) { scan.raf = requestAnimationFrame(scanTick); return }
  scan.last = now
  const video = document.getElementById('scan-video')
  const canvas = document.getElementById('scan-canvas')
  if (video && canvas && video.readyState >= 2 && video.videoWidth) {
    const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight))
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (ctx) {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const found = window.jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })
      const code = found ? codeFromScan(found.data) : ''
      if (code) {
        closeScanner()
        const input = document.getElementById('code')
        if (input) input.value = code
        toast('Scanning room ' + code + ' ✓')
        joinRoomAsPlayer({ code })
        return
      }
    }
  }
  scan.raf = requestAnimationFrame(scanTick)
}

function closeScanner() {
  if (!scan.active && !document.getElementById('scanner')) return
  scan.active = false
  if (scan.raf) { cancelAnimationFrame(scan.raf); scan.raf = 0 }
  if (scan.stream) {
    try { scan.stream.getTracks().forEach(t => t.stop()) } catch (e) {}
    scan.stream = null
  }
  const el = document.getElementById('scanner')
  if (el) el.remove()
  document.body.classList.remove('scan-open')
  if (scan.onKey) { document.removeEventListener('keydown', scan.onKey); scan.onKey = null }
}

/* ------------------------------------------------------------------ */
/* networking (MQTT over TLS relay — no NAT/peer-to-peer dependency)    */
/* ------------------------------------------------------------------ */

const MQTT_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
  'wss://broker.hivemq.com:8884/mqtt'
]
const TOPIC_PREFIX = 'openbot-karaoke-v1/'

function genId() {
  return 'p' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4)
}

function openRoom(code, forcedId) {
  const topic = TOPIC_PREFIX + code
  const myId = forcedId || genId()
  const handlers = { snap: null, evt: null, int: null, open: null }
  let client = null
  let closed = false
  let brokerIndex = 0
  let connected = false

  function publish(kind, data, to) {
    if (!client || !connected) return
    try {
      client.publish(topic, JSON.stringify({ k: kind, d: data, to: to || null, from: myId }), { qos: 0 })
    } catch (e) {}
  }

  function connectBroker() {
    if (closed) return
    const url = MQTT_BROKERS[brokerIndex % MQTT_BROKERS.length]
    client = mqtt.connect(url, {
      clientId: 'kch-' + myId,
      clean: true,
      keepalive: 30,
      reconnectPeriod: 2000,
      connectTimeout: 7000
    })
    let settled = false
    const failover = setTimeout(() => {
      if (settled || closed) return
      brokerIndex++
      try { client.end(true) } catch (e) {}
      connectBroker()
    }, 9000)
    client.on('connect', () => {
      settled = true
      connected = true
      clearTimeout(failover)
      client.subscribe(topic, { qos: 0 })
      if (handlers.open) handlers.open()
    })
    client.on('close', () => { connected = false })
    client.on('error', () => {})
    client.on('message', (t, payload) => {
      if (t !== topic) return
      let msg
      try { msg = JSON.parse(payload.toString()) } catch (e) { return }
      if (!msg || msg.from === myId) return
      if (msg.to && msg.to !== myId) return
      const h = handlers[msg.k]
      if (h) h(msg.d, msg.from)
    })
  }

  connectBroker()

  return {
    myId,
    sendSnap: (d, to) => publish('snap', d, to),
    onSnap: fn => { handlers.snap = fn },
    sendEvent: (d, to) => publish('evt', d, to),
    onEvent: fn => { handlers.evt = fn },
    sendIntent: (d, to) => publish('int', d, to),
    onIntent: fn => { handlers.int = fn },
    onOpen: fn => { handlers.open = fn },
    close: () => { closed = true; try { client.end(true) } catch (e) {} }
  }
}

function createRoom() {
  const name = (document.getElementById('name').value || '').trim() || 'Host'
  saveName(name)
  const code = genCode()
  const net = openRoom(code)
  session = {
    role: 'host', code, name, net,
    state: null, lastBroadcast: 0, selfId: net.myId
  }
  session.state = {
    phase: 'lobby', code, version: 1,
    players: { host: { name, ready: false, connected: true, isHost: true, lastSeen: Date.now() } },
    pool: SONGS.map(s => s.id),
    voteOptions: [], votes: {}, voteDeadline: 0,
    tieOptions: [], winnerId: null, winnerWasTie: false, winnerHostDecided: false,
    currentSongId: null, line: 0, word: 0, wordAt: 0, holding: false, paused: false, outro: false, nextLineAt: 0, lineSeconds: 4, singStartAt: 0,
    announceAt: 0,
    ratings: {}, ratingDeadline: 0, ratingSongId: null, ratingAvg: null, ratingCount: 0,
    history: []
  }
  net.onIntent((msg, from) => hostIntent(from, msg))
  net.onSnap(() => {})
  net.onOpen(() => {
    if (session?.role === 'host') broadcast(true)
  })
  if (hostTimer) clearInterval(hostTimer)
  hostTimer = setInterval(hostTick, 100)
  render()
  broadcast(true)
  history.replaceState(null, '', '?room=' + code)
}

function joinRoomAsPlayer(prefill) {
  const name = (prefill?.name || document.getElementById('name')?.value || '').trim() || 'Guest'
  const code = (prefill?.code || document.getElementById('code')?.value || '').trim().toUpperCase()
  if (code.length < 4) { toast('Enter the room code'); return }
  saveName(name)
  const rec = loadPlayerRecord(code)
  const myId = prefill?.id || rec?.id || genId()
  const net = openRoom(code, myId)
  session = {
    role: 'player', code, name, net,
    snap: null, snapAt: 0, song: null, joined: false, hostGone: false,
    selected: null, ready: false, retry: null, startedAt: Date.now(), selfId: net.myId,
    lastSnapTime: 0, lastNudge: 0, resumed: !!(prefill?.id || rec?.id)
  }
  savePlayerRecord(code, name, myId)
  net.onSnap(snap => applySnapshot(snap))
  net.onEvent(evt => {
    if (!evt || session?.role !== 'player') return
    if (evt.kind === 'song_started') {
      session.song = evt.song
      lastSongKey = ''
      render()
    } else if (evt.kind === 'session_ended') {
      session.hostGone = true
      render()
    } else if (evt.kind === 'room_full') {
      session.full = true
      if (session.retry) { clearInterval(session.retry); session.retry = null }
      render()
    }
  })
  net.onIntent(() => {})
  net.onOpen(() => playerSayHello())
  setTimeout(playerSayHello, 400)
  session.retry = setInterval(() => { if (session && !session.joined && !session.hostGone) playerSayHello() }, 2500)
  session.ping = setInterval(() => {
    if (session && session.role === 'player' && !session.hostGone) {
      session.net.sendIntent({ type: 'ping' }, session.snap?.hostId)
    }
  }, 4000)
  session.watch = setInterval(checkHostAlive, 1000)
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resumePlayer() })
  window.addEventListener('focus', resumePlayer)
  render()
}

function playerSayHello() {
  if (!session || session.role !== 'player') return
  const msg = { type: 'join', name: session.name }
  if (session.snap?.hostId) session.net.sendIntent(msg, session.snap.hostId)
  else session.net.sendIntent(msg)
}

/* ------------------------------------------------------------------ */
/* host state machine                                                  */
/* ------------------------------------------------------------------ */

function snapshot() {
  const st = session.state
  const players = Object.entries(st.players).map(([id, p]) => ({
    id, name: p.name, ready: p.ready, connected: p.connected, isHost: p.isHost
  })).sort((a, b) => (b.isHost ? 1 : 0) - (a.isHost ? 1 : 0) || (b.connected ? 1 : 0) - (a.connected ? 1 : 0) || a.name.localeCompare(b.name))
  return {
    kind: 'snap', code: st.code, phase: st.phase, version: st.version,
    players,
    voteOptions: (st.phase === 'voting' || st.phase === 'tiebreak') ? st.voteOptions : null,
    voteRemaining: st.phase === 'voting' ? Math.max(0, st.voteDeadline - Date.now()) : 0,
    votesReceived: Object.entries(st.votes).filter(([pid]) => st.players[pid]?.connected).length,
    tieOptions: st.phase === 'tiebreak' ? st.tieOptions : null,
    winnerTitle: st.winnerId ? (songById(st.winnerId)?.title || '') : null,
    songId: st.currentSongId || null,
    line: st.line, word: st.word || 0, lineSeconds: st.lineSeconds, paused: st.paused, holding: !!st.holding, outro: !!st.outro,
    startIn: st.phase === 'singing' && st.singStartAt ? Math.max(0, st.singStartAt - Date.now()) : 0,
    ratingRemaining: st.phase === 'rating' ? Math.max(0, st.ratingDeadline - Date.now()) : 0,
    ratingsIn: st.phase === 'rating' ? Object.entries(st.ratings).filter(([pid]) => st.players[pid]?.connected).length : 0,
    ratingAvg: st.ratingAvg, ratingCount: st.ratingCount,
    ratingTitle: st.ratingSongId ? (songById(st.ratingSongId)?.title || '') : '',
    hostId: session.selfId, poolLeft: st.pool.length,
    bpm: meta.bpm,
    totalPlayers: players.filter(p => p.connected).length,
    history: st.history || []
  }
}

function connectedPlayers() {
  return Object.entries(session.state.players).filter(([, p]) => p.connected)
}

function readyNeeded(n) {
  return Math.max(2, Math.ceil(n * 0.8))
}

function broadcast(force = false) {
  if (!session || session.role !== 'host') return
  const now = Date.now()
  if (!force && now - session.lastBroadcast < SNAP_MS) return
  session.lastBroadcast = now
  session.net.sendSnap(snapshot())
}

function hostIntent(rawPeerId, msg) {
  if (!session || session.role !== 'host' || !msg || typeof msg !== 'object') return
  const peerId = idOf(rawPeerId)
  const st = session.state
  if (msg.type === 'join') {
    const name = String(msg.name || 'Guest').slice(0, 24).trim() || 'Guest'
    let p = st.players[peerId]
    if (!p && Object.keys(st.players).length >= MAX_PLAYERS) {
      session.net.sendEvent({ kind: 'room_full', max: MAX_PLAYERS }, peerId)
      return
    }
    if (!p) p = st.players[peerId] = { name, ready: false, connected: true, isHost: false, lastSeen: Date.now() }
    else { p.name = name; p.connected = true }
    p.lastSeen = Date.now()
    session.net.sendSnap(snapshot(), peerId)
    if (st.phase === 'singing' && st.currentSongId) {
      session.net.sendEvent({ kind: 'song_started', song: songById(st.currentSongId) }, peerId)
    }
    broadcast(true)
  } else if (msg.type === 'ping') {
    const p = st.players[peerId]
    if (p) { p.lastSeen = Date.now(); p.connected = true }
  } else if (msg.type === 'leave') {
    hostPeerLeft(peerId)
  } else if (msg.type === 'ready') {
    const p = st.players[peerId]
    if (!p) return
    p.lastSeen = Date.now()
    p.ready = !!msg.ready
    checkReady()
    broadcast(true)
  } else if (msg.type === 'vote') {
    if (st.phase === 'voting' && st.voteOptions.includes(msg.songId)) {
      st.votes[peerId] = msg.songId
      if (st.players[peerId]) st.players[peerId].lastSeen = Date.now()
      broadcast(true)
    }
  } else if (msg.type === 'rate') {
    if (st.phase === 'rating') {
      const score = Number(msg.score)
      if (Number.isFinite(score)) {
        st.ratings[peerId] = Math.max(0, Math.min(100, Math.round(score)))
        if (st.players[peerId]) st.players[peerId].lastSeen = Date.now()
        broadcast(true)
      }
    }
  } else if (msg.type === 'request') {
    session.net.sendSnap(snapshot(), peerId)
  }
  render()
}

function hostPeerLeft(rawPeerId) {
  if (!session || session.role !== 'host') return
  const peerId = idOf(rawPeerId)
  const p = session.state.players[peerId]
  if (!p) return
  p.connected = false
  p.ready = false
  delete session.state.votes[peerId]
  broadcast(true)
  render()
}

function checkReady() {
  const st = session.state
  if (st.phase !== 'ready_check' && st.phase !== 'lobby') return
  const conn = connectedPlayers()
  if (conn.length < 2) return
  const need = readyNeeded(conn.length)
  const ready = conn.filter(([, p]) => p.ready).length
  if (ready >= need) startVoting()
}

function startVoting() {
  const st = session.state
  if (!st.pool.length) return
  st.voteOptions = shuffle(st.pool).slice(0, 3)
  st.votes = {}
  st.winnerId = null
  st.phase = 'voting'
  st.voteDeadline = Date.now() + VOTE_MS
  st.version++
  st.tieOptions = []
  session.selected = null
  session.votedVersion = null
  broadcast(true)
}

function allVoted() {
  const st = session.state
  const conn = connectedPlayers()
  return conn.length > 0 && conn.every(([id]) => st.votes[id])
}

function finishVote() {
  const st = session.state
  if (st.phase !== 'voting') return
  const tally = {}
  for (const [pid, sid] of Object.entries(st.votes)) {
    if (!st.players[pid]?.connected) continue
    if (!st.voteOptions.includes(sid)) continue
    tally[sid] = (tally[sid] || 0) + 1
  }
  let max = 0
  let top = []
  for (const [sid, count] of Object.entries(tally)) {
    if (count > max) { max = count; top = [sid] }
    else if (count === max) top.push(sid)
  }
  if (!top.length) top = st.voteOptions.slice()
  if (top.length > 1) {
    st.phase = 'tiebreak'
    st.tieOptions = top
    st.votes = {}
    st.version++
    broadcast(true)
  } else {
    startAnnounce(top[0], false, false)
  }
}

function allRated() {
  const st = session.state
  const conn = connectedPlayers()
  return conn.length > 0 && conn.every(([id]) => typeof st.ratings[id] === 'number')
}

function finishRating() {
  const st = session.state
  if (st.phase !== 'rating') return
  let sum = 0
  let count = 0
  for (const [id] of connectedPlayers()) {
    const score = st.ratings[id]
    if (typeof score === 'number') { sum += score; count++ }
  }
  st.ratingAvg = count ? Math.round(sum / count) : null
  st.ratingCount = count
  st.ratingDeadline = 0
  st.phase = 'rated'
  st.history.push({
    title: st.ratingSongId ? (songById(st.ratingSongId)?.title || '') : '',
    avg: st.ratingAvg,
    count: st.ratingCount,
    at: Date.now()
  })
  st.version++
  broadcast(true)
  render()
}

function startAnnounce(songId, wasTie, hostDecided) {
  const st = session.state
  st.winnerId = songId
  st.winnerWasTie = wasTie
  st.winnerHostDecided = hostDecided
  st.pool = st.pool.filter(id => id !== songId)
  st.phase = 'announce'
  st.announceAt = Date.now() + ANNOUNCE_MS
  st.version++
  st.tieOptions = []
  const title = songById(songId)?.title || ''
  session.net.sendEvent({ kind: 'vote_result', winnerTitle: title, wasTie, hostDecided })
  broadcast(true)
}

function beginSinging() {
  const st = session.state
  const song = songById(st.winnerId)
  if (!song) return
  meta.bpm = song.bpm || 80
  if (meta.on) scheduleMetronome()
  st.phase = 'singing'
  st.currentSongId = song.id
  st.line = 0
  st.word = 0
  st.holding = true
  st.paused = false
  st.outro = false
  st.lineSeconds = lineSecondsForBpm(meta.bpm)
  st.singStartAt = Date.now() + COUNTDOWN_MS
  st.wordAt = st.singStartAt
  st.nextLineAt = st.singStartAt + st.lineSeconds * 1000
  st.version++
  session.net.sendEvent({ kind: 'song_started', song })
  broadcast(true)
}

function endSong() {
  const st = session.state
  if (st.phase !== 'singing') return
  const songId = st.currentSongId
  st.phase = 'rating'
  st.ratings = {}
  st.ratingSongId = songId
  st.ratingDeadline = Date.now() + RATING_MS
  st.ratingAvg = null
  st.ratingCount = 0
  st.currentSongId = null
  st.line = 0
  st.paused = false
  st.outro = false
  st.singStartAt = 0
  for (const p of Object.values(st.players)) p.ready = false
  session.ratingValue = 50
  session.ratingSubmitted = false
  session.ratedVersion = null
  st.version++
  if (meta.on) stopMetronome()
  if (session.role === 'host') primeAudio()
  session.net.sendEvent({ kind: 'song_ended', songId })
  broadcast(true)
  render()
}

function hostTick() {
  if (!session || session.role !== 'host') return
  const st = session.state
  const now = Date.now()
  if (st.phase === 'voting') {
    if (now >= st.voteDeadline || allVoted()) finishVote()
    else broadcast()
  } else if (st.phase === 'rating') {
    if (now >= st.ratingDeadline || allRated()) finishRating()
    else broadcast()
  } else if (st.phase === 'announce') {
    if (now >= st.announceAt) beginSinging()
  } else if (st.phase === 'singing' && st.currentSongId) {
    const song = songById(st.currentSongId)
    if (!st.paused && !st.holding && !st.outro && song) {
      let guard = 0
      let advanced = false
      while (guard++ < 200) {
        const at = st.wordAt + wordDurationMs(st, song)
        if (now < at) break
        if (!advanceWord(st, song, at)) return
        advanced = true
      }
      if (advanced) broadcast(true)
      else broadcast()
    } else {
      broadcast()
    }
  }
  if (now - (session.lastHeartbeat || 0) > 900) {
    session.lastHeartbeat = now
    broadcast(true)
  }
  for (const [id, p] of Object.entries(st.players)) {
    if (id === 'host' || !p.connected) {
      if (id !== 'host' && now - (p.lastSeen || 0) > STALE_MS) {
        delete st.players[id]
        delete st.votes[id]
        broadcast(true)
      }
      continue
    }
    if (now - (p.lastSeen || 0) > 15000) {
      p.connected = false
      p.ready = false
      delete st.votes[id]
      broadcast(true)
    }
  }
  render()
}

/* ------------------------------------------------------------------ */
/* player state                                                        */
/* ------------------------------------------------------------------ */

function checkHostAlive() {
  if (!session || session.role !== 'player' || session.hostGone) return
  if (document.hidden || !session.joined || !session.lastSnapTime) return
  const stale = Date.now() - session.lastSnapTime
  if (stale < 8000) return
  // Give a sleeping phone a grace period to reconnect before ending the session.
  if (Date.now() - (session.lastNudge || 0) > 2500) {
    session.lastNudge = Date.now()
    playerSayHello()
  }
  if (stale > 30000) {
    session.hostGone = true
    render()
  }
}

function resumePlayer() {
  if (!session || session.role !== 'player' || session.hostGone) return
  session.lastNudge = Date.now()
  playerSayHello()
  checkHostAlive()
}

function applySnapshot(snap) {
  if (!session || session.role !== 'player' || session.full || !snap || typeof snap !== 'object') return
  if (session.hostGone) session.hostGone = false
  const prevPhase = session.snap?.phase
  session.snap = snap
  session.snapAt = performance.now()
  session.lastSnapTime = Date.now()
  if (snap.phase === 'voting' && prevPhase !== 'voting') {
    session.selected = null
    session.votedVersion = null
  }
  if (snap.phase === 'rating' && prevPhase !== 'rating') {
    session.ratingValue = 50
    session.ratingSubmitted = false
    session.ratedVersion = null
  }

  if (session.joined && !snap.players.some(p => p.id === session.selfId)) {
    session.joined = false
    session.snap = null
    session.snapAt = 0
    session.lastSnapTime = 0
    session.startedAt = Date.now()
    if (!session.retry) session.retry = setInterval(() => {
      if (session && !session.joined && !session.hostGone && !session.full) playerSayHello()
    }, 2500)
    render()
    return
  }

  if (!session.joined) {
    session.joined = snap.players.some(p => p.id === session.selfId)
    if (session.joined && session.retry) { clearInterval(session.retry); session.retry = null }
  }
  if (snap.hostId) session.hostId = snap.hostId
  render()
}

/* ------------------------------------------------------------------ */
/* rendering                                                           */
/* ------------------------------------------------------------------ */

function viewSnap() {
  if (!session) return null
  return session.role === 'host' ? snapshot() : session.snap
}

function viewSong() {
  if (!session) return null
  if (session.role === 'host') return session.state.currentSongId ? songById(session.state.currentSongId) : null
  return session.song
}

function myId() {
  if (!session) return ''
  return session.role === 'host' ? 'host' : (session.selfId || '')
}

function renderKey(snap) {
  return [
    session.role, snap.phase,
    session.hostGone ? 'gone' : '',
    (snap.voteOptions || []).join(','),
    (snap.tieOptions || []).join(','),
    snap.winnerTitle || '',
    snap.songId || '',
    snap.players.map(p => `${p.id}:${p.name}:${p.ready ? 1 : 0}:${p.connected ? 1 : 0}`).join('|'),
    snap.paused ? 'p' : '',
    snap.outro ? 'outro' : '',
    snap.version || 0,
    snap.ratingsIn || 0, snap.ratingAvg, snap.ratingCount,
    session.historyOpen ? 'hist' : '',
    (snap.history || []).length,
    session.votedVersion || 0,
    session.ratingSubmitted ? 1 : 0
  ].join('::')
}

function render() {
  if (!session) { renderHome(); return }
  if (session.full) { renderRoomFull(); return }
  const snap = viewSnap()
  if (!snap) {
    renderConnecting(); return
  }

  if (snap.phase === 'singing' || session.hostGone) {
    if (snap.phase === 'singing' && !session.hostGone && viewSong()) {
      document.body.classList.add('singing')
      renderSinging(snap)
      return
    }
  }
  document.body.classList.remove('singing')

  const key = renderKey(snap)
  if (key !== lastRenderKey) {
    lastRenderKey = key
    app.innerHTML = roomMarkup(snap)
  }
  afterRoomRender(snap)
  updateDynamic(snap)
  renderHistorySheet(snap)
}

function renderConnecting() {
  document.body.classList.remove('singing')
  lastRenderKey = 'connecting'
  app.innerHTML = `
    <div class="screen" style="justify-content:center;text-align:center;gap:16px">
      <div style="font-size:48px">📡</div>
      <h2>Connecting to room ${esc(session?.code || '')}…</h2>
      <p class="hint" id="conn-elapsed">Looking for the host’s phone…</p>
      <div class="panel" id="conn-help" hidden style="text-align:left">
        <p class="hint" style="text-align:left;margin:0 0 8px"><strong style="color:var(--cream)">Still not connecting?</strong></p>
        <ul class="hint" style="text-align:left;margin:0;padding-left:18px;line-height:1.7">
          <li>The host’s tab must stay open. If it closed or slept, the room is gone.</li>
          <li>Check the room code matches what the host sees.</li>
          <li>Both devices need internet. A strict work or hotel Wi-Fi can block the connection.</li>
        </ul>
      </div>
      <button class="btn primary big" data-action="retry-join">Try again</button>
      <button class="btn ghost" data-action="leave">Cancel</button>
    </div>`
  updateConnecting()
}

function renderRoomFull() {
  document.body.classList.remove('singing')
  lastRenderKey = 'full'
  app.innerHTML = `
    <div class="screen" style="justify-content:center;text-align:center;gap:16px">
      <div style="font-size:48px">🎤</div>
      <h2>This room is full</h2>
      <p class="hint" style="max-width:34ch;margin:0 auto">Up to ${MAX_PLAYERS} singers can be in a room. Ask the host to make space or start a new room.</p>
      <button class="btn ghost" data-action="leave">Back</button>
    </div>`
}

function updateConnecting() {
  if (!session || session.role !== 'player' || session.snap) return
  const el = document.getElementById('conn-elapsed')
  if (!el) return
  const s = Math.floor((Date.now() - (session.startedAt || Date.now())) / 1000)
  el.textContent = s > 1 ? `Looking for the host… ${s}s` : 'Looking for the host…'
  if (s >= 12) {
    const help = document.getElementById('conn-help')
    if (help) help.hidden = false
  }
}

function topbar(snap) {
  return `
    <div class="topbar">
      <div class="roomcode"><span>Room</span>${esc(snap.code)}</div>
      <div>
        <span class="pill">${session.role === 'host' ? 'Host' : 'Player'}</span>
      </div>
    </div>`
}

function qrBlock(snap) {
  return `
    <div class="panel">
      <div class="qr-wrap">
        <button class="qr" id="qr" data-action="show-qr" aria-label="Enlarge QR code"></button>
        <div class="qr-note">
          <strong>Scan or tap the code to enlarge</strong>
          Or share the code <b style="letter-spacing:.12em">${esc(snap.code)}</b>
          <span class="qr-hint">Tap the QR for full screen</span>
        </div>
      </div>
      <div class="share-row" style="margin-top:14px">
        <button class="btn small" data-action="copy-link">Copy link</button>
        <button class="btn small" data-action="share-link">Share</button>
      </div>
    </div>`
}

function playerList(snap, showReady = true) {
  const me = myId()
  return `<div class="players">${snap.players.map(p => `
    <div class="player ${p.ready && showReady ? 'is-ready' : ''} ${p.connected ? '' : 'offline'}">
      <div class="avatar">${esc(initials(p.name))}</div>
      <div class="pname">${esc(p.name)}${p.isHost ? ' <span class="tag">host</span>' : ''}${p.id === me ? ' <span class="tag">you</span>' : ''}</div>
      ${showReady && p.connected ? (p.ready ? '<span class="check">✓</span>' : '<span class="tag">waiting</span>') : ''}
    </div>`).join('')}</div>`
}

function countdownText(ms) {
  return Math.max(0, Math.ceil(ms / 1000))
}

function roomMarkup(snap) {
  if (session.hostGone) return endedMarkup(snap)
  const phase = snap.phase
  if (phase === 'lobby' || phase === 'ready_check') return lobbyMarkup(snap)
  if (phase === 'voting') return votingMarkup(snap)
  if (phase === 'tiebreak') return tieMarkup(snap)
  if (phase === 'announce') return announceMarkup(snap)
  if (phase === 'rating') return ratingMarkup(snap)
  if (phase === 'rated') return ratedMarkup(snap)
  if (phase === 'ended' || session.hostGone) return endedMarkup(snap)
  if (phase === 'singing') return `
    <div class="screen" style="justify-content:center;text-align:center;gap:14px">
      <div style="font-size:40px">🎵</div>
      <h2>Loading lyrics…</h2>
      <p class="hint">The song is already under way.</p>
    </div>`
  return lobbyMarkup(snap)
}

function lobbyMarkup(snap) {
  const isHost = session.role === 'host'
  const conn = snap.players.filter(p => p.connected)
  const ready = conn.filter(p => p.ready).length
  const need = readyNeeded(conn.length)
  const pct = need ? Math.min(100, Math.round((ready / need) * 100)) : 0
  const me = snap.players.find(p => p.id === myId())
  const inReady = snap.phase === 'ready_check'
  return `
    <div class="screen">
      ${topbar(snap)}
      ${isHost ? qrBlock(snap) : `<div class="panel" style="text-align:center"><span class="status-dot ${snap.players.length > 1 ? '' : 'wait'}"></span>${snap.players.length > 1 ? 'Connected' : 'Waiting for the other singers'}</div>`}
      <div class="panel">
        <div class="section-title"><h2>Singers</h2><span class="meta">${conn.length} of ${MAX_PLAYERS} here</span></div>
        <div style="height:12px"></div>
        ${playerList(snap, inReady)}
        ${inReady ? `
          <div style="height:16px"></div>
          <div class="progress"><i style="width:${pct}%"></i></div>
          <p class="hint" style="margin-top:8px">${ready} of ${need} ready</p>` : ''}
      </div>
      ${!inReady ? `
        ${isHost
          ? `<button class="btn primary big" data-action="start-ready">Start the ready check</button>`
          : `<div class="panel" style="text-align:center"><p class="hint" style="margin:0">Waiting for the host to start…</p></div>`}
      ` : `
        <button class="btn ${me?.ready ? '' : 'primary'} big" data-action="toggle-ready">
          ${me?.ready ? '✓ You are ready — tap to undo' : 'I’m ready to sing'}
        </button>
        ${isHost ? `<button class="btn ghost" data-action="start-vote-now">Start voting now</button>` : ''}
      `}
      ${historyButton(snap)}
      <button class="btn ghost small" data-action="leave">Leave room</button>
    </div>`
}

function votingMarkup(snap) {
  const opts = snap.voteOptions || []
  const selected = session.selected
  const voted = session.votedVersion === snap.version
  return `
    <div class="screen">
      ${topbar(snap)}
      <div class="vote-head">
        <div class="kicker" style="color:var(--muted);text-transform:uppercase;letter-spacing:.12em;font-size:.75rem;font-weight:700">Vote for the next carol</div>
        <div class="countdown" data-countdown>${countdownText(snap.voteRemaining)}</div>
        <div class="hint"><span data-votes>${snap.votesReceived} of ${snap.totalPlayers} votes in</span> · ${countdownText(snap.voteRemaining)}s left</div>
      </div>
      <div class="vote-list ${voted ? 'locked' : ''}">
        ${opts.map(id => {
          const s = songById(id)
          return `<button class="vote-card ${selected === id ? 'selected' : ''}" data-action="select-vote" data-value="${esc(id)}" ${voted ? 'disabled' : ''}>
            <span class="radio"></span><span>${esc(s?.title || id)}</span>${voted && selected === id ? '<span class="vote-check">✓</span>' : ''}
          </button>`
        }).join('')}
      </div>
      ${voted
        ? `<div class="vote-done" role="status"><span class="vote-tick">✓</span><div><strong>Vote submitted</strong><small>${esc(songById(selected)?.title || '')} · waiting for the others</small></div></div>`
        : `<button class="btn primary big" data-action="cast-vote" ${selected ? '' : 'disabled'}>Vote</button>`}
      <p class="vote-note">Everyone gets the same three songs. Most votes wins.</p>
    </div>`
}

function tieMarkup(snap) {
  const isHost = session.role === 'host'
  const opts = snap.tieOptions || []
  return `
    <div class="screen">
      ${topbar(snap)}
      <div class="vote-head">
        <div class="kicker" style="color:var(--gold);text-transform:uppercase;letter-spacing:.12em;font-size:.78rem;font-weight:800">It’s a tie</div>
        <h2>${isHost ? 'Pick the winner' : 'The host is choosing…'}</h2>
      </div>
      ${isHost ? `<div class="tie">${opts.map(id => `
        <button class="btn big" data-action="tie-pick" data-value="${esc(id)}">${esc(songById(id)?.title || id)}</button>`).join('')}</div>`
        : `<div class="panel" style="text-align:center"><p class="hint" style="margin:0">Hang tight, the next carol is coming.</p></div>`}
    </div>`
}

function announceMarkup(snap) {
  return `
    <div class="screen announce">
      ${topbar(snap)}
      <div class="snow">🎶</div>
      <div class="kicker">Next up</div>
      <h2>${esc(snap.winnerTitle || '')}</h2>
      <div class="next-in">Get ready to sing…</div>
    </div>`
}

function ratingMarkup(snap) {
  const value = Number.isFinite(session.ratingValue) ? session.ratingValue : 50
  const submitted = !!session.ratingSubmitted
  const left = Math.max(0, Math.ceil((snap.ratingRemaining || 0) / 1000))
  return `
    <div class="screen rating">
      ${topbar(snap)}
      <div class="kicker">How did we do?</div>
      <h2 class="rating-song">${esc(snap.ratingTitle || 'That song')}</h2>
      <p class="hint">Slide up for better. Everyone’s scores are averaged.</p>
      <div class="rating-scale">
        <span class="rating-num" id="rating-value">${value}</span>
        <input id="rating-slider" class="rating-slider" type="range" min="0" max="100" step="1" value="${value}" aria-label="Rate the performance from 0 to 100" ${submitted ? 'disabled' : ''}>
        <div class="rating-legend"><span>100 🏆</span><span>50 🙂</span><span>0 😬</span></div>
      </div>
      <div class="hint"><span data-rating-left>${left}</span>s left · ${snap.ratingsIn || 0} of ${snap.totalPlayers} scored</div>
      ${submitted
        ? `<div class="panel" style="text-align:center"><p class="hint" style="margin:0">Score sent. Waiting for the others…</p></div>`
        : `<button class="btn primary big" data-action="submit-rating">Submit score</button>`}
    </div>`
}

function ratedMarkup(snap) {
  const isHost = session.role === 'host'
  const avg = snap.ratingAvg
  const band = bandFor(avg)
  return `
    <div class="screen rated">
      ${topbar(snap)}
      <div class="kicker">Group score</div>
      <h2>${esc(snap.ratingTitle || '')}</h2>
      ${avg == null ? `<p class="hint">No scores came in this time.</p>` : `
        <div class="score-big">${avg}<span>/100</span></div>
        <div class="band-row">
          ${RATING_BANDS.map((b, i) => `<div class="band ${i === band.index ? 'on' : ''}"><span>${b.emoji}</span><small>${b.label}</small></div>`).join('')}
        </div>
        <p class="band-line">${band.emoji} ${band.label} · ${snap.ratingCount} ${snap.ratingCount === 1 ? 'score' : 'scores'}</p>`}
      ${isHost
        ? `<button class="btn primary big" data-action="rating-continue">${snap.poolLeft ? 'Next round' : 'Finish'}</button>`
        : `<p class="hint">Waiting for the host…</p>`}
      ${historyButton(snap)}
    </div>`
}

function afterRoomRender(snap) {
  if (!session || snap.phase !== 'rated') return
  if (session.ratedVersion === snap.version) return
  session.ratedVersion = snap.version
  const band = bandFor(snap.ratingAvg)
  if (!band) return
  if (session.role === 'host') playReaction(band.index)
  if (band.index === 4) confetti()
}

function primeAudio() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    meta.audio = meta.audio || new Ctx()
    if (meta.audio.state === 'suspended') meta.audio.resume()
    const gain = meta.audio.createGain()
    gain.gain.value = 0.0001
    gain.connect(meta.audio.destination)
    const osc = meta.audio.createOscillator()
    osc.connect(gain)
    osc.start()
    osc.stop(meta.audio.currentTime + 0.02)
  } catch (e) {}
}

function playReaction(index) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    meta.audio = meta.audio || new Ctx()
    const ctx = meta.audio
    if (ctx.state === 'suspended') ctx.resume()
    const seq = REACTION_NOTES[index] || []
    const start = ctx.currentTime + 0.02
    for (const [freq, at, dur, type] of seq) {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = type || 'sine'
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.0001, start + at)
      gain.gain.exponentialRampToValueAtTime(0.16, start + at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, start + at + dur)
      osc.connect(gain).connect(ctx.destination)
      osc.start(start + at)
      osc.stop(start + at + dur + 0.05)
    }
  } catch (e) {}
}

function confetti() {
  const wrap = document.createElement('div')
  wrap.className = 'confetti'
  wrap.setAttribute('aria-hidden', 'true')
  const colors = ['#f5c542', '#e0453a', '#4ade80', '#6fa8ff', '#f7f3e8']
  for (let i = 0; i < 90; i++) {
    const bit = document.createElement('i')
    bit.style.left = Math.random() * 100 + '%'
    bit.style.background = colors[i % colors.length]
    bit.style.animationDelay = (Math.random() * 0.9) + 's'
    bit.style.animationDuration = (2.2 + Math.random() * 2.2) + 's'
    bit.style.width = (6 + Math.random() * 6) + 'px'
    bit.style.height = (10 + Math.random() * 8) + 'px'
    wrap.appendChild(bit)
  }
  document.body.appendChild(wrap)
  setTimeout(() => wrap.remove(), 7000)
}

function endedMarkup(snap) {
  const isHost = session.role === 'host'
  const gone = session.hostGone
  const allSung = snap && snap.poolLeft === 0
  return `
    <div class="screen ended">
      <div style="font-size:56px">${gone ? '👋' : '🎄'}</div>
      <h2>${gone ? 'The host left' : allSung ? 'All songs sung!' : 'Thanks for singing!'}</h2>
      <p class="hint" style="max-width:32ch;margin:0 auto">${gone ? 'This session has ended. Ask the host for a new room code.' : allSung ? 'That was the whole carol book. Beautiful.' : 'What a lovely noise. The host can start another round.'}</p>
      ${isHost ? `
        <div style="display:flex;flex-direction:column;gap:10px;margin-top:8px">
          ${allSung ? `<button class="btn primary big" data-action="reset-pool">Sing them all again</button>` : `<button class="btn primary big" data-action="new-round">Start another round</button>`}
          ${historyButton(snap)}
          <button class="btn ghost" data-action="leave">End session</button>
        </div>` : `<div style="display:flex;flex-direction:column;gap:10px">${historyButton(snap)}<button class="btn ghost" data-action="leave">Leave</button></div>`}
    </div>`
}

function historyButton(snap) {
  const n = (snap?.history || []).length
  if (!n) return ''
  return `<button class="btn ghost small" data-action="show-history">Songs sung so far · ${n}</button>`
}

function renderHistorySheet(snap) {
  const el = document.getElementById('history-sheet')
  const open = !!(session?.historyOpen && snap && !session.hostGone && ['lobby', 'ready_check', 'rated', 'ended'].includes(snap.phase))
  if (!open) {
    if (session) session.historyOpen = false
    if (el) el.remove()
    historySheetKey = ''
    document.body.classList.remove('sheet-open')
    return
  }
  const list = (snap.history || []).slice().reverse()
  const key = list.map(e => `${e.title}:${e.avg}:${e.count}`).join('|')
  document.body.classList.add('sheet-open')
  if (!el) {
    const box = document.createElement('div')
    box.id = 'history-sheet'
    box.addEventListener('click', e => {
      if (e.target.closest('[data-history-close]')) {
        session.historyOpen = false
        lastRenderKey = ''
        render()
      }
    })
    document.body.appendChild(box)
  }
  if (key === historySheetKey) return
  historySheetKey = key
  document.getElementById('history-sheet').innerHTML = `
    <div class="sheet-backdrop" data-history-close></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-label="Songs sung so far">
      <div class="sheet-head">
        <div>
          <h2>Songs sung so far</h2>
          <p class="hint" style="text-align:left">${list.length} ${list.length === 1 ? 'song' : 'songs'} tonight</p>
        </div>
        <button class="sheet-x" data-history-close aria-label="Close">✕</button>
      </div>
      ${list.length ? `
        <ol class="hist-list">
          ${list.map((e, i) => {
            const band = bandFor(e.avg)
            const n = list.length - i
            return `<li class="hist-row">
              <span class="hist-n">${n}</span>
              <div class="hist-main">
                <strong>${esc(e.title || 'Untitled')}</strong>
                <small>${e.avg == null ? 'No scores' : `${band.emoji} ${band.label} · ${e.count} ${e.count === 1 ? 'score' : 'scores'}`}</small>
              </div>
              <span class="hist-score">${e.avg == null ? '—' : e.avg}</span>
            </li>`
          }).join('')}
        </ol>` : `<p class="hist-empty">No songs sung yet. The first one will show up here.</p>`}
    </div>`
}

/* ------------------------------------------------------------------ */
/* singing (teleprompter)                                              */
/* ------------------------------------------------------------------ */

function renderSinging(snap) {
  const song = viewSong()
  const isHost = session.role === 'host'
  if (!isHost && meta.on) stopMetronome()
  const key = `sing::${song.id}::${isHost ? 1 : 0}::${meta.on ? 1 : 0}`
  if (key !== lastSongKey) {
    lastSongKey = key
    lastRenderKey = key
    session.followLine = true
    session.lastLineShown = -1
    session.lastAutoScroll = Date.now()
    app.innerHTML = `
      <div class="screen tele-shell${isHost ? '' : ' player-shell'}" data-song="${esc(song.id)}">
        <div class="tele-top">
          <span class="song-title">🎵 ${esc(song.title)}</span>
          <span class="tele-top-actions">
            <button class="pill font-btn" data-action="font-panel" aria-label="Lyric text size">Aa</button>
            <span class="pill">Singing</span>
          </span>
        </div>
        <div class="lyrics-view" id="lyrics">
          ${song.lyrics.map((text, i) => {
            const words = lineWords(song, i)
            const inner = words.length
              ? words.map((w, wi) => `<span class="w" ${isHost ? `data-word="${wi}"` : ''}>${esc(w)}</span>`).join(' ')
              : '<span class="w">&nbsp;</span>'
            return isHost
              ? `<button class="lyric-line future" data-action="seek-line" data-value="${i}">${inner}</button>`
              : `<div class="lyric-line future">${inner}</div>`
          }).join('')}
        </div>
        <button class="btn small primary follow-btn" id="follow-btn" data-action="follow-line" hidden>Back to Current</button>
        <div class="sing-countdown" id="sing-countdown" hidden><span id="sing-countdown-num">3</span></div>
        <div class="sing-progress"><i id="sing-prog" style="width:0%"></i></div>
        <div class="sing-meta"><span id="line-count"></span><span id="hold-tag" class="hold-tag"></span><span id="paused-tag"></span></div>
        <div class="outro-banner" id="outro-banner" hidden>
          <p class="outro-msg" id="outro-msg"></p>
          ${isHost ? `<button class="btn primary big" data-action="end-song">End song</button>` : ''}
        </div>
        ${isHost ? `<button class="btn primary big start-words-btn" id="start-words" data-action="start-words" hidden>▶ Start the words</button>` : ''}
        <div class="metronome" ${isHost ? '' : 'hidden'}>
          <button class="btn small ${meta.on ? 'primary' : ''}" data-action="metronome">${meta.on ? '⏹ Metronome' : '🥁 Metronome'}</button>
          <button class="btn small" data-action="bpm-down" aria-label="Slower">−</button>
          <span id="bpm" style="min-width:52px;text-align:center;font-weight:700">${meta.bpm} BPM</span>
          <button class="btn small" data-action="bpm-up" aria-label="Faster">+</button>
          <span class="beat" id="beat"></span>
        </div>
        ${isHost ? `
          <div class="controls">
            <button class="btn small" data-action="prev-line">◀ Line</button>
            <button class="btn small ${snap.paused ? 'primary' : ''}" data-action="toggle-pause">${snap.paused ? '▶ Resume' : '⏸ Pause'}</button>
            <button class="btn small" data-action="word-next">Word ▶</button>
            <button class="btn small" data-action="next-line">Line ▶</button>
          </div>
          <div class="ctrl-row">
            <button class="btn small" data-action="restart-song">↺ Restart</button>
            <button class="btn small" data-action="speed-down">Slower</button>
            <button class="btn small" data-action="speed-up">Faster</button>
            <button class="btn small red" data-action="end-song">End song</button>
          </div>
          <p class="hint">Tap any word to jump there, or tap the gold line's empty space to move one word. Use <b>Word ▶</b> to advance.</p>` : ''}
        <div class="font-panel" id="font-panel" hidden>
          <div class="font-panel-head"><strong>Lyric size</strong><span id="font-val">${Math.round(lyricScale * 100)}%</span></div>
          <input id="font-range" type="range" min="80" max="160" step="5" value="${Math.round(lyricScale * 100)}" aria-label="Lyric text size">
        </div>
      </div>`
    const view = document.getElementById('lyrics')
    const releaseFollow = () => setFollow(false)
    view.addEventListener('wheel', releaseFollow, { passive: true })
    view.addEventListener('touchmove', releaseFollow, { passive: true })
    view.addEventListener('click', e => {
      if (session?.role !== 'host' || session.state?.phase !== 'singing') return
      if (e.target.closest('[data-action]')) return
      hostWordNext()
    })
  }
  updateSinging(snap, song)
}

function setFollow(on) {
  if (!session) return
  session.followLine = on
  const btn = document.getElementById('follow-btn')
  if (btn) btn.hidden = on
}

function scrollToCurrent(view) {
  const el = view && view.querySelector('.lyric-line.cur')
  if (!el) return
  session.lastAutoScroll = Date.now()
  view.scrollTo({
    top: Math.max(0, el.offsetTop - (view.clientHeight - el.offsetHeight) / 2),
    behavior: 'smooth'
  })
}

function placeBall(view, lineIndex, wordIndex) {
  if (!view) return
  const lines = view.querySelectorAll('.lyric-line')
  const lineEl = lines[lineIndex]
  if (!lineEl) return
  let ball = view.querySelector('.bounce-ball')
  if (!ball) {
    ball = document.createElement('span')
    ball.className = 'bounce-ball'
    ball.setAttribute('aria-hidden', 'true')
    ball.innerHTML = '<i></i>'
    view.appendChild(ball)
  }
  const words = lineEl.querySelectorAll('.w')
  if (!words.length) { ball.hidden = true; return }
  ball.hidden = false
  const idx = Math.max(0, Math.min(wordIndex || 0, words.length - 1))
  const w = words[idx]
  const x = lineEl.offsetLeft + w.offsetLeft + w.offsetWidth / 2
  const y = lineEl.offsetTop + w.offsetTop
  const key = lineIndex + ':' + idx
  if (ball.dataset.key !== key) {
    ball.dataset.key = key
    const dot = ball.firstElementChild
    if (dot) { dot.style.animation = 'none'; void dot.offsetWidth; dot.style.animation = '' }
  }
  ball.style.left = x + 'px'
  ball.style.top = y + 'px'
}

function updateSinging(snap, song) {
  const view = document.getElementById('lyrics')
  if (!view) return
  const line = Math.max(0, Math.min(snap.line || 0, song.lyrics.length - 1))
  if (session.lastLineShown !== line) {
    const lines = view.querySelectorAll('.lyric-line')
    for (let i = 0; i < lines.length; i++) {
      const node = lines[i]
      const cls = i < line ? 'lyric-line past' : i === line ? 'lyric-line cur' : 'lyric-line future'
      if (node.className !== cls) node.className = cls
    }
    const firstPaint = session.lastLineShown === -1 || session.lastLineShown === undefined
    session.lastLineShown = line
    if (session.followLine) {
      if (firstPaint) {
        const el = view.querySelector('.lyric-line.cur')
        if (el) {
          session.lastAutoScroll = Date.now()
          view.scrollTop = Math.max(0, el.offsetTop - (view.clientHeight - el.offsetHeight) / 2)
        }
      } else {
        scrollToCurrent(view)
      }
    }
  }
  const pct = song.lyrics.length ? Math.round((line / song.lyrics.length) * 100) : 0
  const prog = document.getElementById('sing-prog')
  if (prog) prog.style.width = pct + '%'
  const count = document.getElementById('line-count')
  if (count) count.textContent = `Line ${line + 1} of ${song.lyrics.length}`
  const tag = document.getElementById('paused-tag')
  if (tag) tag.textContent = snap.paused ? '⏸ Paused' : ''
  const pauseBtn = document.querySelector('[data-action="toggle-pause"]')
  if (pauseBtn) pauseBtn.textContent = snap.paused ? '▶ Resume' : '⏸ Pause'
  const follow = document.getElementById('follow-btn')
  if (follow) follow.hidden = session.followLine
  const holding = !!snap.holding && (snap.startIn || 0) <= 0
  const startBtn = document.getElementById('start-words')
  if (startBtn) startBtn.hidden = !holding
  const holdTag = document.getElementById('hold-tag')
  if (holdTag) holdTag.textContent = holding ? (session.role === 'host' ? '⏳ Ready when you are' : '⏳ Waiting for the host') : ''
  const outro = !!snap.outro
  if (outro && follow) follow.hidden = true
  const outroBox = document.getElementById('outro-banner')
  if (outroBox) {
    outroBox.hidden = !outro
    const msg = document.getElementById('outro-msg')
    if (msg) {
      msg.textContent = outro
        ? (session.role === 'host'
            ? '🎤 That was the last line. Tap End song when you are ready to score.'
            : '🎤 Last line done. Waiting for the host to end the song.')
        : ''
    }
  }
  document.querySelectorAll('.tele-shell .controls, .tele-shell .ctrl-row, .tele-shell .metronome').forEach(el => {
    el.style.display = outro ? 'none' : ''
  })
  placeBall(view, line, snap.word || 0)
}

function updateCountdown(snap) {
  const box = document.getElementById('sing-countdown')
  if (!box) return
  let remain = 0
  if (snap.phase === 'singing' && snap.startIn) {
    remain = session.role === 'host'
      ? snap.startIn
      : snap.startIn - (performance.now() - (session.snapAt || performance.now()))
  }
  const n = Math.ceil(remain / 1000)
  if (n <= 0) { box.hidden = true; return }
  box.hidden = false
  const num = document.getElementById('sing-countdown-num')
  if (num && num.textContent !== String(n)) {
    num.textContent = n
    num.classList.remove('cd-pop')
    void num.offsetWidth
    num.classList.add('cd-pop')
  }
}

function updateDynamic(snap) {
  updateCountdown(snap)
  const cd = document.querySelector('[data-countdown]')
  if (cd && snap.phase === 'voting') {
    let remaining = snap.voteRemaining
    if (session.role === 'player' && session.snapAt) remaining -= (performance.now() - session.snapAt)
    cd.textContent = countdownText(Math.max(0, remaining))
  }
  const votes = document.querySelector('[data-votes]')
  if (votes) votes.textContent = `${snap.votesReceived} of ${snap.totalPlayers} votes in`
  const ratingLeft = document.querySelector('[data-rating-left]')
  if (ratingLeft && snap.phase === 'rating') {
    let remaining = snap.ratingRemaining
    if (session.role === 'player' && session.snapAt) remaining -= (performance.now() - session.snapAt)
    ratingLeft.textContent = Math.max(0, Math.ceil(remaining / 1000))
  }
}

/* ------------------------------------------------------------------ */
/* host controls                                                       */
/* ------------------------------------------------------------------ */

function applySongTempo() {
  if (!session || session.role !== 'host') return
  const st = session.state
  const el = document.getElementById('bpm')
  if (el) el.textContent = meta.bpm + ' BPM'
  if (st.phase !== 'singing') return
  st.lineSeconds = lineSecondsForBpm(meta.bpm)
  st.wordAt = Date.now()
  broadcast(true)
}

function hostTogglePause() {
  const st = session.state
  if (st.outro) return
  st.paused = !st.paused
  if (!st.paused) st.wordAt = Date.now()
  broadcast(true)
  render()
}

function nextLyricLine(st, song, at) {
  st.line += 1
  if (st.line >= song.lyrics.length) { beginOutro(st, song); return false }
  st.word = 0
  st.wordAt = at
  st.nextLineAt = at + st.lineSeconds * 1000
  return true
}

function beginOutro(st, song) {
  if (!session || session.role !== 'host' || st.phase !== 'singing' || st.outro) return
  const lastLine = Math.max(0, song.lyrics.length - 1)
  const lastWords = lineWords(song, lastLine)
  st.line = lastLine
  st.word = Math.max(0, lastWords.length - 1)
  st.outro = true
  st.paused = false
  st.outroAt = Date.now()
  if (meta.on) stopMetronome()
  session.net.sendEvent({ kind: 'song_outro', songId: st.currentSongId })
  broadcast(true)
  render()
}

function advanceWord(st, song, at) {
  const words = lineWords(song, st.line)
  if (!words.length) return nextLyricLine(st, song, at)
  if (st.word + 1 < words.length) {
    st.word += 1
    st.wordAt = at
    return true
  }
  return nextLyricLine(st, song, at)
}

function hostStartWords() {
  if (!session || session.role !== 'host') return
  const st = session.state
  if (st.phase !== 'singing' || !st.holding) return
  st.holding = false
  st.wordAt = Date.now()
  broadcast(true)
  render()
}

function hostWordNext() {
  if (!session || session.role !== 'host') return
  const st = session.state
  if (st.phase !== 'singing' || st.outro) return
  if (st.holding) { hostStartWords(); return }
  const song = songById(st.currentSongId)
  if (!song) return
  if (!advanceWord(st, song, Date.now())) return
  broadcast(true)
  render()
}

function hostStep(dir) {
  const st = session.state
  const song = songById(st.currentSongId)
  if (!song) return
  const line = st.line + dir
  if (line < 0) return
  if (line >= song.lyrics.length) { endSong(); return }
  st.line = line
  st.word = 0
  st.wordAt = Date.now()
  st.nextLineAt = st.wordAt + st.lineSeconds * 1000
  broadcast(true)
  render()
}

function hostRestart() {
  const st = session.state
  st.line = 0
  st.word = 0
  st.paused = false
  st.wordAt = Date.now()
  st.nextLineAt = st.wordAt + st.lineSeconds * 1000
  broadcast(true)
  render()
}

function hostSpeed(dir) {
  const st = session.state
  st.lineSeconds = Math.max(2, Math.min(8, st.lineSeconds + dir))
  st.wordAt = Date.now()
  st.nextLineAt = st.wordAt + st.lineSeconds * 1000
  broadcast(true)
  render()
}

/* ------------------------------------------------------------------ */
/* metronome                                                           */
/* ------------------------------------------------------------------ */

function startMetronome() {
  if (!session || session.role !== 'host') return
  try {
    if (!meta.ctx) meta.ctx = new (window.AudioContext || window.webkitAudioContext)()
    meta.ctx.resume()
  } catch (e) { toast('Audio is not available'); return }
  meta.on = true
  scheduleMetronome()
}

function scheduleMetronome() {
  clearInterval(meta.timer)
  const interval = 60000 / meta.bpm
  meta.timer = setInterval(clickBeat, interval)
  clickBeat()
}

function clickBeat() {
  const ctx = meta.ctx
  if (!ctx) return
  const t = ctx.currentTime
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.frequency.value = 1150
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.exponentialRampToValueAtTime(0.22, t + 0.004)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06)
  osc.connect(gain).connect(ctx.destination)
  osc.start(t)
  osc.stop(t + 0.08)
  const beat = document.getElementById('beat')
  if (beat) {
    beat.classList.add('on')
    setTimeout(() => beat.classList.remove('on'), 90)
  }
}

function stopMetronome() {
  meta.on = false
  clearInterval(meta.timer)
  meta.timer = null
}

/* ------------------------------------------------------------------ */
/* actions                                                             */
/* ------------------------------------------------------------------ */

function leaveRoom() {
  if (session?.net) {
    try {
      if (session.role === 'host') {
        session.net.sendEvent({ kind: 'session_ended', reason: 'host_left' })
      } else {
        session.net.sendIntent({ type: 'leave' }, session.snap?.hostId)
      }
      const net = session.net
      setTimeout(() => { try { net.close() } catch (e) {} }, 250)
    } catch (e) {}
  }
  if (hostTimer) { clearInterval(hostTimer); hostTimer = null }
  if (session?.retry) clearInterval(session.retry)
  if (session?.watch) clearInterval(session.watch)
  if (session?.ping) clearInterval(session.ping)
  try { if (session?.role === 'player') localStorage.removeItem(playerKey(session.code)) } catch (e) {}
  if (meta.on) stopMetronome()
  session = null
  lastRenderKey = ''
  lastSongKey = ''
  history.replaceState(null, '', location.pathname)
  renderHome()
}

function showQrFull() {
  if (!session?.code) return
  const existing = document.getElementById('qr-full')
  if (existing) { existing.remove(); return }
  let svg = ''
  try {
    const qr = qrcode(0, 'M')
    qr.addData(roomUrl(session.code))
    qr.make()
    svg = qr.createSvgTag({ cellSize: 12, margin: 2, scalable: true })
  } catch (e) {}
  const el = document.createElement('div')
  el.id = 'qr-full'
  el.setAttribute('role', 'dialog')
  el.setAttribute('aria-label', 'Room QR code')
  el.innerHTML = `
    <div class="qr-big">${svg}</div>
    <div class="qr-join-code">${esc(session.code)}</div>
    <div class="qr-close">Tap anywhere to close</div>`
  el.addEventListener('click', () => el.remove())
  document.body.appendChild(el)
  const onKey = e => {
    if (e.key === 'Escape') { el.remove(); document.removeEventListener('keydown', onKey) }
  }
  document.addEventListener('keydown', onKey)
}

function handleAction(action, value, wordValue) {
  if (!action) return
  const snap = viewSnap()
  switch (action) {
    case 'create-room': return createRoom()
    case 'join-room': return joinRoomAsPlayer()
    case 'leave': return leaveRoom()
    case 'retry-join': return location.reload()

    case 'start-ready':
      if (session?.role !== 'host') return
      session.state.phase = 'ready_check'
      session.state.version++
      broadcast(true); render(); return

    case 'start-vote-now':
      if (session?.role !== 'host') return
      startVoting(); render(); return

    case 'toggle-ready': {
      const me = snap?.players.find(p => p.id === myId())
      const next = !(me?.ready)
      if (session.role === 'host') {
        session.state.players.host.ready = next
        checkReady()
        broadcast(true)
      } else {
        session.ready = next
        session.net.sendIntent({ type: 'ready', ready: next }, session.hostId)
      }
      render(); return
    }

    case 'select-vote':
      session.selected = value
      lastRenderKey = ''
      render(); return

    case 'show-qr':
      return showQrFull()

    case 'scan-qr':
      return openScanner()

    case 'show-history':
      session.historyOpen = true
      lastRenderKey = ''
      render()
      return

    case 'seek-line': {
      if (session?.role !== 'host') return
      const st = session.state
      if (st.phase !== 'singing') return
      const i = parseInt(value, 10)
      if (!Number.isFinite(i)) return
      const song = songById(st.currentSongId)
      if (!song) return
      const wi = wordValue == null ? null : parseInt(wordValue, 10)
      const words = lineWords(song, i)
      if (wi != null && Number.isFinite(wi) && words.length) {
        st.line = Math.max(0, Math.min(i, song.lyrics.length - 1))
        st.word = Math.max(0, Math.min(wi, words.length - 1))
        st.wordAt = Date.now()
        st.holding = false
      } else if (i === st.line) {
        hostWordNext()
        return
      } else {
        st.line = Math.max(0, Math.min(i, song.lyrics.length - 1))
        st.word = 0
        st.wordAt = Date.now()
        st.nextLineAt = st.wordAt + st.lineSeconds * 1000
      }
      session.followLine = true
      broadcast(true)
      render()
      return
    }

    case 'start-words':
      if (session?.role === 'host') hostStartWords()
      return

    case 'font-panel': {
      const p = document.getElementById('font-panel')
      if (p) p.hidden = !p.hidden
      return
    }

    case 'word-next':
      if (session?.role === 'host') hostWordNext()
      return

    case 'follow-line':
      setFollow(true)
      session.lastLineShown = -1
      render()
      return

    case 'cast-vote':
      if (!session.selected) return
      if (snap && session.votedVersion === snap.version) return
      if (session.role === 'host') {
        session.state.votes.host = session.selected
        broadcast(true)
      } else {
        session.net.sendIntent({ type: 'vote', songId: session.selected }, session.hostId)
      }
      session.votedVersion = snap?.version
      lastRenderKey = ''
      toast('Vote submitted ✓')
      render(); return

    case 'tie-pick':
      if (session?.role !== 'host') return
      startAnnounce(value, true, true)
      render(); return

    case 'toggle-pause':
      if (session?.role === 'host') { hostTogglePause(); }
      return
    case 'prev-line':
      if (session?.role === 'host') hostStep(-1)
      return
    case 'next-line':
      if (session?.role === 'host') hostStep(1)
      return
    case 'restart-song':
      if (session?.role === 'host') hostRestart()
      return
    case 'speed-down':
      if (session?.role === 'host') hostSpeed(1)
      return
    case 'speed-up':
      if (session?.role === 'host') hostSpeed(-1)
      return
    case 'end-song':
      if (session?.role === 'host') { endSong(); }
      return

    case 'submit-rating': {
      if (!session || !snap || snap.phase !== 'rating' || session.ratingSubmitted) return
      const score = Math.max(0, Math.min(100, Math.round(session.ratingValue ?? 50)))
      session.ratingSubmitted = true
      if (session.role === 'host') {
        primeAudio()
        session.state.ratings.host = score
        broadcast(true)
      } else {
        session.net.sendIntent({ type: 'rate', score }, session.hostId)
      }
      render()
      return
    }

    case 'play-reaction': {
      if (session?.role !== 'host') return
      primeAudio()
      const band = bandFor(snap?.ratingAvg)
      if (band) playReaction(band.index)
      return
    }

    case 'rating-continue': {
      if (session?.role !== 'host') return
      if (session.state.phase !== 'rated') return
      session.state.ratings = {}
      session.state.ratingSongId = null
      session.state.ratingAvg = null
      session.state.ratingCount = 0
      if (!session.state.pool.length) {
        session.state.phase = 'ended'
        session.state.version++
        broadcast(true)
        render()
        return
      }
      session.state.phase = 'ready_check'
      session.state.version++
      for (const p of Object.values(session.state.players)) p.ready = false
      broadcast(true)
      render()
      return
    }

    case 'metronome':
      if (session?.role !== 'host') return
      if (meta.on) { stopMetronome(); render() } else { startMetronome(); render() }
      return
    case 'bpm-up':
      if (session?.role !== 'host') return
      meta.bpm = Math.min(180, meta.bpm + 5)
      if (meta.on) scheduleMetronome()
      applySongTempo()
      render(); return
    case 'bpm-down':
      if (session?.role !== 'host') return
      meta.bpm = Math.max(40, meta.bpm - 5)
      if (meta.on) scheduleMetronome()
      applySongTempo()
      render(); return

    case 'new-round':
      if (session?.role !== 'host') return
      session.state.phase = 'ready_check'
      session.state.version++
      for (const p of Object.values(session.state.players)) p.ready = false
      broadcast(true); render(); return

    case 'reset-pool':
      if (session?.role !== 'host') return
      session.state.pool = SONGS.map(s => s.id)
      session.state.phase = 'ready_check'
      for (const p of Object.values(session.state.players)) p.ready = false
      session.state.version++
      broadcast(true); render(); return

    case 'copy-link': {
      const link = roomUrl(session.code)
      navigator.clipboard?.writeText(link).then(() => toast('Link copied'), () => toast(link))
      return
    }
    case 'share-link': {
      const link = roomUrl(session.code)
      if (navigator.share) {
        navigator.share({ title: 'Christmas Karaoke', text: 'Join my karaoke room ' + session.code, url: link }).catch(() => {})
      } else {
        navigator.clipboard?.writeText(link).then(() => toast('Link copied'), () => toast(link))
      }
      return
    }
  }
}

/* ------------------------------------------------------------------ */
/* boot                                                                */
/* ------------------------------------------------------------------ */

app.addEventListener('click', e => {
  const el = e.target.closest('[data-action]')
  if (!el) return
  const wordEl = e.target.closest('[data-word]')
  handleAction(el.dataset.action, el.dataset.value, wordEl ? wordEl.dataset.word : undefined)
})

app.addEventListener('input', e => {
  const el = e.target.closest('#rating-slider')
  if (el && session) {
    session.ratingValue = Math.max(0, Math.min(100, Math.round(Number(el.value) || 0)))
    const out = document.getElementById('rating-value')
    if (out) out.textContent = String(session.ratingValue)
    return
  }
  const fs = e.target.closest('#font-range')
  if (fs) {
    lyricScale = Math.max(0.8, Math.min(1.6, Number(fs.value) / 100))
    try { localStorage.setItem('karaoke-lyric-scale', String(lyricScale)) } catch (err) {}
    applyLyricScale()
    const out = document.getElementById('font-val')
    if (out) out.textContent = Math.round(lyricScale * 100) + '%'
    const snap = session ? viewSnap() : null
    if (snap && snap.phase === 'singing') render()
  }
})

setInterval(() => {
  if (!session) return
  const snap = viewSnap()
  if (snap) updateDynamic(snap)
  else updateConnecting()
}, 250)

applyLyricScale()
renderHome()

// If this device already joined this room, resume automatically after a reload or tab restore.
try {
  const bootCode = (new URLSearchParams(location.search).get('room') || '').toUpperCase()
  if (bootCode) {
    const rec = loadPlayerRecord(bootCode)
    if (rec) {
      const nameEl = document.getElementById('name')
      if (nameEl && rec.name) nameEl.value = rec.name
      joinRoomAsPlayer({ name: rec.name || loadName() || 'Guest', code: bootCode, id: rec.id })
    }
  }
} catch (e) {}

// Draw the QR code after the host markup exists.
const qrObserver = new MutationObserver(() => {
  const box = document.getElementById('qr')
  if (!box || box.dataset.done) return
  try {
    const qr = qrcode(0, 'M')
    qr.addData(roomUrl(session.code))
    qr.make()
    box.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true })
    box.dataset.done = '1'
  } catch (e) {
    box.textContent = ''
  }
})
qrObserver.observe(app, { childList: true, subtree: true })
