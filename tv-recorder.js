(function (root) {
  'use strict';

  function getBestSupportedMimeType(format, preferH264 = false) {
    if (typeof MediaRecorder === 'undefined') return null;
    const isSupported = type => {
      try {
        return MediaRecorder.isTypeSupported(type);
      } catch (e) {
        return false;
      }
    };

    if (format === 'mp4') {
      const mp4Types = [
        'video/mp4;codecs=avc1.640028,mp4a.40.2',
        'video/mp4;codecs=avc1.4d4028,mp4a.40.2',
        'video/mp4;codecs=avc1,mp4a.40.2',
        'video/mp4;codecs=h264,aac',
        'video/mp4;codecs=avc1.640028',
        'video/mp4;codecs=avc1.4d4028',
        'video/mp4;codecs=avc1',
        'video/mp4;codecs=h264',
        'video/mp4;codecs=avc1,opus',
        'video/mp4'
      ];
      for (const t of mp4Types) {
        if (isSupported(t)) return t;
      }
      return null;
    }

    if (format === 'webm') {
      const webmTypes = preferH264
        ? [
            'video/webm;codecs=h264,opus',
            'video/webm;codecs=vp9,opus',
            'video/webm;codecs=vp8,opus',
            'video/webm;codecs=vp9',
            'video/webm;codecs=vp8',
            'video/webm'
          ]
        : [
            'video/webm;codecs=vp9,opus',
            'video/webm;codecs=vp8,opus',
            'video/webm;codecs=h264,opus',
            'video/webm;codecs=vp9',
            'video/webm;codecs=vp8',
            'video/webm'
          ];
      for (const t of webmTypes) {
        if (isSupported(t)) return t;
      }
      return null;
    }

    return null;
  }

  function getAvailableFormats() {
    const list = [];
    if (getBestSupportedMimeType('mp4')) list.push('mp4');
    if (getBestSupportedMimeType('webm')) list.push('webm');
    if (!list.length) list.push('webm');
    return list;
  }

  function isRemuxNeeded(format, mimeType) {
    if (format !== 'mp4') return false;
    // Only skip remux if browser guaranteed native AAC inside non-fragmented? Even native Chrome MP4 is fragmented,
    // so remuxing via ffmpeg (+faststart + AAC check) guarantees Android compatibility without video re-encoding.
    return typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol);
  }

  /**
   * Create a live <video> -> WebM / MP4 continuous video recorder bound to UI callbacks.
   * Records continuously until the user explicitly stops; automatically saves 59-second
   * clips and immediately continues recording the next clip seamlessly.
   */
  function createVideoRecorder(options = {}) {
    const {
      video,
      getStream,
      getChannelName,
      onStatus,
      onStateChange,
      beforeStart,
      defaultFormat = 'mp4'
    } = options;

    const storedSec = (typeof window !== 'undefined' && parseInt(localStorage.getItem('tv_record_segment_sec'), 10)) || 0;
    if (typeof window !== 'undefined' && storedSec > 0 && storedSec < 59) {
      try { localStorage.setItem('tv_record_segment_sec', '59'); } catch (e) {}
    }
    const rawSegmentMs = options.segmentDurationMs || (storedSec >= 59 ? storedSec * 1000 : 0) || 59000;
    const segmentDurationMs = Math.max(59000, rawSegmentMs); // Minimum recording size: 59 seconds

    let mediaRecorder = null;
    let recordedChunks = [];
    let recording = false;
    let stopping = false;
    let starting = false;
    let rotating = false;
    let sessionStartTs = 0;
    let segmentStartTs = 0;
    let segmentIndex = 1;
    let statusTimer = null;
    let currentFormat = (defaultFormat || 'mp4').toLowerCase();
    let captureFormat = currentFormat;
    let currentMimeType = '';
    let captureStreamObj = null;
    let streamToRecord = null;
    let originalRawStream = null;
    let currentStreamWidth = 0;
    let currentStreamHeight = 0;
    let recorderOptions = {};

    let audioCtx = null;
    let audioSourceNode = null;
    let audioDestNode = null;

    // Validate format (allow 'mp4' when 'webm' capture can be remuxed on server)
    const available = getAvailableFormats();
    if (currentFormat !== 'mp4' && currentFormat !== 'webm') {
      currentFormat = available[0] || 'webm';
    } else if (!available.includes(currentFormat) && !(currentFormat === 'mp4' && isRemuxNeeded('mp4', ''))) {
      currentFormat = available[0] || 'webm';
    }

    function isRecording() {
      return recording;
    }

    function isBusy() {
      return recording || stopping || starting || rotating;
    }

    function getFormat() {
      return currentFormat;
    }

    function setFormat(fmt) {
      if (recording) return false;
      const normalized = String(fmt).toLowerCase();
      if (normalized === 'mp4' || normalized === 'webm') {
        currentFormat = normalized;
        return true;
      }
      return false;
    }

    function triggerDownload(blob, filename) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    async function remuxToAndroidMp4(rawBlob, sourceExt) {
      const res = await fetch(`/api/record/remux?sourceExt=${encodeURIComponent(sourceExt || 'mp4')}`, {
        method: 'POST',
        headers: {
          'Content-Type': rawBlob.type || 'application/octet-stream'
        },
        body: rawBlob
      });
      if (!res.ok) {
        throw new Error(`Remux failed (${res.status})`);
      }
      const fixedBlob = await res.blob();
      if (!fixedBlob || fixedBlob.size === 0) {
        throw new Error('Remux returned empty file');
      }
      return fixedBlob;
    }

    async function saveSegment(chunks, partNum, opts = {}) {
      if (!chunks || !chunks.length) return false;
      const targetExt = opts.targetExt || currentFormat;
      const srcExt = opts.srcExt || captureFormat || targetExt;
      const mime = opts.mimeType || currentMimeType || `video/${srcExt}`;
      const chName = (getChannelName && getChannelName()) || 'tv_stream';
      const slug = chName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      const w = currentStreamWidth || (video && video.videoWidth ? video.videoWidth : 1920);
      const h = currentStreamHeight || (video && video.videoHeight ? video.videoHeight : 1080);
      const now = new Date();
      const pad = n => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const partSuffix = `_pt${partNum || 1}`;

      try {
        const rawBlob = new Blob(chunks, { type: mime });
        let finalBlob = rawBlob;
        let finalExt = srcExt;

        if (isRemuxNeeded(targetExt, mime)) {
          if (opts.showPreparingStatus && onStatus) {
            onStatus(`FINALIZING ${targetExt.toUpperCase()} AUDIO (PT ${partNum || 1})...`);
          }
          try {
            finalBlob = await remuxToAndroidMp4(rawBlob, srcExt);
            finalExt = 'mp4';
          } catch (remuxErr) {
            console.warn('Server audio remux unavailable, saving raw browser recording:', remuxErr);
          }
        }

        const filename = `${slug}_${w}x${h}_${stamp}${partSuffix}.${finalExt}`;
        triggerDownload(finalBlob, filename);

        if (onStatus) {
          onStatus(`SAVED ${finalExt.toUpperCase()} (PT ${partNum || 1}): ${filename}`);
        }
        return true;
      } catch (err) {
        console.error('Error saving recorded video segment:', err);
        if (onStatus) onStatus('RECORD SAVE FAILED');
        return false;
      }
    }

    async function rotateSegment() {
      if (!recording || stopping || rotating) return;
      rotating = true;

      const currentPart = segmentIndex;
      segmentIndex++;
      segmentStartTs = performance.now();

      // Flush in-flight data, stop current mediaRecorder, and wait for finalized data
      if (mediaRecorder && mediaRecorder.state === 'recording') {
        await new Promise(resolve => {
          mediaRecorder.addEventListener('stop', () => setTimeout(resolve, 60), { once: true });
          try { mediaRecorder.requestData(); } catch (e) {}
          try { mediaRecorder.stop(); } catch (e) {}
        });
      }

      // Now recordedChunks contains the complete finalized clip
      const chunksToSave = [...recordedChunks];
      recordedChunks = [];

      // Save/remux the completed 59-second clip in the background so next segment starts immediately
      saveSegment(chunksToSave, currentPart, {
        targetExt: currentFormat,
        srcExt: captureFormat,
        mimeType: currentMimeType,
        showPreparingStatus: false
      });

      // Continue recording the next clip seamlessly if still in recording state
      if (recording && !stopping && streamToRecord) {
        try {
          mediaRecorder = new MediaRecorder(streamToRecord, recorderOptions);
          mediaRecorder.ondataavailable = e => {
            if (e.data && e.data.size > 0) {
              recordedChunks.push(e.data);
            }
          };
          mediaRecorder.onerror = e => {
            console.error('MediaRecorder error in segment rotation:', e);
            stop();
          };
          mediaRecorder.start(250);
        } catch (err) {
          console.error('Failed to start next MediaRecorder segment:', err);
          stop();
        }
      }

      rotating = false;
    }

    async function stop() {
      if (stopping) return false;
      if (starting || rotating) {
        await new Promise(r => {
          const chk = setInterval(() => {
            if (!starting && !rotating) {
              clearInterval(chk);
              r();
            }
          }, 40);
        });
      }
      if (!recording || !mediaRecorder) return false;
      stopping = true;
      recording = false;
      if (statusTimer) {
        clearInterval(statusTimer);
        statusTimer = null;
      }

      return new Promise(resolve => {
        const handleStop = () => {
          setTimeout(async () => {
            try {
              const chunksToSave = [...recordedChunks];
              const finalPart = segmentIndex;
              const saveOpts = {
                targetExt: currentFormat,
                srcExt: captureFormat,
                mimeType: currentMimeType,
                showPreparingStatus: true
              };
              const savePromise = chunksToSave.length > 0
                ? saveSegment(chunksToSave, finalPart, saveOpts)
                : Promise.resolve(true);
              cleanup();
              await savePromise;
              resolve(true);
            } catch (err) {
              console.error('Error saving final video segment:', err);
              cleanup();
              resolve(false);
            }
          }, 60);
        };

        mediaRecorder.addEventListener('stop', handleStop, { once: true });
        try {
          if (mediaRecorder.state === 'recording') {
            try { mediaRecorder.requestData(); } catch (e) {}
            mediaRecorder.stop();
          } else {
            handleStop();
          }
        } catch (e) {
          console.warn('mediaRecorder.stop() error:', e);
          handleStop();
        }
      });
    }

    function cleanup() {
      recording = false;
      stopping = false;
      starting = false;
      rotating = false;
      recordedChunks = [];
      segmentIndex = 1;
      if (statusTimer) {
        clearInterval(statusTimer);
        statusTimer = null;
      }
      if (captureStreamObj) {
        try {
          captureStreamObj.getTracks().forEach(t => t.stop && t.stop());
        } catch (e) {}
        captureStreamObj = null;
      }
      if (originalRawStream) {
        try {
          originalRawStream.getTracks().forEach(t => t.stop && t.stop());
        } catch (e) {}
        originalRawStream = null;
      }
      streamToRecord = null;
      currentStreamWidth = 0;
      currentStreamHeight = 0;
      if (audioSourceNode) {
        try { audioSourceNode.disconnect(); } catch (e) {}
        audioSourceNode = null;
      }
      if (audioDestNode) {
        try { audioDestNode.disconnect(); } catch (e) {}
        audioDestNode = null;
      }
      if (audioCtx) {
        try { audioCtx.close(); } catch (e) {}
        audioCtx = null;
      }
      mediaRecorder = null;
      if (onStateChange) onStateChange(false);
    }

    async function start(overrideFormat) {
      if (isBusy()) return false;
      if (overrideFormat) setFormat(overrideFormat);

      starting = true;
      try {
        if (typeof beforeStart === 'function') {
          try {
            await beforeStart();
          } catch (e) {
            console.warn('beforeStart hook error:', e);
          }
        }

        let rawStream = null;
        if (typeof getStream === 'function') {
          rawStream = await getStream();
        } else if (options.stream) {
          rawStream = typeof options.stream === 'function' ? await options.stream() : options.stream;
        } else {
          if (!video || video.readyState < 1 || !video.videoWidth || !video.videoHeight) {
            // Allow up to 2.5s for video dimensions to populate if channel is still connecting
            await new Promise(res => {
              if (video && video.readyState >= 1 && video.videoWidth > 0) return res();
              let timer = null;
              const onReady = () => {
                if (video && video.videoWidth > 0) {
                  cleanupReady();
                  res();
                }
              };
              const cleanupReady = () => {
                clearTimeout(timer);
                if (video) {
                  video.removeEventListener('loadedmetadata', onReady);
                  video.removeEventListener('playing', onReady);
                  video.removeEventListener('resize', onReady);
                }
              };
              timer = setTimeout(() => { cleanupReady(); res(); }, 2500);
              if (video) {
                video.addEventListener('loadedmetadata', onReady);
                video.addEventListener('playing', onReady);
                video.addEventListener('resize', onReady);
              }
            });
          }

          if (!video || video.readyState < 1 || !video.videoWidth || !video.videoHeight) {
            if (onStatus) onStatus('NO VIDEO TO RECORD');
            return false;
          }

          const captureFn = video.captureStream || video.mozCaptureStream;
          if (!captureFn) {
            if (onStatus) onStatus('RECORDING NOT SUPPORTED');
            return false;
          }
          rawStream = captureFn.call(video);
        }

        if (!rawStream) {
          if (onStatus) onStatus('NO STREAM TO RECORD');
          return false;
        }

        originalRawStream = rawStream;

        // Selected format & MIME type
        const fmt = currentFormat;
        captureFormat = fmt;
        let mime = getBestSupportedMimeType(fmt);
        if (!mime) {
          const altFmt = fmt === 'mp4' ? 'webm' : 'mp4';
          mime = getBestSupportedMimeType(altFmt, fmt === 'mp4');
          if (mime) {
            captureFormat = altFmt;
            if (!(fmt === 'mp4' && isRemuxNeeded('mp4', mime))) {
              currentFormat = altFmt;
            }
          }
        }
        currentMimeType = mime || '';

        const vTracks = rawStream.getVideoTracks();
        const aTracks = rawStream.getAudioTracks();

        if (vTracks.length === 0) {
          if (onStatus) onStatus('NO VIDEO TRACK IN STREAM');
          cleanup();
          return false;
        }

        const vTrack = vTracks[0];
        const vSettings = (vTrack && typeof vTrack.getSettings === 'function') ? vTrack.getSettings() : {};
        currentStreamWidth = vSettings.width || (video && video.videoWidth) || 1920;
        currentStreamHeight = vSettings.height || (video && video.videoHeight) || 1080;
        const streamFps = vSettings.frameRate || 30;

        function computeTargetVideoBitrate(w, h, fps) {
          const pixels = (w || 1920) * (h || 1080);
          let base;
          if (pixels >= 3840 * 2160) base = 24000000;
          else if (pixels >= 2560 * 1440) base = 16000000;
          else if (pixels >= 1920 * 1080) base = 12000000;
          else if (pixels >= 1280 * 720) base = 8000000;
          else base = 5000000;
          if (fps > 35) base = Math.min(28000000, Math.round(base * 1.25));
          return base;
        }

        vTrack.addEventListener('ended', () => {
          if (recording && !stopping) {
            stop();
          }
        }, { once: true });

        let audioTrack = null;

        // Capture system/streaming audio cleanly via Web Audio API pipeline
        if (aTracks.length > 0) {
          try {
            if (!audioCtx || audioCtx.state === 'closed') {
              audioCtx = new (window.AudioContext || window.webkitAudioContext)();
            }
            if (audioCtx.state === 'suspended') {
              await audioCtx.resume();
            }
            audioSourceNode = audioCtx.createMediaStreamSource(rawStream);
            audioDestNode = audioCtx.createMediaStreamDestination();
            audioSourceNode.connect(audioDestNode);
            audioTrack = audioDestNode.stream.getAudioTracks()[0];
            if (audioTrack) {
              audioTrack.enabled = true;
            }
          } catch (audioErr) {
            console.warn('AudioContext routing fallback to raw audio track:', audioErr);
            audioTrack = aTracks[0];
            if (audioTrack) audioTrack.enabled = true;
          }
        }

        // Build combined recording stream with video and audio tracks
        const tracksToRecord = [...vTracks];
        if (audioTrack) {
          tracksToRecord.push(audioTrack);
        }
        streamToRecord = new MediaStream(tracksToRecord);
        captureStreamObj = streamToRecord;

        recordedChunks = [];
        segmentIndex = 1;
        recorderOptions = {
          audioBitsPerSecond: 192000,
          videoBitsPerSecond: computeTargetVideoBitrate(currentStreamWidth, currentStreamHeight, streamFps)
        };
        if (currentMimeType) {
          recorderOptions.mimeType = currentMimeType;
        }

        try {
          mediaRecorder = new MediaRecorder(streamToRecord, recorderOptions);
        } catch (initErr) {
          console.warn('Combined MediaRecorder init with bitrate failed, trying basic options:', initErr);
          recorderOptions = currentMimeType ? { mimeType: currentMimeType } : {};
          try {
            mediaRecorder = new MediaRecorder(streamToRecord, recorderOptions);
          } catch (retryErr) {
            console.warn('Falling back to video track only:', retryErr);
            if (vTracks.length > 0) {
              streamToRecord = new MediaStream(vTracks);
              mediaRecorder = new MediaRecorder(streamToRecord, recorderOptions);
            } else {
              throw retryErr;
            }
          }
        }

        mediaRecorder.ondataavailable = e => {
          if (e.data && e.data.size > 0) {
            recordedChunks.push(e.data);
          }
        };

        mediaRecorder.onerror = e => {
          console.error('MediaRecorder error:', e);
          stop();
        };

        mediaRecorder.start(250);
        recording = true;
        sessionStartTs = performance.now();
        segmentStartTs = sessionStartTs;
        if (onStateChange) onStateChange(true);

        const w = currentStreamWidth || (video && video.videoWidth) || 1920;
        const h = currentStreamHeight || (video && video.videoHeight) || 1080;
        if (onStatus) onStatus(`REC ${currentFormat.toUpperCase()} ● ${w}x${h} (PT 1)`);

        statusTimer = setInterval(() => {
          if (!recording || stopping) return;
          const totalSec = Math.floor((performance.now() - sessionStartTs) / 1000);
          const segSec = Math.floor((performance.now() - segmentStartTs) / 1000);

          // Rotate clip every 59 seconds (segmentDurationMs)
          if (segSec >= Math.floor(segmentDurationMs / 1000)) {
            rotateSegment();
            return;
          }

          const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
          const ss = String(totalSec % 60).padStart(2, '0');
          if (onStatus) onStatus(`REC ${currentFormat.toUpperCase()} ● ${mm}:${ss} (PT ${segmentIndex})`);
        }, 1000);

        return true;
      } catch (err) {
        console.error('Failed to start MediaRecorder:', err);
        if (onStatus) onStatus(`REC ERROR (${err.message})`);
        cleanup();
        return false;
      } finally {
        starting = false;
      }
    }

    function toggle() {
      if (recording) return stop();
      if (starting || stopping || rotating) return Promise.resolve(false);
      return start();
    }

    function getActiveStream() {
      return (recording && streamToRecord) ? streamToRecord : originalRawStream;
    }

    return {
      start,
      stop,
      toggle,
      isRecording,
      isBusy,
      getFormat,
      setFormat,
      getAvailableFormats,
      getActiveStream
    };
  }

  const api = {
    createVideoRecorder,
    createWebpRecorder: createVideoRecorder,
    getAvailableFormats,
    getBestSupportedMimeType
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.TVVideoRecorder = api;
    root.TVWebpRecorder = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
