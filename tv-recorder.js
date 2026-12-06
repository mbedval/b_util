(function (root) {
  'use strict';

  const DEFAULT_SIGNATURE = 'mux';
  const DEFAULT_CLIP_DURATION_MS = 59000;
  const LONG_RECORD_DURATION_MS = 10 * 60 * 1000; // 10 minutes when Clip is OFF
  const MOBILE_WIDTH = 1080;
  const MOBILE_HEIGHT = 1920;
  const SOCIAL_PLATFORMS = ['instagram', 'twitter', 'tumblr', 'facebook'];
  const SOCIAL_LABELS = {
    instagram: 'Instagram',
    twitter: 'Twitter',
    tumblr: 'Tumblr',
    facebook: 'Facebook'
  };
  const STORAGE_KEYS = {
    mobileMode: 'tv_record_mobile_mode',
    stackMobile: 'tv_record_stack_mobile',
    mobileZoom: 'tv_record_mobile_zoom',
    focusFrame: 'tv_record_focus_frame',
    clipMode: 'tv_record_clip_mode',
    signatureVisible: 'tv_record_sig_visible',
    signatureText: 'tv_record_signature',
    socialSignatures: 'tv_record_social_signatures'
  };

  function safeStorageGet(key) {
    try {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(key);
      }
    } catch (e) {}
    return null;
  }

  function safeStorageSet(key, val) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, val);
      }
    } catch (e) {}
  }

  function normalizeSignatureText(val) {
    if (val === null || val === undefined) return DEFAULT_SIGNATURE;
    const trimmed = String(val).trim().replace(/^@+/, '');
    return trimmed ? trimmed.slice(0, 48) : DEFAULT_SIGNATURE;
  }

  function formatAtHandle(val) {
    return `@${normalizeSignatureText(val)}`;
  }

  function normalizeSocialSignatures(raw, fallbackHandle = DEFAULT_SIGNATURE) {
    const fallback = normalizeSignatureText(fallbackHandle);
    const parsed = (raw && typeof raw === 'object') ? raw : {};
    const out = {};
    for (const key of SOCIAL_PLATFORMS) {
      const entry = parsed[key];
      if (entry && typeof entry === 'object') {
        out[key] = {
          enabled: entry.enabled !== false,
          handle: normalizeSignatureText(entry.handle !== undefined ? entry.handle : fallback)
        };
      } else if (typeof entry === 'string') {
        out[key] = {
          enabled: true,
          handle: normalizeSignatureText(entry)
        };
      } else {
        out[key] = {
          enabled: true,
          handle: fallback
        };
      }
    }
    return out;
  }

  function getCaptureSettings() {
    const mobileRaw = safeStorageGet(STORAGE_KEYS.mobileMode);
    const stackRaw = safeStorageGet(STORAGE_KEYS.stackMobile);
    const zoomRaw = safeStorageGet(STORAGE_KEYS.mobileZoom);
    const focusRaw = safeStorageGet(STORAGE_KEYS.focusFrame);
    const clipRaw = safeStorageGet(STORAGE_KEYS.clipMode);
    const sigVisRaw = safeStorageGet(STORAGE_KEYS.signatureVisible);
    const sigRaw = safeStorageGet(STORAGE_KEYS.signatureText);
    const signatureText = normalizeSignatureText(sigRaw);

    let socialRaw = null;
    const socialJson = safeStorageGet(STORAGE_KEYS.socialSignatures);
    if (socialJson) {
      try {
        socialRaw = JSON.parse(socialJson);
      } catch (e) {}
    }

    return {
      mobileMode: mobileRaw === '1' || mobileRaw === 'true',
      stackMobile: stackRaw === '1' || stackRaw === 'true',
      mobileZoom: zoomRaw === '1' || zoomRaw === 'true',
      focusFrame: focusRaw === '1' || focusRaw === 'true',
      clipMode: clipRaw === null ? true : (clipRaw === '1' || clipRaw === 'true'),
      signatureVisible: sigVisRaw === null ? true : (sigVisRaw === '1' || sigVisRaw === 'true'),
      signatureText,
      socialSignatures: normalizeSocialSignatures(socialRaw, signatureText)
    };
  }

  function getClipSegmentDurationMs(clipMode, customClipMs = 0) {
    if (clipMode === false) {
      return LONG_RECORD_DURATION_MS;
    }
    return Math.max(DEFAULT_CLIP_DURATION_MS, Number(customClipMs) || DEFAULT_CLIP_DURATION_MS);
  }

  function setCaptureSettings(partial = {}) {
    const current = getCaptureSettings();
    const nextSig = partial.signatureText !== undefined
      ? normalizeSignatureText(partial.signatureText)
      : current.signatureText;

    let nextSocial;
    if (partial.socialSignatures === null) {
      nextSocial = normalizeSocialSignatures(null, nextSig);
    } else if (partial.socialSignatures && typeof partial.socialSignatures === 'object') {
      nextSocial = normalizeSocialSignatures(partial.socialSignatures, nextSig);
    } else if (partial.signatureText !== undefined) {
      // Keep platforms synced if all previously matched the old master handle
      const allMatchedOld = SOCIAL_PLATFORMS.every(
        k => current.socialSignatures[k] && current.socialSignatures[k].handle === current.signatureText
      );
      if (allMatchedOld) {
        nextSocial = normalizeSocialSignatures(null, nextSig);
      } else {
        nextSocial = current.socialSignatures;
      }
    } else {
      nextSocial = current.socialSignatures;
    }

    const next = {
      mobileMode: typeof partial.mobileMode === 'boolean' ? partial.mobileMode : current.mobileMode,
      stackMobile: typeof partial.stackMobile === 'boolean' ? partial.stackMobile : current.stackMobile,
      mobileZoom: typeof partial.mobileZoom === 'boolean' ? partial.mobileZoom : current.mobileZoom,
      focusFrame: typeof partial.focusFrame === 'boolean' ? partial.focusFrame : current.focusFrame,
      clipMode: typeof partial.clipMode === 'boolean' ? partial.clipMode : current.clipMode,
      signatureVisible: typeof partial.signatureVisible === 'boolean' ? partial.signatureVisible : current.signatureVisible,
      signatureText: nextSig,
      socialSignatures: nextSocial
    };

    safeStorageSet(STORAGE_KEYS.mobileMode, next.mobileMode ? '1' : '0');
    safeStorageSet(STORAGE_KEYS.stackMobile, next.stackMobile ? '1' : '0');
    safeStorageSet(STORAGE_KEYS.mobileZoom, next.mobileZoom ? '1' : '0');
    safeStorageSet(STORAGE_KEYS.focusFrame, next.focusFrame ? '1' : '0');
    safeStorageSet(STORAGE_KEYS.clipMode, next.clipMode ? '1' : '0');
    safeStorageSet(STORAGE_KEYS.signatureVisible, next.signatureVisible ? '1' : '0');
    safeStorageSet(STORAGE_KEYS.signatureText, next.signatureText);
    safeStorageSet(STORAGE_KEYS.socialSignatures, JSON.stringify(next.socialSignatures));

    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      try {
        window.dispatchEvent(new CustomEvent('tv-recorder-settings-changed', { detail: next }));
      } catch (e) {}
    }
    return next;
  }

  function makeEven(n, fallback) {
    const num = Math.max(2, Math.round(Number(n) || Number(fallback) || 2));
    return num % 2 === 0 ? num : num - 1;
  }

  function formatTimestampParts(date = new Date()) {
    const pad = n => String(n).padStart(2, '0');
    const dateStr = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
    const timeStr = `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
    const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
    return { dateStr, timeStr, stamp };
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function drawHudPill(ctx, text, x, y, opts = {}) {
    const {
      align = 'left',
      baseline = 'top',
      font = 'bold 16px monospace',
      textColor = '#f8fafc',
      bgColor = 'rgba(8, 12, 20, 0.76)',
      borderColor = 'rgba(255, 255, 255, 0.24)',
      padX = 12,
      padY = 7,
      radius = 8,
      dotColor = null,
      dotRadius = 4,
      prefixText = '',
      prefixColor = '#38bdf8'
    } = opts;

    ctx.save();
    ctx.font = font;
    const textMetrics = ctx.measureText(text);
    const prefixMetrics = prefixText ? ctx.measureText(prefixText) : { width: 0 };
    const dotSpace = dotColor ? (dotRadius * 2 + 8) : 0;
    const prefixSpace = prefixText ? (prefixMetrics.width + 8) : 0;

    const fontSizeMatch = /(\d+(?:\.\d+)?)px/.exec(font);
    const fontSize = fontSizeMatch ? parseFloat(fontSizeMatch[1]) : 16;

    const boxW = Math.ceil(padX * 2 + dotSpace + prefixSpace + textMetrics.width);
    const boxH = Math.ceil(padY * 2 + fontSize * 1.15);

    const boxX = align === 'right' ? (x - boxW) : x;
    const boxY = baseline === 'bottom' ? (y - boxH) : y;

    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;

    drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, radius);
    ctx.fillStyle = bgColor;
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    let cursorX = boxX + padX;
    const centerY = boxY + boxH / 2;

    if (dotColor) {
      ctx.beginPath();
      ctx.arc(cursorX + dotRadius, centerY, dotRadius, 0, Math.PI * 2);
      ctx.fillStyle = dotColor;
      ctx.fill();
      cursorX += dotSpace;
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    if (prefixText) {
      ctx.fillStyle = prefixColor;
      ctx.fillText(prefixText, cursorX, centerY + 0.5);
      cursorX += prefixSpace;
    }

    ctx.fillStyle = textColor;
    ctx.fillText(text, cursorX, centerY + 0.5);
    ctx.restore();

    return { x: boxX, y: boxY, w: boxW, h: boxH };
  }

  function drawCornerBrackets(ctx, x, y, w, h, len, lineWidth, color, shadowColor) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = 'square';
    ctx.lineJoin = 'miter';
    if (shadowColor) {
      ctx.shadowColor = shadowColor;
      ctx.shadowBlur = 6;
    }

    // Top-left
    ctx.beginPath();
    ctx.moveTo(x, y + len);
    ctx.lineTo(x, y);
    ctx.lineTo(x + len, y);
    // Top-right
    ctx.moveTo(x + w - len, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + len);
    // Bottom-right
    ctx.moveTo(x + w, y + h - len);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w - len, y + h);
    // Bottom-left
    ctx.moveTo(x + len, y + h);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x, y + h - len);
    ctx.stroke();
    ctx.restore();
  }

  function drawSocialLogo(ctx, platform, x, y, size) {
    ctx.save();
    const r = Math.max(3, size * 0.24);
    if (platform === 'instagram') {
      const grad = ctx.createLinearGradient(x, y + size, x + size, y);
      grad.addColorStop(0, '#f58529');
      grad.addColorStop(0.45, '#dd2a7b');
      grad.addColorStop(0.8, '#8134af');
      grad.addColorStop(1, '#515bd4');
      drawRoundedRectPath(ctx, x, y, size, size, r);
      ctx.fillStyle = grad;
      ctx.fill();

      const pad = size * 0.19;
      const inner = size - pad * 2;
      drawRoundedRectPath(ctx, x + pad, y + pad, inner, inner, inner * 0.28);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.2, size * 0.085);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x + size / 2, y + size / 2, size * 0.17, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x + size * 0.71, y + size * 0.29, size * 0.055, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else if (platform === 'twitter') {
      drawRoundedRectPath(ctx, x, y, size, size, r);
      ctx.fillStyle = '#1da1f2';
      ctx.fill();

      // Classic Twitter bird silhouette scaled to icon box
      ctx.translate(x + size * 0.16, y + size * 0.21);
      const s = size * 0.68;
      ctx.beginPath();
      ctx.moveTo(s * 0.98, s * 0.16);
      ctx.quadraticCurveTo(s * 0.9, s * 0.2, s * 0.84, s * 0.21);
      ctx.quadraticCurveTo(s * 0.92, s * 0.14, s * 0.95, s * 0.05);
      ctx.quadraticCurveTo(s * 0.86, s * 0.11, s * 0.78, s * 0.13);
      ctx.quadraticCurveTo(s * 0.68, s * 0.02, s * 0.54, s * 0.04);
      ctx.quadraticCurveTo(s * 0.37, s * 0.07, s * 0.39, s * 0.26);
      ctx.quadraticCurveTo(s * 0.19, s * 0.24, s * 0.06, s * 0.08);
      ctx.quadraticCurveTo(s * 0.0, s * 0.22, s * 0.12, s * 0.33);
      ctx.quadraticCurveTo(s * 0.06, s * 0.33, s * 0.02, s * 0.3);
      ctx.quadraticCurveTo(s * 0.03, s * 0.44, s * 0.17, s * 0.48);
      ctx.quadraticCurveTo(s * 0.11, s * 0.5, s * 0.07, s * 0.49);
      ctx.quadraticCurveTo(s * 0.12, s * 0.61, s * 0.26, s * 0.62);
      ctx.quadraticCurveTo(s * 0.15, s * 0.71, s * 0.0, s * 0.7);
      ctx.quadraticCurveTo(s * 0.18, s * 0.82, s * 0.42, s * 0.8);
      ctx.quadraticCurveTo(s * 0.78, s * 0.77, s * 0.86, s * 0.35);
      ctx.quadraticCurveTo(s * 0.94, s * 0.27, s * 0.98, s * 0.16);
      ctx.closePath();
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    } else if (platform === 'tumblr') {
      drawRoundedRectPath(ctx, x, y, size, size, r);
      ctx.fillStyle = '#36465d';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(size * 0.78)}px Georgia, "Times New Roman", serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('t', x + size * 0.5, y + size * 0.54);
    } else if (platform === 'facebook') {
      drawRoundedRectPath(ctx, x, y, size, size, r);
      ctx.fillStyle = '#1877f2';
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.round(size * 0.82)}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('f', x + size * 0.53, y + size * 0.58);
    }
    ctx.restore();
  }

  function getSocialSignatureEntries(signatureText, socialSignatures) {
    const normalized = normalizeSocialSignatures(socialSignatures, signatureText);
    const active = SOCIAL_PLATFORMS
      .filter(k => normalized[k] && normalized[k].enabled)
      .map(k => ({
        platform: k,
        text: formatAtHandle(normalized[k].handle)
      }));

    if (!active.length) {
      return {
        unified: true,
        entries: [{ platform: null, text: formatAtHandle(signatureText) }]
      };
    }

    const firstText = active[0].text;
    const allSame = active.every(e => e.text === firstText);
    return {
      unified: allSame,
      entries: active
    };
  }

  function drawSocialSignatureBadge(ctx, width, height, vr, options = {}) {
    const {
      mobileMode = false,
      stackMobile = false,
      mobileZoom = false,
      signatureText = DEFAULT_SIGNATURE,
      socialSignatures = null,
      sigPx = 18,
      hudInset = 32
    } = options;

    const minDim = Math.min(width, height);
    const sigFont = `800 ${sigPx}px "Segoe UI", system-ui, -apple-system, sans-serif`;
    const iconSize = Math.max(16, Math.round(sigPx * 1.08));
    const iconGap = Math.max(5, Math.round(iconSize * 0.28));
    const itemGap = Math.max(12, Math.round(sigPx * 0.65));
    const padX = Math.round(sigPx * 0.72);
    const padY = Math.round(sigPx * 0.44);

    const { unified, entries } = getSocialSignatureEntries(signatureText, socialSignatures);

    ctx.save();
    ctx.font = sigFont;

    let rows = [];
    if (unified) {
      const iconsOnly = entries.filter(e => e.platform).map(e => e.platform);
      const handleText = entries[0].text;
      const iconsW = iconsOnly.length > 0 ? (iconsOnly.length * iconSize + (iconsOnly.length - 1) * iconGap + iconGap * 1.4) : 0;
      const textW = ctx.measureText(handleText).width;
      rows.push({
        type: 'unified',
        platforms: iconsOnly,
        text: handleText,
        width: iconsW + textW
      });
    } else {
      const items = entries.map(e => ({
        platform: e.platform,
        text: e.text,
        width: iconSize + iconGap + ctx.measureText(e.text).width
      }));
      const maxContentW = Math.max(260, vr.w * 0.78 - padX * 2);
      const singleRowW = items.reduce((acc, it, idx) => acc + it.width + (idx > 0 ? itemGap : 0), 0);

      if (singleRowW <= maxContentW || items.length <= 2) {
        rows.push({ type: 'items', items, width: singleRowW });
      } else {
        const splitIdx = Math.ceil(items.length / 2);
        const r1 = items.slice(0, splitIdx);
        const r2 = items.slice(splitIdx);
        rows.push({
          type: 'items',
          items: r1,
          width: r1.reduce((acc, it, idx) => acc + it.width + (idx > 0 ? itemGap : 0), 0)
        });
        rows.push({
          type: 'items',
          items: r2,
          width: r2.reduce((acc, it, idx) => acc + it.width + (idx > 0 ? itemGap : 0), 0)
        });
      }
    }

    const rowHeight = Math.max(iconSize, Math.ceil(sigPx * 1.15));
    const rowGap = Math.max(6, Math.round(sigPx * 0.35));
    const contentW = Math.max(...rows.map(r => r.width));
    const contentH = rows.length * rowHeight + (rows.length - 1) * rowGap;
    const boxW = Math.ceil(padX * 2 + contentW);
    const boxH = Math.ceil(padY * 2 + contentH);

    const fullBleed = !mobileMode || mobileZoom || stackMobile || (vr.y + vr.h >= height - hudInset - 20);
    const anchorRightX = fullBleed
      ? (width - hudInset - Math.max(12, Math.round(minDim * 0.012)))
      : (vr.x + vr.w - Math.max(20, Math.round(minDim * 0.024)));
    const anchorBottomY = fullBleed
      ? (height - hudInset - Math.max(12, Math.round(minDim * 0.012)))
      : Math.round(vr.y + vr.h + boxH * 0.45);

    const boxX = Math.max(12, anchorRightX - boxW);
    const boxY = anchorBottomY - boxH;

    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 2;

    drawRoundedRectPath(ctx, boxX, boxY, boxW, boxH, 9);
    ctx.fillStyle = 'rgba(6, 11, 22, 0.78)';
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = mobileMode ? 'rgba(56, 189, 248, 0.65)' : 'rgba(74, 222, 128, 0.6)';
    ctx.stroke();

    let curY = boxY + padY;
    for (const row of rows) {
      let curX = boxX + padX;
      const centerY = curY + rowHeight / 2;

      if (row.type === 'unified') {
        for (const p of row.platforms) {
          drawSocialLogo(ctx, p, curX, Math.round(centerY - iconSize / 2), iconSize);
          curX += iconSize + iconGap;
        }
        if (row.platforms.length > 0) curX += iconGap * 0.4;
        ctx.font = sigFont;
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(row.text, curX, centerY + 0.5);
      } else {
        for (let i = 0; i < row.items.length; i++) {
          const it = row.items[i];
          if (it.platform) {
            drawSocialLogo(ctx, it.platform, curX, Math.round(centerY - iconSize / 2), iconSize);
            curX += iconSize + iconGap;
          }
          ctx.font = sigFont;
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(it.text, curX, centerY + 0.5);
          curX += ctx.measureText(it.text).width + itemGap;
        }
      }
      curY += rowHeight + rowGap;
    }

    ctx.restore();
    return { x: boxX, y: boxY, w: boxW, h: boxH };
  }

  function drawStaticFocusHud(ctx, width, height, videoRect, options = {}) {
    const {
      mobileMode = false,
      stackMobile = false,
      mobileZoom = false,
      signatureVisible = true,
      signatureText = DEFAULT_SIGNATURE,
      socialSignatures = null,
      channelName = 'LIVE STREAM'
    } = options;

    const minDim = Math.min(width, height);
    const pad = Math.max(16, Math.round(minDim * 0.03));
    const bracketLen = Math.max(24, Math.round(minDim * 0.048));
    const bracketThick = Math.max(2, Math.round(minDim * 0.0034));

    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);

    const tickLen = Math.max(8, Math.round(minDim * 0.014));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = Math.max(1.5, bracketThick * 0.5);
    ctx.beginPath();
    ctx.moveTo(width / 2, pad);
    ctx.lineTo(width / 2, pad + tickLen);
    ctx.moveTo(width / 2, height - pad);
    ctx.lineTo(width / 2, height - pad - tickLen);
    ctx.moveTo(pad, height / 2);
    ctx.lineTo(pad + tickLen, height / 2);
    ctx.moveTo(width - pad, height / 2);
    ctx.lineTo(width - pad - tickLen, height / 2);
    ctx.stroke();
    ctx.restore();

    // Outer main camera viewfinder white corner brackets
    drawCornerBrackets(
      ctx,
      pad,
      pad,
      width - pad * 2,
      height - pad * 2,
      bracketLen,
      bracketThick,
      'rgba(248, 250, 252, 0.92)',
      'rgba(0, 0, 0, 0.85)'
    );

    // Green corner brackets inside the white border, hugging the video border
    const vr = videoRect || { x: 0, y: 0, w: width, h: height };
    const isPortraitMode = Boolean(mobileMode || stackMobile);
    const fullBleed = !isPortraitMode || (!stackMobile && mobileZoom) || (vr.w >= width - pad * 2 && vr.h >= height - pad * 2);
    const greenInset = fullBleed ? (pad + Math.max(10, Math.round(minDim * 0.012))) : 8;
    const greenRect = fullBleed
      ? { x: greenInset, y: greenInset, w: width - greenInset * 2, h: height - greenInset * 2 }
      : { x: vr.x + greenInset, y: vr.y + greenInset, w: vr.w - greenInset * 2, h: vr.h - greenInset * 2 };
    const greenLen = fullBleed
      ? Math.max(20, Math.round(bracketLen * 0.78))
      : Math.max(18, Math.round(Math.min(vr.w, vr.h) * 0.055));

    drawCornerBrackets(
      ctx,
      greenRect.x,
      greenRect.y,
      greenRect.w,
      greenRect.h,
      greenLen,
      Math.max(2, Math.round(bracketThick * 0.8)),
      'rgba(74, 222, 128, 0.82)',
      'rgba(0, 0, 0, 0.75)'
    );

    // Center '+' crosshair only (no inner square corners so the streamed video stays unobstructed)
    ctx.save();
    const vrMin = Math.min(vr.w, vr.h);
    const cx = vr.x + vr.w / 2;
    const cy = vr.y + vr.h / 2;
    const crossArm = Math.max(8, Math.round(vrMin * 0.018));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = Math.max(1.5, minDim * 0.002);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.moveTo(cx - crossArm, cy);
    ctx.lineTo(cx + crossArm, cy);
    ctx.moveTo(cx, cy - crossArm);
    ctx.lineTo(cx, cy + crossArm);
    ctx.stroke();
    ctx.restore();

    const hudPx = Math.max(12, Math.round(minDim * 0.016));
    const sigPx = Math.max(14, Math.round(minDim * 0.019));
    const hudFont = `700 ${hudPx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    const hudInset = pad + Math.max(10, Math.round(minDim * 0.012));

    // Top-right label: Channel + Mobile/Stack/HD + Resolution
    const cleanCh = String(channelName || 'STREAM').trim().replace(/\s+/g, ' ').slice(0, 22).toUpperCase();
    const modeTag = stackMobile
      ? (mobileZoom ? 'STACK 9:16 ZOOM' : 'STACK 9:16')
      : (mobileMode ? (mobileZoom ? 'MOBILE 9:16 ZOOM' : 'MOBILE 9:16') : 'HD');
    const topRightText = `${cleanCh} • ${modeTag} • ${width}×${height}`;
    drawHudPill(ctx, topRightText, width - hudInset, hudInset, {
      align: 'right',
      baseline: 'top',
      font: hudFont,
      textColor: '#e2e8f0',
      borderColor: stackMobile
        ? 'rgba(245, 158, 11, 0.6)'
        : (mobileMode ? 'rgba(56, 189, 248, 0.55)' : 'rgba(255, 255, 255, 0.25)'),
      padX: Math.round(hudPx * 0.75),
      padY: Math.round(hudPx * 0.45)
    });

    // Social Media Signature badge overlaid cleanly at the bottom margin when visible
    if (signatureVisible) {
      drawSocialSignatureBadge(ctx, width, height, vr, {
        mobileMode: isPortraitMode,
        stackMobile,
        mobileZoom,
        signatureText,
        socialSignatures,
        sigPx,
        hudInset
      });
    }
  }

  function drawDynamicFocusHud(ctx, width, height, options = {}) {
    const {
      isRecording = false,
      elapsedSec = 0,
      modeLabel = 'SNAP'
    } = options;

    const minDim = Math.min(width, height);
    const pad = Math.max(16, Math.round(minDim * 0.03));
    const hudPx = Math.max(12, Math.round(minDim * 0.016));
    const hudFont = `700 ${hudPx}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
    const hudInset = pad + Math.max(10, Math.round(minDim * 0.012));

    // Top-left label: REC timer or CAM SNAP + FOCUS LOCK
    const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
    const ss = String(Math.floor(elapsedSec % 60)).padStart(2, '0');
    const recBlink = !isRecording || (Math.floor(elapsedSec * 2) % 2 === 0);
    const topLeftText = isRecording
      ? `REC ${mm}:${ss} • AF LOCK`
      : `${modeLabel} • FOCUS LOCK`;
    drawHudPill(ctx, topLeftText, hudInset, hudInset, {
      align: 'left',
      baseline: 'top',
      font: hudFont,
      dotColor: isRecording ? (recBlink ? '#ef4444' : 'rgba(239, 68, 68, 0.25)') : '#4ade80',
      dotRadius: Math.max(4, Math.round(hudPx * 0.3)),
      borderColor: isRecording ? 'rgba(248, 113, 113, 0.55)' : 'rgba(74, 222, 128, 0.5)',
      padX: Math.round(hudPx * 0.75),
      padY: Math.round(hudPx * 0.45)
    });

    // Bottom-left label: Focus Frame + Date/Time
    const { dateStr, timeStr } = formatTimestampParts(new Date());
    const bottomLeftText = `FOCUS FRAME • ${dateStr} ${timeStr}`;
    drawHudPill(ctx, bottomLeftText, hudInset, height - hudInset, {
      align: 'left',
      baseline: 'bottom',
      font: hudFont,
      textColor: '#cbd5e1',
      borderColor: 'rgba(255, 255, 255, 0.22)',
      padX: Math.round(hudPx * 0.75),
      padY: Math.round(hudPx * 0.45)
    });
  }

  function drawCameraFocusOverlay(ctx, width, height, videoRect, options = {}) {
    drawStaticFocusHud(ctx, width, height, videoRect, options);
    drawDynamicFocusHud(ctx, width, height, options);
  }

  function computeStackMobileLayout(width, height) {
    const W = width || MOBILE_WIDTH;
    const H = height || MOBILE_HEIGHT;
    // Allocate free vertical margin budget: 50% top, 15% span gap, 35% bottom
    const totalFreeH = Math.round(H * (320 / 1920));
    const topFree = Math.round(totalFreeH * 0.50);
    const midGap = Math.round(totalFreeH * 0.15);
    const bottomFree = totalFreeH - topFree - midGap;
    const sideMargin = Math.max(12, Math.round(W * (24 / 1080)));
    const cardW = W - sideMargin * 2;
    const availableCardH = H - topFree - midGap - bottomFree;
    const cardH = Math.floor(availableCardH / 2);
    const topCard = { x: sideMargin, y: topFree, w: cardW, h: cardH };
    const bottomCard = { x: sideMargin, y: topFree + cardH + midGap, w: cardW, h: cardH };
    const cornerRadius = Math.max(10, Math.round(W * (18 / 1080)));
    return {
      width: W,
      height: H,
      totalFreeH,
      topFree,
      midGap,
      bottomFree,
      sideMargin,
      cornerRadius,
      topCard,
      bottomCard,
      unionRect: {
        x: sideMargin,
        y: topCard.y,
        w: cardW,
        h: (bottomCard.y + bottomCard.h) - topCard.y
      }
    };
  }

  function drawPortraitAmbientBackground(ctx, video, W, H, vw, vh, activeFilter, bgCanvas, hudCache) {
    if (bgCanvas) {
      const bgW = bgCanvas.width;
      const bgH = bgCanvas.height;
      const shouldRefreshBg = !hudCache || (hudCache.frameCount % 2 === 0);
      if (shouldRefreshBg) {
        const bgCtx = bgCanvas.getContext('2d');
        bgCtx.save();
        bgCtx.clearRect(0, 0, bgW, bgH);
        const coverScale = Math.max(bgW / vw, bgH / vh);
        const cw = vw * coverScale;
        const ch = vh * coverScale;
        const cx = (bgW - cw) / 2;
        const cy = (bgH - ch) / 2;
        if (activeFilter) bgCtx.filter = activeFilter;
        bgCtx.drawImage(video, cx, cy, cw, ch);
        bgCtx.restore();
      }
      ctx.drawImage(bgCanvas, 0, 0, W, H);
    } else {
      ctx.fillStyle = '#070b14';
      ctx.fillRect(0, 0, W, H);
    }

    if (!hudCache || !hudCache.vignetteGradient) {
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, 'rgba(4, 8, 16, 0.62)');
      grad.addColorStop(0.28, 'rgba(4, 8, 16, 0.42)');
      grad.addColorStop(0.72, 'rgba(4, 8, 16, 0.42)');
      grad.addColorStop(1, 'rgba(4, 8, 16, 0.68)');
      if (hudCache) hudCache.vignetteGradient = grad;
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = hudCache.vignetteGradient;
    }
    ctx.fillRect(0, 0, W, H);
  }

  function drawStackHalfPanel(ctx, video, srcX, srcW, srcH, card, cornerR, effectiveZoom, activeFilter) {
    ctx.save();
    drawRoundedRectPath(ctx, card.x, card.y, card.w, card.h, cornerR);
    ctx.fillStyle = 'rgba(4, 8, 18, 0.78)';
    ctx.fill();
    ctx.clip();

    if (effectiveZoom) {
      const coverScale = Math.max(card.w / srcW, card.h / srcH);
      const cropW = Math.min(srcW, card.w / coverScale);
      const cropH = Math.min(srcH, card.h / coverScale);
      const cropX = srcX + Math.max(0, (srcW - cropW) / 2);
      const cropY = Math.max(0, (srcH - cropH) / 2);
      if (activeFilter) ctx.filter = activeFilter;
      ctx.drawImage(video, cropX, cropY, cropW, cropH, card.x, card.y, card.w, card.h);
    } else {
      const fitScale = Math.min(card.w / srcW, card.h / srcH);
      const drawW = Math.round(srcW * fitScale);
      const drawH = Math.round(srcH * fitScale);
      const drawX = Math.round(card.x + (card.w - drawW) / 2);
      const drawY = Math.round(card.y + (card.h - drawH) / 2);
      if (activeFilter) ctx.filter = activeFilter;
      ctx.drawImage(video, srcX, 0, srcW, srcH, drawX, drawY, drawW, drawH);
    }
    ctx.restore();

    ctx.save();
    drawRoundedRectPath(ctx, card.x, card.y, card.w, card.h, cornerR);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function renderCompositedFrame(ctx, video, opts = {}) {
    const {
      width,
      height,
      mobileMode = false,
      stackMobile = false,
      mobileZoom = false,
      focusFrame = false,
      signatureVisible = true,
      signatureText = DEFAULT_SIGNATURE,
      socialSignatures = null,
      channelName = 'STREAM',
      isRecording = false,
      elapsedSec = 0,
      modeLabel = 'SNAP',
      videoFilter = '',
      bgCanvas = null,
      hudCache = null
    } = opts;

    const effectiveStack = Boolean(stackMobile);
    const isPortraitMode = Boolean(mobileMode || effectiveStack);
    const effectiveZoom = Boolean(isPortraitMode && mobileZoom);
    const effectiveFocus = Boolean(isPortraitMode && focusFrame);
    const effectiveSignature = Boolean(isPortraitMode && signatureVisible);

    const W = width;
    const H = height;
    const vw = (video && video.videoWidth) || 1920;
    const vh = (video && video.videoHeight) || 1080;
    const activeFilter = (videoFilter && videoFilter !== 'none') ? videoFilter : '';

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    let videoRect;

    if (effectiveStack) {
      drawPortraitAmbientBackground(ctx, video, W, H, vw, vh, activeFilter, bgCanvas, hudCache);
      const layout = computeStackMobileLayout(W, H);
      const leftSrcW = vw / 2;
      const rightSrcW = vw - leftSrcW;
      // Left half stacked on top, right half stacked on bottom
      drawStackHalfPanel(ctx, video, 0, leftSrcW, vh, layout.topCard, layout.cornerRadius, effectiveZoom, activeFilter);
      drawStackHalfPanel(ctx, video, leftSrcW, rightSrcW, vh, layout.bottomCard, layout.cornerRadius, effectiveZoom, activeFilter);
      videoRect = layout.unionRect;
    } else if (mobileMode) {
      if (effectiveZoom) {
        // Central zoom (9:16 cover crop around horizontal/vertical center)
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, W, H);

        const coverScale = Math.max(W / vw, H / vh);
        const srcW = Math.min(vw, W / coverScale);
        const srcH = Math.min(vh, H / coverScale);
        const srcX = Math.max(0, (vw - srcW) / 2);
        const srcY = Math.max(0, (vh - srcH) / 2);

        if (activeFilter) {
          ctx.save();
          ctx.filter = activeFilter;
          ctx.drawImage(video, srcX, srcY, srcW, srcH, 0, 0, W, H);
          ctx.restore();
        } else {
          ctx.drawImage(video, srcX, srcY, srcW, srcH, 0, 0, W, H);
        }

        videoRect = { x: 0, y: 0, w: W, h: H };
      } else {
        drawPortraitAmbientBackground(ctx, video, W, H, vw, vh, activeFilter, bgCanvas, hudCache);

        // 2. Full source video fitted cleanly inside 9:16 portrait view (no cropping)
        const fitScale = Math.min(W / vw, H / vh);
        const drawW = Math.round(vw * fitScale);
        const drawH = Math.round(vh * fitScale);
        const drawX = Math.round((W - drawW) / 2);
        const drawY = Math.round((H - drawH) / 2);

        // Subtle frame shadow border without expensive shadowBlur per frame
        ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.fillRect(drawX, drawY - 4, drawW, drawH + 8);

        if (activeFilter) {
          ctx.save();
          ctx.filter = activeFilter;
          ctx.drawImage(video, drawX, drawY, drawW, drawH);
          ctx.restore();
        } else {
          ctx.drawImage(video, drawX, drawY, drawW, drawH);
        }

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
        ctx.lineWidth = 2;
        ctx.strokeRect(drawX, drawY, drawW, drawH);

        videoRect = { x: drawX, y: drawY, w: drawW, h: drawH };
      }
    } else {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, W, H);

      if (activeFilter) {
        ctx.save();
        ctx.filter = activeFilter;
        ctx.drawImage(video, 0, 0, W, H);
        ctx.restore();
      } else {
        ctx.drawImage(video, 0, 0, W, H);
      }

      videoRect = { x: 0, y: 0, w: W, h: H };
    }

    if (effectiveFocus) {
      if (hudCache && hudCache.staticCanvas && hudCache.dynamicCanvas) {
        const staticKey = `${W}x${H}|${isPortraitMode}|${effectiveStack}|${effectiveZoom}|${effectiveSignature}|${videoRect.x},${videoRect.y},${videoRect.w},${videoRect.h}|${channelName}|${signatureText}|${JSON.stringify(socialSignatures)}`;
        if (hudCache.staticKey !== staticKey) {
          hudCache.staticKey = staticKey;
          const sCtx = hudCache.staticCanvas.getContext('2d');
          sCtx.clearRect(0, 0, W, H);
          drawStaticFocusHud(sCtx, W, H, videoRect, {
            mobileMode: isPortraitMode,
            stackMobile: effectiveStack,
            mobileZoom: effectiveZoom,
            signatureVisible: effectiveSignature,
            signatureText,
            socialSignatures,
            channelName
          });
        }
        const halfSecTick = Math.floor(elapsedSec * 2);
        const wallSecTick = Math.floor(Date.now() / 1000);
        const dynKey = `${halfSecTick}|${wallSecTick}|${isRecording}|${modeLabel}`;
        if (hudCache.dynKey !== dynKey) {
          hudCache.dynKey = dynKey;
          const dCtx = hudCache.dynamicCanvas.getContext('2d');
          dCtx.clearRect(0, 0, W, H);
          drawDynamicFocusHud(dCtx, W, H, {
            isRecording,
            elapsedSec,
            modeLabel
          });
        }
        ctx.drawImage(hudCache.staticCanvas, 0, 0);
        ctx.drawImage(hudCache.dynamicCanvas, 0, 0);
      } else {
        drawCameraFocusOverlay(ctx, W, H, videoRect, {
          mobileMode: isPortraitMode,
          stackMobile: effectiveStack,
          mobileZoom: effectiveZoom,
          signatureVisible: effectiveSignature,
          signatureText,
          socialSignatures,
          channelName,
          isRecording,
          elapsedSec,
          modeLabel
        });
      }
    } else if (effectiveSignature) {
      const minDim = Math.min(W, H);
      const pad = Math.max(16, Math.round(minDim * 0.03));
      const sigPx = Math.max(14, Math.round(minDim * 0.019));
      const hudInset = pad + Math.max(10, Math.round(minDim * 0.012));
      if (hudCache && hudCache.staticCanvas) {
        const staticKey = `sigonly|${W}x${H}|${isPortraitMode}|${effectiveStack}|${effectiveZoom}|${effectiveSignature}|${videoRect.x},${videoRect.y},${videoRect.w},${videoRect.h}|${signatureText}|${JSON.stringify(socialSignatures)}`;
        if (hudCache.staticKey !== staticKey) {
          hudCache.staticKey = staticKey;
          const sCtx = hudCache.staticCanvas.getContext('2d');
          sCtx.clearRect(0, 0, W, H);
          drawSocialSignatureBadge(sCtx, W, H, videoRect, {
            mobileMode: isPortraitMode,
            stackMobile: effectiveStack,
            mobileZoom: effectiveZoom,
            signatureText,
            socialSignatures,
            sigPx,
            hudInset
          });
        }
        ctx.drawImage(hudCache.staticCanvas, 0, 0);
      } else {
        drawSocialSignatureBadge(ctx, W, H, videoRect, {
          mobileMode: isPortraitMode,
          stackMobile: effectiveStack,
          mobileZoom: effectiveZoom,
          signatureText,
          socialSignatures,
          sigPx,
          hudInset
        });
      }
    }

    if (hudCache) hudCache.frameCount++;
    ctx.restore();
    return videoRect;
  }

  const TRANSITION_TYPES = ['smooth-morph', 'iris-reveal', 'shutter-sweep'];

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function lerpNum(a, b, t) {
    return a + (b - a) * t;
  }

  function ensureTransitionBuffers(cache, width, height) {
    if (!cache || typeof document === 'undefined') return null;
    if (!cache.fromCanvas) {
      cache.fromCanvas = document.createElement('canvas');
      cache.toCanvas = document.createElement('canvas');
      cache.hudOverlayCanvas = document.createElement('canvas');
      cache.fromHudCache = {
        staticCanvas: document.createElement('canvas'),
        dynamicCanvas: document.createElement('canvas'),
        staticKey: '',
        dynKey: '',
        vignetteGradient: null,
        frameCount: 0
      };
    }
    for (const c of [cache.fromCanvas, cache.toCanvas, cache.hudOverlayCanvas, cache.fromHudCache.staticCanvas, cache.fromHudCache.dynamicCanvas]) {
      if (c.width !== width) c.width = width;
      if (c.height !== height) c.height = height;
    }
    return cache;
  }

  function renderCompositedTransition(ctx, video, transition, opts = {}) {
    const {
      width,
      height,
      mobileMode = true,
      signatureText = DEFAULT_SIGNATURE,
      socialSignatures = null,
      channelName = 'STREAM',
      isRecording = false,
      elapsedSec = 0,
      modeLabel = 'REC',
      videoFilter = '',
      bgCanvas = null,
      hudCache = null
    } = opts;

    const W = width;
    const H = height;
    const vw = (video && video.videoWidth) || 1920;
    const vh = (video && video.videoHeight) || 1080;
    const activeFilter = (videoFilter && videoFilter !== 'none') ? videoFilter : '';
    const t = Math.max(0, Math.min(1, Number(transition && transition.progress) || 0));
    const ease = easeInOutCubic(t);
    const type = (transition && transition.type) || 'smooth-morph';
    const fromStack = Boolean(transition && transition.fromStack);
    const toStack = Boolean(transition && transition.toStack);
    const fromZoom = Boolean(transition && transition.fromZoom);
    const toZoom = Boolean(transition && transition.toZoom);
    const fromFocus = Boolean(transition && transition.fromFocus);
    const toFocus = Boolean(transition && transition.toFocus);
    const fromSig = transition && typeof transition.fromSignature === 'boolean' ? transition.fromSignature : true;
    const toSig = transition && typeof transition.toSignature === 'boolean' ? transition.toSignature : true;

    if (type === 'smooth-morph' && !fromStack && !toStack && fromSig === toSig) {
      const z = fromZoom === toZoom ? (toZoom ? 1 : 0) : (fromZoom ? (1 - ease) : ease);

      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, W, H);

      // Ambient background fades out as zoom approaches 1
      if (z < 0.999) {
        ctx.save();
        ctx.globalAlpha = 1 - z;
        if (bgCanvas) {
          const bgW = bgCanvas.width;
          const bgH = bgCanvas.height;
          const bgCtx = bgCanvas.getContext('2d');
          bgCtx.save();
          bgCtx.clearRect(0, 0, bgW, bgH);
          const bgScale = Math.max(bgW / vw, bgH / vh);
          const cw = vw * bgScale;
          const ch = vh * bgScale;
          if (activeFilter) bgCtx.filter = activeFilter;
          bgCtx.drawImage(video, (bgW - cw) / 2, (bgH - ch) / 2, cw, ch);
          bgCtx.restore();
          ctx.drawImage(bgCanvas, 0, 0, W, H);
        } else {
          ctx.fillStyle = '#070b14';
          ctx.fillRect(0, 0, W, H);
        }
        const grad = (hudCache && hudCache.vignetteGradient) || ctx.createLinearGradient(0, 0, 0, H);
        if (hudCache && !hudCache.vignetteGradient) {
          grad.addColorStop(0, 'rgba(4, 8, 16, 0.62)');
          grad.addColorStop(0.28, 'rgba(4, 8, 16, 0.42)');
          grad.addColorStop(0.72, 'rgba(4, 8, 16, 0.42)');
          grad.addColorStop(1, 'rgba(4, 8, 16, 0.68)');
          hudCache.vignetteGradient = grad;
        }
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }

      // Interpolate between proportional center fit (z=0) and central zoom (z=1)
      const fitScale = Math.min(W / vw, H / vh);
      const fitW = vw * fitScale;
      const fitH = vh * fitScale;
      const fitX = (W - fitW) / 2;
      const fitY = (H - fitH) / 2;

      const coverScale = Math.max(W / vw, H / vh);
      const coverSrcW = Math.min(vw, W / coverScale);
      const coverSrcH = Math.min(vh, H / coverScale);
      const coverSrcX = Math.max(0, (vw - coverSrcW) / 2);
      const coverSrcY = Math.max(0, (vh - coverSrcH) / 2);

      const sx = lerpNum(0, coverSrcX, z);
      const sy = lerpNum(0, coverSrcY, z);
      const sw = lerpNum(vw, coverSrcW, z);
      const sh = lerpNum(vh, coverSrcH, z);
      const dx = lerpNum(fitX, 0, z);
      const dy = lerpNum(fitY, 0, z);
      const dw = lerpNum(fitW, W, z);
      const dh = lerpNum(fitH, H, z);

      if (activeFilter) {
        ctx.save();
        ctx.filter = activeFilter;
        ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
        ctx.restore();
      } else {
        ctx.drawImage(video, sx, sy, sw, sh, dx, dy, dw, dh);
      }

      if (z < 0.999) {
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.18 * (1 - z)).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.strokeRect(dx, dy, dw, dh);
      }

      const vr = { x: Math.round(dx), y: Math.round(dy), w: Math.round(dw), h: Math.round(dh) };
      const focusAlpha = fromFocus === toFocus ? (toFocus ? 1 : 0) : (fromFocus ? (1 - ease) : ease);
      if (focusAlpha > 0.01) {
        ctx.save();
        ctx.globalAlpha = focusAlpha;
        drawCameraFocusOverlay(ctx, W, H, vr, {
          mobileMode,
          mobileZoom: z >= 0.5,
          signatureVisible: toSig,
          signatureText,
          socialSignatures,
          channelName,
          isRecording,
          elapsedSec,
          modeLabel
        });
        ctx.restore();
      } else if (toSig) {
        const minDim = Math.min(W, H);
        const pad = Math.max(16, Math.round(minDim * 0.03));
        const sigPx = Math.max(14, Math.round(minDim * 0.019));
        const hudInset = pad + Math.max(10, Math.round(minDim * 0.012));
        drawSocialSignatureBadge(ctx, W, H, vr, {
          mobileMode,
          mobileZoom: z >= 0.5,
          signatureText,
          socialSignatures,
          sigPx,
          hudInset
        });
      }

      if (hudCache) hudCache.frameCount++;
      ctx.restore();
      return vr;
    }

    if (!hudCache || typeof document === 'undefined') {
      return renderCompositedFrame(ctx, video, {
        ...opts,
        stackMobile: toStack,
        mobileZoom: toZoom,
        focusFrame: toFocus,
        signatureVisible: toSig
      });
    }

    const buffers = ensureTransitionBuffers(hudCache, W, H);
    const fromCtx = buffers.fromCanvas.getContext('2d', { alpha: false });
    const toCtx = buffers.toCanvas.getContext('2d', { alpha: false });

    renderCompositedFrame(fromCtx, video, {
      width: W,
      height: H,
      mobileMode,
      stackMobile: fromStack,
      mobileZoom: fromZoom,
      focusFrame: fromFocus,
      signatureVisible: fromSig,
      signatureText,
      socialSignatures,
      channelName,
      isRecording,
      elapsedSec,
      modeLabel,
      videoFilter,
      bgCanvas,
      hudCache: buffers.fromHudCache
    });

    const toRect = renderCompositedFrame(toCtx, video, {
      width: W,
      height: H,
      mobileMode,
      stackMobile: toStack,
      mobileZoom: toZoom,
      focusFrame: toFocus,
      signatureVisible: toSig,
      signatureText,
      socialSignatures,
      channelName,
      isRecording,
      elapsedSec,
      modeLabel,
      videoFilter,
      bgCanvas,
      hudCache
    });

    ctx.save();
    ctx.drawImage(buffers.fromCanvas, 0, 0);

    if (type === 'smooth-morph') {
      ctx.globalAlpha = ease;
      ctx.drawImage(buffers.toCanvas, 0, 0);
    } else if (type === 'iris-reveal') {
      const maxR = Math.hypot(W / 2, H / 2);
      const radius = Math.max(1, ease * maxR);
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, radius, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(buffers.toCanvas, 0, 0);
      ctx.restore();

      const ringAlpha = Math.max(0, 1 - Math.pow(ease, 2));
      if (ringAlpha > 0.02) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(W / 2, H / 2, radius, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(56, 189, 248, ${(0.85 * ringAlpha).toFixed(3)})`;
        ctx.lineWidth = Math.max(3, Math.round(W * 0.006));
        ctx.stroke();
        ctx.restore();
      }
    } else {
      // 'shutter-sweep': diagonal cinema wipe with luminous edge beam
      const slant = Math.round(W * 0.22);
      const edgeX = -slant + ease * (W + slant * 2);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(edgeX + slant, 0);
      ctx.lineTo(edgeX, H);
      ctx.lineTo(0, H);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(buffers.toCanvas, 0, 0);
      ctx.restore();

      const beamAlpha = Math.sin(ease * Math.PI);
      if (beamAlpha > 0.02) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(edgeX + slant, 0);
        ctx.lineTo(edgeX, H);
        ctx.strokeStyle = `rgba(74, 222, 128, ${(0.85 * beamAlpha).toFixed(3)})`;
        ctx.lineWidth = Math.max(4, Math.round(W * 0.007));
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
    return toRect;
  }

  function getOutputDimensions(video, mobileMode, stackMobile = false) {
    if (mobileMode || stackMobile) {
      return { width: MOBILE_WIDTH, height: MOBILE_HEIGHT };
    }
    const vw = (video && video.videoWidth) || 1920;
    const vh = (video && video.videoHeight) || 1080;
    return {
      width: makeEven(vw, 1920),
      height: makeEven(vh, 1080)
    };
  }

  async function captureVideoSnapshot(options = {}) {
    const {
      video,
      getChannelName,
      channelName,
      beforeStart,
      afterDone,
      onStatus,
      mobileMode: mobileOverride,
      stackMobile: stackOverride,
      mobileZoom: zoomOverride,
      focusFrame: focusOverride,
      signatureVisible: sigVisOverride,
      signatureText: sigOverride
    } = options;

    if (!video || video.readyState < 1 || !video.videoWidth || !video.videoHeight) {
      if (onStatus) onStatus('NO VIDEO TO CAPTURE');
      return false;
    }

    if (typeof beforeStart === 'function') {
      try {
        await beforeStart({ mode: 'snapshot' });
      } catch (e) {
        console.warn('captureVideoSnapshot beforeStart error:', e);
      }
    }

    const stored = getCaptureSettings();
    const mobileMode = typeof mobileOverride === 'boolean' ? mobileOverride : stored.mobileMode;
    const stackMobile = typeof stackOverride === 'boolean' ? stackOverride : stored.stackMobile;
    const isPortraitMode = Boolean(mobileMode || stackMobile);
    const mobileZoom = typeof zoomOverride === 'boolean' ? zoomOverride : stored.mobileZoom;
    const focusFrame = typeof focusOverride === 'boolean' ? focusOverride : stored.focusFrame;
    const effectiveZoom = Boolean(isPortraitMode && mobileZoom);
    const effectiveFocus = Boolean(isPortraitMode && focusFrame);
    const sigVisSetting = typeof sigVisOverride === 'boolean' ? sigVisOverride : stored.signatureVisible;
    const effectiveSignature = Boolean(isPortraitMode && sigVisSetting);
    const signatureText = sigOverride !== undefined ? normalizeSignatureText(sigOverride) : stored.signatureText;
    const socialSignatures = options.socialSignatures
      ? normalizeSocialSignatures(options.socialSignatures, signatureText)
      : stored.socialSignatures;
    const chName = (typeof getChannelName === 'function' ? getChannelName() : channelName) || 'tv_stream';

    const { width, height } = getOutputDimensions(video, mobileMode, stackMobile);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');

    let bgCanvas = null;
    if (isPortraitMode) {
      bgCanvas = document.createElement('canvas');
      bgCanvas.width = 48;
      bgCanvas.height = 85;
    }

    let videoFilter = '';
    try {
      const computed = window.getComputedStyle(video).filter;
      if (computed && computed !== 'none') videoFilter = computed;
    } catch (e) {}

    try {
      renderCompositedFrame(ctx, video, {
        width,
        height,
        mobileMode,
        stackMobile,
        mobileZoom: effectiveZoom,
        focusFrame: effectiveFocus,
        signatureVisible: effectiveSignature,
        signatureText,
        socialSignatures,
        channelName: chName,
        isRecording: false,
        elapsedSec: 0,
        modeLabel: 'CAM SNAP',
        videoFilter,
        bgCanvas
      });

      const slug = chName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'capture';
      const { stamp } = formatTimestampParts(new Date());
      const tags = [];
      if (stackMobile) tags.push('stackmobile');
      else if (mobileMode) tags.push('mobile');
      if (effectiveZoom) tags.push('zoom');
      if (effectiveFocus) tags.push('focus');
      const tagPart = tags.length ? `_${tags.join('_')}` : '';
      const filename = `${slug}${tagPart}_${width}x${height}_${stamp}.jpg`;

      const triggerDownload = href => {
        const a = document.createElement('a');
        a.href = href;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        if (onStatus) {
          const label = stackMobile
            ? `STACK ${width}x${height}`
            : (mobileMode ? `MOBILE ${width}x${height}` : `${width}x${height}`);
          onStatus(`SAVED ${label}: ${filename}`);
        }
      };

      if (canvas.toBlob) {
        await new Promise((resolve, reject) => {
          try {
            canvas.toBlob(blob => {
              if (!blob) {
                if (onStatus) onStatus('CAPTURE FAILED');
                resolve(false);
                return;
              }
              const blobUrl = URL.createObjectURL(blob);
              triggerDownload(blobUrl);
              setTimeout(() => URL.revokeObjectURL(blobUrl), 3000);
              resolve(true);
            }, 'image/jpeg', 0.94);
          } catch (blobErr) {
            reject(blobErr);
          }
        });
      } else {
        triggerDownload(canvas.toDataURL('image/jpeg', 0.94));
      }
      return true;
    } catch (err) {
      console.error('Screenshot capture failed:', err);
      if (onStatus) onStatus('CAPTURE BLOCKED (CORS)');
      return false;
    } finally {
      if (typeof afterDone === 'function') {
        try {
          afterDone();
        } catch (e) {}
      }
    }
  }

  const SOCIAL_SVG_ICONS = {
    instagram: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><defs><linearGradient id="ig-g" x1="0" y1="24" x2="24" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#f58529"/><stop offset="50%" stop-color="#dd2a7b"/><stop offset="100%" stop-color="#515bd4"/></linearGradient></defs><rect width="24" height="24" rx="6" fill="url(#ig-g)"/><rect x="5" y="5" width="14" height="14" rx="4" stroke="#fff" stroke-width="2"/><circle cx="12" cy="12" r="3.4" stroke="#fff" stroke-width="2"/><circle cx="17.2" cy="6.8" r="1.2" fill="#fff"/></svg>',
    twitter: '<svg width="16" height="16" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#1da1f2"/><path fill="#fff" d="M19.5 7.8c-.5.2-1.1.4-1.7.5.6-.4 1.1-.9 1.3-1.6-.6.3-1.2.6-1.9.7a3 3 0 0 0-5.1 2.7 8.5 8.5 0 0 1-6.2-3.1 3 3 0 0 0 .9 4c-.5 0-.9-.1-1.3-.4v.1a3 3 0 0 0 2.4 2.9c-.4.1-.8.1-1.3.1a3 3 0 0 0 2.8 2.1A6 6 0 0 1 5 17a8.5 8.5 0 0 0 13.1-7.2v-.4c.6-.4 1.1-.9 1.4-1.6z"/></svg>',
    tumblr: '<svg width="16" height="16" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#36465d"/><path fill="#fff" d="M14.4 16.5c-.8 0-1.4-.4-1.4-1.4v-4.1h2.9V8.5h-2.9V5.4h-2c-.2 1.6-.9 2.9-2.4 3.4v2.2h1.3v4.4c0 2.2 1.5 3.6 3.8 3.6 1 0 1.9-.2 2.4-.5l-.6-2.2c-.3.1-.7.2-1.1.2z"/></svg>',
    facebook: '<svg width="16" height="16" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="#1877f2"/><path fill="#fff" d="M15.4 12.8l.4-2.6h-2.5V8.5c0-.7.3-1.4 1.5-1.4H16V4.9s-1-.2-2-.2c-2.1 0-3.5 1.3-3.5 3.6v2H8.2v2.6h2.3V19h2.8v-6.2h2.1z"/></svg>'
  };

  function openConfigModal(onSaved) {
    if (typeof document === 'undefined') return;
    let overlay = document.getElementById('tv-rec-cfg-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'tv-rec-cfg-overlay';
      overlay.style.cssText = [
        'position:fixed', 'inset:0', 'z-index:99999',
        'background:rgba(2,6,23,0.78)', 'backdrop-filter:blur(8px)',
        'display:none', 'align-items:center', 'justify-content:center',
        'padding:16px', 'font-family:system-ui,-apple-system,"Segoe UI",sans-serif'
      ].join(';');

      const socialRowsHtml = SOCIAL_PLATFORMS.map(p => `
        <div style="display:flex;align-items:center;gap:8px;padding:6px 8px;background:#020617;border:1px solid rgba(255,255,255,0.12);border-radius:8px;">
          <input type="checkbox" id="tv-rec-cfg-social-en-${p}" style="width:15px;height:15px;accent-color:#38bdf8;cursor:pointer;flex-shrink:0;" title="Show ${SOCIAL_LABELS[p]} signature">
          <span style="display:inline-flex;align-items:center;flex-shrink:0;">${SOCIAL_SVG_ICONS[p]}</span>
          <span style="font-size:0.78rem;font-weight:600;color:#cbd5e1;width:72px;flex-shrink:0;">${SOCIAL_LABELS[p]}</span>
          <span style="font-size:0.82rem;color:#64748b;font-family:ui-monospace,monospace;">@</span>
          <input type="text" id="tv-rec-cfg-social-${p}" maxlength="48" placeholder="mux" style="flex:1;min-width:0;background:transparent;border:none;color:#f8fafc;font-size:0.84rem;font-family:ui-monospace,monospace;outline:none;">
        </div>
      `).join('');

      overlay.innerHTML = `
        <div id="tv-rec-cfg-card" style="width:100%;max-width:450px;max-height:90vh;overflow-y:auto;background:linear-gradient(160deg,#0f172a,#090d16);border:1px solid rgba(56,189,248,0.35);border-radius:14px;padding:20px;color:#e2e8f0;box-shadow:0 24px 60px rgba(0,0,0,0.75);">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;padding-bottom:10px;border-bottom:1px solid rgba(255,255,255,0.08);">
            <div style="font-size:0.95rem;font-weight:700;color:#38bdf8;letter-spacing:0.4px;">Capture &amp; Social Signature Settings</div>
            <button type="button" id="tv-rec-cfg-close" style="background:none;border:none;color:#94a3b8;font-size:1.3rem;cursor:pointer;line-height:1;">&times;</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:12px;">
            <label style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;background:rgba(15,23,42,0.7);border:1px solid rgba(255,255,255,0.07);border-radius:10px;cursor:pointer;">
              <div>
                <div style="font-size:0.85rem;font-weight:600;color:#f1f5f9;">Mobile Mode (9:16 Portrait HQ)</div>
                <div style="font-size:0.72rem;color:#94a3b8;">Captures 1080&times;1920 vertical mobile view with blurred ambient fill</div>
              </div>
              <input type="checkbox" id="tv-rec-cfg-mobile" style="width:18px;height:18px;accent-color:#38bdf8;cursor:pointer;">
            </label>
            <label style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;background:rgba(15,23,42,0.7);border:1px solid rgba(255,255,255,0.07);border-radius:10px;cursor:pointer;">
              <div>
                <div style="font-size:0.85rem;font-weight:600;color:#f1f5f9;">StackMobile Mode (Split Top / Bottom 9:16)</div>
                <div style="font-size:0.72rem;color:#94a3b8;">Left half stacked top, right half stacked bottom (50/15/35 vertical spacing)</div>
              </div>
              <input type="checkbox" id="tv-rec-cfg-stack" style="width:18px;height:18px;accent-color:#f59e0b;cursor:pointer;">
            </label>
            <label id="tv-rec-cfg-zoom-row" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;background:rgba(15,23,42,0.7);border:1px solid rgba(255,255,255,0.07);border-radius:10px;cursor:pointer;">
              <div>
                <div style="font-size:0.85rem;font-weight:600;color:#f1f5f9;">Mobile Central Zoom</div>
                <div style="font-size:0.72rem;color:#94a3b8;">Centrally zooms video to fill 9:16 frame (requires Mobile Mode)</div>
              </div>
              <input type="checkbox" id="tv-rec-cfg-zoom" style="width:18px;height:18px;accent-color:#a855f7;cursor:pointer;">
            </label>
            <label id="tv-rec-cfg-focus-row" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;background:rgba(15,23,42,0.7);border:1px solid rgba(255,255,255,0.07);border-radius:10px;cursor:pointer;">
              <div>
                <div style="font-size:0.85rem;font-weight:600;color:#f1f5f9;">Camera Focus Labeled Frame</div>
                <div style="font-size:0.72rem;color:#94a3b8;">Adds camera focus corners, HUD labels &amp; social @signature (requires Mobile Mode)</div>
              </div>
              <input type="checkbox" id="tv-rec-cfg-focus" style="width:18px;height:18px;accent-color:#4ade80;cursor:pointer;">
            </label>
            <label style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;background:rgba(15,23,42,0.7);border:1px solid rgba(255,255,255,0.07);border-radius:10px;cursor:pointer;">
              <div>
                <div style="font-size:0.85rem;font-weight:600;color:#f1f5f9;">Clip Mode (1-Min Auto Split)</div>
                <div style="font-size:0.72rem;color:#94a3b8;">ON = saves a new clip every 1 min &bull; OFF = records continuous 10 min video</div>
              </div>
              <input type="checkbox" id="tv-rec-cfg-clip" style="width:18px;height:18px;accent-color:#14b8a6;cursor:pointer;">
            </label>
            <label id="tv-rec-cfg-sig-vis-row" style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 12px;background:rgba(15,23,42,0.7);border:1px solid rgba(255,255,255,0.07);border-radius:10px;cursor:pointer;">
              <div>
                <div style="font-size:0.85rem;font-weight:600;color:#f1f5f9;">Show Signature Overlay</div>
                <div style="font-size:0.72rem;color:#94a3b8;">Toggles @signature visibility dynamically on recordings (works live while recording)</div>
              </div>
              <input type="checkbox" id="tv-rec-cfg-sig-vis" style="width:18px;height:18px;accent-color:#ec4899;cursor:pointer;">
            </label>
            <div style="display:flex;flex-direction:column;gap:8px;padding:10px 12px;background:rgba(15,23,42,0.7);border:1px solid rgba(255,255,255,0.07);border-radius:10px;">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                <label for="tv-rec-cfg-sig" style="font-size:0.84rem;font-weight:600;color:#f1f5f9;">Default Handle &amp; Apply All</label>
                <div style="display:flex;gap:6px;">
                  <button type="button" id="tv-rec-cfg-apply-all" style="background:rgba(74,222,128,0.12);border:1px solid rgba(74,222,128,0.35);color:#4ade80;font-size:0.7rem;font-weight:600;padding:3px 8px;border-radius:6px;cursor:pointer;">Apply All</button>
                  <button type="button" id="tv-rec-cfg-reset-sig" style="background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.35);color:#38bdf8;font-size:0.7rem;font-weight:600;padding:3px 8px;border-radius:6px;cursor:pointer;">Reset (@mux)</button>
                </div>
              </div>
              <div style="display:flex;align-items:center;gap:6px;background:#020617;border:1px solid rgba(255,255,255,0.16);border-radius:8px;padding:6px 10px;">
                <span style="color:#38bdf8;font-family:ui-monospace,monospace;font-weight:700;">@</span>
                <input type="text" id="tv-rec-cfg-sig" maxlength="48" placeholder="mux" style="flex:1;background:transparent;border:none;color:#f8fafc;font-size:0.85rem;font-family:ui-monospace,monospace;outline:none;">
              </div>
              <div style="font-size:0.72rem;font-weight:600;color:#94a3b8;margin-top:2px;">Social Media Signatures (overlaid on video)</div>
              <div style="display:flex;flex-direction:column;gap:6px;">
                ${socialRowsHtml}
              </div>
              <div style="font-size:0.69rem;color:#64748b;">Displayed as <code style="color:#38bdf8;">@mux</code> with platform logos. Default: <code style="color:#38bdf8;">@mux</code></div>
            </div>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
            <button type="button" id="tv-rec-cfg-cancel" style="background:transparent;border:1px solid rgba(255,255,255,0.16);color:#cbd5e1;padding:8px 14px;border-radius:8px;font-size:0.82rem;font-weight:600;cursor:pointer;">Cancel</button>
            <button type="button" id="tv-rec-cfg-save" style="background:linear-gradient(135deg,#0284c7,#0369a1);border:1px solid #38bdf8;color:#fff;padding:8px 16px;border-radius:8px;font-size:0.82rem;font-weight:700;cursor:pointer;">Save</button>
          </div>
        </div>
      `;

      document.body.appendChild(overlay);

      const closeOverlay = () => {
        overlay.style.display = 'none';
      };

      overlay.addEventListener('click', e => {
        if (e.target === overlay) closeOverlay();
      });
      overlay.querySelector('#tv-rec-cfg-close').addEventListener('click', closeOverlay);
      overlay.querySelector('#tv-rec-cfg-cancel').addEventListener('click', closeOverlay);
      overlay.querySelector('#tv-rec-cfg-apply-all').addEventListener('click', () => {
        const val = normalizeSignatureText(overlay.querySelector('#tv-rec-cfg-sig').value);
        overlay.querySelector('#tv-rec-cfg-sig').value = val;
        for (const p of SOCIAL_PLATFORMS) {
          overlay.querySelector(`#tv-rec-cfg-social-${p}`).value = val;
          overlay.querySelector(`#tv-rec-cfg-social-en-${p}`).checked = true;
        }
      });
      overlay.querySelector('#tv-rec-cfg-reset-sig').addEventListener('click', () => {
        overlay.querySelector('#tv-rec-cfg-sig').value = DEFAULT_SIGNATURE;
        for (const p of SOCIAL_PLATFORMS) {
          overlay.querySelector(`#tv-rec-cfg-social-${p}`).value = DEFAULT_SIGNATURE;
          overlay.querySelector(`#tv-rec-cfg-social-en-${p}`).checked = true;
        }
      });
      overlay.addEventListener('keydown', e => {
        if (overlay.style.display === 'none') return;
        if (e.key === 'Enter' && e.target && e.target.tagName === 'INPUT') {
          e.preventDefault();
          overlay.querySelector('#tv-rec-cfg-save').click();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeOverlay();
        }
      });
    }

    const syncModalDependencies = () => {
      const mobileOn = overlay.querySelector('#tv-rec-cfg-mobile').checked || overlay.querySelector('#tv-rec-cfg-stack').checked;
      const zoomCb = overlay.querySelector('#tv-rec-cfg-zoom');
      const focusCb = overlay.querySelector('#tv-rec-cfg-focus');
      const sigVisCb = overlay.querySelector('#tv-rec-cfg-sig-vis');
      const zoomRow = overlay.querySelector('#tv-rec-cfg-zoom-row');
      const focusRow = overlay.querySelector('#tv-rec-cfg-focus-row');
      const sigVisRow = overlay.querySelector('#tv-rec-cfg-sig-vis-row');
      if (zoomCb) zoomCb.disabled = !mobileOn;
      if (focusCb) focusCb.disabled = !mobileOn;
      if (sigVisCb) sigVisCb.disabled = !mobileOn;
      if (zoomRow) zoomRow.style.opacity = mobileOn ? '1' : '0.45';
      if (focusRow) focusRow.style.opacity = mobileOn ? '1' : '0.45';
      if (sigVisRow) sigVisRow.style.opacity = mobileOn ? '1' : '0.45';
    };

    const mobileModalCb = overlay.querySelector('#tv-rec-cfg-mobile');
    const stackModalCb = overlay.querySelector('#tv-rec-cfg-stack');
    mobileModalCb.onchange = syncModalDependencies;
    stackModalCb.onchange = syncModalDependencies;

    const current = getCaptureSettings();
    mobileModalCb.checked = current.mobileMode;
    stackModalCb.checked = current.stackMobile;
    overlay.querySelector('#tv-rec-cfg-zoom').checked = current.mobileZoom;
    overlay.querySelector('#tv-rec-cfg-focus').checked = current.focusFrame;
    overlay.querySelector('#tv-rec-cfg-clip').checked = current.clipMode !== false;
    overlay.querySelector('#tv-rec-cfg-sig-vis').checked = current.signatureVisible !== false;
    overlay.querySelector('#tv-rec-cfg-sig').value = current.signatureText;
    syncModalDependencies();
    for (const p of SOCIAL_PLATFORMS) {
      const entry = current.socialSignatures[p] || { enabled: true, handle: current.signatureText };
      overlay.querySelector(`#tv-rec-cfg-social-en-${p}`).checked = entry.enabled !== false;
      overlay.querySelector(`#tv-rec-cfg-social-${p}`).value = entry.handle;
    }

    const saveBtn = overlay.querySelector('#tv-rec-cfg-save');
    saveBtn.onclick = () => {
      const socialPayload = {};
      for (const p of SOCIAL_PLATFORMS) {
        socialPayload[p] = {
          enabled: overlay.querySelector(`#tv-rec-cfg-social-en-${p}`).checked,
          handle: overlay.querySelector(`#tv-rec-cfg-social-${p}`).value
        };
      }
      const updated = setCaptureSettings({
        mobileMode: overlay.querySelector('#tv-rec-cfg-mobile').checked,
        stackMobile: overlay.querySelector('#tv-rec-cfg-stack').checked,
        mobileZoom: overlay.querySelector('#tv-rec-cfg-zoom').checked,
        focusFrame: overlay.querySelector('#tv-rec-cfg-focus').checked,
        clipMode: overlay.querySelector('#tv-rec-cfg-clip').checked,
        signatureVisible: overlay.querySelector('#tv-rec-cfg-sig-vis').checked,
        signatureText: overlay.querySelector('#tv-rec-cfg-sig').value,
        socialSignatures: socialPayload
      });
      overlay.style.display = 'none';
      if (typeof onSaved === 'function') onSaved(updated);
    };

    overlay.style.display = 'flex';
    setTimeout(() => {
      const sigInput = overlay.querySelector('#tv-rec-cfg-sig');
      if (sigInput) sigInput.focus();
    }, 30);
  }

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

  function isRemuxNeeded(format) {
    if (format !== 'mp4') return false;
    return typeof window !== 'undefined' && /^https?:$/i.test(window.location.protocol);
  }

  /**
   * Create a live <video> -> WebM / MP4 continuous video recorder bound to UI callbacks.
   * Supports Mobile Mode (9:16 1080x1920 portrait HQ) and Camera Focus Labeled Frame + Signature.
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
    const rawSegmentMs = options.segmentDurationMs || (storedSec >= 59 ? storedSec * 1000 : 0) || DEFAULT_CLIP_DURATION_MS;
    const clipSegmentDurationMs = Math.max(DEFAULT_CLIP_DURATION_MS, rawSegmentMs);

    function getActiveSegmentDurationMs() {
      const cfg = getCaptureSettings();
      return getClipSegmentDurationMs(cfg.clipMode, clipSegmentDurationMs);
    }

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
    let activeMobileMode = false;
    let activeStackMobile = false;
    let activeMobileZoom = false;
    let activeFocusFrame = false;
    let recorderOptions = {};

    let renderCanvas = null;
    let renderBgCanvas = null;
    let renderHudCache = null;
    let renderLoopId = null;
    let canvasStreamObj = null;

    let audioCtx = null;
    let audioSourceNode = null;
    let audioDestNode = null;

    const available = getAvailableFormats();
    if (currentFormat !== 'mp4' && currentFormat !== 'webm') {
      currentFormat = available[0] || 'webm';
    } else if (!available.includes(currentFormat) && !(currentFormat === 'mp4' && isRemuxNeeded('mp4'))) {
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
      const slug = chName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'tv_stream';
      const w = opts.width || currentStreamWidth || (video && video.videoWidth ? video.videoWidth : 1920);
      const h = opts.height || currentStreamHeight || (video && video.videoHeight ? video.videoHeight : 1080);
      const tags = [];
      if (opts.stackMobile) tags.push('stackmobile');
      else if (opts.mobileMode) tags.push('mobile');
      if (opts.mobileZoom) tags.push('zoom');
      if (opts.focusFrame) tags.push('focus');
      const tagSuffix = tags.length ? `_${tags.join('_')}` : '';
      const { stamp } = formatTimestampParts(new Date());
      const partSuffix = `_pt${partNum || 1}`;

      try {
        const rawBlob = new Blob(chunks, { type: mime });
        let finalBlob = rawBlob;
        let finalExt = srcExt;

        if (isRemuxNeeded(targetExt)) {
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

        const filename = `${slug}${tagSuffix}_${w}x${h}_${stamp}${partSuffix}.${finalExt}`;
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

      if (mediaRecorder && mediaRecorder.state === 'recording') {
        await new Promise(resolve => {
          mediaRecorder.addEventListener('stop', () => setTimeout(resolve, 60), { once: true });
          try { mediaRecorder.requestData(); } catch (e) {}
          try { mediaRecorder.stop(); } catch (e) {}
        });
      }

      const chunksToSave = [...recordedChunks];
      recordedChunks = [];

      saveSegment(chunksToSave, currentPart, {
        targetExt: currentFormat,
        srcExt: captureFormat,
        mimeType: currentMimeType,
        width: currentStreamWidth,
        height: currentStreamHeight,
        mobileMode: activeMobileMode,
        stackMobile: activeStackMobile,
        mobileZoom: activeMobileZoom,
        focusFrame: activeFocusFrame,
        showPreparingStatus: false
      });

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
          mediaRecorder.start(1000);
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
                width: currentStreamWidth,
                height: currentStreamHeight,
                mobileMode: activeMobileMode,
                stackMobile: activeStackMobile,
                mobileZoom: activeMobileZoom,
                focusFrame: activeFocusFrame,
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

    function stopCanvasPipeline() {
      if (renderLoopId) {
        clearInterval(renderLoopId);
        renderLoopId = null;
      }
      if (canvasStreamObj) {
        try {
          canvasStreamObj.getTracks().forEach(t => t.stop && t.stop());
        } catch (e) {}
        canvasStreamObj = null;
      }
      renderCanvas = null;
      renderBgCanvas = null;
      renderHudCache = null;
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
      stopCanvasPipeline();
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
      activeMobileMode = false;
      activeStackMobile = false;
      activeMobileZoom = false;
      activeFocusFrame = false;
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

    function computeTargetVideoBitrate(w, h, fps, mobileMode) {
      const pixels = (w || 1920) * (h || 1080);
      let base;
      if (pixels >= 3840 * 2160) base = 20000000;
      else if (pixels >= 2560 * 1440) base = 14000000;
      else if (pixels >= 1920 * 1080) base = mobileMode ? 10000000 : 9000000;
      else if (pixels >= 1280 * 720) base = 6500000;
      else base = 4500000;
      if (fps > 35) base = Math.min(24000000, Math.round(base * 1.2));
      return base;
    }

    async function waitForSmoothVideoPlayback(videoEl) {
      if (!videoEl) return;
      if (videoEl.paused) {
        try { await videoEl.play(); } catch (e) {}
      }

      const startTime = Number(videoEl.currentTime) || 0;
      let sawAdvancing = false;
      let firstPlayableTime = null;

      await new Promise(resolve => {
        let done = false;
        let pollId = null;
        let timer = null;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          clearInterval(pollId);
          videoEl.removeEventListener('canplay', checkReady);
          videoEl.removeEventListener('playing', checkReady);
          videoEl.removeEventListener('timeupdate', checkReady);
          resolve();
        };
        const checkReady = () => {
          if (videoEl.readyState >= 3 && !videoEl.paused) {
            const curT = Number(videoEl.currentTime) || 0;
            if (firstPlayableTime === null) {
              firstPlayableTime = curT;
            }
            if ((curT - firstPlayableTime >= 0.22) || (curT - startTime >= 0.25)) {
              sawAdvancing = true;
              finish();
            }
          }
        };
        if (onStatus) onStatus('STABILIZING STREAM...');
        timer = setTimeout(finish, 4200);
        pollId = setInterval(checkReady, 60);
        videoEl.addEventListener('canplay', checkReady);
        videoEl.addEventListener('playing', checkReady);
        videoEl.addEventListener('timeupdate', checkReady);
        checkReady();
      });

      if (!sawAdvancing && videoEl.readyState >= 3 && !videoEl.paused) {
        await new Promise(r => setTimeout(r, 180));
      }
    }

    async function startCanvasCompositor(captureCfg) {
      const { width, height } = getOutputDimensions(video, captureCfg.mobileMode, captureCfg.stackMobile);
      renderCanvas = document.createElement('canvas');
      renderCanvas.width = width;
      renderCanvas.height = height;
      const ctx = renderCanvas.getContext('2d', { alpha: false });

      if (captureCfg.mobileMode || captureCfg.stackMobile) {
        renderBgCanvas = document.createElement('canvas');
        renderBgCanvas.width = 48;
        renderBgCanvas.height = 85;
      }

      const staticCanvas = document.createElement('canvas');
      staticCanvas.width = width;
      staticCanvas.height = height;
      const dynamicCanvas = document.createElement('canvas');
      dynamicCanvas.width = width;
      dynamicCanvas.height = height;
      renderHudCache = {
        staticCanvas,
        dynamicCanvas,
        staticKey: '',
        dynKey: '',
        vignetteGradient: null,
        frameCount: 0
      };

      const TRANSITION_DURATION_MS = 480;
      const portraitCanvasLocked = Boolean(captureCfg.mobileMode || captureCfg.stackMobile);
      let prevEffectiveStack = Boolean(captureCfg.stackMobile);
      let prevEffectiveZoom = Boolean(portraitCanvasLocked && captureCfg.mobileZoom);
      let prevEffectiveFocus = Boolean(portraitCanvasLocked && captureCfg.focusFrame);
      let prevEffectiveSignature = Boolean(portraitCanvasLocked && captureCfg.signatureVisible !== false);
      let activeTransition = null;

      const drawTick = () => {
        if (!renderCanvas || !video || video.readyState < 1) return;
        const liveSettings = getCaptureSettings();
        const effectiveStack = Boolean(liveSettings.stackMobile);
        const effectivePortrait = Boolean(portraitCanvasLocked || liveSettings.mobileMode || effectiveStack);
        const effectiveZoom = Boolean(effectivePortrait && liveSettings.mobileZoom);
        const effectiveFocus = Boolean(effectivePortrait && liveSettings.focusFrame);
        const effectiveSignature = Boolean(effectivePortrait && liveSettings.signatureVisible !== false);
        if (effectiveStack) activeStackMobile = true;
        if (effectiveZoom) activeMobileZoom = true;
        if (effectiveFocus) activeFocusFrame = true;

        const nowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        if (
          effectiveStack !== prevEffectiveStack ||
          effectiveZoom !== prevEffectiveZoom ||
          effectiveFocus !== prevEffectiveFocus ||
          effectiveSignature !== prevEffectiveSignature
        ) {
          const randomType = TRANSITION_TYPES[Math.floor(Math.random() * TRANSITION_TYPES.length)];
          activeTransition = {
            type: randomType,
            startMs: nowMs,
            durationMs: TRANSITION_DURATION_MS,
            fromStack: prevEffectiveStack,
            fromZoom: prevEffectiveZoom,
            fromFocus: prevEffectiveFocus,
            fromSignature: prevEffectiveSignature,
            toStack: effectiveStack,
            toZoom: effectiveZoom,
            toFocus: effectiveFocus,
            toSignature: effectiveSignature
          };
          prevEffectiveStack = effectiveStack;
          prevEffectiveZoom = effectiveZoom;
          prevEffectiveFocus = effectiveFocus;
          prevEffectiveSignature = effectiveSignature;
        }

        const elapsed = sessionStartTs ? (nowMs - sessionStartTs) / 1000 : 0;
        let videoFilter = '';
        try {
          const computed = window.getComputedStyle(video).filter;
          if (computed && computed !== 'none') videoFilter = computed;
        } catch (e) {}

        const commonOpts = {
          width,
          height,
          mobileMode: effectivePortrait,
          stackMobile: effectiveStack,
          signatureVisible: effectiveSignature,
          signatureText: liveSettings.signatureText,
          socialSignatures: liveSettings.socialSignatures,
          channelName: (getChannelName && getChannelName()) || 'STREAM',
          isRecording: true,
          elapsedSec: elapsed,
          modeLabel: 'REC',
          videoFilter,
          bgCanvas: renderBgCanvas,
          hudCache: renderHudCache
        };

        if (activeTransition) {
          const progress = Math.min(1, Math.max(0, (nowMs - activeTransition.startMs) / activeTransition.durationMs));
          if (progress >= 1) {
            activeTransition = null;
          } else {
            renderCompositedTransition(ctx, video, {
              ...activeTransition,
              progress
            }, commonOpts);
            return;
          }
        }

        renderCompositedFrame(ctx, video, {
          ...commonOpts,
          stackMobile: effectiveStack,
          mobileZoom: effectiveZoom,
          focusFrame: effectiveFocus,
          signatureVisible: effectiveSignature
        });
      };

      // Warm up the compositor so frames are actively flowing before MediaRecorder starts
      drawTick();
      const fps = 30;
      renderLoopId = setInterval(drawTick, Math.round(1000 / fps));
      canvasStreamObj = renderCanvas.captureStream(fps);
      await new Promise(r => setTimeout(r, 220));
      drawTick();

      const canvasVideoTracks = canvasStreamObj.getVideoTracks();
      if (!canvasVideoTracks || !canvasVideoTracks.length) {
        throw new Error('Canvas captureStream produced no video track');
      }
      return {
        videoTrack: canvasVideoTracks[0],
        width,
        height,
        fps
      };
    }

    async function start(overrideFormat) {
      if (isBusy()) return false;
      if (overrideFormat) setFormat(overrideFormat);

      starting = true;
      try {
        if (typeof beforeStart === 'function') {
          try {
            await beforeStart({ mode: 'record' });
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

          await waitForSmoothVideoPlayback(video);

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

        const fmt = currentFormat;
        captureFormat = fmt;
        let mime = getBestSupportedMimeType(fmt);
        if (!mime) {
          const altFmt = fmt === 'mp4' ? 'webm' : 'mp4';
          mime = getBestSupportedMimeType(altFmt, fmt === 'mp4');
          if (mime) {
            captureFormat = altFmt;
            if (!(fmt === 'mp4' && isRemuxNeeded('mp4'))) {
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

        const captureCfg = getCaptureSettings();
        activeMobileMode = captureCfg.mobileMode;
        activeStackMobile = captureCfg.stackMobile;
        const activeAnyPortrait = Boolean(activeMobileMode || activeStackMobile);
        activeMobileZoom = Boolean(activeAnyPortrait && captureCfg.mobileZoom);
        activeFocusFrame = Boolean(activeAnyPortrait && captureCfg.focusFrame);

        let activeVideoTrack = vTracks[0];
        const vSettings = (activeVideoTrack && typeof activeVideoTrack.getSettings === 'function')
          ? activeVideoTrack.getSettings()
          : {};
        currentStreamWidth = vSettings.width || (video && video.videoWidth) || 1920;
        currentStreamHeight = vSettings.height || (video && video.videoHeight) || 1080;
        let streamFps = vSettings.frameRate || 30;

        // Use canvas compositor when Mobile Mode or StackMobile is enabled (Stack, Zoom & Focus toggle live during recording)
        if (activeAnyPortrait && video && video.videoWidth && video.videoHeight) {
          try {
            const comp = await startCanvasCompositor(captureCfg);
            activeVideoTrack = comp.videoTrack;
            currentStreamWidth = comp.width;
            currentStreamHeight = comp.height;
            streamFps = comp.fps;
          } catch (compErr) {
            console.warn('Canvas compositor unavailable (CORS/fallback to raw video):', compErr);
            stopCanvasPipeline();
            activeMobileMode = false;
            activeStackMobile = false;
            activeMobileZoom = false;
            activeFocusFrame = false;
            if (onStatus) onStatus('FRAME OVERLAY FALLBACK (RAW STREAM)');
          }
        }

        vTracks[0].addEventListener('ended', () => {
          if (recording && !stopping) {
            stop();
          }
        }, { once: true });

        let audioTrack = null;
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

        const tracksToRecord = [activeVideoTrack];
        if (audioTrack) {
          tracksToRecord.push(audioTrack);
        }
        streamToRecord = new MediaStream(tracksToRecord);
        captureStreamObj = streamToRecord;

        recordedChunks = [];
        segmentIndex = 1;
        recorderOptions = {
          audioBitsPerSecond: 192000,
          videoBitsPerSecond: computeTargetVideoBitrate(currentStreamWidth, currentStreamHeight, streamFps, activeMobileMode)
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
            streamToRecord = new MediaStream([activeVideoTrack]);
            mediaRecorder = new MediaRecorder(streamToRecord, recorderOptions);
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

        mediaRecorder.start(1000);
        recording = true;
        sessionStartTs = performance.now();
        segmentStartTs = sessionStartTs;
        if (onStateChange) onStateChange(true);

        const w = currentStreamWidth || (video && video.videoWidth) || 1920;
        const h = currentStreamHeight || (video && video.videoHeight) || 1080;
        const modeTag = activeStackMobile ? 'STACK ' : (activeMobileMode ? 'MOBILE ' : '');
        const durTag = captureCfg.clipMode ? '1M CLIP' : '10M LONG';
        if (onStatus) onStatus(`REC ${modeTag}${currentFormat.toUpperCase()} ● ${w}x${h} [${durTag}] (PT 1)`);

        statusTimer = setInterval(() => {
          if (!recording || stopping) return;
          const totalSec = Math.floor((performance.now() - sessionStartTs) / 1000);
          const segSec = Math.floor((performance.now() - segmentStartTs) / 1000);
          const activeDurationMs = getActiveSegmentDurationMs();

          if (segSec >= Math.floor(activeDurationMs / 1000)) {
            rotateSegment();
            return;
          }

          const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
          const ss = String(totalSec % 60).padStart(2, '0');
          if (onStatus) onStatus(`REC ${modeTag}${currentFormat.toUpperCase()} ● ${mm}:${ss} (PT ${segmentIndex})`);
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

  function bindCaptureToolbarControls(opts = {}) {
    const {
      mobileBtn,
      stackBtn,
      zoomBtn,
      focusBtn,
      clipBtn,
      sigToggleBtn,
      sigBtn,
      sigLabel,
      onStatus,
      isRecording
    } = opts;

    const syncUI = (cfg = getCaptureSettings()) => {
      const recActive = typeof isRecording === 'function' ? Boolean(isRecording()) : false;
      const mobileOn = Boolean(cfg.mobileMode);
      const stackOn = Boolean(cfg.stackMobile);
      const clipOn = cfg.clipMode !== false;
      const anyMobileOn = Boolean(mobileOn || stackOn);
      const zoomActive = Boolean(anyMobileOn && cfg.mobileZoom);
      const focusActive = Boolean(anyMobileOn && cfg.focusFrame);
      const sigVisActive = Boolean(anyMobileOn && cfg.signatureVisible !== false);

      if (mobileBtn) {
        mobileBtn.classList.toggle('mobile-active', mobileOn);
        mobileBtn.disabled = recActive;
        mobileBtn.title = mobileOn
          ? 'Mobile Mode ON (9:16 1080×1920 Portrait HQ for mobile view)'
          : 'Mobile Mode OFF (Click to record/capture in 9:16 mobile HQ)';
      }
      if (stackBtn) {
        stackBtn.classList.toggle('stack-active', stackOn);
        stackBtn.disabled = recActive && !anyMobileOn;
        stackBtn.title = stackOn
          ? 'StackMobile ON (Left stacked top, Right stacked bottom — 50/15/35 free space)'
          : 'StackMobile OFF (Click to stack left/right screen vertically in 9:16 mobile view)';
      }
      if (clipBtn) {
        clipBtn.classList.toggle('clip-active', clipOn);
        clipBtn.title = clipOn
          ? 'Clip Mode ON (Saves a new clip every 1 minute — click to switch to 10-minute long recording)'
          : 'Clip Mode OFF (Records long 10-minute video — click to enable 1-minute auto clips)';
      }
      if (zoomBtn) {
        zoomBtn.classList.toggle('zoom-active', zoomActive);
        zoomBtn.disabled = !anyMobileOn;
        zoomBtn.title = !anyMobileOn
          ? 'Central Zoom (Enable Mobile or StackMobile first)'
          : (zoomActive
            ? 'Central Zoom ON (Fills frame from center — works live while recording)'
            : 'Central Zoom OFF (Proportional center fit — click to centrally zoom, even while recording)');
      }
      if (focusBtn) {
        focusBtn.classList.toggle('focus-active', focusActive);
        focusBtn.disabled = !anyMobileOn;
        focusBtn.title = !anyMobileOn
          ? 'Camera Focus Frame (Enable Mobile or StackMobile first)'
          : (focusActive
            ? `Camera Focus Frame ON (Signature: ${cfg.signatureText} — works live while recording)`
            : 'Camera Focus Frame OFF (Click to toggle focus frame, even while recording)');
      }
      if (sigToggleBtn) {
        sigToggleBtn.classList.toggle('sig-active', sigVisActive);
        sigToggleBtn.disabled = !anyMobileOn;
        sigToggleBtn.title = !anyMobileOn
          ? 'Signature Overlay Toggle (Enable Mobile or StackMobile first)'
          : (sigVisActive
            ? `Signature Overlay VISIBLE (${formatAtHandle(cfg.signatureText)} — click to hide live while recording)`
            : 'Signature Overlay HIDDEN (Click to show @signature on video while recording)');
      }
      if (sigLabel) {
        const atSig = formatAtHandle(cfg.signatureText);
        const shortSig = atSig.length > 11 ? `${atSig.slice(0, 10)}…` : atSig;
        sigLabel.textContent = shortSig;
      }
      if (sigBtn) {
        sigBtn.title = `Configure Social Signatures (Current: ${formatAtHandle(cfg.signatureText)}, Default: @${DEFAULT_SIGNATURE})`;
      }
    };

    if (mobileBtn) {
      mobileBtn.addEventListener('click', () => {
        if (typeof isRecording === 'function' && isRecording()) {
          if (onStatus) onStatus('STOP RECORDING TO TOGGLE MOBILE MODE');
          return;
        }
        const cur = getCaptureSettings();
        const next = setCaptureSettings({ mobileMode: !cur.mobileMode });
        syncUI(next);
        if (onStatus) {
          onStatus(next.mobileMode ? 'MOBILE MODE ON (9:16 1080×1920 HQ)' : 'MOBILE MODE OFF');
        }
      });
    }

    if (stackBtn) {
      stackBtn.addEventListener('click', () => {
        const cur = getCaptureSettings();
        const recActive = typeof isRecording === 'function' && isRecording();
        if (recActive && !cur.mobileMode && !cur.stackMobile) {
          if (onStatus) onStatus('STOP DESKTOP RECORDING TO TOGGLE STACKMOBILE');
          return;
        }
        const next = setCaptureSettings({ stackMobile: !cur.stackMobile });
        syncUI(next);
        if (onStatus) {
          onStatus(next.stackMobile ? 'STACKMOBILE ON (LEFT TOP / RIGHT BOTTOM 9:16)' : 'STACKMOBILE OFF');
        }
      });
    }

    if (clipBtn) {
      clipBtn.addEventListener('click', () => {
        const cur = getCaptureSettings();
        const next = setCaptureSettings({ clipMode: !(cur.clipMode !== false) });
        syncUI(next);
        if (onStatus) {
          onStatus(next.clipMode ? 'CLIP MODE ON (SAVES EVERY 1 MIN)' : 'CLIP MODE OFF (10 MIN LONG VIDEO)');
        }
      });
    }

    if (zoomBtn) {
      zoomBtn.addEventListener('click', () => {
        const cur = getCaptureSettings();
        if (!cur.mobileMode && !cur.stackMobile) {
          if (onStatus) onStatus('ENABLE MOBILE OR STACKMOBILE TO USE ZOOM');
          return;
        }
        const next = setCaptureSettings({ mobileZoom: !cur.mobileZoom });
        syncUI(next);
        if (onStatus) {
          onStatus(next.mobileZoom ? 'CENTRAL ZOOM ON' : 'CENTRAL ZOOM OFF (CENTER FIT)');
        }
      });
    }

    if (focusBtn) {
      focusBtn.addEventListener('click', () => {
        const cur = getCaptureSettings();
        if (!cur.mobileMode && !cur.stackMobile) {
          if (onStatus) onStatus('ENABLE MOBILE OR STACKMOBILE TO USE FOCUS');
          return;
        }
        const next = setCaptureSettings({ focusFrame: !cur.focusFrame });
        syncUI(next);
        if (onStatus) {
          onStatus(next.focusFrame ? `CAMERA FOCUS FRAME ON (${next.signatureText})` : 'CAMERA FOCUS FRAME OFF');
        }
      });
    }

    if (sigToggleBtn) {
      sigToggleBtn.addEventListener('click', () => {
        const cur = getCaptureSettings();
        if (!cur.mobileMode && !cur.stackMobile) {
          if (onStatus) onStatus('ENABLE MOBILE OR STACKMOBILE TO TOGGLE SIGNATURE');
          return;
        }
        const next = setCaptureSettings({ signatureVisible: !(cur.signatureVisible !== false) });
        syncUI(next);
        if (onStatus) {
          onStatus(next.signatureVisible ? `SIGNATURE VISIBLE (${formatAtHandle(next.signatureText)})` : 'SIGNATURE HIDDEN');
        }
      });
    }

    if (sigBtn) {
      sigBtn.addEventListener('click', () => {
        openConfigModal(updated => {
          syncUI(updated);
          if (onStatus) {
            onStatus(`CAPTURE CONFIG SAVED (SIG: ${updated.signatureText})`);
          }
        });
      });
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('tv-recorder-settings-changed', e => {
        syncUI((e && e.detail) || getCaptureSettings());
      });
      window.addEventListener('storage', e => {
        if (!e || !e.key || Object.values(STORAGE_KEYS).includes(e.key)) {
          syncUI(getCaptureSettings());
        }
      });
    }

    syncUI();
    return { syncUI };
  }

  const api = {
    DEFAULT_SIGNATURE,
    DEFAULT_CLIP_DURATION_MS,
    LONG_RECORD_DURATION_MS,
    MOBILE_WIDTH,
    MOBILE_HEIGHT,
    SOCIAL_PLATFORMS,
    SOCIAL_LABELS,
    SOCIAL_SVG_ICONS,
    STORAGE_KEYS,
    TRANSITION_TYPES,
    createVideoRecorder,
    createWebpRecorder: createVideoRecorder,
    getAvailableFormats,
    getBestSupportedMimeType,
    getCaptureSettings,
    setCaptureSettings,
    getClipSegmentDurationMs,
    normalizeSignatureText,
    formatAtHandle,
    normalizeSocialSignatures,
    computeStackMobileLayout,
    renderCompositedFrame,
    renderCompositedTransition,
    captureVideoSnapshot,
    openConfigModal,
    bindCaptureToolbarControls
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.TVVideoRecorder = api;
    root.TVWebpRecorder = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
