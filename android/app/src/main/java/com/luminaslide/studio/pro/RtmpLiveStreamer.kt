package com.luminaslide.studio.pro

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Rect
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.util.Base64
import android.view.Surface
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.IOException
import java.net.InetSocketAddress
import java.net.Socket
import java.net.URI
import java.nio.ByteBuffer
import java.security.SecureRandom
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import javax.net.ssl.SSLSocketFactory

/**
 * Pure-Kotlin RTMP 1.0 / RTMPS (TLS) live publisher with hardware MediaCodec H.264 + AAC-LC.
 * Zero external Maven dependencies. Supports YouTube Live, Facebook Live (RTMPS), Twitch, and custom servers.
 */
class RtmpLiveStreamer(
    private val onEvent: (JSONObject) -> Unit,
) {
    private data class ParsedRtmpUrl(
        val secure: Boolean,
        val host: String,
        val port: Int,
        val app: String,
        val tcUrl: String,
        val fullUrl: String,
    )

    private val running = AtomicBoolean(false)
    private val bytesSent = AtomicLong(0L)
    private val framesEncoded = AtomicLong(0L)
    private val droppedFrames = AtomicLong(0L)

    @Volatile private var status: String = "idle" // idle | connecting | live | error | stopped
    @Volatile private var lastError: String = ""
    @Volatile private var startTimeMs: Long = 0L
    @Volatile private var targetBitrateKbps: Int = 3500
    @Volatile private var targetFps: Int = 30
    @Volatile private var width: Int = 1280
    @Volatile private var height: Int = 720
    @Volatile private var currentFps: Double = 0.0
    @Volatile private var currentBitrateKbps: Int = 0
    @Volatile private var platformLabel: String = ""

    private var socket: Socket? = null
    private var input: DataInputStream? = null
    private var output: BufferedOutputStream? = null
    private val writeLock = Any()

    private var videoEncoder: MediaCodec? = null
    private var videoInputSurface: Surface? = null
    private var audioEncoder: MediaCodec? = null
    private var streamKey: String = ""
    private var streamId: Int = 1
    private var avcSeqSent = false
    private var aacSeqSent = false
    private var spsBytes: ByteArray? = null
    private var ppsBytes: ByteArray? = null

    private val videoFrameQueue = ArrayBlockingQueue<ByteArray>(3)
    private val audioPcmQueue = ArrayBlockingQueue<ByteArray>(48)

    private var mainThread: Thread? = null
    private var videoFeedThread: Thread? = null
    private var audioFeedThread: Thread? = null

    private var basePtsUs: Long = 0L
    private var audioSampleCursor: Long = 0L
    @Volatile private var serverChunkSize: Int = 128
    private var lastTelemetryMs: Long = 0L
    private var lastTelemetryBytes: Long = 0L
    private var lastTelemetryFrames: Long = 0L

    fun start(
        url: String,
        key: String,
        width: Int,
        height: Int,
        fps: Int,
        bitrateKbps: Int,
        audioBitrateKbps: Int,
        platform: String,
    ): JSONObject {
        stop()

        val cleanUrl = url.trim()
        val cleanKey = key.trim()
        val parsed = parseRtmpUrl(cleanUrl)
        if (parsed == null) {
            setError("URL RTMP/RTMPS inválida. Usa rtmp:// o rtmps://")
            return getStatusJsonObj()
        }
        if (cleanKey.isEmpty()) {
            setError("Ingresa la clave de transmisión (Stream Key).")
            return getStatusJsonObj()
        }

        this.streamKey = cleanKey
        this.width = (width.coerceIn(360, 1920) / 2) * 2
        this.height = (height.coerceIn(360, 1920) / 2) * 2
        this.targetFps = fps.coerceIn(15, 30)
        this.targetBitrateKbps = bitrateKbps.coerceIn(800, 8000)
        this.platformLabel = platform
        this.lastError = ""
        this.bytesSent.set(0L)
        this.framesEncoded.set(0L)
        this.droppedFrames.set(0L)
        this.currentBitrateKbps = 0
        this.currentFps = 0.0
        this.avcSeqSent = false
        this.aacSeqSent = false
        this.spsBytes = null
        this.ppsBytes = null
        this.audioSampleCursor = 0L
        this.serverChunkSize = 128
        this.videoFrameQueue.clear()
        this.audioPcmQueue.clear()

        status = "connecting"
        running.set(true)
        emitStatus()

        val safeAudioKbps = audioBitrateKbps.coerceIn(64, 192)
        mainThread = Thread({
            runStreamingSession(parsed, safeAudioKbps)
        }, "LuminaRtmpMain").apply {
            isDaemon = true
            start()
        }

        return getStatusJsonObj()
    }

    fun pushVideoFrameBase64(base64Jpeg: String) {
        if (!running.get() || status != "live" || base64Jpeg.isBlank()) return
        val stripped = base64Jpeg.substringAfter("base64,", base64Jpeg)
        val bytes = try {
            Base64.decode(stripped, Base64.DEFAULT)
        } catch (_: Throwable) {
            return
        }
        if (bytes.isEmpty()) return
        if (!videoFrameQueue.offer(bytes)) {
            videoFrameQueue.poll()
            droppedFrames.incrementAndGet()
            videoFrameQueue.offer(bytes)
        }
    }

    fun pushAudioPcmBase64(base64Pcm16: String) {
        if (!running.get() || status != "live" || base64Pcm16.isBlank()) return
        val bytes = try {
            Base64.decode(base64Pcm16, Base64.DEFAULT)
        } catch (_: Throwable) {
            return
        }
        if (bytes.isEmpty()) return
        if (!audioPcmQueue.offer(bytes)) {
            audioPcmQueue.poll()
            audioPcmQueue.offer(bytes)
        }
    }

    fun stop() {
        val wasRunning = running.getAndSet(false)
        if (!wasRunning && status == "idle") return

        try {
            socket?.close()
        } catch (_: Throwable) {
        }
        mainThread?.interrupt()
        videoFeedThread?.interrupt()
        audioFeedThread?.interrupt()

        releaseEncoders()
        try {
            socket?.close()
        } catch (_: Throwable) {
        }
        socket = null
        input = null
        output = null
        videoFrameQueue.clear()
        audioPcmQueue.clear()

        if (status != "error") {
            status = "stopped"
        }
        currentBitrateKbps = 0
        currentFps = 0.0
        emitStatus()
    }

    fun release() {
        stop()
    }

    fun getStatusJson(): String = getStatusJsonObj().toString()

    private fun getStatusJsonObj(): JSONObject {
        val elapsedSec = if (startTimeMs > 0L && status == "live") {
            ((System.currentTimeMillis() - startTimeMs) / 1000L).coerceAtLeast(0L)
        } else {
            0L
        }
        return JSONObject().apply {
            put("status", status)
            put("platform", platformLabel)
            put("width", width)
            put("height", height)
            put("targetFps", targetFps)
            put("targetBitrateKbps", targetBitrateKbps)
            put("bitrateKbps", currentBitrateKbps)
            put("fps", Math.round(currentFps * 10.0) / 10.0)
            put("droppedFrames", droppedFrames.get())
            put("bytesSent", bytesSent.get())
            put("elapsedSec", elapsedSec)
            put("error", lastError)
        }
    }

    private fun setError(message: String) {
        lastError = message
        status = "error"
        emitStatus()
    }

    private fun emitStatus() {
        try {
            onEvent(getStatusJsonObj())
        } catch (_: Throwable) {
        }
    }

    private fun runStreamingSession(parsed: ParsedRtmpUrl, audioBitrateKbps: Int) {
        try {
            val rawSocket = Socket()
            rawSocket.tcpNoDelay = true
            rawSocket.soTimeout = 15000
            rawSocket.connect(InetSocketAddress(parsed.host, parsed.port), 12000)

            val activeSocket: Socket = if (parsed.secure) {
                val sf = SSLSocketFactory.getDefault() as SSLSocketFactory
                val ssl = sf.createSocket(rawSocket, parsed.host, parsed.port, true)
                ssl.soTimeout = 15000
                ssl
            } else {
                rawSocket
            }

            socket = activeSocket
            input = DataInputStream(BufferedInputStream(activeSocket.getInputStream()))
            output = BufferedOutputStream(activeSocket.getOutputStream())

            performHandshake()
            sendChunkSize(4096)
            sendConnect(parsed.app, parsed.tcUrl)
            awaitTransactionResponse()
            sendAmf0Command(0x14, 0, "releaseStream", 2.0, null, arrayOf(streamKey))
            sendAmf0Command(0x14, 0, "FCPublish", 3.0, null, arrayOf(streamKey))
            sendAmf0Command(0x14, 0, "createStream", 4.0, null, emptyArray())
            val sid = awaitCreateStreamResponse()
            streamId = if (sid > 0) sid else 1
            sendAmf0Command(0x14, streamId, "publish", 0.0, null, arrayOf(streamKey, "live"))
            Thread.sleep(200)
            sendSetDataFrameMetaData(audioBitrateKbps)

            setupEncoders(audioBitrateKbps)
            basePtsUs = System.nanoTime() / 1000L
            startTimeMs = System.currentTimeMillis()
            lastTelemetryMs = startTimeMs
            lastTelemetryBytes = 0L
            lastTelemetryFrames = 0L

            status = "live"
            emitStatus()

            startFeedThreads()

            val videoInfo = MediaCodec.BufferInfo()
            val audioInfo = MediaCodec.BufferInfo()

            while (running.get()) {
                drainVideoEncoder(videoInfo)
                drainAudioEncoder(audioInfo)
                updateTelemetryIfDue()
                Thread.sleep(8)
            }
        } catch (t: Throwable) {
            if (running.get()) {
                setError(t.localizedMessage ?: "Error en transmisión RTMP/RTMPS.")
            }
        } finally {
            running.set(false)
            releaseEncoders()
            try {
                socket?.close()
            } catch (_: Throwable) {
            }
            socket = null
        }
    }

    private fun setupEncoders(audioBitrateKbps: Int) {
        val vFmt = MediaFormat.createVideoFormat(MediaFormat.MIMETYPE_VIDEO_AVC, width, height).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE, targetBitrateKbps * 1000)
            setInteger(MediaFormat.KEY_FRAME_RATE, targetFps)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2)
        }
        val vEnc = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_VIDEO_AVC)
        vEnc.configure(vFmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        videoInputSurface = vEnc.createInputSurface()
        vEnc.start()
        videoEncoder = vEnc

        val aFmt = MediaFormat.createAudioFormat(MediaFormat.MIMETYPE_AUDIO_AAC, 44100, 1).apply {
            setInteger(MediaFormat.KEY_AAC_PROFILE, MediaCodecInfo.CodecProfileLevel.AACObjectLC)
            setInteger(MediaFormat.KEY_BIT_RATE, audioBitrateKbps * 1000)
            setInteger(MediaFormat.KEY_MAX_INPUT_SIZE, 16384)
        }
        val aEnc = MediaCodec.createEncoderByType(MediaFormat.MIMETYPE_AUDIO_AAC)
        aEnc.configure(aFmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        aEnc.start()
        audioEncoder = aEnc
    }

    private fun releaseEncoders() {
        try {
            videoEncoder?.stop()
        } catch (_: Throwable) {
        }
        try {
            videoEncoder?.release()
        } catch (_: Throwable) {
        }
        videoEncoder = null

        try {
            videoInputSurface?.release()
        } catch (_: Throwable) {
        }
        videoInputSurface = null

        try {
            audioEncoder?.stop()
        } catch (_: Throwable) {
        }
        try {
            audioEncoder?.release()
        } catch (_: Throwable) {
        }
        audioEncoder = null
    }

    private fun startFeedThreads() {
        videoFeedThread = Thread({
            var lastBmp: Bitmap? = null
            val dstRect = Rect(0, 0, width, height)
            val intervalMs = (1000L / targetFps).coerceAtLeast(25L)

            while (running.get()) {
                val loopStart = System.currentTimeMillis()
                val nextBytes = videoFrameQueue.poll()
                if (nextBytes != null) {
                    val decoded = try {
                        BitmapFactory.decodeByteArray(nextBytes, 0, nextBytes.size)
                    } catch (_: Throwable) {
                        null
                    }
                    if (decoded != null) {
                        lastBmp?.recycle()
                        lastBmp = decoded
                    }
                }

                val surface = videoInputSurface
                if (surface != null && surface.isValid) {
                    var canvas: Canvas? = null
                    try {
                        canvas = surface.lockCanvas(null)
                        canvas.drawColor(Color.BLACK)
                        val bmp = lastBmp
                        if (bmp != null && !bmp.isRecycled) {
                            canvas.drawBitmap(bmp, null, dstRect, null)
                        }
                    } catch (_: Throwable) {
                    } finally {
                        if (canvas != null) {
                            try {
                                surface.unlockCanvasAndPost(canvas)
                            } catch (_: Throwable) {
                            }
                        }
                    }
                }

                val spent = System.currentTimeMillis() - loopStart
                val sleepMs = (intervalMs - spent).coerceAtLeast(4L)
                try {
                    Thread.sleep(sleepMs)
                } catch (_: InterruptedException) {
                    break
                }
            }
            lastBmp?.recycle()
        }, "LuminaRtmpVideoFeed").apply {
            isDaemon = true
            start()
        }

        audioFeedThread = Thread({
            val silence = ByteArray(2048)
            while (running.get()) {
                val enc = audioEncoder ?: break
                val pcm = audioPcmQueue.poll() ?: silence
                val inIdx = try {
                    enc.dequeueInputBuffer(10000L)
                } catch (_: Throwable) {
                    -1
                }
                if (inIdx >= 0) {
                    val buf = enc.getInputBuffer(inIdx)
                    if (buf != null) {
                        buf.clear()
                        val copyLen = pcm.size.coerceAtMost(buf.remaining())
                        buf.put(pcm, 0, copyLen)
                        val ptsUs = (audioSampleCursor * 1_000_000L) / 44100L
                        val sampleCount = (copyLen / 2).toLong()
                        audioSampleCursor += sampleCount
                        try {
                            enc.queueInputBuffer(inIdx, 0, copyLen, ptsUs, 0)
                        } catch (_: Throwable) {
                        }
                    }
                }
                if (audioPcmQueue.isEmpty()) {
                    try {
                        Thread.sleep(16L)
                    } catch (_: InterruptedException) {
                        break
                    }
                }
            }
        }, "LuminaRtmpAudioFeed").apply {
            isDaemon = true
            start()
        }
    }

    private fun drainVideoEncoder(info: MediaCodec.BufferInfo) {
        val enc = videoEncoder ?: return
        while (running.get()) {
            val idx = try {
                enc.dequeueOutputBuffer(info, 0L)
            } catch (_: Throwable) {
                return
            }
            if (idx == MediaCodec.INFO_TRY_AGAIN_LATER) break
            if (idx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                val fmt = enc.outputFormat
                val csd0 = fmt.getByteBuffer("csd-0")
                val csd1 = fmt.getByteBuffer("csd-1")
                if (csd0 != null && csd1 != null) {
                    spsBytes = stripStartCode(byteBufferToBytes(csd0))
                    ppsBytes = stripStartCode(byteBufferToBytes(csd1))
                    sendAvcSequenceHeader()
                }
                continue
            }
            if (idx < 0) continue

            val outBuf = enc.getOutputBuffer(idx)
            if (outBuf != null && info.size > 0) {
                outBuf.position(info.offset)
                outBuf.limit(info.offset + info.size)
                val raw = ByteArray(info.size)
                outBuf.get(raw)

                if ((info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) {
                    parseSpsPpsFromAnnexB(raw)
                    sendAvcSequenceHeader()
                } else {
                    if (!avcSeqSent && spsBytes != null && ppsBytes != null) {
                        sendAvcSequenceHeader()
                    }
                    if (avcSeqSent) {
                        val isKey = (info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0
                        val tsMs = ((info.presentationTimeUs - basePtsUs) / 1000L).coerceAtLeast(0L).toInt()
                        sendAvcVideoFrame(raw, isKey, tsMs)
                        framesEncoded.incrementAndGet()
                    }
                }
            }
            try {
                enc.releaseOutputBuffer(idx, false)
            } catch (_: Throwable) {
                break
            }
        }
    }

    private fun drainAudioEncoder(info: MediaCodec.BufferInfo) {
        val enc = audioEncoder ?: return
        while (running.get()) {
            val idx = try {
                enc.dequeueOutputBuffer(info, 0L)
            } catch (_: Throwable) {
                return
            }
            if (idx == MediaCodec.INFO_TRY_AGAIN_LATER) break
            if (idx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                val csd0 = enc.outputFormat.getByteBuffer("csd-0")
                if (csd0 != null) {
                    sendAacSequenceHeader(byteBufferToBytes(csd0))
                }
                continue
            }
            if (idx < 0) continue

            val outBuf = enc.getOutputBuffer(idx)
            if (outBuf != null && info.size > 0) {
                outBuf.position(info.offset)
                outBuf.limit(info.offset + info.size)
                val raw = ByteArray(info.size)
                outBuf.get(raw)

                if ((info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0) {
                    sendAacSequenceHeader(raw)
                } else if (aacSeqSent) {
                    val tsMs = (info.presentationTimeUs / 1000L).coerceAtLeast(0L).toInt()
                    sendAacFrame(raw, tsMs)
                }
            }
            try {
                enc.releaseOutputBuffer(idx, false)
            } catch (_: Throwable) {
                break
            }
        }
    }

    private fun updateTelemetryIfDue() {
        val now = System.currentTimeMillis()
        val dtMs = now - lastTelemetryMs
        if (dtMs < 1000L) return
        val totalB = bytesSent.get()
        val totalF = framesEncoded.get()
        val deltaB = (totalB - lastTelemetryBytes).coerceAtLeast(0L)
        val deltaF = (totalF - lastTelemetryFrames).coerceAtLeast(0L)
        currentBitrateKbps = ((deltaB * 8.0) / dtMs).toInt()
        currentFps = (deltaF * 1000.0) / dtMs
        lastTelemetryMs = now
        lastTelemetryBytes = totalB
        lastTelemetryFrames = totalF
        emitStatus()
    }

    // ---------- RTMP Handshake & Packet Helpers ----------

    private fun performHandshake() {
        val out = output ?: throw IOException("Socket no inicializado.")
        val inp = input ?: throw IOException("Socket no inicializado.")
        val rng = SecureRandom()

        val c1 = ByteArray(1536)
        rng.nextBytes(c1)
        c1[0] = 0; c1[1] = 0; c1[2] = 0; c1[3] = 0
        c1[4] = 0; c1[5] = 0; c1[6] = 0; c1[7] = 0

        synchronized(writeLock) {
            out.write(0x03) // C0
            out.write(c1)   // C1
            out.flush()
        }

        val s0 = inp.readUnsignedByte()
        if (s0 != 0x03) throw IOException("Versión RTMP no compatible ($s0).")
        val s1 = ByteArray(1536)
        inp.readFully(s1)
        val s2 = ByteArray(1536)
        inp.readFully(s2)

        synchronized(writeLock) {
            out.write(s1) // C2 echoes S1
            out.flush()
        }
    }

    private fun sendChunkSize(chunkSize: Int) {
        val payload = ByteArray(4)
        payload[0] = ((chunkSize shr 24) and 0x7F).toByte()
        payload[1] = ((chunkSize shr 16) and 0xFF).toByte()
        payload[2] = ((chunkSize shr 8) and 0xFF).toByte()
        payload[3] = (chunkSize and 0xFF).toByte()
        writeRtmpMessage(csId = 2, timestampMs = 0, msgType = 0x01, msgStreamId = 0, payload = payload)
    }

    private fun sendConnect(app: String, tcUrl: String) {
        val baos = ByteArrayOutputStream()
        writeAmfString(baos, "connect")
        writeAmfNumber(baos, 1.0)
        baos.write(0x03) // AMF0 object start
        writeAmfObjString(baos, "app", app)
        writeAmfObjString(baos, "type", "nonprivate")
        writeAmfObjString(baos, "flashVer", "FMLE/3.0")
        writeAmfObjString(baos, "tcUrl", tcUrl)
        writeAmfObjNumber(baos, "fpad", 0.0)
        writeAmfObjNumber(baos, "audioCodecs", 1024.0)
        writeAmfObjNumber(baos, "videoCodecs", 128.0)
        writeAmfObjEnd(baos)
        writeRtmpMessage(csId = 3, timestampMs = 0, msgType = 0x14, msgStreamId = 0, payload = baos.toByteArray())
    }

    private fun sendAmf0Command(
        msgType: Int,
        msgStreamId: Int,
        command: String,
        txId: Double,
        cmdObj: String?,
        args: Array<String>,
    ) {
        val baos = ByteArrayOutputStream()
        writeAmfString(baos, command)
        writeAmfNumber(baos, txId)
        if (cmdObj == null) baos.write(0x05) else writeAmfString(baos, cmdObj)
        for (a in args) writeAmfString(baos, a)
        writeRtmpMessage(csId = 3, timestampMs = 0, msgType = msgType, msgStreamId = msgStreamId, payload = baos.toByteArray())
    }

    private fun sendSetDataFrameMetaData(audioBitrateKbps: Int) {
        val baos = ByteArrayOutputStream()
        writeAmfString(baos, "@setDataFrame")
        writeAmfString(baos, "onMetaData")
        baos.write(0x08) // ECMA array
        baos.write(byteArrayOf(0, 0, 0, 10))
        writeAmfObjNumber(baos, "width", width.toDouble())
        writeAmfObjNumber(baos, "height", height.toDouble())
        writeAmfObjNumber(baos, "framerate", targetFps.toDouble())
        writeAmfObjNumber(baos, "videodatarate", targetBitrateKbps.toDouble())
        writeAmfObjNumber(baos, "videocodecid", 7.0) // AVC
        writeAmfObjNumber(baos, "audiosamplerate", 44100.0)
        writeAmfObjNumber(baos, "audiosamplesize", 16.0)
        writeAmfObjNumber(baos, "audiodatarate", audioBitrateKbps.toDouble())
        writeAmfObjNumber(baos, "audiocodecid", 10.0) // AAC
        writeAmfObjBoolean(baos, "stereo", false)
        writeAmfObjEnd(baos)
        writeRtmpMessage(csId = 4, timestampMs = 0, msgType = 0x12, msgStreamId = streamId, payload = baos.toByteArray())
    }

    private fun sendAvcSequenceHeader() {
        val sps = spsBytes ?: return
        val pps = ppsBytes ?: return
        if (sps.size < 4 || pps.isEmpty()) return

        val baos = ByteArrayOutputStream()
        baos.write(0x17) // keyframe + AVC
        baos.write(0x00) // AVC sequence header
        baos.write(0x00); baos.write(0x00); baos.write(0x00) // composition time
        // AVCDecoderConfigurationRecord
        baos.write(0x01)
        baos.write(sps[1].toInt() and 0xFF)
        baos.write(sps[2].toInt() and 0xFF)
        baos.write(sps[3].toInt() and 0xFF)
        baos.write(0xFF) // 4-byte NAL length minus 1
        baos.write(0xE1) // 1 SPS
        baos.write((sps.size shr 8) and 0xFF)
        baos.write(sps.size and 0xFF)
        baos.write(sps)
        baos.write(0x01) // 1 PPS
        baos.write((pps.size shr 8) and 0xFF)
        baos.write(pps.size and 0xFF)
        baos.write(pps)

        writeRtmpMessage(csId = 6, timestampMs = 0, msgType = 0x09, msgStreamId = streamId, payload = baos.toByteArray())
        avcSeqSent = true
    }

    private fun sendAvcVideoFrame(annexB: ByteArray, isKeyFrame: Boolean, tsMs: Int) {
        val nals = splitAnnexBNals(annexB)
        if (nals.isEmpty()) return
        val baos = ByteArrayOutputStream(annexB.size + 16)
        baos.write(if (isKeyFrame) 0x17 else 0x27)
        baos.write(0x01) // AVC NALU
        baos.write(0x00); baos.write(0x00); baos.write(0x00)
        for (nal in nals) {
            if (nal.isEmpty()) continue
            val len = nal.size
            baos.write((len shr 24) and 0xFF)
            baos.write((len shr 16) and 0xFF)
            baos.write((len shr 8) and 0xFF)
            baos.write(len and 0xFF)
            baos.write(nal)
        }
        writeRtmpMessage(csId = 6, timestampMs = tsMs, msgType = 0x09, msgStreamId = streamId, payload = baos.toByteArray())
    }

    private fun sendAacSequenceHeader(asc: ByteArray) {
        val baos = ByteArrayOutputStream(asc.size + 4)
        baos.write(0xAE) // AAC, 44kHz, 16-bit, Mono
        baos.write(0x00) // AAC sequence header
        baos.write(asc)
        writeRtmpMessage(csId = 4, timestampMs = 0, msgType = 0x08, msgStreamId = streamId, payload = baos.toByteArray())
        aacSeqSent = true
    }

    private fun sendAacFrame(rawAac: ByteArray, tsMs: Int) {
        val baos = ByteArrayOutputStream(rawAac.size + 2)
        baos.write(0xAE)
        baos.write(0x01) // AAC raw
        baos.write(rawAac)
        writeRtmpMessage(csId = 4, timestampMs = tsMs, msgType = 0x08, msgStreamId = streamId, payload = baos.toByteArray())
    }

    private fun writeRtmpMessage(
        csId: Int,
        timestampMs: Int,
        msgType: Int,
        msgStreamId: Int,
        payload: ByteArray,
    ) {
        val out = output ?: throw IOException("Conexión RTMP cerrada.")
        val chunkSize = 4096
        val len = payload.size
        val ts = timestampMs.coerceAtLeast(0)
        val tsField = if (ts >= 0xFFFFFF) 0xFFFFFF else ts

        synchronized(writeLock) {
            // Chunk Basic Header (fmt 0)
            out.write(csId and 0x3F)
            // Message Header (11 bytes)
            out.write((tsField shr 16) and 0xFF)
            out.write((tsField shr 8) and 0xFF)
            out.write(tsField and 0xFF)
            out.write((len shr 16) and 0xFF)
            out.write((len shr 8) and 0xFF)
            out.write(len and 0xFF)
            out.write(msgType and 0xFF)
            // msgStreamId little-endian
            out.write(msgStreamId and 0xFF)
            out.write((msgStreamId shr 8) and 0xFF)
            out.write((msgStreamId shr 16) and 0xFF)
            out.write((msgStreamId shr 24) and 0xFF)

            if (tsField == 0xFFFFFF) {
                out.write((ts shr 24) and 0xFF)
                out.write((ts shr 16) and 0xFF)
                out.write((ts shr 8) and 0xFF)
                out.write(ts and 0xFF)
            }

            var offset = 0
            while (offset < len) {
                val part = (len - offset).coerceAtMost(chunkSize)
                out.write(payload, offset, part)
                offset += part
                if (offset < len) {
                    out.write(0xC0 or (csId and 0x3F)) // fmt 3 continuation
                }
            }
            out.flush()
            bytesSent.addAndGet((len + 12).toLong())
        }
    }

    private fun awaitTransactionResponse() {
        val inp = input ?: return
        val deadline = System.currentTimeMillis() + 6000L
        while (System.currentTimeMillis() < deadline && running.get()) {
            val b0 = inp.readUnsignedByte()
            val fmt = (b0 shr 6) and 0x03
            val msgLen = readNextRtmpHeader(inp, fmt)
            if (msgLen < 0) continue
            val payload = readChunkedPayload(inp, msgLen, serverChunkSize)
            if (payload.isNotEmpty() && msgLen == 4) {
                val candidate = ((payload[0].toInt() and 0x7F) shl 24) or
                    ((payload[1].toInt() and 0xFF) shl 16) or
                    ((payload[2].toInt() and 0xFF) shl 8) or
                    (payload[3].toInt() and 0xFF)
                if (candidate in 128..65536) serverChunkSize = candidate
            }
            val text = String(payload, Charsets.ISO_8859_1)
            if (text.contains("_result")) return
            if (text.contains("_error")) throw IOException("El servidor RTMP rechazó la conexión.")
        }
    }

    private fun awaitCreateStreamResponse(): Int {
        val inp = input ?: return 1
        val deadline = System.currentTimeMillis() + 5000L
        while (System.currentTimeMillis() < deadline && running.get()) {
            val b0 = inp.readUnsignedByte()
            val fmt = (b0 shr 6) and 0x03
            val msgLen = readNextRtmpHeader(inp, fmt)
            if (msgLen < 0) continue
            val payload = readChunkedPayload(inp, msgLen, serverChunkSize)
            if (payload.isNotEmpty() && msgLen == 4) {
                val candidate = ((payload[0].toInt() and 0x7F) shl 24) or
                    ((payload[1].toInt() and 0xFF) shl 16) or
                    ((payload[2].toInt() and 0xFF) shl 8) or
                    (payload[3].toInt() and 0xFF)
                if (candidate in 128..65536) serverChunkSize = candidate
            }
            val text = String(payload, Charsets.ISO_8859_1)
            if (text.contains("_result") && payload.size >= 9) {
                // Parse trailing AMF0 double (stream id)
                val lastIdx = payload.size - 9
                if (payload[lastIdx] == 0x00.toByte()) {
                    var bits = 0L
                    for (i in 1..8) {
                        bits = (bits shl 8) or (payload[lastIdx + i].toLong() and 0xFFL)
                    }
                    val d = java.lang.Double.longBitsToDouble(bits)
                    if (d >= 1.0 && d < 100.0) return d.toInt()
                }
                return 1
            }
        }
        return 1
    }

    private fun readNextRtmpHeader(inp: DataInputStream, fmt: Int): Int {
        val headerSize = when (fmt) {
            0 -> 11
            1 -> 7
            2 -> 3
            else -> 0
        }
        if (headerSize == 0) return -1
        val h = ByteArray(headerSize)
        inp.readFully(h)
        return if (headerSize >= 7) {
            ((h[3].toInt() and 0xFF) shl 16) or
                ((h[4].toInt() and 0xFF) shl 8) or
                (h[5].toInt() and 0xFF)
        } else {
            -1
        }
    }

    private fun readChunkedPayload(inp: DataInputStream, totalLen: Int, chunkSize: Int): ByteArray {
        val safeLen = totalLen.coerceIn(0, 65536)
        val out = ByteArray(safeLen)
        var read = 0
        while (read < safeLen) {
            val part = (safeLen - read).coerceAtMost(chunkSize)
            inp.readFully(out, read, part)
            read += part
            if (read < safeLen) {
                inp.readUnsignedByte() // continuation header
            }
        }
        return out
    }

    private fun writeAmfString(out: ByteArrayOutputStream, value: String) {
        val bytes = value.toByteArray(Charsets.UTF_8)
        out.write(0x02)
        out.write((bytes.size shr 8) and 0xFF)
        out.write(bytes.size and 0xFF)
        out.write(bytes)
    }

    private fun writeAmfNumber(out: ByteArrayOutputStream, value: Double) {
        out.write(0x00)
        val bits = java.lang.Double.doubleToRawLongBits(value)
        for (shift in 56 downTo 0 step 8) {
            out.write(((bits shr shift) and 0xFFL).toInt())
        }
    }

    private fun writeAmfObjString(out: ByteArrayOutputStream, key: String, value: String) {
        val kb = key.toByteArray(Charsets.UTF_8)
        out.write((kb.size shr 8) and 0xFF)
        out.write(kb.size and 0xFF)
        out.write(kb)
        writeAmfString(out, value)
    }

    private fun writeAmfObjNumber(out: ByteArrayOutputStream, key: String, value: Double) {
        val kb = key.toByteArray(Charsets.UTF_8)
        out.write((kb.size shr 8) and 0xFF)
        out.write(kb.size and 0xFF)
        out.write(kb)
        writeAmfNumber(out, value)
    }

    private fun writeAmfObjBoolean(out: ByteArrayOutputStream, key: String, value: Boolean) {
        val kb = key.toByteArray(Charsets.UTF_8)
        out.write((kb.size shr 8) and 0xFF)
        out.write(kb.size and 0xFF)
        out.write(kb)
        out.write(0x01)
        out.write(if (value) 1 else 0)
    }

    private fun writeAmfObjEnd(out: ByteArrayOutputStream) {
        out.write(0x00); out.write(0x00); out.write(0x09)
    }

    private fun parseRtmpUrl(raw: String): ParsedRtmpUrl? {
        return try {
            val uri = URI(raw)
            val scheme = (uri.scheme ?: "").lowercase()
            if (scheme != "rtmp" && scheme != "rtmps") return null
            val secure = scheme == "rtmps"
            val host = uri.host ?: return null
            val port = if (uri.port > 0) uri.port else if (secure) 443 else 1935
            val app = (uri.path ?: "").trim('/').ifBlank { "live" }
            val tcUrl = "$scheme://$host${if (uri.port > 0) ":$port" else ""}/$app"
            ParsedRtmpUrl(secure, host, port, app, tcUrl, raw)
        } catch (_: Throwable) {
            null
        }
    }

    private fun byteBufferToBytes(bb: ByteBuffer): ByteArray {
        val dup = bb.duplicate()
        val arr = ByteArray(dup.remaining())
        dup.get(arr)
        return arr
    }

    private fun stripStartCode(bytes: ByteArray): ByteArray {
        if (bytes.size >= 4 && bytes[0] == 0.toByte() && bytes[1] == 0.toByte() && bytes[2] == 0.toByte() && bytes[3] == 1.toByte()) {
            return bytes.copyOfRange(4, bytes.size)
        }
        if (bytes.size >= 3 && bytes[0] == 0.toByte() && bytes[1] == 0.toByte() && bytes[2] == 1.toByte()) {
            return bytes.copyOfRange(3, bytes.size)
        }
        return bytes
    }

    private fun splitAnnexBNals(data: ByteArray): List<ByteArray> {
        val out = ArrayList<ByteArray>()
        var i = 0
        var nalStart = -1
        while (i < data.size - 2) {
            val isFourByte = i + 3 < data.size &&
                data[i] == 0.toByte() && data[i + 1] == 0.toByte() &&
                data[i + 2] == 0.toByte() && data[i + 3] == 1.toByte()
            val isThreeByte = data[i] == 0.toByte() && data[i + 1] == 0.toByte() && data[i + 2] == 1.toByte()
            if (isFourByte || isThreeByte) {
                if (nalStart >= 0 && i > nalStart) {
                    out.add(data.copyOfRange(nalStart, i))
                }
                i += if (isFourByte) 4 else 3
                nalStart = i
            } else {
                i++
            }
        }
        if (nalStart >= 0 && nalStart < data.size) {
            out.add(data.copyOfRange(nalStart, data.size))
        }
        if (out.isEmpty() && data.isNotEmpty()) {
            out.add(data)
        }
        return out
    }

    private fun parseSpsPpsFromAnnexB(data: ByteArray) {
        val nals = splitAnnexBNals(data)
        for (nal in nals) {
            if (nal.isEmpty()) continue
            val nalType = nal[0].toInt() and 0x1F
            if (nalType == 7) spsBytes = nal
            else if (nalType == 8) ppsBytes = nal
        }
    }
}
