package com.luminaslide.studio.pro

import android.graphics.BitmapFactory
import android.util.Base64
import com.google.zxing.BarcodeFormat
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.EncodeHintType
import com.google.zxing.MultiFormatReader
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeWriter
import com.google.zxing.qrcode.decoder.ErrorCorrectionLevel
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.security.SecureRandom
import java.util.Locale
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList

data class WifiHostInfo(
    val ok: Boolean,
    val ip: String = "",
    val port: Int = 0,
    val pin: String = "",
    val token: String = "",
    val error: String? = null,
) {
    fun toJson(): String {
        return JSONObject().apply {
            put("ok", ok)
            if (ip.isNotEmpty()) put("ip", ip)
            if (port > 0) put("port", port)
            if (pin.isNotEmpty()) put("pin", pin)
            if (token.isNotEmpty()) put("token", token)
            if (!error.isNullOrBlank()) put("error", error)
        }.toString()
    }
}

private data class AudienceQuestionItem(
    val id: String,
    val author: String,
    val text: String,
    val ts: Long,
    @Volatile var answered: Boolean = false,
    @Volatile var pinned: Boolean = false,
)

class LocalWifiSignalingServer {
    private var serverSocket: ServerSocket? = null
    private var acceptThread: Thread? = null
    @Volatile private var running = false
    @Volatile private var localIp: String = ""
    @Volatile private var localPort: Int = 0
    @Volatile private var pinCode: String = ""
    @Volatile private var hubToken: String = ""
    @Volatile private var offerSdp: String? = null
    @Volatile private var answerSdp: String? = null

    // Clean Wi-Fi Stage & Interactive Audience Hub state
    @Volatile private var stageJpeg: ByteArray? = null
    @Volatile private var stageBlackout: Boolean = false
    @Volatile private var stageVersion: Long = 0L
    @Volatile private var stageTitle: String = ""
    @Volatile private var stageSlideNumber: Int = 1
    @Volatile private var stageTotalSlides: Int = 1
    @Volatile private var handoutHtml: String = ""

    private val pollLock = Any()
    private var activePollId: String = ""
    private var pollQuestion: String = ""
    private var pollOptions: List<String> = emptyList()
    private var pollCounts: IntArray = IntArray(0)
    private var pollOpen: Boolean = false
    private var pollShowOnStage: Boolean = false
    private val voterChoices = HashMap<String, Int>()

    private val questions = CopyOnWriteArrayList<AudienceQuestionItem>()

    fun ensureStarted(): WifiHostInfo {
        val sock = serverSocket
        if (running && sock != null && !sock.isClosed && localIp.isNotEmpty()) {
            return WifiHostInfo(
                ok = true,
                ip = localIp,
                port = sock.localPort,
                pin = pinCode,
                token = hubToken
            )
        }
        return start()
    }

    fun start(): WifiHostInfo {
        stop()
        val ip = findLocalLanIpv4()
            ?: return WifiHostInfo(
                ok = false,
                error = "Conecta ambos teléfonos al mismo Wi-Fi o activa la zona Wi-Fi (hotspot) en este dispositivo."
            )

        val socket = try {
            ServerSocket(DEFAULT_PORT)
        } catch (_: Throwable) {
            try {
                ServerSocket(0)
            } catch (t: Throwable) {
                return WifiHostInfo(
                    ok = false,
                    error = "No se pudo abrir el puerto local Wi-Fi: ${t.localizedMessage ?: "error"}"
                )
            }
        }

        val pin = (1000 + SecureRandom().nextInt(9000)).toString()
        val token = generateHubToken()
        serverSocket = socket
        localIp = ip
        localPort = socket.localPort
        pinCode = pin
        hubToken = token
        offerSdp = null
        answerSdp = null
        running = true

        val thread = Thread({
            while (running) {
                val client = try {
                    socket.accept()
                } catch (_: Throwable) {
                    break
                }
                Thread({
                    handleClient(client)
                }, "LuminaSignalClient").apply {
                    isDaemon = true
                    start()
                }
            }
        }, "LuminaSignalAccept").apply {
            isDaemon = true
            start()
        }
        acceptThread = thread

        return WifiHostInfo(ok = true, ip = ip, port = socket.localPort, pin = pin, token = token)
    }

    fun setOffer(sdp: String) {
        offerSdp = sdp
        answerSdp = null
    }

    fun pollAnswer(): String = answerSdp ?: ""

    fun updateStageFrame(
        jpegBytes: ByteArray?,
        blackout: Boolean,
        slideTitle: String,
        slideNumber: Int,
        totalSlides: Int,
    ) {
        if (jpegBytes != null && jpegBytes.isNotEmpty()) {
            stageJpeg = jpegBytes
        }
        stageBlackout = blackout
        stageTitle = slideTitle.take(120)
        stageSlideNumber = slideNumber.coerceAtLeast(1)
        stageTotalSlides = totalSlides.coerceAtLeast(1)
        stageVersion += 1L
    }

