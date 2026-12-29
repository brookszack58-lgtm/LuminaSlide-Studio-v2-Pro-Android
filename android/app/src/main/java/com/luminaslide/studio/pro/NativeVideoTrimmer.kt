package com.luminaslide.studio.pro

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import java.io.File
import java.nio.ByteBuffer

/**
 * Lossless stream-copy video trimmer powered by Android MediaExtractor + MediaMuxer.
 * Trims MP4 or WebM recordings between [startMs] and [endMs] without re-encoding.
 */
object NativeVideoTrimmer {
    fun trim(
        inputFile: File,
        outputFile: File,
        startMs: Long,
        endMs: Long,
        mimeType: String,
    ): Boolean {
        if (!inputFile.exists() || inputFile.length() <= 0L) return false
        if (endMs <= startMs + 200L) return false

        val extractor = MediaExtractor()
        var muxer: MediaMuxer? = null
        var muxerStarted = false

        try {
            extractor.setDataSource(inputFile.absolutePath)
            val isWebm = mimeType.contains("webm", ignoreCase = true) ||
                inputFile.name.endsWith(".webm", ignoreCase = true)
            val outputFormat = if (isWebm) {
                MediaMuxer.OutputFormat.MUXER_OUTPUT_WEBM
            } else {
                MediaMuxer.OutputFormat.MUXER_OUTPUT_MPEG_4
            }

            if (outputFile.exists()) outputFile.delete()
            muxer = MediaMuxer(outputFile.absolutePath, outputFormat)

            val trackMap = HashMap<Int, Int>()
            val lastPtsMap = HashMap<Int, Long>()
            var videoTrackIdx = -1
            var maxBufferSize = 1024 * 1024

            for (i in 0 until extractor.trackCount) {
                val format = extractor.getTrackFormat(i)
                val trackMime = format.getString(MediaFormat.KEY_MIME) ?: continue
                if (!trackMime.startsWith("video/") && !trackMime.startsWith("audio/")) continue

                if (format.containsKey(MediaFormat.KEY_MAX_INPUT_SIZE)) {
                    val req = format.getInteger(MediaFormat.KEY_MAX_INPUT_SIZE)
                    if (req > maxBufferSize) {
                        maxBufferSize = req.coerceAtMost(4 * 1024 * 1024)
                    }
                }

                if (trackMime.startsWith("video/") && videoTrackIdx == -1) {
                    videoTrackIdx = i
                    if (format.containsKey(MediaFormat.KEY_ROTATION)) {
                        try {
                            muxer.setOrientationHint(format.getInteger(MediaFormat.KEY_ROTATION))
                        } catch (_: Throwable) {
                            // Ignore unsupported rotation hint on older muxers
                        }
                    }
                }

                extractor.selectTrack(i)
                val dstIdx = muxer.addTrack(format)
                trackMap[i] = dstIdx
                lastPtsMap[dstIdx] = -1L
            }

            if (trackMap.isEmpty()) return false

            muxer.start()
            muxerStarted = true

            val startUs = (startMs * 1000L).coerceAtLeast(0L)
            val endUs = endMs * 1000L
            extractor.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)

            val buffer = ByteBuffer.allocate(maxBufferSize)
            val info = MediaCodec.BufferInfo()
            var started = videoTrackIdx == -1
            var anchorUs = -1L
            var writtenSamples = 0
            val activeTracks = trackMap.keys.toMutableSet()

            while (activeTracks.isNotEmpty()) {
                val trackIdx = extractor.sampleTrackIndex
                if (trackIdx < 0) break

                val sampleTime = extractor.sampleTime
                if (sampleTime < 0L) break

                if (!trackMap.containsKey(trackIdx)) {
                    extractor.advance()
                    continue
                }

                if (sampleTime > endUs && started) {
                    extractor.unselectTrack(trackIdx)
                    activeTracks.remove(trackIdx)
                    continue
                }

                val rawFlags = extractor.sampleFlags
                val isSync = (rawFlags and MediaExtractor.SAMPLE_FLAG_SYNC) != 0

                if (!started) {
                    if (trackIdx == videoTrackIdx && isSync) {
                        started = true
                        anchorUs = sampleTime
                    } else {
                        extractor.advance()
                        continue
                    }
                }

                if (sampleTime < anchorUs) {
                    extractor.advance()
                    continue
                }

                val size = extractor.readSampleData(buffer, 0)
                if (size < 0) {
                    extractor.unselectTrack(trackIdx)
                    activeTracks.remove(trackIdx)
                    continue
                }

                val dstTrack = trackMap[trackIdx]
                if (dstTrack == null) {
                    extractor.advance()
                    continue
                }

                var outPts = (sampleTime - anchorUs).coerceAtLeast(0L)
                val lastPts = lastPtsMap[dstTrack] ?: -1L
                if (outPts <= lastPts) {
                    outPts = lastPts + 1L
                }
                lastPtsMap[dstTrack] = outPts

                info.offset = 0
                info.size = size
                info.presentationTimeUs = outPts
                info.flags = if (isSync) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0

                muxer.writeSampleData(dstTrack, buffer, info)
                writtenSamples++
                extractor.advance()
            }

            return writtenSamples > 0
        } catch (_: Throwable) {
            return false
        } finally {
            try {
                if (muxerStarted) muxer?.stop()
            } catch (_: Throwable) {
            }
            try {
                muxer?.release()
            } catch (_: Throwable) {
            }
            try {
                extractor.release()
            } catch (_: Throwable) {
            }
            if (!outputFile.exists() || outputFile.length() <= 0L) {
                try {
                    outputFile.delete()
                } catch (_: Throwable) {
                }
            }
        }
    }
}
