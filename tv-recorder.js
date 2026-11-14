(function (root) {
  function writeU24LE(buf, offset, val) {
    buf[offset] = val & 0xff;
    buf[offset + 1] = (val >> 8) & 0xff;
    buf[offset + 2] = (val >> 16) & 0xff;
  }

  function makeChunk(fourcc, payload) {
    const pad = payload.length & 1;
    const out = new Uint8Array(8 + payload.length + pad);
    for (let i = 0; i < 4; i++) out[i] = fourcc.charCodeAt(i);
    const view = new DataView(out.buffer);
    view.setUint32(4, payload.length, true);
    out.set(payload, 8);
    return out;
  }

  function extractBitstreamChunks(webpBytes) {
    if (webpBytes.length < 12) throw new Error('Invalid WebP frame');
    const tag = String.fromCharCode(webpBytes[0], webpBytes[1], webpBytes[2], webpBytes[3]);
    const webp = String.fromCharCode(webpBytes[8], webpBytes[9], webpBytes[10], webpBytes[11]);
    if (tag !== 'RIFF' || webp !== 'WEBP') throw new Error('Not a RIFF WEBP frame');

    const view = new DataView(webpBytes.buffer, webpBytes.byteOffset, webpBytes.byteLength);
    const chunks = [];
    let hasAlpha = false;
    let pos = 12;

    while (pos + 8 <= webpBytes.length) {
      const fourcc = String.fromCharCode(
        webpBytes[pos], webpBytes[pos + 1], webpBytes[pos + 2], webpBytes[pos + 3]
      );
      const size = view.getUint32(pos + 4, true);
      const total = 8 + size + (size & 1);
      if (pos + total > webpBytes.length) break;

      if (fourcc === 'ALPH' || fourcc === 'VP8 ' || fourcc === 'VP8L') {
        if (fourcc === 'ALPH' || fourcc === 'VP8L') hasAlpha = true;
        chunks.push(webpBytes.subarray(pos, pos + total));
      }
      pos += total;
    }

    if (!chunks.length) throw new Error('No VP8/VP8L bitstream chunk found');
    return { chunks, hasAlpha };
  }

  /**
   * Mux single-frame WebP buffers into a RIFF animated WebP Uint8Array.
   * @param {{ bytes: Uint8Array, durationMs: number }[]} frames
   * @param {number} width
   * @param {number} height
   */
  function buildAnimatedWebp(frames, width, height) {
    if (!frames || !frames.length) throw new Error('No frames to encode');
    if (width < 1 || height < 1) throw new Error('Invalid dimensions');

    const parsedFrames = frames.map(f => ({
      ...extractBitstreamChunks(f.bytes),
      durationMs: Math.max(20, Math.min(0xffffff, Math.round(f.durationMs || 100)))
    }));

    const anyAlpha = parsedFrames.some(f => f.hasAlpha);

    // VP8X (10 bytes)
    const vp8xPayload = new Uint8Array(10);
    vp8xPayload[0] = 0x02 | (anyAlpha ? 0x10 : 0x00);
    writeU24LE(vp8xPayload, 4, width - 1);
    writeU24LE(vp8xPayload, 7, height - 1);
    const vp8xChunk = makeChunk('VP8X', vp8xPayload);

    // ANIM (6 bytes): BGRA=(0,0,0,255), loopCount=0 (infinite)
    const animPayload = new Uint8Array([0, 0, 0, 255, 0, 0]);
    const animChunk = makeChunk('ANIM', animPayload);

    const anmfChunks = parsedFrames.map(frame => {
      let streamSize = 0;
      for (const c of frame.chunks) streamSize += c.length;

      const anmfPayload = new Uint8Array(16 + streamSize);
      writeU24LE(anmfPayload, 0, 0); // X / 2
      writeU24LE(anmfPayload, 3, 0); // Y / 2
      writeU24LE(anmfPayload, 6, width - 1);
      writeU24LE(anmfPayload, 9, height - 1);
      writeU24LE(anmfPayload, 12, frame.durationMs);
      anmfPayload[15] = 0x02; // dispose=0, do not blend

      let off = 16;
      for (const c of frame.chunks) {
        anmfPayload.set(c, off);
        off += c.length;
      }
      return makeChunk('ANMF', anmfPayload);
    });

    let bodySize = 4 + vp8xChunk.length + animChunk.length;
    for (const c of anmfChunks) bodySize += c.length;

    const out = new Uint8Array(8 + bodySize);
    out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
    new DataView(out.buffer).setUint32(4, bodySize, true);
    out.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP

    let pos = 12;
    out.set(vp8xChunk, pos); pos += vp8xChunk.length;
    out.set(animChunk, pos); pos += animChunk.length;
    for (const c of anmfChunks) {
      out.set(c, pos);
      pos += c.length;
    }

    return out;
  }

  /**
   * Create a live <video> -> animated WebP recorder bound to UI callbacks.
   */
  function createWebpRecorder(options) {
    const {
      video,
      getChannelName,
      onStatus,
      onStateChange,
      beforeStart,
      fps = 12,
      maxDurationMs = 30000,
      maxWidth = 1920,
      quality = 0.92
    } = options;

    let recording = false;
    let encoding = false;
    let starting = false;
    let timerId = null;
    let frames = [];
    let recWidth = 0;
    let recHeight = 0;
    let startTs = 0;
    let lastCaptureTs = 0;
    let canvas = null;
    let ctx = null;
    let captureInFlight = false;
    const maxFrames = Math.max(100, Math.round((maxDurationMs / 1000) * fps * 1.5));

    function isRecording() {
      return recording;
    }

    function isBusy() {
      return recording || encoding || starting;
    }

    function stopAndSave(reason) {
      if (!recording) return Promise.resolve(false);
      recording = false;
      if (timerId) {
        clearTimeout(timerId);
        timerId = null;
      }
      if (onStateChange) onStateChange(false);

      return new Promise(resolve => {
        const waitFinish = () => {
          if (captureInFlight) {
            setTimeout(waitFinish, 25);
            return;
          }
          if (!frames.length) {
            if (onStatus) onStatus('NO FRAMES RECORDED');
            resolve(false);
            return;
          }
          encoding = true;
          if (onStatus) onStatus(`ENCODING ${frames.length} FRAMES (HD)...`);
          try {
            // Set duration of the last frame cleanly
            if (frames.length > 1) {
              const avg = frames.slice(0, -1).reduce((s, f) => s + f.durationMs, 0) / (frames.length - 1);
              frames[frames.length - 1].durationMs = Math.round(avg);
            }
            const webpBytes = buildAnimatedWebp(frames, recWidth, recHeight);
            const blob = new Blob([webpBytes], { type: 'image/webp' });
            const chName = (getChannelName && getChannelName()) || 'tv_stream';
            const slug = chName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
            const now = new Date();
            const pad = n => String(n).padStart(2, '0');
            const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
            const filename = `${slug}_${recWidth}x${recHeight}_${stamp}.webp`;

            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 2000);

            if (onStatus) onStatus(`SAVED HD WEBP (${frames.length}F): ${filename}`);
            frames = [];
            encoding = false;
            resolve(true);
          } catch (err) {
            console.error('WebP encoding failed:', err);
            if (onStatus) onStatus('WEBP RECORD FAILED');
            frames = [];
            encoding = false;
            resolve(false);
          }
        };
        waitFinish();
      });
    }

    function scheduleNext(fromTs) {
      if (!recording) return;
      const targetInterval = 1000 / fps;
      const elapsed = performance.now() - (fromTs || performance.now());
      const delay = Math.max(5, Math.round(targetInterval - elapsed));
      timerId = setTimeout(captureFrame, delay);
    }

    function captureFrame() {
      if (!recording) return;
      const now = performance.now();
      if (now - startTs >= maxDurationMs || frames.length >= maxFrames) {
        stopAndSave('max_duration');
        return;
      }
      if (captureInFlight || !video || video.readyState < 1 || !video.videoWidth || !video.videoHeight) {
        scheduleNext(now);
        return;
      }

      captureInFlight = true;
      const captureStartTs = performance.now();
      try {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, recWidth, recHeight);
        const videoFilter = window.getComputedStyle(video).filter;
        ctx.filter = (videoFilter && videoFilter !== 'none') ? videoFilter : 'none';
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(video, 0, 0, recWidth, recHeight);

        const elapsedSec = Math.floor((now - startTs) / 1000);
        if (onStatus) onStatus(`REC HD ● ${String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:${String(elapsedSec % 60).padStart(2, '0')} (${frames.length + 1}F)`);

        canvas.toBlob(async blob => {
          try {
            if (blob && (recording || frames.length < maxFrames)) {
              const bytes = new Uint8Array(await blob.arrayBuffer());
              const tNow = performance.now();
              if (frames.length > 0) {
                frames[frames.length - 1].durationMs = Math.max(20, Math.round(tNow - lastCaptureTs));
              }
              lastCaptureTs = tNow;
              frames.push({ bytes, durationMs: Math.round(1000 / fps) });
            }
          } catch (e) {
            console.error('Frame read failed:', e);
          } finally {
            captureInFlight = false;
            if (recording) scheduleNext(captureStartTs);
          }
        }, 'image/webp', quality);
      } catch (err) {
        captureInFlight = false;
        console.error('WebP capture error:', err);
        stopAndSave('error');
      }
    }

    async function start() {
      if (recording || encoding || starting) return false;
      starting = true;
      try {
        if (typeof beforeStart === 'function') {
          try {
            await beforeStart();
          } catch (e) {
            console.warn('WebP recorder beforeStart hook error:', e);
          }
        }

        if (!video || video.readyState < 1 || !video.videoWidth || !video.videoHeight) {
          if (onStatus) onStatus('NO VIDEO TO RECORD');
          return false;
        }

        // Keep native HD resolution up to maxWidth (1920) without downscaling 1080p/720p
        let scale = 1;
        if (maxWidth && video.videoWidth > maxWidth) {
          scale = maxWidth / video.videoWidth;
        }
        recWidth = Math.max(2, Math.round(video.videoWidth * scale) & ~1);
        recHeight = Math.max(2, Math.round(video.videoHeight * scale) & ~1);

        canvas = document.createElement('canvas');
        canvas.width = recWidth;
        canvas.height = recHeight;
        ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
        }

        frames = [];
        startTs = performance.now();
        lastCaptureTs = startTs;
        recording = true;
        if (onStateChange) onStateChange(true);
        if (onStatus) onStatus(`REC HD ● ${recWidth}x${recHeight}`);
        captureFrame();
        return true;
      } finally {
        starting = false;
      }
    }

    function toggle() {
      if (recording) return stopAndSave('user');
      return start();
    }

    return { start, stop: () => stopAndSave('user'), toggle, isRecording, isBusy };
  }

  const api = { buildAnimatedWebp, createWebpRecorder };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.TVWebpRecorder = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