    fun setHandoutHtml(html: String) {
        handoutHtml = html
    }

    fun setPoll(pollJson: String) {
        if (pollJson.isBlank() || pollJson == "null") {
            synchronized(pollLock) {
                activePollId = ""
                pollQuestion = ""
                pollOptions = emptyList()
                pollCounts = IntArray(0)
                pollOpen = false
                pollShowOnStage = false
                voterChoices.clear()
            }
            return
        }
        try {
            val obj = JSONObject(pollJson)
            val newId = obj.optString("id", "").ifBlank { "poll_${System.currentTimeMillis()}" }
            val q = obj.optString("question", "").take(180)
            val optsArr = obj.optJSONArray("options") ?: JSONArray()
            val opts = mutableListOf<String>()
            for (i in 0 until optsArr.length().coerceAtMost(6)) {
                val txt = optsArr.optString(i, "").trim().take(80)
                if (txt.isNotEmpty()) opts.add(txt)
            }
            if (q.isBlank() || opts.size < 2) return
            val open = obj.optBoolean("open", true)
            val show = obj.optBoolean("showOnStage", true)

            synchronized(pollLock) {
                if (newId != activePollId) {
                    activePollId = newId
                    pollCounts = IntArray(opts.size)
                    voterChoices.clear()
                } else if (pollCounts.size != opts.size) {
                    pollCounts = IntArray(opts.size)
                    voterChoices.clear()
                }
                pollQuestion = q
                pollOptions = opts
                pollOpen = open
                pollShowOnStage = show
            }
        } catch (_: Throwable) {
            // ignore invalid poll json
        }
    }

    fun updateQuestion(id: String, action: String) {
        when (action) {
            "pin" -> {
                for (q in questions) {
                    q.pinned = (q.id == id && !q.pinned)
                }
            }
            "unpin" -> {
                for (q in questions) {
                    if (q.id == id) q.pinned = false
                }
            }
            "answered" -> {
                for (q in questions) {
                    if (q.id == id) {
                        q.answered = !q.answered
                        if (q.answered) q.pinned = false
                    }
                }
            }
            "delete" -> {
                questions.removeAll { it.id == id }
            }
            "clear" -> {
                questions.clear()
            }
        }
    }

    fun clearAudienceHub() {
        stageJpeg = null
        stageBlackout = false
        stageTitle = ""
        handoutHtml = ""
        synchronized(pollLock) {
            activePollId = ""
            pollQuestion = ""
            pollOptions = emptyList()
            pollCounts = IntArray(0)
            pollOpen = false
            pollShowOnStage = false
            voterChoices.clear()
        }
        questions.clear()
    }

    private fun buildPollJsonObject(): JSONObject? {
        synchronized(pollLock) {
            if (activePollId.isEmpty() || pollOptions.isEmpty()) return null
            val optsArr = JSONArray()
            pollOptions.forEach { optsArr.put(it) }
            val countsArr = JSONArray()
            pollCounts.forEach { countsArr.put(it) }
            return JSONObject().apply {
                put("id", activePollId)
                put("question", pollQuestion)
                put("options", optsArr)
                put("counts", countsArr)
                put("open", pollOpen)
                put("showOnStage", pollShowOnStage)
            }
        }
    }

    private fun buildQuestionsJsonArray(): JSONArray {
        val arr = JSONArray()
        for (q in questions) {
            arr.put(
                JSONObject().apply {
                    put("id", q.id)
                    put("author", q.author)
                    put("text", q.text)
                    put("ts", q.ts)
                    put("answered", q.answered)
                    put("pinned", q.pinned)
                }
            )
        }
        return arr
    }

    fun getAudienceSnapshotJson(): String {
        val sock = serverSocket
        val port = sock?.localPort ?: localPort
        val base = if (running && localIp.isNotEmpty() && port > 0 && hubToken.isNotEmpty()) {
            "http://$localIp:$port"
        } else {
            ""
        }
        return JSONObject().apply {
            put("ok", running && base.isNotEmpty())
            put("ip", localIp)
            put("port", port)
            put("token", hubToken)
            put("stageUrl", if (base.isNotEmpty()) "$base/stage?k=$hubToken" else "")
            put("audienceUrl", if (base.isNotEmpty()) "$base/audience?k=$hubToken" else "")
            put("handoutUrl", if (base.isNotEmpty()) "$base/audience/handout?k=$hubToken" else "")
            val pollObj = buildPollJsonObject()
            put("poll", pollObj ?: JSONObject.NULL)
            put("questions", buildQuestionsJsonArray())
        }.toString()
    }

    fun stop() {
        running = false
        try {
            serverSocket?.close()
        } catch (_: Throwable) {
        }
        serverSocket = null
        acceptThread = null
        localIp = ""
        localPort = 0
        offerSdp = null
        answerSdp = null
        pinCode = ""
        hubToken = ""
        clearAudienceHub()
    }

