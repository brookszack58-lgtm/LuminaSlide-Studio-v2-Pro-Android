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

data class WifiHostInfo(
    val ok: Boolean,
    val ip: String = "",
    val port: Int = 0,
    val pin: String = "",
    val error: String? = null,
) {
    fun toJson(): String {
        return JSONObject().apply {
            put("ok", ok)
            if (ip.isNotEmpty()) put("ip", ip)
            if (port > 0) put("port", port)
            if (pin.isNotEmpty()) put("pin", pin)
            if (!error.isNullOrBlank()) put("error", error)
        }.toString()
    }
}

class LocalWifiSignalingServer {
    private var serverSocket: ServerSocket? = null
    private var acceptThread: Thread? = null
    @Volatile private var running = false
    @Volatile private var pinCode: String = ""
    @Volatile private var offerSdp: String? = null
    @Volatile private var answerSdp: String? = null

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
        serverSocket = socket
        pinCode = pin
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

        return WifiHostInfo(ok = true, ip = ip, port = socket.localPort, pin = pin)
    }

    fun setOffer(sdp: String) {
        offerSdp = sdp
        answerSdp = null
    }

    fun pollAnswer(): String = answerSdp ?: ""

    fun stop() {
        running = false
        try {
            serverSocket?.close()
        } catch (_: Throwable) {
        }
        serverSocket = null
        acceptThread = null
        offerSdp = null
        answerSdp = null
        pinCode = ""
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
        val bytes = jsonBody.toByteArray(StandardCharsets.UTF_8)
        val header = buildString {
            append("HTTP/1.1 ").append(status).append(' ').append(reason).append("\r\n")
            append("Content-Type: application/json; charset=utf-8\r\n")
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
