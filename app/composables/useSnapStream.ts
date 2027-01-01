import {
  SNAP_MSG, SNAP_HEADER_BYTES, readHeader, buildHello, buildTime,
  parseCodecHeader, parseWireChunk, rmsPerChannel, pcmToFloat, type SnapFormat
} from '@/utils/snapProtocol'
import { wsProxyUrl } from '@/utils/ws'
import { refreshAccessToken } from '@/src/lib/https'

/**
 * useSnapStream — niveaux audio par canal, lus sur le flux Snapcast.
 *
 * Deux canaux, tous deux relayés par le back-end :
 *  - les ÉCHANTILLONS via `/snaplive`, qui ponte le port de flux de snapserver
 *    (1704, TCP brut, inatteignable depuis un navigateur). Passer par le pont
 *    apporte le JWT, le wss:// et une seule origine à ouvrir : le 1704 peut
 *    rester fermé de l'extérieur ;
 *  - le CONTRÔLE (lister les streams, router notre groupe) via `/Snap`
 *    (JSON-RPC, port 1780) — un fetch direct sur /jsonrpc serait de toute
 *    façon bloqué, snapserver n'envoyant aucun en-tête CORS.
 *
 * Rien n'est joué. Le PCM est mesuré directement ; le FLAC passe par
 * decodeAudioData, donc un AudioContext — mais il reste suspendu, aucun nœud
 * n'y est connecté, et aucun geste utilisateur n'est requis pour décoder.
 *
 * À la connexion, snapserver nous enregistre comme un client à part entière et
 * le range dans un groupe arbitraire — souvent un stream à l'arrêt. Sans
 * `Group.SetStream`, on ne reçoit donc aucun WireChunk.
 */

/** 1 trame sur N décodée en FLAC (chunk_ms=10 → ~20 rafraîchissements/s). */
const FLAC_DECODE_EVERY = 5
/** Connecté mais rien reçu depuis ce délai : le stream est sans doute à l'arrêt. */
const SILENCE_MS = 4000
const MSG_SILENCE = 'Aucun son reçu : le stream choisi est-il en lecture ?'

export type SnapStreamStatus = 'idle' | 'connecting' | 'connected' | 'error' | 'disconnected'

/** Le peu qu'on lit de Server.GetStatus (le relais back-end peut enrober). */
interface SnapGroup { id: string, stream_id?: string, clients?: { id: string }[] }
interface SnapStatus {
  server?: { groups?: SnapGroup[] }
  result?: { server?: { groups?: SnapGroup[] } }
}

/** Un décodeur transforme une trame du flux en PCM entrelacé (`bits` par échantillon). */
export interface SnapDecoder {
  decode(chunk: Uint8Array): Uint8Array | null
  channels: number
  bits: number
}

/** `pcm` : les WireChunk SONT déjà du PCM (16, 24 ou 32 bits), rien à faire. */
function pcmDecoder(format: SnapFormat): SnapDecoder {
  return { decode: chunk => chunk, channels: format.channels, bits: format.bitsPerSample }
}

/** RMS par canal (dBFS) depuis un AudioBuffer décodé. Plancher à -60 dB. */
function rmsFromBuffer(buf: AudioBuffer): number[] {
  const out: number[] = []
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c)
    let sum = 0
    for (let i = 0; i < d.length; i++) sum += d[i]! * d[i]!
    const rms = Math.sqrt(sum / d.length)
    out.push(rms > 0 ? Math.max(-60, 20 * Math.log10(rms)) : -60)
  }
  return out
}

export interface UseSnapStreamOptions {
  /** Stream à mesurer. Sans lui, on subit le groupe attribué par le serveur. */
  streamId?: MaybeRefOrGetter<string>
  /** JSON-RPC Snapcast, typiquement `useSnapWs().rpc` (relayé par le back-end). */
  rpc?: (method: string, params?: object) => Promise<unknown>
  /** dB/s de descente de la barre. Une chute instantanée rend le mètre illisible. */
  releaseDbPerSecond?: number
  /** Retarder l'affichage de `bufferMs` pour coller au son entendu (défaut : oui). */
  alignToPlayback?: boolean
  /** Échantillons décodés, un tableau par canal, à l'heure du son entendu (visualisation). */
  onSamples?: (channels: Float32Array[], sampleRate: number) => void
}