    private fun generateHubToken(): String {
        val alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        val rnd = SecureRandom()
        return buildString(6) {
            repeat(6) { append(alphabet[rnd.nextInt(alphabet.length)]) }
        }
    }

    private fun handleClient(client: Socket) {
        client.use { sock ->
            try {
                sock.soTimeout = 5000
                val input = BufferedInputStream(sock.getInputStream())
                val headerBytes = ByteArrayOutputStream()
                var prev3 = 0
                var prev2 = 0
                var prev1 = 0
                var headerCount = 0
                while (headerCount < 16384) {
                    val b = input.read()
                    if (b == -1) return
                    headerBytes.write(b)
                    headerCount++
                    if (prev3 == '\r'.code && prev2 == '\n'.code && prev1 == '\r'.code && b == '\n'.code) {
                        break
                    }
                    prev3 = prev2
                    prev2 = prev1
                    prev1 = b
                }

                val headerText = headerBytes.toString(StandardCharsets.UTF_8.name())
                val lines = headerText.split("\r\n")
                val requestLine = lines.firstOrNull()?.split(" ") ?: return
                if (requestLine.size < 2) return
                val method = requestLine[0].uppercase(Locale.ROOT)
                val fullTarget = requestLine[1]

                var contentLength = 0
                for (i in 1 until lines.size) {
                    val line = lines[i]
                    if (line.isBlank()) break
                    val colon = line.indexOf(':')
                    if (colon > 0) {
                        val key = line.substring(0, colon).trim().lowercase(Locale.ROOT)
                        if (key == "content-length") {
                            contentLength = line.substring(colon + 1).trim().toIntOrNull() ?: 0
                        }
                    }
                }

                if (contentLength > MAX_BODY_BYTES) {
                    sendResponse(sock, 413, "Payload Too Large", """{"error":"payload_too_large"}""")
                    return
                }

                val bodyBytes = if (contentLength > 0) {
                    val buf = ByteArray(contentLength)
                    var readTotal = 0
                    while (readTotal < contentLength) {
                        val n = input.read(buf, readTotal, contentLength - readTotal)
                        if (n <= 0) break
                        readTotal += n
                    }
                    buf.copyOf(readTotal)
                } else {
                    ByteArray(0)
                }

                if (method == "OPTIONS") {
                    sendResponse(sock, 200, "OK", """{"ok":true}""")
                    return
                }

                val qIndex = fullTarget.indexOf('?')
                val path = if (qIndex >= 0) fullTarget.substring(0, qIndex) else fullTarget
                val query = if (qIndex >= 0) fullTarget.substring(qIndex + 1) else ""

                // Public LAN Stage & Interactive Audience Hub routes (protected by k=hubToken or pin)
                if (path == "/stage" || path.startsWith("/stage/") || path == "/audience" || path.startsWith("/audience/")) {
                    val kParam = parseQueryParam(query, "k")
                    val pParam = parseQueryParam(query, "pin")
                    val authorized =
                        (hubToken.isNotEmpty() && kParam == hubToken) ||
                            (pinCode.isNotEmpty() && pParam == pinCode)
                    if (!authorized) {
                        sendResponse(sock, 403, "Forbidden", """{"error":"invalid_token"}""")
                        return
                    }
                    handleStageAndAudienceRoute(sock, method, path, bodyBytes)
                    return
                }

                val reqPin = parseQueryParam(query, "pin")

                if (pinCode.isEmpty() || reqPin != pinCode) {
                    sendResponse(sock, 403, "Forbidden", """{"error":"invalid_pin"}""")
                    return
                }

                when {
                    method == "GET" && path == "/signal/ping" -> {
                        sendResponse(sock, 200, "OK", """{"ok":true}""")
                    }
                    method == "GET" && path == "/signal/offer" -> {
                        val sdp = offerSdp
                        if (sdp.isNullOrBlank()) {
                            sendResponse(sock, 404, "Not Found", """{"error":"offer_not_ready"}""")
                        } else {
                            val json = JSONObject().put("sdp", sdp).toString()
                            sendResponse(sock, 200, "OK", json)
                        }
                    }
                    method == "POST" && path == "/signal/answer" -> {
                        val bodyText = String(bodyBytes, StandardCharsets.UTF_8)
                        val sdp = try {
                            JSONObject(bodyText).optString("sdp", "")
                        } catch (_: Throwable) {
                            ""
                        }
                        if (sdp.isBlank()) {
                            sendResponse(sock, 400, "Bad Request", """{"error":"missing_sdp"}""")
                        } else {
                            answerSdp = sdp
                            sendResponse(sock, 200, "OK", """{"ok":true}""")
                        }
                    }
                    else -> {
                        sendResponse(sock, 404, "Not Found", """{"error":"not_found"}""")
                    }
                }
            } catch (_: Throwable) {
                // ignore aborted client sockets
            }
        }
    }

