const express = require('express');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Readable } = require('stream');
const { spawn, execFile } = require('child_process');
const { getFilesForFolder, generateFilesJs, FOLDERS, FOLDER_MAP } = require('./generate');

// LiveReload Setup
const livereload = require("livereload");
const connectLiveReload = require("connect-livereload");

const liveReloadServer = livereload.createServer({
  exts: ['html', 'css', 'js', 'json', 'jpg', 'png', 'gif', 'svg']
});
liveReloadServer.watch([
  __dirname,
  path.join(__dirname, 'assets'),
  path.join(__dirname, 'input')
]);

const app = express();
const PORT = process.env.PORT || 3000;

// Connect LiveReload middleware (injects script tag dynamically into served pages)
app.use(connectLiveReload());

// Generate files.js on startup
console.log('[Server] Initializing files.js...');
generateFilesJs();

// Setup folder watching (only watching our designated active asset folders)
let watchTimeout;
FOLDERS.forEach(folder => {
  const parentDir = FOLDER_MAP[folder];
  const dirPath = path.join(__dirname, parentDir, folder);
  if (fs.existsSync(dirPath)) {
    console.log(`[Server] Watching folder: ${parentDir}/${folder}`);
    fs.watch(dirPath, (eventType, filename) => {
      // Ignore backup files/folders changed in the watcher
      if (filename && filename.toLowerCase().includes('backup')) {
        return;
      }
      
      clearTimeout(watchTimeout);
      watchTimeout = setTimeout(() => {
        try {
          console.log(`[Watcher] Change detected in ${parentDir}/${folder}. Regenerating files.js...`);
          generateFilesJs();
          // Notify clients to refresh
          setTimeout(() => {
            liveReloadServer.refresh("/");
          }, 150);
        } catch (e) {
          console.error('[Watcher] Error in change handler:', e);
        }
      }, 300);
    });
  }
});