export function useSnapStream(opts: UseSnapStreamOptions) {
  const { rpc, releaseDbPerSecond = 90, alignToPlayback = true, onSamples } = opts

  const status = ref<SnapStreamStatus>('idle')
  const error = ref<string | null>(null)
  const format = ref<SnapFormat | null>(null)
  /** RMS lissé par canal, en dBFS (-60 = silence). */
  const levels = shallowRef<number[]>([])
  /** Identité de notre client côté snapserver — sert à retrouver notre groupe. */
  /* Snapcast reconnait un client par l'ID de son Hello. Un ID stable lui fait
     retrouver son volume et son groupe ; un ID aleatoire creait un client de
     plus a chaque connexion, qui s'accumulaient dans la liste. */
  const { user } = useCurrentUser()
  const clientId = `homecine-eq-meter-${user.value?.id ?? 'anon'}`

  let ws: WebSocket | null = null
  let decoder: SnapDecoder | null = null
  let timeTimer: ReturnType<typeof setInterval> | null = null
  let lastAt = 0
  let msgId = 1
  let routed = false
  /** Octets reçus pas encore assemblés en message Snapcast complet. */
  let reste = new Uint8Array(0)
  /** Un seul refresh du jeton par connexion demandée : pas de boucle si la session est morte. */
  let authRetried = false
  let lastChunkAt = 0
  let decodeFails = 0

  /* Décodage FLAC : chaque WireChunk porte des trames FLAC nues, préfixées de
     l'en-tête du CodecHeader (fLaC + STREAMINFO) pour decodeAudioData — nues,
     Chrome en devine certaines (stéréo) mais rejette le 7.1. ~1,6 ms par trame.
     Contrairement à WebCodecs, AudioContext ne requiert pas de contexte
     sécurisé : ça marche aussi depuis un téléphone en HTTP simple. Rien n'est
     joué, le contexte reste suspendu et aucun nœud n'est connecté. */
  let audioCtx: AudioContext | null = null
  let decoding = false
  let seen = 0

  /* Snapcast envoie l'audio EN AVANCE : les clients le tamponnent `bufferMs`
     puis le jouent à l'heure dite, c'est ce qui les synchronise entre pièces.
     Afficher les niveaux à l'arrivée les ferait donc bouger ~1 s avant le son.
     On retarde l'affichage d'autant pour coller à ce qu'on entend. */
  const bufferMs = ref(0)
  const pending = new Set<ReturnType<typeof setTimeout>>()

  /** Exécute `fn` à l'instant où le son sera réellement joué. */
  function atPlayback(fn: () => void) {
    const delay = alignToPlayback ? bufferMs.value : 0
    if (delay <= 0) {
      fn()
      return
    }
    const t = setTimeout(() => {
      pending.delete(t)
      fn()
    }, delay)
    pending.add(t)
  }

  /** Publie les niveaux à l'instant où le son sera réellement joué. */
  function publish(next: number[]) {
    atPlayback(() => applyBallistics(next))
  }

  /**
   * Attaque immédiate, retour progressif : la barre doit coller au transitoire
   * et redescendre assez lentement pour rester lisible à l'œil.
   */
  function applyBallistics(next: number[]) {
    const now = performance.now()
    const dt = lastAt ? (now - lastAt) / 1000 : 0
    lastAt = now
    const floor = -60
    const maxFall = releaseDbPerSecond * dt

    const prev = levels.value
    levels.value = next.map((v, i) => {
      const old = prev[i] ?? floor
      return v >= old ? v : Math.max(v, old - maxFall)
    })
  }

  /**
   * Place notre client sur le stream demandé — sans ça, snapserver nous laisse
   * dans un groupe arbitraire (souvent un stream à l'arrêt) et aucun WireChunk
   * n'arrive jamais.
   *
   * Deux courses à absorber, d'où les reprises : le WebSocket JSON-RPC du
   * back-end peut ne pas être encore ouvert (`rpc` rejette aussitôt), et notre
   * client peut ne pas encore figurer dans Server.GetStatus juste après le
   * Hello. `routed` n'est posé qu'en cas de succès.
   */
  async function routeToStream(attempt = 0) {
    const wanted = toValue(opts.streamId)
    if (!rpc || !wanted || routed) return

    const retry = () => {
      if (attempt < 6) setTimeout(() => routeToStream(attempt + 1), 700)
      else error.value = 'Impossible de router le groupe Snapcast vers ce stream'
    }

    try {
      const st = await rpc('Server.GetStatus') as SnapStatus
      const groups = st?.server?.groups ?? st?.result?.server?.groups ?? []
      const g = groups.find(grp => grp.clients?.some(c => c.id === clientId))
      if (!g) {
        retry()
        return
      }
      if (g.stream_id !== wanted) await rpc('Group.SetStream', { id: g.id, stream_id: wanted })
      routed = true
    } catch {
      retry()
    }
  }

  /**
   * Le pont relaie le TCP tel quel : un message WS peut porter un bout de
   * message Snapcast, ou plusieurs (un WireChunk de 24 canaux fait ~46 Ko).
   * On recolle, puis on découpe selon le `size` de chaque en-tête.
   */
  function onData(data: ArrayBuffer) {
    let buf = new Uint8Array(data)
    if (reste.length) {
      const b = new Uint8Array(reste.length + buf.length)
      b.set(reste)
      b.set(buf, reste.length)
      buf = b
    }
    let off = 0
    while (buf.length - off >= SNAP_HEADER_BYTES) {
      const fin = off + SNAP_HEADER_BYTES + readHeader(new DataView(buf.buffer, buf.byteOffset + off)).size
      if (fin > buf.length) break
      // une copie par message : onBinary lit dès l'octet 0, et le PCM veut un décalage pair
      onBinary(buf.slice(off, fin).buffer)
      off = fin
    }
    reste = buf.slice(off)
  }

  function onBinary(data: ArrayBuffer) {
    if (data.byteLength < SNAP_HEADER_BYTES) return
    const head = readHeader(new DataView(data))
    const body = new DataView(data, SNAP_HEADER_BYTES)

    switch (head.type) {
      case SNAP_MSG.CodecHeader: {
        const f = parseCodecHeader(body)
        format.value = f
        if (f.codec === 'pcm') {
          decoder = pcmDecoder(f)
          error.value = null
        } else if (f.codec === 'flac') {
          decoder = null
          decodeFails = 0
          audioCtx ??= new AudioContext()
          error.value = null
        } else {
          decoder = null
          levels.value = []
          error.value = `Stream en « ${f.codec} » : seuls le PCM et le FLAC sont décodés. `
            + 'Choisis un autre stream, ou change son codec dans snapserver.conf.'
        }
        // Le client n'existe côté serveur qu'une fois le Hello accepté.
        void routeToStream()
        break
      }

      case SNAP_MSG.WireChunk: {
        const chunk = parseWireChunk(body)
        lastChunkAt = Date.now()
        if (error.value === MSG_SILENCE) error.value = null

        if (decoder) {
          const pcm = decoder.decode(chunk)
          if (pcm) publish(rmsPerChannel(pcm, decoder.channels, decoder.bits))
          if (pcm && onSamples) {
            const ch = pcmToFloat(pcm, decoder.channels, decoder.bits)
            const rate = format.value?.sampleRate ?? 48000
            atPlayback(() => onSamples(ch, rate))
          }
          break
        }

        // FLAC : décoder chaque trame coûterait ~16 % de CPU à 100 trames/s.
        // Un mètre n'a pas besoin de plus de ~20 rafraîchissements par seconde,
        // et on saute tout net si un décodage est déjà en cours.
        if (!audioCtx || decoding) break
        if (++seen % FLAC_DECODE_EVERY !== 0) break
        decoding = true
        const head = format.value?.header ?? new Uint8Array(0)
        const file = new Uint8Array(head.length + chunk.length)
        file.set(head)
        file.set(chunk, head.length)
        audioCtx.decodeAudioData(file.buffer)
          .then((buf) => {
            decodeFails = 0
            publish(rmsFromBuffer(buf))
            if (!onSamples) return
            const ch = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c))
            atPlayback(() => onSamples(ch, buf.sampleRate))
          })
          .catch(() => {
            // une trame tronquée passe ; une série d'échecs veut dire que ce navigateur ne lit pas ce flux
            if (++decodeFails === 5) error.value = 'Trames FLAC illisibles par ce navigateur'
          })
          .finally(() => { decoding = false })
        break
      }

      case SNAP_MSG.ServerSettings: {
        // { bufferMs, latency, volume, muted } — seul le tampon nous intéresse.
        try {
          const len = body.getUint32(0, true)
          const json = new TextDecoder().decode(
            new Uint8Array(body.buffer, body.byteOffset + 4, len)
          )
          const cfg = JSON.parse(json) as { bufferMs?: number, latency?: number }
          bufferMs.value = Math.max(0, (cfg.bufferMs ?? 0) - (cfg.latency ?? 0))
        } catch { /* réglages illisibles : on affiche sans décalage */ }
        break
      }

      default:
        break
    }
  }

  /**
   * Jeton expiré : refresh partagé avec axios (pose le cookie TOKEN), puis
   * nouvelle connexion — le jeton voyage dans l'URL. L'ancienne socket est
   * détachée avant d'être fermée : son onclose couperait les minuteries de la neuve.
   */
  async function reauth() {
    if (authRetried) return
    authRetried = true
    const token = await refreshAccessToken()
    if (status.value === 'idle') return // « Arrêter » pendant le refresh
    if (!token) {
      error.value = 'Session expirée : reconnecte-toi à HomeCine'
      return
    }
    dropSocket()
    stopTimers()
    connect(true)
  }

  /** Ferme la socket sans son onclose, qui arriverait après coup et couperait les minuteries d'une connexion neuve. */
  function dropSocket() {
    if (!ws) return
    ws.onclose = null
    ws.onmessage = null
    ws.onerror = null
    ws.close()
    ws = null
  }

  /** `retry` : reconnexion après refresh du jeton (sinon, une demande de l'utilisateur). */
  function connect(retry = false) {
    if (!import.meta.client) return
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return

    status.value = 'connecting'
    error.value = null
    routed = false
    reste = new Uint8Array(0) // une connexion neuve démarre sur un début de message
    if (!retry) authRetried = false

    // URL reconstruite à chaque connexion : le token voyage en query et doit
    // être frais (cf. utils/ws.ts).
    const url = wsProxyUrl('snaplive')

    try {
      ws = new WebSocket(url)
    } catch {
      status.value = 'error'
      error.value = 'WebSocket impossible à créer'
      return
    }

    ws.binaryType = 'arraybuffer'

    ws.onopen = () => {
      status.value = 'connected'
      // snapserver n'envoie rien tant qu'il n'a pas été salué.
      ws?.send(buildHello(clientId))
      lastChunkAt = Date.now()
      timeTimer = setInterval(() => {
        ws?.send(buildTime(msgId++))
        // connecté mais muet : on le dit plutôt que de laisser l'écran noir
        if (Date.now() - lastChunkAt > SILENCE_MS && !error.value) error.value = MSG_SILENCE
      }, 1000)
    }

    ws.onmessage = (e: MessageEvent) => {
      if (e.data instanceof ArrayBuffer) {
        onData(e.data)
        return
      }
      // Le pont ne parle en texte que pour signaler un refus d'authentification.
      if (typeof e.data === 'string') {
        try {
          const msg = JSON.parse(e.data) as { method?: string, reason?: string }
          if (msg.method === 'SnapLive.AuthError') {
            status.value = 'error'
            error.value = `Authentification refusée par /snaplive (${msg.reason ?? 'token'})`
            // jeton refusé (expiré, révoqué…) : un refresh, puis une nouvelle tentative
            if (msg.reason !== 'unavailable') void reauth()
            // unavailable : la base n'a pas pu vérifier le jeton, la session n'y est pour rien → réessayer
            if (msg.reason === 'unavailable') {
              error.value = 'Base indisponible côté serveur : nouvel essai dans 5 s'
              const t = setTimeout(() => {
                pending.delete(t)
                connect()
              }, 5000)
              pending.add(t)
            }
          }
        } catch { /* le pont n'envoie rien d'autre en texte */ }
      }
    }

    ws.onerror = () => {
      // L'événement error d'un WebSocket ne porte aucun détail exploitable.
      status.value = 'error'
      error.value = 'Connexion impossible au pont /snaplive'
    }

    ws.onclose = (e: CloseEvent) => {
      stopTimers()
      if (status.value === 'error') return
      status.value = e.code === 4000 ? 'idle' : 'disconnected'

      // 4000 = le meme utilisateur a ouvert /snaplive ailleurs. Se reconnecter
      // ferait se couper deux onglets a l'infini : on s'arrete et on le dit.
      if (e.code === 4000) {
        levels.value = []
        error.value = 'Écoute reprise sur un autre appareil'
      } else if (e.code === 1013 && e.reason.startsWith('navigateur trop lent') && reprendre()) {
        // repart seul en direct, sans erreur
      } else if (e.code === 1013) {
        error.value = e.reason || 'Flux interrompu : reconnecte-toi pour repartir en direct'
      } else if (e.code === 1008) {
        error.value = `Authentification refusée (${e.reason || 'token'})`
      } else if (e.code !== 1000) {
        error.value = e.reason || `Connexion fermée (code ${e.code})`
      }
    }
  }

  function stopTimers() {
    if (timeTimer) {
      clearInterval(timeTimer)
      timeTimer = null
    }
    decoder = null
  }

  function disconnect() {
    stopTimers()
    dropSocket()
    status.value = 'idle'
    levels.value = []
    format.value = null
    routed = false
    seen = 0
    decoding = false
    pending.forEach(clearTimeout)
    pending.clear()
    bufferMs.value = 0
    // Les navigateurs plafonnent le nombre d'AudioContext simultanés : on rend
    // celui-ci plutôt que de le laisser ouvert entre deux connexions.
    audioCtx?.close().catch(() => { /* déjà fermé */ })
    audioCtx = null
  }

  /** Changer de stream à chaud : on relance pour repartir sur un CodecHeader propre. */
  function restart() {
    disconnect()
    connect()
  }

  // Cibler un autre stream annule le routage acquis.
  watch(() => toValue(opts.streamId), () => {
    routed = false
  })

  /* Onglet caché (autre onglet, fenêtre réduite ou recouverte) : le navigateur
     bride puis gèle la page, qui ne lit plus la socket ; le retard s'accumule
     côté pont jusqu'au 1013 « navigateur trop lent ». Rien n'est affiché de
     toute façon : on coupe, et on reprend au retour. */
  let pausedHidden = false

  /* Page bridée ou gelée SANS visibilitychange (fenêtre recouverte ou mise de côté,
     panneau masqué, économie d'énergie) : le pont coupe en 1013 « trop lent ».
     Ce 1013 n'arrive qu'au dégel : on repart en direct. Trois fois en une minute,
     c'est que la page n'arrive pas à suivre même au premier plan : on le dit. */
  let reprises: number[] = []
  function reprendre(): boolean {
    const t = Date.now()
    reprises = reprises.filter(r => t - r < 60_000)
    if (reprises.length >= 3) return false
    reprises.push(t)
    if (document.hidden) {
      disconnect()
      pausedHidden = true
    } else {
      restart()
    }
    return true
  }
  function onVisibility() {
    if (document.hidden) {
      if (status.value !== 'connected' && status.value !== 'connecting') return
      pausedHidden = true
      disconnect()
    } else if (pausedHidden) {
      pausedHidden = false
      connect()
    }
  }
  if (import.meta.client) document.addEventListener('visibilitychange', onVisibility)

  onBeforeUnmount(() => {
    if (import.meta.client) document.removeEventListener('visibilitychange', onVisibility)
    disconnect()
  })

  return { status, error, format, levels, bufferMs, clientId, connect, disconnect, restart }
}