    private fun handleStageAndAudienceRoute(
        sock: Socket,
        method: String,
        path: String,
        bodyBytes: ByteArray,
    ) {
        when {
            method == "GET" && path == "/stage" -> {
                val html = buildStageHtml(hubToken).toByteArray(StandardCharsets.UTF_8)
                sendBytesResponse(sock, 200, "OK", "text/html; charset=utf-8", html)
            }
            method == "GET" && path == "/stage/meta" -> {
                val pinnedQ = questions.firstOrNull { it.pinned && !it.answered }
                val meta = JSONObject().apply {
                    put("version", stageVersion)
                    put("blackout", stageBlackout)
                    put("title", stageTitle)
                    put("slideNumber", stageSlideNumber)
                    put("totalSlides", stageTotalSlides)
                    put("hasFrame", stageJpeg != null)
                    val pollObj = buildPollJsonObject()
                    if (pollObj != null && pollObj.optBoolean("showOnStage", false)) {
                        put("poll", pollObj)
                    } else {
                        put("poll", JSONObject.NULL)
                    }
                    if (pinnedQ != null) {
                        put(
                            "pinnedQuestion",
                            JSONObject().apply {
                                put("author", pinnedQ.author)
                                put("text", pinnedQ.text)
                            }
                        )
                    } else {
                        put("pinnedQuestion", JSONObject.NULL)
                    }
                }
                sendResponse(sock, 200, "OK", meta.toString())
            }
            method == "GET" && path == "/stage/frame.jpg" -> {
                val jpg = stageJpeg
                if (jpg == null || jpg.isEmpty()) {
                    sendResponse(sock, 404, "Not Found", """{"error":"no_frame"}""")
                } else {
                    sendBytesResponse(sock, 200, "OK", "image/jpeg", jpg)
                }
            }
            method == "GET" && path == "/audience" -> {
                val html = buildAudienceHtml(hubToken).toByteArray(StandardCharsets.UTF_8)
                sendBytesResponse(sock, 200, "OK", "text/html; charset=utf-8", html)
            }
            method == "GET" && path == "/audience/state" -> {
                val obj = JSONObject().apply {
                    put("title", stageTitle)
                    put("slideNumber", stageSlideNumber)
                    put("totalSlides", stageTotalSlides)
                    put("hasHandout", handoutHtml.isNotBlank())
                    put("poll", buildPollJsonObject() ?: JSONObject.NULL)
                }
                sendResponse(sock, 200, "OK", obj.toString())
            }
            method == "GET" && path == "/audience/handout" -> {
                val doc = handoutHtml.ifBlank {
                    """<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Resumen</title></head><body style="font-family:sans-serif;background:#0b0d12;color:#f1f5f9;padding:32px;text-align:center"><h2>Resumen aún no publicado</h2><p>El presentador no ha compartido el resumen PDF todavía.</p></body></html>"""
                }
                sendBytesResponse(sock, 200, "OK", "text/html; charset=utf-8", doc.toByteArray(StandardCharsets.UTF_8))
            }
            method == "POST" && path == "/audience/vote" -> {
                val bodyText = String(bodyBytes, StandardCharsets.UTF_8)
                val req = try {
                    JSONObject(bodyText)
                } catch (_: Throwable) {
                    sendResponse(sock, 400, "Bad Request", """{"error":"invalid_json"}""")
                    return
                }
                val reqPollId = req.optString("pollId", "")
                val optionIdx = req.optInt("optionIndex", -1)
                val voterId = req.optString("voterId", "").take(64).ifBlank { UUID.randomUUID().toString() }

                val updated = synchronized(pollLock) {
                    if (activePollId.isEmpty() || !pollOpen || reqPollId != activePollId) {
                        return@synchronized null
                    }
                    if (optionIdx !in pollCounts.indices) {
                        return@synchronized null
                    }
                    val prev = voterChoices[voterId]
                    if (prev != null && prev in pollCounts.indices && prev != optionIdx) {
                        pollCounts[prev] = (pollCounts[prev] - 1).coerceAtLeast(0)
                    }
                    if (prev != optionIdx) {
                        pollCounts[optionIdx] += 1
                        voterChoices[voterId] = optionIdx
                    }
                    buildPollJsonObject()
                }
                if (updated == null) {
                    sendResponse(sock, 409, "Conflict", """{"error":"poll_closed_or_invalid"}""")
                } else {
                    sendResponse(sock, 200, "OK", JSONObject().put("ok", true).put("poll", updated).toString())
                }
            }
            method == "POST" && path == "/audience/question" -> {
                val bodyText = String(bodyBytes, StandardCharsets.UTF_8)
                val req = try {
                    JSONObject(bodyText)
                } catch (_: Throwable) {
                    sendResponse(sock, 400, "Bad Request", """{"error":"invalid_json"}""")
                    return
                }
                val author = req.optString("author", "").trim().take(40).ifBlank { "Asistente" }
                val text = req.optString("text", "").trim().take(280)
                if (text.length < 2) {
                    sendResponse(sock, 400, "Bad Request", """{"error":"empty_question"}""")
                    return
                }
                val item = AudienceQuestionItem(
                    id = "q_${System.currentTimeMillis()}_${questions.size}",
                    author = author,
                    text = text,
                    ts = System.currentTimeMillis(),
                )
                questions.add(0, item)
                while (questions.size > 100) {
                    questions.removeAt(questions.size - 1)
                }
                sendResponse(sock, 200, "OK", JSONObject().put("ok", true).put("id", item.id).toString())
            }
            else -> {
                sendResponse(sock, 404, "Not Found", """{"error":"not_found"}""")
            }
        }
    }