// API endpoint to get files dynamically from any subfolder
app.get('/api/files', (req, res) => {
  const folder = req.query.folder;
  if (!folder || !FOLDER_MAP[folder]) {
    return res.status(400).json({ error: 'invalid or missing folder query parameter' });
  }

  const parentDir = FOLDER_MAP[folder];
  const resolvedDir = path.join(__dirname, parentDir, folder);

  if (!fs.existsSync(resolvedDir)) {
    return res.status(404).json({ error: `Folder not found: ${parentDir}/${folder}` });
  }

  const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg'];
  const VIDEO_EXTS = ['.mp4', '.webm', '.ogg', '.mov', '.avi', '.mkv'];
  const AUDIO_EXTS = ['.mp3', '.m4a', '.wav', '.flac', '.aac', '.ogg'];
  const ALL_EXTS = [...IMAGE_EXTS, ...VIDEO_EXTS, ...AUDIO_EXTS];

  try {
    const files = fs.readdirSync(resolvedDir)
      .filter(file => {
        if (file.toLowerCase().includes('backup')) return false;
        try {
          const stat = fs.statSync(path.join(resolvedDir, file));
          if (!stat.isFile()) return false;
          return ALL_EXTS.includes(path.extname(file).toLowerCase());
        } catch (e) { return false; }
      })
      .map(file => `${parentDir}/${folder}/${file}`);

    res.json(files);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// API endpoint to scan ANY relative folder path (used by CCTV path settings)
app.get('/api/files/scan', (req, res) => {
  const relPath = req.query.path;
  if (!relPath) {
    return res.status(400).json({ error: 'Missing ?path= parameter' });
  }

  // Safety: resolve and confirm it stays inside the project root
  const resolved = path.resolve(__dirname, relPath);
  if (!resolved.startsWith(__dirname)) {
    return res.status(403).json({ error: 'Path outside project root is not allowed' });
  }

  if (!fs.existsSync(resolved)) {
    return res.status(404).json({ error: `Folder not found: ${relPath}` });
  }

  const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg'];
  const VIDEO_EXTS = ['.mp4', '.webm', '.ogg', '.mov', '.avi', '.mkv'];
  const AUDIO_EXTS = ['.mp3', '.m4a', '.wav', '.flac', '.aac', '.ogg'];
  const ALL_EXTS = [...IMAGE_EXTS, ...VIDEO_EXTS, ...AUDIO_EXTS];

  try {
    const files = fs.readdirSync(resolved)
      .filter(file => {
        if (file.toLowerCase().includes('backup')) return false;
        try {
          const stat = fs.statSync(path.join(resolved, file));
          return stat.isFile() && ALL_EXTS.includes(path.extname(file).toLowerCase());
        } catch (e) { return false; }
      })
      .map(file => relPath.replace(/\/+$/, '') + '/' + file);

    res.json(files);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

function parseExternalProxyUrl(targetUrl) {
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
    return { status: 400, error: 'Invalid or missing url query parameter' };
  }
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch (e) {
    return { status: 400, error: 'Malformed URL' };
  }
  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host === '::1' || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) {
    return { status: 403, error: 'Private or loopback hosts are not allowed' };
  }
  return { parsed, host };
}

// Local HLS proxy fallback for streams whose origin/redirect lacks CORS headers
app.get('/api/hls-proxy', async (req, res) => {
  const validated = parseExternalProxyUrl(req.query.url);
  if (validated.error) {
    return res.status(validated.status).json({ error: validated.error });
  }
  const { parsed, host } = validated;

  try {
    const headers = {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
    };
    if (host.includes('odysee')) {
      headers['Referer'] = 'https://odysee.com/';
      headers['Origin'] = 'https://odysee.com';
    }

    const upstream = await fetch(parsed.href, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(30000)
    });

    if (!upstream.ok) {
      return res.status(upstream.status).send(`Upstream error: ${upstream.status}`);
    }

    const contentType = upstream.headers.get('content-type') || '';
    const baseUrl = upstream.url || parsed.href;
    const isPlaylist = /mpegurl/i.test(contentType) || /\.m3u8(\?|$)/i.test(baseUrl);

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache');

    if (isPlaylist) {
      const text = await upstream.text();
      const toProxy = rel => `/api/hls-proxy?url=${encodeURIComponent(new URL(rel, baseUrl).href)}`;
      const rewritten = text
        .split(/\r?\n/)
        .map(line => {
          const trimmed = line.trim();
          if (!trimmed) return line;
          if (trimmed.startsWith('#')) {
            return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${toProxy(uri)}"`);
          }
          return toProxy(trimmed);
        })
        .join('\n');

      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      return res.send(rewritten);
    }

    if (contentType) res.setHeader('Content-Type', contentType);
    if (upstream.body) {
      const nodeStream = Readable.fromWeb(upstream.body);
      nodeStream.on('error', () => {
        if (!res.headersSent) res.status(502).end();
        else res.end();
      });
      return nodeStream.pipe(res);
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    return res.send(buf);
  } catch (e) {
    return res.status(502).json({ error: e.message });
  }
});

// Live HLS transcode fallback (converts HEVC or malformed H.264 streams to browser-compatible H.264 + AAC fragmented MP4)
app.get('/api/hls-transcode', (req, res) => {
  const validated = parseExternalProxyUrl(req.query.url);
  if (validated.error) {
    return res.status(validated.status).json({ error: validated.error });
  }
  const { parsed } = validated;

  res.setHeader('Content-Type', 'video/mp4');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-cache');

  const ffmpegArgs = [
    '-hide_banner',
    '-loglevel', 'error',
    '-probesize', '800000',
    '-analyzeduration', '6000000',
    '-user_agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
    '-reconnect', '1',
    '-reconnect_streamed', '1',
    '-reconnect_delay_max', '5',
    '-i', parsed.href,
    '-map', '0:v:0?',
    '-map', '0:a:0?',
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-tune', 'zerolatency',
    '-pix_fmt', 'yuv420p',
    '-g', '48',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-ac', '2',
    '-ar', '48000',
    '-f', 'mp4',
    '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
    'pipe:1'
  ];

  const ffmpeg = spawn('ffmpeg', ffmpegArgs);
  ffmpeg.stdout.pipe(res);

  let stderrTail = '';
  ffmpeg.stderr.on('data', d => {
    stderrTail = (stderrTail + d.toString()).slice(-1000);
  });

  const killProc = () => {
    try { ffmpeg.kill('SIGKILL'); } catch (e) {}
  };
  req.on('close', killProc);
  res.on('close', killProc);

  ffmpeg.on('error', procErr => {
    console.error('[HLS Transcode] ffmpeg error:', procErr.message);
    if (!res.headersSent) res.status(500).json({ error: procErr.message });
    else res.end();
  });

  ffmpeg.on('close', code => {
    if (code && code !== 0 && !res.writableEnded) {
      console.error('[HLS Transcode] ffmpeg exited with code', code, stderrTail);
      if (!res.headersSent) res.status(502).json({ error: 'Transcode failed' });
      else res.end();
    }
  });
});

// YouTube stream extraction cache
const ytStreamCache = new Map();

function isHlsStreamUrl(url) {
  return Boolean(url && (url.includes('.m3u8') || url.includes('manifest')));
}

function buildSynthesizedMasterPlaylist(videoUrl, audioUrl) {
  const vProxy = `/api/hls-proxy?url=${encodeURIComponent(videoUrl)}`;
  const aProxy = `/api/hls-proxy?url=${encodeURIComponent(audioUrl)}`;
  return [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-INDEPENDENT-SEGMENTS',
    `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="Default",DEFAULT=YES,AUTOSELECT=YES,URI="${aProxy}"`,
    '#EXT-X-STREAM-INF:BANDWIDTH=5000000,AUDIO="audio"',
    vProxy
  ].join('\n') + '\n';
}

function resolveYouTubeUrl(targetUrl, callback) {
  const cached = ytStreamCache.get(targetUrl);
  if (cached && (Date.now() - cached.timestamp < 10 * 60 * 1000)) {
    return callback(null, cached.resolved);
  }

  const pyArgs = ['-m', 'yt_dlp', '--no-playlist', '--no-warnings', '--js-runtimes', `node:${process.execPath}`, '-j', targetUrl];
  execFile('python3', pyArgs, { timeout: 30000, maxBuffer: 32 * 1024 * 1024 }, (err, stdout) => {
    if (err) {
      return callback(err);
    }

    let info;
    try {
      const firstLine = stdout.trim().split('\n').find(Boolean);
      info = JSON.parse(firstLine || '{}');
    } catch (parseErr) {
      return callback(new Error('Failed to parse yt-dlp metadata: ' + parseErr.message));
    }

    const requestedFormats = Array.isArray(info.requested_formats) && info.requested_formats.length
      ? info.requested_formats
      : (info.url ? [info] : []);

    const urls = requestedFormats.map(f => f && f.url).filter(Boolean);
    if (!urls.length) {
      return callback(new Error('No stream URLs returned by yt-dlp'));
    }

    const videoFmt = requestedFormats.find(f => f && f.vcodec && f.vcodec !== 'none') || requestedFormats[0];
    const audioFmt = requestedFormats.find(f => f && f.acodec && f.acodec !== 'none' && f !== videoFmt)
      || (requestedFormats.length > 1 ? requestedFormats[1] : null);

    const vUrl = (videoFmt && videoFmt.url) || urls[0];
    const aUrl = (audioFmt && audioFmt.url) || (urls.length > 1 ? urls[1] : null);

    // Prefer YouTube's master HLS variant manifest (contains both video levels and audio tracks)
    let hlsMasterUrl = null;
    const fmtManifest = requestedFormats.map(f => f && f.manifest_url).find(u => isHlsStreamUrl(u));
    if (fmtManifest) {
      hlsMasterUrl = fmtManifest;
    } else if (isHlsStreamUrl(info.manifest_url) && (urls.length <= 1 || info.manifest_url.includes('hls_variant'))) {
      hlsMasterUrl = info.manifest_url;
    } else if (urls.length === 1 && isHlsStreamUrl(vUrl)) {
      hlsMasterUrl = vUrl;
    }

    const resolved = {
      urls,
      vUrl,
      aUrl,
      hlsMasterUrl,
      isLive: Boolean(info.is_live)
    };

    ytStreamCache.set(targetUrl, { resolved, timestamp: Date.now() });
    callback(null, resolved);
  });
}

// Synthesized master HLS playlist when yt-dlp returns separate video and audio HLS playlists without a variant manifest
app.get('/api/youtube/hls-master.m3u8', (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl) {
    return res.status(400).json({ error: 'Missing url parameter' });
  }

  resolveYouTubeUrl(targetUrl, (err, resolved) => {
    if (err) {
      console.error('[YouTube HLS Master] Error:', err.message);
      return res.status(502).json({ error: err.message });
    }

    if (resolved.hlsMasterUrl) {
      return res.redirect(`/api/hls-proxy?url=${encodeURIComponent(resolved.hlsMasterUrl)}`);
    }

    if (resolved.vUrl && resolved.aUrl && isHlsStreamUrl(resolved.vUrl) && isHlsStreamUrl(resolved.aUrl)) {
      res.setHeader('Content-Type', 'application/vnd.apple.mpegurl; charset=utf-8');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-cache');
      return res.send(buildSynthesizedMasterPlaylist(resolved.vUrl, resolved.aUrl));
    }

    if (resolved.vUrl && isHlsStreamUrl(resolved.vUrl)) {
      return res.redirect(`/api/hls-proxy?url=${encodeURIComponent(resolved.vUrl)}`);
    }

    return res.status(400).json({ error: 'Target stream is not an HLS stream' });
  });
});

// Resolution endpoint that returns JSON info with optimal playback method
app.get('/api/youtube/resolve', (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl) {
    return res.status(400).json({ error: 'Missing url parameter' });
  }

  resolveYouTubeUrl(targetUrl, (err, resolved) => {
    if (err) {
      console.error('[YouTube Resolve] Error:', err.message);
      return res.status(502).json({ error: err.message });
    }

    if (resolved.hlsMasterUrl) {
      return res.json({
        format: 'hls',
        streamUrl: `/api/hls-proxy?url=${encodeURIComponent(resolved.hlsMasterUrl)}`,
        directUrl: resolved.hlsMasterUrl
      });
    }

    if (isHlsStreamUrl(resolved.vUrl)) {
      const streamUrl = (resolved.aUrl && isHlsStreamUrl(resolved.aUrl))
        ? `/api/youtube/hls-master.m3u8?url=${encodeURIComponent(targetUrl)}`
        : `/api/hls-proxy?url=${encodeURIComponent(resolved.vUrl)}`;
      return res.json({
        format: 'hls',
        streamUrl,
        directUrl: resolved.vUrl
      });
    }

    return res.json({
      format: 'mp4',
      streamUrl: `/api/youtube/stream?url=${encodeURIComponent(targetUrl)}`
    });
  });
});

// Stream endpoint for YouTube URLs -> converts to fragmented MP4 for native <video> element playback
app.get('/api/youtube/stream', (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl) {
    return res.status(400).json({ error: 'Missing url parameter' });
  }

  console.log(`[YouTube Stream] Resolving stream for: ${targetUrl}`);

  resolveYouTubeUrl(targetUrl, (err, resolved) => {
    if (err) {
      console.error('[YouTube Stream] yt-dlp error:', err.message);
      return res.status(502).json({ error: 'Failed to extract video streams: ' + err.message });
    }

    if (resolved.hlsMasterUrl) {
      return res.redirect(`/api/hls-proxy?url=${encodeURIComponent(resolved.hlsMasterUrl)}`);
    }

    const vUrl = resolved.vUrl;
    const aUrl = resolved.aUrl;

    // If single or master URL is an m3u8 playlist, redirect to master HLS proxy (preserving audio!)
    if (isHlsStreamUrl(vUrl)) {
      if (aUrl && isHlsStreamUrl(aUrl)) {
        return res.redirect(`/api/youtube/hls-master.m3u8?url=${encodeURIComponent(targetUrl)}`);
      }
      return res.redirect(`/api/hls-proxy?url=${encodeURIComponent(vUrl)}`);
    }

    // Remux via ffmpeg into fragmented MP4 stream
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache');

    const ffmpegArgs = [
      '-ss', '0',
      '-i', vUrl
    ];
    if (aUrl && aUrl !== vUrl) {
      ffmpegArgs.push('-ss', '0', '-i', aUrl, '-map', '0:v:0', '-map', '1:a:0?');
    } else {
      ffmpegArgs.push('-map', '0:v:0', '-map', '0:a:0?');
    }
    ffmpegArgs.push(
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-f', 'mp4',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
      'pipe:1'
    );

    const ffmpeg = spawn('ffmpeg', ffmpegArgs);

    ffmpeg.stdout.pipe(res);

    ffmpeg.stderr.on('data', () => {}); // silence ffmpeg logs

    req.on('close', () => {
      try {
        ffmpeg.kill('SIGKILL');
      } catch (e) {}
    });

    ffmpeg.on('error', (procErr) => {
      console.error('[YouTube Stream] ffmpeg error:', procErr);
      if (!res.headersSent) {
        res.status(500).json({ error: procErr.message });
      }
    });
  });
});

// Remux recorded MediaRecorder segments (e.g. Opus-in-MP4 or WebM) to Android-compatible MP4 (H.264 copy + AAC-LC + faststart)
function probeMediaStreams(filePath) {
  return new Promise((resolve, reject) => {
    execFile(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name:format=duration', '-of', 'json', filePath],
      { timeout: 15000 },
      (err, stdout) => {
        if (err) return reject(err);
        try {
          const parsed = JSON.parse(stdout || '{}');
          const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
          const videoStream = streams.find(s => s.codec_type === 'video');
          const audioStream = streams.find(s => s.codec_type === 'audio');
          const duration = parsed.format && parsed.format.duration ? parseFloat(parsed.format.duration) : 0;
          resolve({
            hasVideo: Boolean(videoStream),
            hasAudio: Boolean(audioStream),
            videoCodec: videoStream ? String(videoStream.codec_name || '').toLowerCase() : '',
            audioCodec: audioStream ? String(audioStream.codec_name || '').toLowerCase() : '',
            duration: Number.isFinite(duration) ? duration : 0
          });
        } catch (parseErr) {
          reject(parseErr);
        }
      }
    );
  });
}

function detectLeadingFreezeTrimSeconds(filePath, totalDuration) {
  return new Promise(resolve => {
    if (!totalDuration || totalDuration < 2.5) return resolve(0);
    execFile(
      'ffmpeg',
      ['-hide_banner', '-t', '7', '-i', filePath, '-vf', 'freezedetect=n=-60dB:d=0.6', '-f', 'null', '-'],
      { timeout: 12000, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const log = `${stdout || ''}\n${stderr || ''}`;
        const startMatch = /lavfi\.freezedetect\.freeze_start:\s*([0-9.]+)/.exec(log);
        const endMatch = /lavfi\.freezedetect\.freeze_end:\s*([0-9.]+)/.exec(log);
        if (!startMatch || !endMatch) return resolve(0);
        const fStart = parseFloat(startMatch[1]);
        const fEnd = parseFloat(endMatch[1]);
        if (Number.isFinite(fStart) && Number.isFinite(fEnd) && fStart <= 0.4 && fEnd >= 0.6 && fEnd <= 5.5 && totalDuration > fEnd + 1.0) {
          return resolve(Number(fEnd.toFixed(3)));
        }
        return resolve(0);
      }
    );
  });
}

function safeUnlink(filePath) {
  if (!filePath) return;
  fs.unlink(filePath, () => {});
}

app.post('/api/record/remux', (req, res) => {
  const srcExt = String(req.query.sourceExt || 'mp4').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const inputPath = path.join(os.tmpdir(), `butil_rec_in_${id}.${srcExt}`);
  const outputPath = path.join(os.tmpdir(), `butil_rec_out_${id}.mp4`);

  let cleaned = false;
  let ffmpegProc = null;
  const cleanupFiles = () => {
    if (cleaned) return;
    cleaned = true;
    safeUnlink(inputPath);
    safeUnlink(outputPath);
  };

  req.on('aborted', () => {
    if (ffmpegProc) {
      try { ffmpegProc.kill('SIGKILL'); } catch (e) {}
    }
    cleanupFiles();
  });

  const writeStream = fs.createWriteStream(inputPath);
  let receivedBytes = 0;

  req.on('data', chunk => {
    receivedBytes += chunk.length;
  });

  req.pipe(writeStream);

  writeStream.on('error', err => {
    console.error('[Record Remux] Write error:', err);
    cleanupFiles();
    if (!res.headersSent) res.status(500).json({ error: 'Failed to buffer recording' });
  });

  writeStream.on('finish', async () => {
    if (receivedBytes === 0) {
      cleanupFiles();
      return res.status(400).json({ error: 'Empty recording payload' });
    }

    try {
      const probe = await probeMediaStreams(inputPath);
      if (!probe.hasVideo && !probe.hasAudio) {
        cleanupFiles();
        return res.status(400).json({ error: 'No valid media streams found' });
      }

      const trimSec = probe.hasVideo
        ? await detectLeadingFreezeTrimSeconds(inputPath, probe.duration)
        : 0;

      const ffmpegArgs = ['-y', '-fflags', '+genpts'];
      if (trimSec > 0) {
        ffmpegArgs.push('-ss', String(trimSec));
      }
      ffmpegArgs.push('-i', inputPath);
      if (probe.hasVideo) {
        ffmpegArgs.push('-map', '0:v:0');
        if (probe.videoCodec === 'h264' && trimSec === 0) {
          ffmpegArgs.push('-c:v', 'copy');
        } else {
          ffmpegArgs.push('-c:v', 'libx264', '-crf', '15', '-preset', 'veryfast', '-pix_fmt', 'yuv420p');
        }
      }
      if (probe.hasAudio) {
        ffmpegArgs.push('-map', '0:a:0');
        if (probe.audioCodec === 'aac') {
          ffmpegArgs.push('-c:a', 'copy');
        } else {
          ffmpegArgs.push('-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2');
        }
      }
      ffmpegArgs.push('-avoid_negative_ts', 'make_zero', '-movflags', '+faststart', '-f', 'mp4', outputPath);

      ffmpegProc = spawn('ffmpeg', ffmpegArgs);
      let stderrTail = '';
      ffmpegProc.stderr.on('data', d => {
        stderrTail = (stderrTail + d.toString()).slice(-2000);
      });

      ffmpegProc.on('error', procErr => {
        console.error('[Record Remux] ffmpeg spawn error:', procErr);
        cleanupFiles();
        if (!res.headersSent) res.status(500).json({ error: procErr.message });
      });

      ffmpegProc.on('close', code => {
        ffmpegProc = null;
        if (code !== 0) {
          console.error('[Record Remux] ffmpeg exited with code', code, stderrTail);
          cleanupFiles();
          if (!res.headersSent) res.status(500).json({ error: 'ffmpeg remux failed' });
          return;
        }

        fs.stat(outputPath, (statErr, stats) => {
          if (statErr || !stats || stats.size === 0) {
            cleanupFiles();
            if (!res.headersSent) res.status(500).json({ error: 'Remuxed output missing' });
            return;
          }

          res.setHeader('Content-Type', 'video/mp4');
          res.setHeader('Content-Length', stats.size);
          res.setHeader('Cache-Control', 'no-store');

          const readStream = fs.createReadStream(outputPath);
          readStream.on('error', () => {
            cleanupFiles();
            if (!res.headersSent) res.status(500).end();
            else res.end();
          });
          res.on('finish', cleanupFiles);
          res.on('close', cleanupFiles);
          readStream.pipe(res);
        });
      });
    } catch (err) {
      console.error('[Record Remux] Error:', err);
      cleanupFiles();
      if (!res.headersSent) res.status(500).json({ error: err.message });
    }
  });
});

// Serve static files from the root directory
app.use(express.static(__dirname));

// Start server
app.listen(PORT, () => {
  console.log(`\n==================================================`);
  console.log(`🚀 Bindsol.util Server running at http://localhost:${PORT}`);
  console.log(`Watching folders: assets/${FOLDERS.join(', assets/')}`);
  console.log(`Ignoring any backup* folders`);
  console.log(`==================================================\n`);
});
