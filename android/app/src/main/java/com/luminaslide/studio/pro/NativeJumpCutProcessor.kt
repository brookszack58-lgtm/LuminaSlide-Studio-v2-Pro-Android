package com.luminaslide.studio.pro

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMuxer
import java.io.File
import java.nio.ByteBuffer

/**
 * Lossless multi-segment video splicer powered by MediaExtractor + MediaMuxer.
 * Joins kept speech segments into a single MP4/WebM with monotonic PTS across cuts.
 */
object NativeJumpCutProcessor {
    data class SegmentRangeMs(val startMs: Long, val endMs: Long)

    fun splice(
        inputFile: File,
        outputFile: File,
        segmentsMs: List<SegmentRangeMs>,
        mimeType: String,
    ): Boolean {
        if (!inputFile.exists() || inputFile.length() <= 0L) return false
        val validSegments = segmentsMs
            .map { SegmentRangeMs(it.startMs.coerceAtLeast(0L), it.endMs.coerceAtLeast(0L)) }
            .filter { it.endMs >= it.startMs + 150L }
            .sortedBy { it.startMs }
        if (validSegments.isEmpty()) return false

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

                val dstIdx = muxer.addTrack(format)
                trackMap[i] = dstIdx
                lastPtsMap[dstIdx] = -1L
            }

            if (trackMap.isEmpty()) return false

            muxer.start()
            muxerStarted = true

            val buffer = ByteBuffer.allocate(maxBufferSize)
            val info = MediaCodec.BufferInfo()
            var timelineOffsetUs = 0L
            var totalWrittenSamples = 0

            for (seg in validSegments) {
                val startUs = seg.startMs * 1000L
                val endUs = seg.endMs * 1000L

                // Re-select all tracks for each segment pass
                for (srcTrack in trackMap.keys) {
                    extractor.selectTrack(srcTrack)
                }
                extractor.seekTo(startUs, MediaExtractor.SEEK_TO_PREVIOUS_SYNC)

                var started = videoTrackIdx == -1
                var anchorUs = -1L
                var maxTrackPtsThisSeg = timelineOffsetUs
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

                    var outPts = timelineOffsetUs + (sampleTime - anchorUs).coerceAtLeast(0L)
                    val lastPts = lastPtsMap[dstTrack] ?: -1L
                    if (outPts <= lastPts) {
                        outPts = lastPts + 1L
                    }
                    lastPtsMap[dstTrack] = outPts
                    if (outPts > maxTrackPtsThisSeg) {
                        maxTrackPtsThisSeg = outPts
                    }

                    info.offset = 0
                    info.size = size
                    info.presentationTimeUs = outPts
                    info.flags = if (isSync) MediaCodec.BUFFER_FLAG_KEY_FRAME else 0

                    muxer.writeSampleData(dstTrack, buffer, info)
                    totalWrittenSamples++
                    extractor.advance()
                }

                // Deselect any lingering tracks before next seek
                for (srcTrack in trackMap.keys) {
                    try {
                        extractor.unselectTrack(srcTrack)
                    } catch (_: Throwable) {
                    }
                }

                if (maxTrackPtsThisSeg > timelineOffsetUs) {
                    timelineOffsetUs = maxTrackPtsThisSeg + 1000L
                }
            }

            return totalWrittenSamples > 0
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