    private fun buildStageHtml(token: String): String {
        val safeK = JSONObject.quote(token)
        return """<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>LuminaSlide · Escenario Limpio</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:#000;color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;height:100vh;overflow:hidden;display:flex;align-items:center;justify-content:center}
  #slide{width:100vw;height:100vh;object-fit:contain;display:block;background:#000}
  #wait{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:#94a3b8;text-align:center;padding:24px}
  #poll{position:fixed;right:24px;bottom:24px;width:min(380px,42vw);background:rgba(11,13,18,.92);border:1px solid rgba(212,168,83,.55);border-radius:16px;padding:16px;backdrop-filter:blur(10px);display:none;box-shadow:0 16px 40px rgba(0,0,0,.6)}
  #poll h3{font-size:15px;color:#f8fafc;margin-bottom:10px}
  .opt{margin-bottom:8px;font-size:12px}
  .opt-row{display:flex;justify-content:space-between;margin-bottom:3px;color:#cbd5e1}
  .bar{height:7px;background:#1e293b;border-radius:99px;overflow:hidden}
  .fill{height:100%;background:linear-gradient(90deg,#d4a853,#10b981);border-radius:99px;transition:width .3s}
  #qa{position:fixed;left:24px;bottom:24px;max-width:min(520px,56vw);background:rgba(11,13,18,.94);border-left:4px solid #38bdf8;border-radius:12px;padding:14px 16px;display:none;box-shadow:0 12px 32px rgba(0,0,0,.6)}
  #qa .by{font-size:11px;font-weight:700;color:#7dd3fc;text-transform:uppercase;letter-spacing:.08em;margin-bottom:4px}
  #qa .txt{font-size:16px;color:#f8fafc;line-height:1.35}
  #fs{position:fixed;top:12px;right:12px;background:rgba(15,23,42,.55);color:#cbd5e1;border:1px solid rgba(255,255,255,.15);border-radius:8px;padding:6px 10px;font-size:11px;cursor:pointer;opacity:.35;transition:opacity .2s}
  #fs:hover{opacity:1}
</style>
</head>
<body>
<img id="slide" alt="Lámina"/>
<div id="wait"><div style="color:#d4a853;font-weight:700;font-size:18px">LuminaSlide · Escenario externo</div><div style="font-size:13px">Esperando transmisión limpia del presentador...</div></div>
<div id="poll"><h3 id="pq"></h3><div id="po"></div></div>
<div id="qa"><div class="by" id="qby"></div><div class="txt" id="qtxt"></div></div>
<button id="fs" onclick="document.documentElement.requestFullscreen&&document.documentElement.requestFullscreen()">Pantalla completa</button>
<script>
const K=$safeK;
let lastVer=-1;
const img=document.getElementById('slide'),wait=document.getElementById('wait'),pollBox=document.getElementById('poll'),qaBox=document.getElementById('qa');
async function tick(){
  try{
    const r=await fetch('/stage/meta?k='+encodeURIComponent(K),{cache:'no-store'});
    if(!r.ok) return;
    const m=await r.json();
    if(m.blackout){img.style.opacity='0';wait.style.display='none';}
    else if(m.hasFrame){
      wait.style.display='none';img.style.opacity='1';
      if(m.version!==lastVer){lastVer=m.version;img.src='/stage/frame.jpg?k='+encodeURIComponent(K)+'&v='+m.version;}
    }
    if(m.poll&&!m.blackout){
      pollBox.style.display='block';
      document.getElementById('pq').textContent=m.poll.question;
      const tot=m.poll.counts.reduce((a,b)=>a+b,0);
      const po=document.getElementById('po');po.innerHTML='';
      m.poll.options.forEach((opt,i)=>{
        const pct=tot>0?Math.round((m.poll.counts[i]/tot)*100):0;
        const d=document.createElement('div');d.className='opt';
        const row=document.createElement('div');row.className='opt-row';
        const s1=document.createElement('span');s1.textContent=opt;
        const s2=document.createElement('span');s2.textContent=pct+'%';
        row.appendChild(s1);row.appendChild(s2);
        const bar=document.createElement('div');bar.className='bar';
        const f=document.createElement('div');f.className='fill';f.style.width=pct+'%';
        bar.appendChild(f);d.appendChild(row);d.appendChild(bar);po.appendChild(d);
      });
    }else{pollBox.style.display='none';}
    if(m.pinnedQuestion&&!m.blackout){
      qaBox.style.display='block';
      document.getElementById('qby').textContent='Pregunta de '+m.pinnedQuestion.author;
      document.getElementById('qtxt').textContent=m.pinnedQuestion.text;
    }else{qaBox.style.display='none';}
  }catch(e){}
}
tick();setInterval(tick,400);
</script>
</body></html>"""
    }

