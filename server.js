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

// Local HLS proxy fallback for streams whose origin/redirect lacks CORS headers
app.get('/api/hls-proxy', async (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
    return res.status(400).json({ error: 'Invalid or missing url query parameter' });
  }

  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch (e) {
    return res.status(400).json({ error: 'Malformed URL' });
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host === '::1' || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host)) {
    return res.status(403).json({ error: 'Private or loopback hosts are not allowed' });
  }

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

// YouTube stream extraction cache
const ytStreamCache = new Map();

function resolveYouTubeUrl(targetUrl, callback) {
  const cached = ytStreamCache.get(targetUrl);
  if (cached && (Date.now() - cached.timestamp < 10 * 60 * 1000)) {
    return callback(null, cached.urls);
  }

  const args = ['-m', 'yt_dlp', '--js-runtimes', `node:${process.execPath}`, '-g', targetUrl];
  execFile('python3', args, { timeout: 30000 }, (err, stdout, stderr) => {
    if (err) {
      return callback(err);
    }
    const urls = stdout.trim().split('\n').filter(Boolean);
    if (!urls.length) {
      return callback(new Error('No stream URLs returned by yt-dlp'));
    }
    ytStreamCache.set(targetUrl, { urls, timestamp: Date.now() });
    callback(null, urls);
  });
}

// Resolution endpoint that returns JSON info with optimal playback method
app.get('/api/youtube/resolve', (req, res) => {
  const targetUrl = req.query.url;
  if (!targetUrl) {
    return res.status(400).json({ error: 'Missing url parameter' });
  }

  resolveYouTubeUrl(targetUrl, (err, urls) => {
    if (err) {
      console.error('[YouTube Resolve] Error:', err.message);
      return res.status(502).json({ error: err.message });
    }

    const vUrl = urls[0];
    if (vUrl.includes('.m3u8') || vUrl.includes('manifest')) {
      return res.json({
        format: 'hls',
        streamUrl: `/api/hls-proxy?url=${encodeURIComponent(vUrl)}`,
        directUrl: vUrl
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

  resolveYouTubeUrl(targetUrl, (err, urls) => {
    if (err) {
      console.error('[YouTube Stream] yt-dlp error:', err.message);
      return res.status(502).json({ error: 'Failed to extract video streams: ' + err.message });
    }

    const vUrl = urls[0];
    const aUrl = urls[1] || urls[0];

    // If single or master URL is an m3u8 playlist, redirect to local HLS proxy
    if (vUrl.includes('.m3u8') || vUrl.includes('manifest')) {
      return res.redirect(`/api/hls-proxy?url=${encodeURIComponent(vUrl)}`);
    }

    // Remux via ffmpeg into fragmented MP4 stream
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'no-cache');

    const ffmpegArgs = [
      '-re',
      '-ss', '0',
      '-i', vUrl,
      '-i', aUrl,
      '-map', '0:v:0',
      '-map', '1:a:0?',
      '-c:v', 'copy',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-f', 'mp4',
      '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
      'pipe:1'
    ];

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
      ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name', '-of', 'json', filePath],
      { timeout: 15000 },
      (err, stdout) => {
        if (err) return reject(err);
        try {
          const parsed = JSON.parse(stdout || '{}');
          const streams = Array.isArray(parsed.streams) ? parsed.streams : [];
          const videoStream = streams.find(s => s.codec_type === 'video');
          const audioStream = streams.find(s => s.codec_type === 'audio');
          resolve({
            hasVideo: Boolean(videoStream),
            hasAudio: Boolean(audioStream),
            videoCodec: videoStream ? String(videoStream.codec_name || '').toLowerCase() : '',
            audioCodec: audioStream ? String(audioStream.codec_name || '').toLowerCase() : ''
          });
        } catch (parseErr) {
          reject(parseErr);
        }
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

      const ffmpegArgs = ['-y', '-i', inputPath];
      if (probe.hasVideo) {
        ffmpegArgs.push('-map', '0:v:0');
        if (probe.videoCodec === 'h264') {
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
      ffmpegArgs.push('-movflags', '+faststart', '-f', 'mp4', outputPath);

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