    private fun buildAudienceHtml(token: String): String {
        val safeK = JSONObject.quote(token)
        return """<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>LuminaSlide · Participación en Vivo</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;padding:16px 14px 40px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#090b0e;color:#f1f5f9}
  .wrap{max-width:480px;margin:0 auto;display:flex;flex-direction:column;gap:14px}
  header{background:#11141a;border:1px solid rgba(212,168,83,.35);border-radius:16px;padding:16px}
  header h1{margin:0;font-size:17px;color:#fff}
  header p{margin:4px 0 0;font-size:12px;color:#94a3b8}
  .card{background:#11141a;border:1px solid rgba(255,255,255,.09);border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:10px}
  .tag{font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#d4a853}
  h2{margin:0;font-size:15px;color:#f8fafc}
  .opt-btn{width:100%;text-align:left;background:#181c24;border:1px solid rgba(255,255,255,.1);color:#f1f5f9;border-radius:12px;padding:10px 12px;cursor:pointer;position:relative;overflow:hidden}
  .opt-btn.sel{border-color:#d4a853}
  .opt-fill{position:absolute;left:0;top:0;bottom:0;background:rgba(212,168,83,.22);z-index:0;transition:width .25s}
  .opt-txt{position:relative;z-index:1;display:flex;justify-content:space-between;font-size:13px;font-weight:600}
  input,textarea{width:100%;background:#090b0e;border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:10px 12px;color:#fff;font-size:13px;font-family:inherit;outline:none}
  textarea{min-height:80px;resize:vertical}
  .btn{background:#d4a853;color:#090b0e;border:0;border-radius:10px;padding:11px 14px;font-size:13px;font-weight:700;cursor:pointer;text-align:center;text-decoration:none;display:block}
  .btn-sec{background:#181c24;color:#7dd3fc;border:1px solid rgba(56,189,248,.4)}
  .msg{font-size:12px;color:#34d399;min-height:16px}
  .muted{font-size:12px;color:#64748b}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>LuminaSlide · Sala Interactiva</h1>
    <p id="sub">Conectado a la presentación en vivo</p>
  </header>

  <section class="card">
    <div class="tag">Encuesta en vivo</div>
    <h2 id="pq">Esperando encuesta del presentador...</h2>
    <div id="opts" style="display:flex;flex-direction:column;gap:8px"></div>
    <div class="msg" id="pmsg"></div>
  </section>

  <section class="card">
    <div class="tag">Buzón de preguntas (Q&amp;A)</div>
    <h2>Envía tu pregunta</h2>
    <input id="qa-name" maxlength="40" placeholder="Tu nombre (opcional)"/>
    <textarea id="qa-text" maxlength="280" placeholder="Escribe tu pregunta para el presentador..."></textarea>
    <button class="btn" onclick="sendQ()">Enviar pregunta</button>
    <div class="msg" id="qmsg"></div>
  </section>

  <section class="card">
    <div class="tag">Material descargable</div>
    <h2>Resumen PDF de la presentación</h2>
    <p class="muted" id="hstat">Disponible para guardar o imprimir desde tu navegador.</p>
    <a class="btn btn-sec" id="hlink" target="_blank">Abrir / Guardar resumen PDF</a>
  </section>
</div>
<script>
const K=$safeK;
const voterId=localStorage.getItem('ls_vid')||('v_'+Math.random().toString(36).slice(2,10));
localStorage.setItem('ls_vid',voterId);
let currentPollId='',myChoice=-1;
document.getElementById('hlink').href='/audience/handout?k='+encodeURIComponent(K);

function renderPoll(p){
  const pq=document.getElementById('pq'),box=document.getElementById('opts');
  if(!p){pq.textContent='No hay encuesta activa por ahora.';box.innerHTML='';return;}
  if(p.id!==currentPollId){currentPollId=p.id;myChoice=-1;}
  pq.textContent=p.question;
  const tot=p.counts.reduce((a,b)=>a+b,0);
  box.innerHTML='';
  p.options.forEach((opt,i)=>{
    const pct=tot>0?Math.round((p.counts[i]/tot)*100):0;
    const b=document.createElement('button');
    b.className='opt-btn'+(myChoice===i?' sel':'');
    b.disabled=!p.open;
    const fill=document.createElement('div');fill.className='opt-fill';fill.style.width=pct+'%';
    const txt=document.createElement('div');txt.className='opt-txt';
    const s1=document.createElement('span');s1.textContent=opt;
    const s2=document.createElement('span');s2.textContent=tot>0?(pct+'% ('+p.counts[i]+')'):'Votar';
    txt.appendChild(s1);txt.appendChild(s2);
    b.appendChild(fill);b.appendChild(txt);
    b.onclick=()=>vote(p.id,i);
    box.appendChild(b);
  });
}

async function vote(pollId,idx){
  try{
    const r=await fetch('/audience/vote?k='+encodeURIComponent(K),{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({pollId,optionIndex:idx,voterId})
    });
    const d=await r.json();
    if(r.ok&&d.poll){myChoice=idx;renderPoll(d.poll);document.getElementById('pmsg').textContent='¡Voto registrado!';}
  }catch(e){}
}

async function sendQ(){
  const author=document.getElementById('qa-name').value.trim();
  const text=document.getElementById('qa-text').value.trim();
  const msg=document.getElementById('qmsg');
  if(text.length<2){msg.textContent='Escribe una pregunta un poco más larga.';return;}
  try{
    const r=await fetch('/audience/question?k='+encodeURIComponent(K),{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({author,text})
    });
    if(r.ok){document.getElementById('qa-text').value='';msg.textContent='¡Pregunta enviada al presentador!';}
  }catch(e){msg.textContent='No se pudo enviar. Revisa tu conexión Wi-Fi.';}
}

async function pollState(){
  try{
    const r=await fetch('/audience/state?k='+encodeURIComponent(K),{cache:'no-store'});
    if(!r.ok) return;
    const s=await r.json();
    document.getElementById('sub').textContent='Lámina '+s.slideNumber+' / '+s.totalSlides+(s.title?(' · '+s.title):'');
    renderPoll(s.poll);
  }catch(e){}
}
pollState();setInterval(pollState,1800);
</script>
</body></html>"""
    }

    private fun parseQueryParam(query: String, key: String): String {
        if (query.isEmpty()) return ""
        for (pair in query.split('&')) {
            val eq = pair.indexOf('=')
            val k = if (eq >= 0) pair.substring(0, eq) else pair
            if (k == key) {
                val raw = if (eq >= 0) pair.substring(eq + 1) else ""
                return try {
                    URLDecoder.decode(raw, StandardCharsets.UTF_8.name())
                } catch (_: Throwable) {
                    raw
                }
            }
        }
        return ""
    }

    private fun sendResponse(sock: Socket, status: Int, reason: String, jsonBody: String) {
        sendBytesResponse(
            sock,
            status,
            reason,
            "application/json; charset=utf-8",
            jsonBody.toByteArray(StandardCharsets.UTF_8)
        )
    }

    private fun sendBytesResponse(
        sock: Socket,
        status: Int,
        reason: String,
        contentType: String,
        bytes: ByteArray,
    ) {
        val header = buildString {
            append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n")
            append("Content-Type: ").append(contentType).append("\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n")
            append("Access-Control-Allow-Headers: Content-Type\r\n")
            append("Cache-Control: no-store\r\n")
            append("Content-Length: ").append(bytes.size).append("\r\n")
            append("Connection: close\r\n\r\n")
        }.toByteArray(StandardCharsets.UTF_8)
        val out = sock.getOutputStream()
        out.write(header)
        out.write(bytes)
        out.flush()
    }

    companion object {
        const val DEFAULT_PORT = 18765
        private const val MAX_BODY_BYTES = 256 * 1024

        fun findLocalLanIpv4(): String? {
            return try {
                var preferred: String? = null
                var fallback: String? = null
                val interfaces = NetworkInterface.getNetworkInterfaces() ?: return null
                while (interfaces.hasMoreElements()) {
                    val nif = interfaces.nextElement()
                    if (!nif.isUp || nif.isLoopback) continue
                    val name = nif.name.lowercase(Locale.ROOT)
                    val isWifiOrHotspot =
                        name.startsWith("wlan") || name.startsWith("ap") || name.startsWith("swlan")
                    val addrs = nif.inetAddresses
                    while (addrs.hasMoreElements()) {
                        val addr = addrs.nextElement()
                        if (addr !is Inet4Address || addr.isLoopbackAddress) continue
                        val host = addr.hostAddress ?: continue
                        if (host.startsWith("169.254.")) continue
                        if (!LocalLanHttpClient.isPrivateLanIpv4(host)) continue
                        if (isWifiOrHotspot) {
                            preferred = host
                            break
                        } else if (fallback == null) {
                            fallback = host
                        }
                    }
                    if (preferred != null) break
                }
                preferred ?: fallback
            } catch (_: Throwable) {
                null
            }
        }
    }
}

object LocalLanHttpClient {
    fun isPrivateLanIpv4(ip: String): Boolean {
        val parts = ip.trim().split('.')
        if (parts.size != 4) return false
        val nums = parts.map { it.toIntOrNull() ?: return false }
        if (nums.any { it < 0 || it > 255 }) return false
        val (a, b) = nums
        return (a == 10) ||
            (a == 192 && b == 168) ||
            (a == 172 && b in 16..31) ||
            (a == 127 && nums[1] == 0 && nums[2] == 0 && nums[3] == 1)
    }

    fun request(
        method: String,
        ip: String,
        port: Int,
        path: String,
        body: String?,
    ): Pair<Int, String> {
        val cleanIp = ip.trim()
        if (!isPrivateLanIpv4(cleanIp)) {
            throw SecurityException("Solo se permiten direcciones IP locales de red Wi-Fi (LAN).")
        }
        if (port !in 1..65535) {
            throw IllegalArgumentException("Puerto inválido.")
        }
        val safePath = if (path.startsWith('/')) path else "/$path"
        val cleanMethod = method.uppercase(Locale.ROOT)
        val payloadBytes = if (!body.isNullOrEmpty() && cleanMethod == "POST") {
            body.toByteArray(StandardCharsets.UTF_8)
        } else {
            ByteArray(0)
        }

        Socket().use { sock ->
            sock.connect(InetSocketAddress(cleanIp, port), 4000)
            sock.soTimeout = 5000

            val reqHeader = buildString {
                append(cleanMethod).append(' ').append(safePath).append(" HTTP/1.1\r\n")
                append("Host: ").append(cleanIp).append(':').append(port).append("\r\n")
                append("Content-Type: application/json; charset=utf-8\r\n")
                append("Content-Length: ").append(payloadBytes.size).append("\r\n")
                append("Connection: close\r\n\r\n")
            }.toByteArray(StandardCharsets.UTF_8)

            val out = sock.getOutputStream()
            out.write(reqHeader)
            if (payloadBytes.isNotEmpty()) out.write(payloadBytes)
            out.flush()

            val raw = sock.getInputStream().readBytes()
            val text = String(raw, StandardCharsets.UTF_8)
            val splitIdx = text.indexOf("\r\n\r\n")
            if (splitIdx < 0) return Pair(0, "")
            val statusLine = text.substring(0, splitIdx).lineSequence().firstOrNull().orEmpty()
            val statusCode = statusLine.split(' ').getOrNull(1)?.toIntOrNull() ?: 0
            val respBody = text.substring(splitIdx + 4)
            return Pair(statusCode, respBody)
        }
    }
}

object NativeQrHelper {
    fun generateQrSvg(content: String): String {
        if (content.isBlank()) return ""
        return try {
            val hints = mapOf(
                EncodeHintType.MARGIN to 2,
                EncodeHintType.ERROR_CORRECTION to ErrorCorrectionLevel.M,
                EncodeHintType.CHARACTER_SET to "UTF-8",
            )
            val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, 0, 0, hints)
            val w = matrix.width
            val h = matrix.height
            val sb = StringBuilder(w * h * 8)
            sb.append("""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 $w $h" shape-rendering="crispEdges">""")
            sb.append("""<rect width="$w" height="$h" fill="#FFFFFF"/>""")
            sb.append("""<path fill="#090B0E" d="""")
            for (y in 0 until h) {
                for (x in 0 until w) {
                    if (matrix.get(x, y)) {
                        sb.append('M').append(x).append(',').append(y).append("h1v1h-1z")
                    }
                }
            }
            sb.append(""""/></svg>""")
            sb.toString()
        } catch (_: Throwable) {
            ""
        }
    }

    fun decodeQrFromJpegBase64(base64Jpeg: String): String {
        if (base64Jpeg.isBlank()) return ""
        return try {
            val stripped = base64Jpeg.substringAfter("base64,", base64Jpeg)
            val bytes = Base64.decode(stripped, Base64.DEFAULT)
            val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: return ""
            try {
                val w = bitmap.width
                val h = bitmap.height
                val pixels = IntArray(w * h)
                bitmap.getPixels(pixels, 0, w, 0, 0, w, h)
                val source = RGBLuminanceSource(w, h, pixels)
                val binaryBitmap = BinaryBitmap(HybridBinarizer(source))
                val hints = mapOf(
                    DecodeHintType.POSSIBLE_FORMATS to listOf(BarcodeFormat.QR_CODE),
                    DecodeHintType.TRY_HARDER to true,
                )
                MultiFormatReader().decode(binaryBitmap, hints).text.orEmpty()
            } finally {
                bitmap.recycle()
            }
        } catch (_: Throwable) {
            ""
        }
    }
}
