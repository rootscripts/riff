
'use strict';

var customThemes = window.customThemes || [];
window.customThemes = customThemes;
var currentWaveFocusedIndex = window.currentWaveFocusedIndex || 0;
window.currentWaveFocusedIndex = currentWaveFocusedIndex;

  var savedRowH = parseInt(localStorage.getItem('riff_track_row_height') || '64', 10);
  if (savedRowH && Number.isFinite(savedRowH)) {
    document.documentElement.style.setProperty('--riff-track-row-height', `${savedRowH}px`);
    document.documentElement.style.setProperty('--riff-track-cover-size', `${Math.round(savedRowH * 0.72)}px`);
  }

  function hexToRgb(hex) {
    if (typeof hex !== 'string') hex = '#5247d1';
    hex = hex.replace('#', '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    const num = parseInt(hex, 16);
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h, s, l = (max + min) / 2;
    if (max === min) { h = s = 0; }
    else {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
        case g: h = ((b - r) / d + 2) / 6; break;
        case b: h = ((r - g) / d + 4) / 6; break;
      }
    }
    return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
  }

  function hslToHex(h, s, l) {
    s /= 100; l /= 100;
    const a = s * Math.min(l, 1 - l);
    const f = n => { const k = (n + h / 30) % 12; return l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1); };
    return '#' + [f(0), f(8), f(4)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
  }

  function getAdv(name, defaultVal = true) {
    const val = localStorage.getItem(`riff_adv_${name}`);
    if (val === null) return defaultVal;
    return val === 'true';
  }

  function setAdv(name, boolVal) {
    localStorage.setItem(`riff_adv_${name}`, boolVal ? 'true' : 'false');
  }

  function systemPrefersReducedMotion() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }

  function applyReducedMotionSetting() {
    const disabled = localStorage.getItem('riff_disable_animations') === '1';
    document.documentElement.classList.toggle('force-reduced-motion', disabled);
    if (document.body) {
      document.body.classList.toggle('perf', disabled);
      document.body.classList.toggle('reduce-motion', disabled);
    }
  }

  var PALETTE_STYLES = {
    classic: {
      label: 'Classic',
      secHueShift: 0,
      tertHueShift: 0,
      priSatScale: 1.0,
      surfSatScale: 1.0,
      contSatScale: 1.0
    },
    'tonal-spot': {
      label: 'Tonal spot',
      secHueShift: 0,
      tertHueShift: 60,
      priSatScale: 1.0,
      surfSatScale: 0.8,
      contSatScale: 0.9
    },
    expressive: {
      label: 'Expressive',
      secHueShift: 60,
      tertHueShift: 120,
      priSatScale: 1.25,
      surfSatScale: 1.5,
      contSatScale: 1.3
    },
    vibrant: {
      label: 'Vibrant',
      secHueShift: 0,
      tertHueShift: 60,
      priSatScale: 1.4,
      surfSatScale: 1.2,
      contSatScale: 1.4
    },
    neutral: {
      label: 'Neutral',
      secHueShift: 0,
      tertHueShift: 0,
      priSatScale: 0.35,
      surfSatScale: 0.2,
      contSatScale: 0.25
    }
  };

  var tint = (hex, v) => `color-mix(in srgb, ${hex} var(${v}), transparent)`;
  var SURFACE_TOKENS = new Set([
    '--md-sys-color-background',
    '--md-sys-color-surface',
    '--md-sys-color-surface-dim',
    '--md-sys-color-surface-bright',
    '--md-sys-color-surface-container-lowest',
    '--md-sys-color-surface-container-low',
    '--md-sys-color-surface-container',
    '--md-sys-color-surface-container-high',
    '--md-sys-color-surface-container-highest'
  ]);
  var TEXT_TOKENS = new Set([
    '--md-sys-color-on-surface',
    '--md-sys-color-on-surface-variant'
  ]);

  function generateM3Palette(hexColor, mode, intensity, brightness) {
    if (!hexColor) hexColor = '#5247d1';
    const rgb = hexToRgb(hexColor);
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    const h = hsl.h;
    const s = hsl.s || 60;
    const intensityFactor = (typeof intensity === 'number' ? intensity : 100) / 100;
    const root = document.documentElement;
    const likedHueDiff = Math.round((h - 252 + 360) % 360);
    const localHueDiff = Math.round((h - 35 + 360) % 360);
    root.style.setProperty('--liked-hue-rotate', `${likedHueDiff}deg`);
    root.style.setProperty('--local-hue-rotate', `${localHueDiff}deg`);
    const applyBgIntensity = getAdv('intensity_bg', false);

    const setToken = (prop, val) => {
      if (SURFACE_TOKENS.has(prop)) {
        root.style.setProperty(prop, tint(val, '--ui-alpha'));
        root.style.setProperty(`${prop}-solid`, val);
      } else if (TEXT_TOKENS.has(prop)) {
        root.style.setProperty(prop, tint(val, '--text-alpha'));
        root.style.setProperty(`${prop}-solid`, val);
      } else {
        root.style.setProperty(prop, val);
      }
    };

    const setSurfaceToken = (prop, val) => {
      root.style.setProperty(prop, tint(val, '--ui-alpha'));
      root.style.setProperty(`${prop}-solid`, val);
    };

    const styleKey = state.paletteStyle || 'classic';
    const style = PALETTE_STYLES[styleKey] || PALETTE_STYLES.classic;
    

    const surfSat = applyBgIntensity ? Math.min(28, Math.round(s * intensityFactor * (style.surfSatScale * 0.65))) : 0;

    const hSec = (h + style.secHueShift) % 360;
    const hTert = (h + style.tertHueShift) % 360;

    const isMonochrome = intensityFactor < 0.08 || (styleKey === 'neutral' && intensityFactor < 0.05);
    const br = (typeof brightness === 'number' ? brightness : 20) / 100;

    if (mode === 'light') {
      const monoBr = (typeof state.monoBrightness === 'number' ? state.monoBrightness : 100) / 100;
      const LB = (v) => Math.max(0, Math.min(100, Math.round(v + (br - 0.5) * 18 + (monoBr - 0.5) * 14)));
      if (isMonochrome) {
        const ML = (v) => Math.max(68, Math.min(100, Math.round(v - 18 + monoBr * 20 + (br - 0.2) * 10)));
        const monoPriL = Math.max(0, Math.min(68, Math.round(56 - monoBr * 46)));
        const monoPriHex = hslToHex(0, 0, monoPriL);
        setToken('--md-sys-color-primary', monoPriHex);
        setToken('--md-sys-color-on-primary', '#FFFFFF');
        setSurfaceToken('--md-sys-color-primary-container', hslToHex(0, 0, ML(90)));
        setToken('--md-sys-color-on-primary-container', '#111111');
        setToken('--md-sys-color-secondary', hslToHex(0, 0, Math.min(72, monoPriL + 16)));
        setSurfaceToken('--md-sys-color-secondary-container', hslToHex(0, 0, ML(90)));
        setToken('--md-sys-color-on-secondary-container', '#111111');
        setToken('--md-sys-color-tertiary', hslToHex(0, 0, Math.min(72, monoPriL + 16)));
        setSurfaceToken('--md-sys-color-tertiary-container', hslToHex(0, 0, ML(90)));
        setToken('--md-sys-color-background', hslToHex(0, 0, ML(100)));
        setToken('--md-sys-color-surface', hslToHex(0, 0, ML(99)));
        setToken('--md-sys-color-surface-dim', hslToHex(0, 0, ML(89)));
        setToken('--md-sys-color-surface-bright', hslToHex(0, 0, ML(100)));
        setToken('--md-sys-color-surface-container-lowest', hslToHex(0, 0, Math.min(100, ML(100) + 1)));
        setToken('--md-sys-color-surface-container-low', hslToHex(0, 0, ML(97)));
        setToken('--md-sys-color-surface-container', hslToHex(0, 0, ML(95)));
        setToken('--md-sys-color-surface-container-high', hslToHex(0, 0, ML(92)));
        setToken('--md-sys-color-surface-container-highest', hslToHex(0, 0, ML(89)));
        setToken('--md-sys-color-on-surface', '#111111');
        setToken('--md-sys-color-on-surface-variant', '#444444');
        setToken('--md-sys-color-outline', '#777777');
        setSurfaceToken('--md-sys-color-outline-variant', hslToHex(0, 0, ML(84)));
        setToken('--md-sys-color-error', '#777777');
        setToken('--md-sys-color-on-error', '#FFFFFF');
      } else {
        const sat = Math.min(100, Math.round(48 * intensityFactor * style.priSatScale));
        const satHi = Math.min(100, Math.round(80 * intensityFactor * style.contSatScale));
        const satMed = Math.min(100, Math.round(55 * intensityFactor * style.priSatScale));
        const satLow = Math.min(100, Math.round(30 * intensityFactor * style.contSatScale));
        const satLow2 = Math.min(100, Math.round(20 * intensityFactor * style.contSatScale));

        setToken('--md-sys-color-primary', hslToHex(h, sat, 40));
        setToken('--md-sys-color-on-primary', '#FEFBFF');
        setToken('--md-sys-color-primary-container', hslToHex(h, satHi, LB(90)));
        setToken('--md-sys-color-on-primary-container', hslToHex(h, satMed, 18));
        setToken('--md-sys-color-secondary', hslToHex(hSec, satLow, 45));
        setToken('--md-sys-color-secondary-container', hslToHex(hSec, satLow, LB(90)));
        setToken('--md-sys-color-on-secondary-container', hslToHex(hSec, satLow2, 15));
        setToken('--md-sys-color-tertiary', hslToHex(hTert, satLow, 45));
        setToken('--md-sys-color-tertiary-container', hslToHex(hTert, satLow, LB(90)));
        setToken('--md-sys-color-background', hslToHex(h, surfSat, LB(99)));
        setToken('--md-sys-color-surface', hslToHex(h, surfSat, LB(98)));
        setToken('--md-sys-color-surface-dim', hslToHex(h, surfSat, LB(87)));
        setToken('--md-sys-color-surface-bright', hslToHex(h, surfSat, LB(98)));
        setToken('--md-sys-color-surface-container-lowest', hslToHex(h, surfSat, LB(100)));
        setToken('--md-sys-color-surface-container-low', hslToHex(h, surfSat, LB(96)));
        setToken('--md-sys-color-surface-container', hslToHex(h, surfSat, LB(94)));
        setToken('--md-sys-color-surface-container-high', hslToHex(h, surfSat, LB(92)));
        setToken('--md-sys-color-surface-container-highest', hslToHex(h, surfSat, LB(90)));
        setToken('--md-sys-color-on-surface', '#1C1B1F');
        setToken('--md-sys-color-on-surface-variant', '#49454F');
        setToken('--md-sys-color-outline', '#79747E');
        setToken('--md-sys-color-outline-variant', '#CAC4D0');
      }
    } else {
      const brScale = br <= 0.2 ? (0.35 + (br / 0.2) * 0.65) : (1.0 + ((br - 0.2) / 0.8) * 0.9);
      const DL = (v) => Math.max(0, Math.min(28, Math.round(v * brScale * 10) / 10));
      if (isMonochrome) {
        const monoBr = (typeof state.monoBrightness === 'number' ? state.monoBrightness : 100) / 100;
        const monoPriL = Math.min(90, Math.round(52 + monoBr * 38));
        const monoPriHex = hslToHex(0, 0, monoPriL);
        setToken('--md-sys-color-primary', monoPriHex);
        setToken('--md-sys-color-on-primary', '#121212');
        setSurfaceToken('--md-sys-color-primary-container', hslToHex(0, 0, DL(16.5)));
        setToken('--md-sys-color-on-primary-container', monoPriHex);
        setToken('--md-sys-color-secondary', hslToHex(0, 0, Math.max(46, monoPriL - 14)));
        setSurfaceToken('--md-sys-color-secondary-container', hslToHex(0, 0, DL(15)));
        setToken('--md-sys-color-on-secondary-container', monoPriHex);
        setToken('--md-sys-color-tertiary', hslToHex(0, 0, Math.max(46, monoPriL - 14)));
        setSurfaceToken('--md-sys-color-tertiary-container', hslToHex(0, 0, DL(15)));
        setToken('--md-sys-color-background', hslToHex(0, 0, DL(7)));
        setToken('--md-sys-color-surface', hslToHex(0, 0, DL(7)));
        setToken('--md-sys-color-surface-dim', hslToHex(0, 0, DL(7)));
        setToken('--md-sys-color-surface-bright', hslToHex(0, 0, DL(19)));
        setToken('--md-sys-color-surface-container-lowest', hslToHex(0, 0, DL(6)));
        setToken('--md-sys-color-surface-container-low', hslToHex(0, 0, DL(8.6)));
        setToken('--md-sys-color-surface-container', hslToHex(0, 0, DL(10.6)));
        setToken('--md-sys-color-surface-container-high', hslToHex(0, 0, DL(13.7)));
        setToken('--md-sys-color-surface-container-highest', hslToHex(0, 0, DL(16.5)));
        setToken('--md-sys-color-on-surface', '#e2e2e2');
        setToken('--md-sys-color-on-surface-variant', '#a0a0a0');
        setToken('--md-sys-color-outline', '#707070');
        setSurfaceToken('--md-sys-color-outline-variant', '#2a2a2a');
        setToken('--md-sys-color-error', '#d8a09c');
        setToken('--md-sys-color-on-error', '#181010');
      } else {
        const sat = Math.min(100, Math.round(60 * intensityFactor * style.priSatScale));
        const satMed = Math.min(100, Math.round(50 * intensityFactor * style.priSatScale));
        const satLow = Math.min(100, Math.round(15 * intensityFactor * style.contSatScale));
        const satLow2 = Math.min(100, Math.round(30 * intensityFactor * style.contSatScale));
        const priHex = hslToHex(h, sat, 72);
        const priRgb = hexToRgb(priHex);
        const darkHue = applyBgIntensity ? h : 0;
        const darkSat = applyBgIntensity ? surfSat : 0;
        const DLB = (v) => applyBgIntensity ? Math.min(28, Math.max(Math.round(intensityFactor * 4), DL(v))) : DL(v);

        setToken('--md-sys-color-primary', priHex);
        setToken('--md-sys-color-on-primary', hslToHex(h, satMed, 18));
        setToken('--md-sys-color-primary-container', `rgba(${priRgb.r}, ${priRgb.g}, ${priRgb.b}, 0.18)`);
        setToken('--md-sys-color-on-primary-container', priHex);
        setToken('--md-sys-color-secondary', hslToHex(hSec, satLow2, 72));
        setToken('--md-sys-color-secondary-container', hslToHex(hSec, satLow, 20));
        setToken('--md-sys-color-on-secondary-container', hslToHex(hSec, satLow2, 84));
        setToken('--md-sys-color-tertiary', hslToHex(hTert, satLow2, 72));
        setToken('--md-sys-color-tertiary-container', hslToHex(hTert, satLow, 20));
        setToken('--md-sys-color-background', hslToHex(darkHue, darkSat, DLB(7)));
        setToken('--md-sys-color-surface', hslToHex(darkHue, darkSat, DLB(7)));
        setToken('--md-sys-color-surface-dim', hslToHex(darkHue, darkSat, DLB(7)));
        setToken('--md-sys-color-surface-bright', hslToHex(darkHue, darkSat, DLB(19)));
        setToken('--md-sys-color-surface-container-lowest', hslToHex(darkHue, darkSat, DLB(6)));
        setToken('--md-sys-color-surface-container-low', hslToHex(darkHue, darkSat, DLB(8.6)));
        setToken('--md-sys-color-surface-container', hslToHex(darkHue, darkSat, DLB(10.6)));
        setToken('--md-sys-color-surface-container-high', hslToHex(darkHue, darkSat, DLB(13.7)));
        setToken('--md-sys-color-surface-container-highest', hslToHex(darkHue, darkSat, DLB(16.5)));
        setToken('--md-sys-color-on-surface', '#e2e2e2');
        setToken('--md-sys-color-on-surface-variant', '#a0a0a0');
        setToken('--md-sys-color-outline', '#707070');
        setToken('--md-sys-color-outline-variant', '#2a2a2a');
      }
    }
  }

  function extractDominantColor(imgSrc) {
    return new Promise((resolve) => {
      if (!imgSrc) return resolve('#6750A4');
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        canvas.width = 10;
        canvas.height = 10;
        ctx.drawImage(img, 0, 0, 10, 10);
        const data = ctx.getImageData(0, 0, 10, 10).data;
        let r = 0, g = 0, b = 0;
        for (let i = 0; i < data.length; i += 4) {
          r += data[i]; g += data[i+1]; b += data[i+2];
        }
        const count = data.length / 4;
        r = Math.floor(r / count);
        g = Math.floor(g / count);
        b = Math.floor(b / count);
        const hex = '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('');
        resolve(hex);
      };
      img.onerror = () => resolve('#6750A4');
      img.src = imgSrc;
    });
  }

  var hasDrawnPausedFrame = false;
  var cachedPrimaryColor = '';
  var cachedDimColor = '';
  var cachedSurfaceColor = '';
  var animationFrameId = null;
  var _tempColorCanvas = null;
  var _tempColorCtx = null;

  function resolveCssColor(colorStr, fallback = '#B69DF8') {
    if (!colorStr) return fallback;
    const str = String(colorStr).trim();
    if (str.startsWith('#') || str.startsWith('rgb(') || str.startsWith('rgba(')) return str;
    try {
      if (!_tempColorCanvas) {
        _tempColorCanvas = document.createElement('canvas');
        _tempColorCanvas.width = 1;
        _tempColorCanvas.height = 1;
        _tempColorCtx = _tempColorCanvas.getContext('2d');
      }
      _tempColorCtx.fillStyle = fallback;
      _tempColorCtx.fillStyle = str;
      return _tempColorCtx.fillStyle || fallback;
    } catch (_) {
      return fallback;
    }
  }

  function refreshCachedThemeColors() {
    const btn = document.getElementById('btn-play-pause');
    const btnBg = btn ? getComputedStyle(btn).backgroundColor : '';
    const bodyStyle = getComputedStyle(document.body);
    const rootStyle = getComputedStyle(document.documentElement);
    const rawPri = (btnBg && btnBg !== 'rgba(0, 0, 0, 0)' && btnBg !== 'transparent')
      ? btnBg
      : (bodyStyle.getPropertyValue('--md-sys-color-primary').trim() || rootStyle.getPropertyValue('--md-sys-color-primary').trim() || state.themeAccent || '#B69DF8');
    const rawDim = bodyStyle.getPropertyValue('--md-sys-color-on-surface-solid').trim() || rootStyle.getPropertyValue('--md-sys-color-on-surface-solid').trim() || '#E6E0E9';
    const rawSurf = bodyStyle.getPropertyValue('--md-sys-color-surface-container-highest-solid').trim() || rootStyle.getPropertyValue('--md-sys-color-surface-container-highest-solid').trim() || '#222226';

    cachedPrimaryColor = resolveCssColor(rawPri, '#B69DF8');
    cachedDimColor = resolveCssColor(rawDim, '#E6E0E9');
    cachedSurfaceColor = resolveCssColor(rawSurf, '#222226');
    hasDrawnPausedFrame = false;
  }

  function boundMap(map, maxSize = 30) {
    if (!map) return;
    if (map instanceof Map) {
      while (map.size > maxSize) {
        const firstKey = map.keys().next().value;
        map.delete(firstKey);
      }
    } else if (typeof map === 'object') {
      const keys = Object.keys(map);
      if (keys.length > maxSize) {
        for (let i = 0; i < keys.length - maxSize; i++) {
          delete map[keys[i]];
        }
      }
    }
  }

  var coverAnalysisCache = new Map();

  function analyzeCover(imgSrc) {
    return new Promise((resolve) => {
      if (!imgSrc) {
        return resolve({ accent: '#6750A4', accent2: '#9A82DB', luminance: 0.2, saturation: 0.5 });
      }
      if (coverAnalysisCache.has(imgSrc)) {
        const cached = coverAnalysisCache.get(imgSrc);
        coverAnalysisCache.delete(imgSrc);
        coverAnalysisCache.set(imgSrc, cached);
        return resolve(cached);
      }

      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 48;
          canvas.height = 48;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, 48, 48);
          const data = ctx.getImageData(0, 0, 48, 48).data;

          let totalLuminance = 0;
          let nonGraySatSum = 0;
          let nonGraySatCount = 0;

          const bins = Array.from({ length: 24 }, (_, i) => ({
            idx: i,
            centerHue: (i + 0.5) * 15,
            weight: 0,
            rSum: 0,
            gSum: 0,
            bSum: 0,
            count: 0
          }));

          let fallbackR = 0, fallbackG = 0, fallbackB = 0;
          const totalPixels = data.length / 4;

          for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            fallbackR += r;
            fallbackG += g;
            fallbackB += b;

            const rN = r / 255;
            const gN = g / 255;
            const bN = b / 255;

            const lum = 0.2126 * rN + 0.7152 * gN + 0.0722 * bN;
            totalLuminance += lum;

            const max = Math.max(rN, gN, bN);
            const min = Math.min(rN, gN, bN);
            const d = max - min;
            const l = (max + min) / 2;
            const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));

            if (s >= 0.15) {
              nonGraySatSum += s;
              nonGraySatCount++;

              if (l >= 0.10 && l <= 0.90) {
                let hDeg = 0;
                if (d > 0) {
                  if (max === rN) {
                    hDeg = ((gN - bN) / d + (gN < bN ? 6 : 0)) * 60;
                  } else if (max === gN) {
                    hDeg = ((bN - rN) / d + 2) * 60;
                  } else {
                    hDeg = ((rN - gN) / d + 4) * 60;
                  }
                }
                const binIdx = Math.min(23, Math.max(0, Math.floor(hDeg / 15)));
                const bin = bins[binIdx];
                bin.weight += s;
                bin.rSum += r;
                bin.gSum += g;
                bin.bSum += b;
                bin.count++;
              }
            }
          }

          const meanLuminance = totalLuminance / totalPixels;
          const meanSaturation = nonGraySatCount > 0 ? (nonGraySatSum / nonGraySatCount) : 0;

          let bestBin = null;
          for (let i = 0; i < 24; i++) {
            if (bins[i].count > 0) {
              if (!bestBin || bins[i].weight > bestBin.weight) {
                bestBin = bins[i];
              }
            }
          }

          let accentHex = '';
          let accentR = 0, accentG = 0, accentB = 0;

          if (bestBin && bestBin.count > 0) {
            accentR = Math.round(bestBin.rSum / bestBin.count);
            accentG = Math.round(bestBin.gSum / bestBin.count);
            accentB = Math.round(bestBin.bSum / bestBin.count);
            accentHex = '#' + [accentR, accentG, accentB].map(x => x.toString(16).padStart(2, '0')).join('');
          } else {
            accentR = Math.round(fallbackR / totalPixels);
            accentG = Math.round(fallbackG / totalPixels);
            accentB = Math.round(fallbackB / totalPixels);
            accentHex = '#' + [accentR, accentG, accentB].map(x => x.toString(16).padStart(2, '0')).join('');
          }

          let bestBin2 = null;
          if (bestBin) {
            for (let i = 0; i < 24; i++) {
              if (bins[i].count > 0 && i !== bestBin.idx) {
                const diff = Math.abs(bins[i].centerHue - bestBin.centerHue);
                const dist = Math.min(diff, 360 - diff);
                if (dist >= 60) {
                  if (!bestBin2 || bins[i].weight > bestBin2.weight) {
                    bestBin2 = bins[i];
                  }
                }
              }
            }
          }

          let accent2Hex = '';
          if (bestBin2 && bestBin2.count > 0) {
            const r2 = Math.round(bestBin2.rSum / bestBin2.count);
            const g2 = Math.round(bestBin2.gSum / bestBin2.count);
            const b2 = Math.round(bestBin2.bSum / bestBin2.count);
            accent2Hex = '#' + [r2, g2, b2].map(x => x.toString(16).padStart(2, '0')).join('');
          } else {
            const hslAcc = rgbToHsl(accentR, accentG, accentB);
            const h2 = (hslAcc.h + 40) % 360;
            accent2Hex = hslToHex(h2, hslAcc.s, hslAcc.l);
          }

          const result = {
            accent: accentHex,
            accent2: accent2Hex,
            luminance: meanLuminance,
            saturation: meanSaturation
          };

          coverAnalysisCache.set(imgSrc, result);
          boundMap(coverAnalysisCache, 30);
          resolve(result);
        } catch (err) {
          resolve({ accent: '#6750A4', accent2: '#9A82DB', luminance: 0.2, saturation: 0.5 });
        }
      };
      img.onerror = () => {
        resolve({ accent: '#6750A4', accent2: '#9A82DB', luminance: 0.2, saturation: 0.5 });
      };
      img.src = imgSrc;
    });
  }

  var activeMeshLayer = 'a';
  var lastMeshKey = '';
  var lastMeshArgs = null;
  var meshCoverColors = null;

  function mixHex(a, b, t) {
    const c1 = hexToRgb(a);
    const c2 = hexToRgb(b);
    const r = Math.round(c1.r + (c2.r - c1.r) * t);
    const g = Math.round(c1.g + (c2.g - c1.g) * t);
    const bl = Math.round(c1.b + (c2.b - c1.b) * t);
    return '#' + [r, g, bl].map(x => Math.max(0, Math.min(255, x)).toString(16).padStart(2, '0')).join('');
  }

  function colorToHex(c) {
    if (!c) return '#9E9E9E';
    if (typeof c === 'string' && c.startsWith('#')) return c;
    const match = typeof c === 'string' && c.match(/rgb\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i);
    if (match) {
      const r = parseInt(match[1], 10);
      const g = parseInt(match[2], 10);
      const b = parseInt(match[3], 10);
      return '#' + [r, g, b].map(x => Math.max(0, Math.min(255, x)).toString(16).padStart(2, '0')).join('');
    }
    return c;
  }

  async function refreshMeshCover() {
    if (!getAdv('mesh_cover_color', false) || !state.currentTrack) {
      meshCoverColors = null;
      return;
    }
    const trackBefore = state.currentTrack;
    const thumbUrl = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(state.currentTrack) : state.currentTrack.thumbnail) || '';
    if (!thumbUrl) {
      meshCoverColors = null;
      lastMeshKey = '';
      if (lastMeshArgs) updateMeshGradient(...lastMeshArgs);
      return;
    }
    try {
      const [a, b] = await getCoverDominantColors(thumbUrl);
      const currentUrl = (state.currentTrack && (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(state.currentTrack) : state.currentTrack.thumbnail)) || '';
      if (!state.currentTrack || (state.currentTrack !== trackBefore && state.currentTrack.id !== trackBefore?.id) || currentUrl !== thumbUrl) return;
      meshCoverColors = [colorToHex(a), colorToHex(b || a)];
      lastMeshKey = '';
      if (lastMeshArgs) updateMeshGradient(...lastMeshArgs);
    } catch (_) {}
  }

  var coverBgIdx = 0;
  var coverBgGenToken = 0;
  var coverBgSwapRaf = 0;
  var coverBgHasActiveLayer = false;
  var activeCoverBgUrl = '';
  var activeCoverBgKey = '';
  var committedCoverBgUrl = '';
  var committedCoverBgKey = '';
  var activeCoverBgImage = null;
  var activeCoverBgImageUrl = '';
  var pendingCoverBgUrl = '';
  var coverBgTextureCache = new Map();
  var coverBgScratchCanvas = null;
  var coverBgScratchCtx = null;

  function isCoverBgWindowHidden() {
    return Boolean(
      document.hidden ||
      document.body.classList.contains('hidden-window') ||
      (typeof state !== 'undefined' && state.isWindowVisible === false)
    );
  }

  function getCoverBgUserBlurPx() {
    const raw = parseInt(localStorage.getItem('riff_cover_bg_blur') ?? '75', 10);
    return Number.isFinite(raw) ? Math.min(120, Math.max(10, raw)) : 75;
  }

  function getCoverBgDownscaleSize(userBlurPx) {
    const b = Number.isFinite(userBlurPx) ? Math.min(120, Math.max(10, userBlurPx)) : getCoverBgUserBlurPx();
    if (b <= 10) return 56;
    if (b <= 15) return Math.round(56 - ((b - 10) / 5) * (56 - 40));
    if (b <= 25) return Math.round(40 - ((b - 15) / 10) * (40 - 24));
    if (b <= 40) return Math.round(24 - ((b - 25) / 15) * (24 - 14));
    return Math.max(8, Math.round(14 - ((b - 40) / 80) * (14 - 8)));
  }

  function isCoverBgBlobInUse(blobUrl) {
    if (!blobUrl || !blobUrl.startsWith('blob:')) return false;
    for (const val of coverBgTextureCache.values()) {
      if (val === blobUrl) return true;
    }
    const host = document.getElementById('cover-bg');
    if (host) {
      const layers = host.querySelectorAll('.cover-bg-layer');
      for (let i = 0; i < layers.length; i++) {
        if (layers[i]._blobUrl === blobUrl) return true;
      }
    }
    return false;
  }

  function scheduleRevokeCoverBgBlob(blobUrl, delayMs = 760) {
    if (!blobUrl || !blobUrl.startsWith('blob:')) return;
    setTimeout(() => {
      if (!isCoverBgBlobInUse(blobUrl)) {
        try { URL.revokeObjectURL(blobUrl); } catch (_) {}
      }
    }, delayMs);
  }

  function putCoverBgTextureCache(key, blobUrl) {
    if (!key || !blobUrl) return;
    if (coverBgTextureCache.has(key)) {
      const prev = coverBgTextureCache.get(key);
      coverBgTextureCache.delete(key);
      if (prev && prev !== blobUrl) scheduleRevokeCoverBgBlob(prev, 760);
    }
    coverBgTextureCache.set(key, blobUrl);
    while (coverBgTextureCache.size > 24) {
      const oldestKey = coverBgTextureCache.keys().next().value;
      const oldestUrl = coverBgTextureCache.get(oldestKey);
      coverBgTextureCache.delete(oldestKey);
      if (oldestUrl) scheduleRevokeCoverBgBlob(oldestUrl, 760);
    }
  }

  async function predecodeCoverBgUrl(srcUrl) {
    if (!srcUrl) return;
    const dec = new Image();
    dec.decoding = 'async';
    dec.src = srcUrl;
    if (typeof dec.decode === 'function') {
      try {
        await dec.decode();
        return;
      } catch (_) {}
    }
    if (dec.complete) return;
    await new Promise((resolve) => {
      dec.onload = () => resolve();
      dec.onerror = () => resolve();
    });
  }

  function renderCoverBgOffscreenBlobUrl(img, userBlurPx = 75) {
    return new Promise((resolve) => {
      try {
        const size = getCoverBgDownscaleSize(userBlurPx);
        if (!coverBgScratchCanvas) {
          coverBgScratchCanvas = document.createElement('canvas');
          coverBgScratchCtx = coverBgScratchCanvas.getContext('2d', { alpha: false });
        }
        if (coverBgScratchCanvas.width !== size || coverBgScratchCanvas.height !== size) {
          coverBgScratchCanvas.width = size;
          coverBgScratchCanvas.height = size;
        }
        const sctx = coverBgScratchCtx;
        if (!sctx) {
          resolve('');
          return;
        }

        const iw = img.naturalWidth || img.width || size;
        const ih = img.naturalHeight || img.height || size;

        sctx.save();
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        sctx.fillStyle = '#121212';
        sctx.fillRect(0, 0, size, size);

        const scale = Math.max(size / iw, size / ih);
        const dw = iw * scale;
        const dh = ih * scale;
        const dx = (size - dw) * 0.5;
        const dy = (size - dh) * 0.5;
        sctx.drawImage(img, 0, 0, iw, ih, dx, dy, dw, dh);

        sctx.globalAlpha = 0.24;
        sctx.save();
        sctx.translate(size * 0.25, size * 0.27);
        sctx.rotate(-0.28);
        sctx.drawImage(img, 0, 0, iw * 0.85, ih * 0.85, -size * 0.42, -size * 0.42, size * 0.84, size * 0.84);
        sctx.restore();

        sctx.save();
        sctx.translate(size * 0.75, size * 0.29);
        sctx.rotate(0.32);
        sctx.drawImage(img, iw * 0.15, 0, iw * 0.85, ih * 0.85, -size * 0.42, -size * 0.42, size * 0.84, size * 0.84);
        sctx.restore();
        sctx.globalAlpha = 1;

        const sampleData = sctx.getImageData(0, 0, size, size).data;
        let lumSum = 0;
        let sampleCount = 0;
        const sampleStep = Math.max(4, Math.floor(sampleData.length / 64) * 4);
        for (let i = 0; i < sampleData.length; i += sampleStep) {
          lumSum += (0.2126 * sampleData[i] + 0.7152 * sampleData[i + 1] + 0.0722 * sampleData[i + 2]) / 255;
          sampleCount++;
        }
        const meanLum = sampleCount > 0 ? (lumSum / sampleCount) : 0.35;

        const pocket1 = sctx.createRadialGradient(size * 0.17, size * 0.56, size * 0.02, size * 0.17, size * 0.56, size * 0.44);
        pocket1.addColorStop(0, 'rgba(10, 10, 10, 0.36)');
        pocket1.addColorStop(1, 'rgba(10, 10, 10, 0)');
        sctx.fillStyle = pocket1;
        sctx.fillRect(0, 0, size, size);

        const pocket2 = sctx.createRadialGradient(size * 0.83, size * 0.61, size * 0.02, size * 0.83, size * 0.61, size * 0.46);
        pocket2.addColorStop(0, 'rgba(10, 10, 10, 0.34)');
        pocket2.addColorStop(1, 'rgba(10, 10, 10, 0)');
        sctx.fillStyle = pocket2;
        sctx.fillRect(0, 0, size, size);

        const vignette = sctx.createLinearGradient(0, 0, 0, size);
        const topDim = meanLum > 0.60 ? 0.32 : 0.10;
        const midDim = meanLum > 0.60 ? 0.44 : 0.22;
        vignette.addColorStop(0, `rgba(10, 10, 10, ${topDim})`);
        vignette.addColorStop(0.58, `rgba(10, 10, 10, ${midDim})`);
        vignette.addColorStop(1, 'rgba(12, 12, 12, 0.78)');
        sctx.fillStyle = vignette;
        sctx.fillRect(0, 0, size, size);
        sctx.restore();

        coverBgScratchCanvas.toBlob((blob) => {
          if (!blob) {
            resolve('');
            return;
          }
          resolve(URL.createObjectURL(blob));
        }, 'image/jpeg', 0.86);
      } catch (_) {
        resolve('');
      }
    });
  }

  function sanitizeCoverBgHost() {
    const host = document.getElementById('cover-bg');
    if (!host) return [];
    host.style.backgroundImage = 'none';
    host.querySelectorAll('.cover-bg-vignette, .cover-bg-scrim, .cover-bg-blob').forEach(n => n.remove());
    let layers = host.querySelectorAll('.cover-bg-layer');
    if (layers.length < 2) {
      host.innerHTML = '<div class="cover-bg-layer cover-bg-layer-a" id="cover-bg-layer-a" data-layer="a"></div><div class="cover-bg-layer cover-bg-layer-b" id="cover-bg-layer-b" data-layer="b"></div>';
      layers = host.querySelectorAll('.cover-bg-layer');
    } else {
      layers.forEach(l => {
        if (l.childElementCount > 0) l.innerHTML = '';
      });
    }
    return layers;
  }

  function setCoverBg(url, forceRegen = false) {
    const enabled = getAdv('cover_bg', false);
    const layers = sanitizeCoverBgHost();
    if (!enabled || !url) {
      coverBgGenToken++;
      if (coverBgSwapRaf) {
        cancelAnimationFrame(coverBgSwapRaf);
        coverBgSwapRaf = 0;
      }
      activeCoverBgUrl = '';
      activeCoverBgKey = '';
      committedCoverBgUrl = '';
      committedCoverBgKey = '';
      coverBgHasActiveLayer = false;
      pendingCoverBgUrl = '';
      document.body.classList.remove('cover-bg-on');
      layers.forEach(l => {
        const oldBlob = l._blobUrl || '';
        l._blobUrl = '';
        l.classList.remove('on', 'active');
        l.style.opacity = '0';
        if (oldBlob) scheduleRevokeCoverBgBlob(oldBlob, 760);
      });
      return;
    }

    const userBlurPx = getCoverBgUserBlurPx();
    const downscaleSize = getCoverBgDownscaleSize(userBlurPx);
    const cacheKey = `${url}|${downscaleSize}`;

    if (!forceRegen && activeCoverBgKey === cacheKey && document.body.classList.contains('cover-bg-on')) {
      pendingCoverBgUrl = '';
      return;
    }

    if (isCoverBgWindowHidden()) {
      pendingCoverBgUrl = url;
      return;
    }

    pendingCoverBgUrl = '';
    const isSameTrackBlurUpdate = Boolean(
      coverBgHasActiveLayer &&
      committedCoverBgUrl === url &&
      (forceRegen || committedCoverBgKey !== cacheKey)
    );
    activeCoverBgUrl = url;
    activeCoverBgKey = cacheKey;
    const myToken = ++coverBgGenToken;
    if (coverBgSwapRaf) {
      cancelAnimationFrame(coverBgSwapRaf);
      coverBgSwapRaf = 0;
    }
    document.body.classList.add('cover-bg-on');

    const commitLayerSwap = async (texUrl, directActiveUpdate = false) => {
      if (myToken !== coverBgGenToken || layers.length < 2) return;
      const finalUrl = texUrl || url;
      if (!finalUrl) return;

      await predecodeCoverBgUrl(finalUrl);
      if (myToken !== coverBgGenToken || layers.length < 2) return;

      const bgCss = `url("${finalUrl}")`;

      if (directActiveUpdate && coverBgHasActiveLayer) {
        const curLayer = layers[coverBgIdx];
        const otherLayer = layers[1 - coverBgIdx];
        const prevBlobUrl = curLayer._blobUrl || '';
        curLayer.style.backgroundImage = bgCss;
        curLayer._blobUrl = finalUrl.startsWith('blob:') ? finalUrl : '';
        curLayer.classList.add('on', 'active');
        curLayer.style.opacity = '1';
        otherLayer.classList.remove('on', 'active');
        otherLayer.style.opacity = '0';
        committedCoverBgUrl = url;
        committedCoverBgKey = cacheKey;
        if (prevBlobUrl && prevBlobUrl !== finalUrl) {
          scheduleRevokeCoverBgBlob(prevBlobUrl, 120);
        }
        return;
      }

      const op0 = parseFloat(getComputedStyle(layers[0]).opacity) || 0;
      const op1 = parseFloat(getComputedStyle(layers[1]).opacity) || 0;
      let outgoingIdx = coverBgIdx;
      let incomingIdx = 1 - coverBgIdx;
      if (!coverBgHasActiveLayer && op0 === 0 && op1 === 0) {
        incomingIdx = 0;
        outgoingIdx = 1;
      } else if (Math.abs(op0 - op1) > 0.04) {
        outgoingIdx = op0 >= op1 ? 0 : 1;
        incomingIdx = 1 - outgoingIdx;
      }

      const incomingLayer = layers[incomingIdx];
      const outgoingLayer = layers[outgoingIdx];
      const oldIncomingBlob = incomingLayer._blobUrl || '';
      const oldOutgoingBlob = outgoingLayer._blobUrl || '';

      incomingLayer.style.transition = 'none';
      incomingLayer.classList.remove('on', 'active');
      incomingLayer.style.opacity = '0';
      incomingLayer.style.backgroundImage = bgCss;
      incomingLayer._blobUrl = finalUrl.startsWith('blob:') ? finalUrl : '';
      void incomingLayer.offsetWidth;
      incomingLayer.style.transition = '';

      coverBgSwapRaf = requestAnimationFrame(() => {
        coverBgSwapRaf = 0;
        if (myToken !== coverBgGenToken) return;
        coverBgIdx = incomingIdx;
        coverBgHasActiveLayer = true;
        committedCoverBgUrl = url;
        committedCoverBgKey = cacheKey;
        incomingLayer.classList.add('on', 'active');
        incomingLayer.style.opacity = '1';
        outgoingLayer.classList.remove('on', 'active');
        outgoingLayer.style.opacity = '0';
        outgoingLayer._blobUrl = '';
        if (oldIncomingBlob && oldIncomingBlob !== finalUrl && oldIncomingBlob !== oldOutgoingBlob) {
          scheduleRevokeCoverBgBlob(oldIncomingBlob, 760);
        }
        if (oldOutgoingBlob && oldOutgoingBlob !== finalUrl) {
          scheduleRevokeCoverBgBlob(oldOutgoingBlob, 760);
        }
      });
    };

    if (!forceRegen && coverBgTextureCache.has(cacheKey)) {
      commitLayerSwap(coverBgTextureCache.get(cacheKey), isSameTrackBlurUpdate);
      return;
    }

    if (activeCoverBgImage && activeCoverBgImageUrl === url && activeCoverBgImage.complete && activeCoverBgImage.naturalWidth > 0) {
      renderCoverBgOffscreenBlobUrl(activeCoverBgImage, userBlurPx).then((blobUrl) => {
        if (myToken !== coverBgGenToken) {
          if (blobUrl) scheduleRevokeCoverBgBlob(blobUrl, 0);
          return;
        }
        if (blobUrl) {
          putCoverBgTextureCache(cacheKey, blobUrl);
        }
        commitLayerSwap(blobUrl || url, isSameTrackBlurUpdate);
      });
      return;
    }

    const img = new Image();
    img.decoding = 'async';
    img.crossOrigin = 'Anonymous';
    img.onload = () => {
      if (myToken !== coverBgGenToken) return;
      activeCoverBgImage = img;
      activeCoverBgImageUrl = url;
      renderCoverBgOffscreenBlobUrl(img, userBlurPx).then((blobUrl) => {
        if (myToken !== coverBgGenToken) {
          if (blobUrl) scheduleRevokeCoverBgBlob(blobUrl, 0);
          return;
        }
        if (blobUrl) {
          putCoverBgTextureCache(cacheKey, blobUrl);
        }
        commitLayerSwap(blobUrl || url, isSameTrackBlurUpdate);
      });
    };
    img.onerror = () => {
      if (myToken !== coverBgGenToken) return;
      if (img.crossOrigin) {
        img.crossOrigin = null;
        img.src = url;
        return;
      }
      commitLayerSwap(url, isSameTrackBlurUpdate);
    };
    img.src = url;
  }

  document.addEventListener('visibilitychange', () => {
    document.body.classList.toggle('doc-hidden', Boolean(document.hidden));
    if (!isCoverBgWindowHidden() && pendingCoverBgUrl) {
      const deferredUrl = pendingCoverBgUrl;
      pendingCoverBgUrl = '';
      setCoverBg(deferredUrl);
    }
  });

  function updateActiveCoverBg() {
    const enabled = getAdv('cover_bg', false);
    if (!enabled) {
      setCoverBg('');
      return;
    }
    const view = (typeof state !== 'undefined' && state.currentView) ? state.currentView : '';
    let coverUrl = '';

    if (state.currentTrack) {
      coverUrl = (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(state.currentTrack) : '') || state.currentTrack.thumbnail || state.currentTrack.cover || '';
    }

    if (!coverUrl) {
      if (view === 'playlist-detail') {
        const pl = state.currentPlaylist || (state.playlists && state.playlists.find(p => p.id === state.currentPlaylistId));
        if (pl) {
          coverUrl = pl.cover || (pl.tracks && pl.tracks[0] && (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(pl.tracks[0]) : (pl.tracks[0].thumbnail || pl.tracks[0].cover))) || '';
        }
      } else if (view === 'album') {
        const album = state.currentAlbum;
        if (album) {
          coverUrl = album.cover || album.thumbnail || (album.gridCovers && album.gridCovers[0]) || '';
        }
      } else if (view === 'artist') {
        const heroImg = el.artistHeroImg || document.getElementById('artist-hero-img');
        const heroSrc = heroImg && heroImg.src ? heroImg.src : '';
        const artistData = state.currentArtistData;
        coverUrl = (artistData && (artistData.banner || artistData.avatar)) || heroSrc || '';
      }
    }

    if (!coverUrl && state.currentTrack && activeCoverBgUrl) {
      return;
    }

    setCoverBg(coverUrl);
  }
  window.updateActiveCoverBg = updateActiveCoverBg;

  var fxItems = [];
  function registerFx(el, kind, viewEl) {
    if (!el || fxItems.some(i => i.el === el)) return;
    fxItems.push({ el, kind, view: viewEl || null, home: { parent: el.parentNode, next: el.nextSibling } });
    el.dataset.fx = kind;
  }
  function applyFxClip() {
    const free = document.body.classList.contains('no-clip-fx');
    const root = document.getElementById('fx-root');
    fxItems.forEach(i => {
      if (free) {
        if (root) root.appendChild(i.el);
        i.el.classList.add('fx-free');
      } else {
        if (i.home && i.home.parent) {
          i.home.parent.insertBefore(i.el, i.home.next && i.home.next.parentNode === i.home.parent ? i.home.next : null);
        }
        i.el.classList.remove('fx-free');
      }
    });
    updateFxVisibility();
  }
  function updateFxVisibility() {
    const free = document.body.classList.contains('no-clip-fx');
    fxItems.forEach(i => {
      const isHidden = (free && i.view && !i.view.classList.contains('active'));
      i.el.classList.toggle('fx-hidden', !!isHidden);
      i.el.style.display = '';
    });
  }

  function updateMeshGradient(accentHex, accent2Hex, mode) {
    lastMeshArgs = [accentHex, accent2Hex, mode];
    const meshA = document.getElementById('bg-mesh-a');
    const meshB = document.getElementById('bg-mesh-b');
    if (!meshA || !meshB) return;

    const isEnabled = getAdv('mesh_gradient', false) && (state.meshBrightness > 0);
    if (!isEnabled) {
      meshA.style.opacity = '0';
      meshB.style.opacity = '0';
      lastMeshKey = '';
      return;
    }

    let c1 = accentHex;
    let c2 = accent2Hex;
    const useCover = getAdv('mesh_cover_color', false);
    if (useCover && meshCoverColors) {
      c1 = meshCoverColors[0];
      c2 = meshCoverColors[1];
    }
    const followIntensity = getAdv('mesh_follow_intensity', true);
    if (followIntensity) {
      const k = Math.max(0, Math.min(1, (Number.isFinite(state.themeIntensity) ? state.themeIntensity : 100) / 100));
      c1 = mixHex(c1, '#9E9E9E', 1 - k);
      c2 = mixHex(c2, '#9E9E9E', 1 - k);
    }

    const meshKey = `${c1}_${c2}_${mode}_${state.meshBrightness}_${followIntensity}_${useCover}`;
    if (meshKey === lastMeshKey) return;
    lastMeshKey = meshKey;

    const rgb1 = hexToRgb(c1);
    const rgb2 = hexToRgb(c2);

    const brightnessScale = Math.max(0, Math.min(100, state.meshBrightness)) / 100;
    const a1 = (mode === 'light' ? 0.22 : 0.55) * brightnessScale;
    const a2 = (mode === 'light' ? 0.18 : 0.45) * brightnessScale;

    const accentRgba = `rgba(${rgb1.r}, ${rgb1.g}, ${rgb1.b}, ${a1})`;
    const accent2Rgba = `rgba(${rgb2.r}, ${rgb2.g}, ${rgb2.b}, ${a2})`;

    const gradient = `linear-gradient(to bottom, transparent 35%, var(--md-sys-color-background) 85%), ` +
      `radial-gradient(ellipse at var(--mesh-p1x, 20%) var(--mesh-p1y, 0%), ${accentRgba} 0%, transparent 70%), ` +
      `radial-gradient(ellipse at var(--mesh-p2x, 85%) var(--mesh-p2y, 5%), ${accent2Rgba} 0%, transparent 65%), ` +
      `var(--md-sys-color-background)`;

    const target = activeMeshLayer === 'a' ? meshB : meshA;
    const current = activeMeshLayer === 'a' ? meshA : meshB;

    target.style.background = gradient;
    target.style.opacity = '1';
    current.style.opacity = '0';

    const previewBg = document.getElementById('mesh-preview-bg');
    if (previewBg) {
      previewBg.style.background = gradient;
    }

    activeMeshLayer = activeMeshLayer === 'a' ? 'b' : 'a';
  }

  var currentEffectiveMode = state.themeMode === 'auto' ? 'dark' : state.themeMode;
  var lastEffectiveMode = null;

  function onEffectiveModeChanged(mode) {
    if (lastEffectiveMode === null) {
      lastEffectiveMode = mode;
      return;
    }
    if (lastEffectiveMode !== mode) {
      if (mode === 'light') {
        const now = currentUiAlpha();
        if (now < 100) {
          localStorage.setItem('riff_ui_alpha_light_prev', String(now));
          localStorage.setItem('riff_ui_alpha_light_auto', '100');
          setUiAlphaViaSlider(100);
        }
      } else if (lastEffectiveMode === 'light') {
        const auto = localStorage.getItem('riff_ui_alpha_light_auto'), prev = localStorage.getItem('riff_ui_alpha_light_prev');
        if (auto !== null && prev !== null && currentUiAlpha() === Number(auto)) setUiAlphaViaSlider(Number(prev));
        localStorage.removeItem('riff_ui_alpha_light_auto');
        localStorage.removeItem('riff_ui_alpha_light_prev');
      }
      lastEffectiveMode = mode;
    }
  }

  function relLuminance(hex) {
    const c = hexToRgb(hex);
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b);
  }

  function contrastRatio(a, b) {
    const hi = Math.max(a, b);
    const lo = Math.min(a, b);
    return (hi + 0.05) / (lo + 0.05);
  }

  function computeButtonColors(accentHex, mode) {
    const rgb = hexToRgb(accentHex);
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    const s = hsl.s;
    const dark = mode === 'dark';
    let l = dark ? Math.min(74, Math.max(52, hsl.l)) : Math.min(46, Math.max(32, hsl.l));
    const lumAt = (L) => relLuminance(hslToHex(hsl.h, s, L));
    while (lumAt(l) > 0.42 && l > 26) l -= 1;
    const mid = lumAt(l);
    if (mid > 0.18 && mid < 0.23) {
      while (lumAt(l) > 0.18 && l > 22) l -= 1;
    }
    const bg = hslToHex(hsl.h, s, l);
    const bgLum = relLuminance(bg);
    const darkText = '#1B1B1F';
    const fg = contrastRatio(bgLum, 1) >= contrastRatio(bgLum, relLuminance(darkText)) ? '#FFFFFF' : darkText;
    const hover = hslToHex(hsl.h, s, Math.max(0, Math.min(100, l + (dark ? 5 : -5))));
    return { bg, fg, hover, bgLum };
  }

  function applyButtonAccent(hexColor, mode, mono) {
    const root = document.documentElement.style;
    root.setProperty('--btn-primary-bg', 'var(--md-sys-color-primary)');
    root.setProperty('--btn-primary-fg', 'var(--md-sys-color-on-primary)');
    root.setProperty('--btn-primary-hover', 'color-mix(in srgb, var(--md-sys-color-on-primary) 8%, var(--md-sys-color-primary))');
  }

  var _themeSwitchRaf = 0;
  var _themeHeavyTimer = 0;

  function applyTheme(hexColor, mode, intensity = state.themeIntensity, brightness = state.themeBrightness, accent2 = null, isAuto = false) {
    const rootEl = document.documentElement;
    rootEl.classList.add('theme-switching');
    if (_themeSwitchRaf) cancelAnimationFrame(_themeSwitchRaf);
    _themeSwitchRaf = requestAnimationFrame(() => {
      _themeSwitchRaf = requestAnimationFrame(() => {
        _themeSwitchRaf = 0;
        rootEl.classList.remove('theme-switching');
      });
    });

    currentEffectiveMode = mode;
    onEffectiveModeChanged(mode);
    generateM3Palette(hexColor, mode, intensity, brightness);
    const themeAccent = rootEl.style.getPropertyValue('--md-sys-color-primary')?.trim() || hexColor;
    applyButtonAccent(themeAccent, mode, intensity < 8);
    document.body.classList.toggle('theme-light', mode === 'light');
    document.body.classList.toggle('light', mode === 'light');
    document.body.setAttribute('data-theme', mode);
    document.body.classList.toggle('theme-dark', mode === 'dark');
    document.body.classList.toggle('intensity-zero', state.themeIntensity < 8);
    if (el.themeSwatches) {
      el.themeSwatches.forEach(sw => sw.classList.toggle('active', !!(state.themeAccent && sw.dataset.color && sw.dataset.color.toLowerCase() === state.themeAccent.toLowerCase())));
    }
    if (el.customColorInput && document.activeElement !== el.customColorInput) el.customColorInput.value = hexColor;

    const rgb = hexToRgb(hexColor);
    const hsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
    if (el.sliderHue) el.sliderHue.value = hsl.h;
    if (el.valHue) el.valHue.textContent = hsl.h + '°';

    if (el.sliderIntensity) {
      el.sliderIntensity.disabled = isAuto;
      el.sliderIntensity.value = intensity;
      const parent = el.sliderIntensity.closest('.setting-item');
      if (parent) parent.classList.toggle('is-disabled', isAuto);
    }
    if (el.valIntensity) el.valIntensity.textContent = intensity + '%';

    if (el.sliderBrightness) {
      el.sliderBrightness.disabled = isAuto;
      el.sliderBrightness.value = brightness;
      const parent = el.sliderBrightness.closest('.setting-item');
      if (parent) parent.classList.toggle('is-disabled', isAuto);
    }
    if (el.valBrightness) el.valBrightness.textContent = brightness + '%';

    let resolvedAccent2 = accent2;
    if (!resolvedAccent2) {
      const h2 = (hsl.h + 40) % 360;
      resolvedAccent2 = hslToHex(h2, hsl.s, hsl.l);
    }

    const mono = intensity < 8;
    updateMeshGradient(mono ? '#9E9E9E' : hexColor, mono ? '#757575' : resolvedAccent2, mode);

    if (_themeHeavyTimer) clearTimeout(_themeHeavyTimer);
    _themeHeavyTimer = setTimeout(() => {
      _themeHeavyTimer = 0;
      refreshCachedThemeColors();
      updateLikedCoverTint(hexColor, mode, intensity, brightness);
      updateLocalCoverTint(hexColor, mode, intensity, brightness);
      if (typeof window.syncThemedCoverAssets === 'function') {
        window.syncThemedCoverAssets(true);
      }
      if (typeof window.initAppIconPicker === 'function') {
        window.initAppIconPicker();
      }
    }, 760);
  }

  function buildRoundedTrianglePolygon(cx, cy, radius, rotationRad, vw, vh) {
    const cornerRound = 0.28;
    const segsPerCorner = 6;
    const rOuter = radius;
    const rArc = rOuter * cornerRound;
    const rCenter = rOuter - rArc;
    const pts = [];
    for (let i = 0; i < 3; i++) {
      const a = rotationRad - Math.PI / 2 + (i * Math.PI * 2) / 3;
      const ccx = cx + Math.cos(a) * rCenter;
      const ccy = cy + Math.sin(a) * rCenter;
      const aStart = a - Math.PI / 3;
      const aEnd = a + Math.PI / 3;
      for (let s = 0; s <= segsPerCorner; s++) {
        const ang = aStart + ((aEnd - aStart) * s) / segsPerCorner;
        const px = ((ccx + Math.cos(ang) * rArc) / vw) * 100;
        const py = ((ccy + Math.sin(ang) * rArc) / vh) * 100;
        pts.push(`${px.toFixed(1)}% ${py.toFixed(1)}%`);
      }
    }
    return `polygon(${pts.join(', ')})`;
  }

  function runThemeTriangleTransition(originEventOrEl, applyFn) {
    const body = document.body;
    const reduceMotion = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (
      reduceMotion ||
      !document.startViewTransition ||
      (body && (body.classList.contains('disable-animations') || body.classList.contains('perf')))
    ) {
      applyFn();
      return;
    }

    const vw = Math.max(window.innerWidth || 1, 1);
    const vh = Math.max(window.innerHeight || 1, 1);
    let cx = vw / 2;
    let cy = vh / 2;
    if (originEventOrEl && typeof originEventOrEl.clientX === 'number' && (originEventOrEl.clientX || originEventOrEl.clientY)) {
      cx = originEventOrEl.clientX;
      cy = originEventOrEl.clientY;
    } else if (originEventOrEl && originEventOrEl.getBoundingClientRect) {
      const r = originEventOrEl.getBoundingClientRect();
      cx = r.left + r.width / 2;
      cy = r.top + r.height / 2;
    }

    const maxDist = Math.hypot(Math.max(cx, vw - cx), Math.max(cy, vh - cy));
    const startR = 16;
    const endR = maxDist * 2.3;
    const frames = [];
    const steps = 12;
    for (let i = 0; i <= steps; i++) {
      const p = i / steps;
      const eased = p * p * (0.45 + 0.55 * p);
      const r = startR + (endR - startR) * eased;
      const rot = (Math.PI * 0.9) * eased;
      frames.push({
        clipPath: buildRoundedTrianglePolygon(cx, cy, r, rot, vw, vh),
        offset: p
      });
    }

    document.documentElement.classList.add('theme-triangle-transition');
    const transition = document.startViewTransition(() => {
      applyFn();
    });
    transition.ready.then(() => {
      const anim = document.documentElement.animate(frames, {
        duration: 700,
        easing: 'linear',
        pseudoElement: '::view-transition-new(root)',
        fill: 'forwards'
      });
      anim.finished.catch(() => {});
    }).catch(() => {});
    transition.finished.finally(() => {
      document.documentElement.classList.remove('theme-triangle-transition');
    });
  }
  window.runThemeTriangleTransition = runThemeTriangleTransition;

  var _likedBaseImg = null;
  var _likedBaseCanvas = null;
  var _likedBaseData = null;
  var _lastLikedTintKey = '';

  function hslToRgbTuple(h, s, l) {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const hp = ((h % 360) + 360) % 360 / 60;
    const x = c * (1 - Math.abs((hp % 2) - 1));
    let r1 = 0, g1 = 0, b1 = 0;
    if (hp < 1) { r1 = c; g1 = x; }
    else if (hp < 2) { r1 = x; g1 = c; }
    else if (hp < 3) { g1 = c; b1 = x; }
    else if (hp < 4) { g1 = x; b1 = c; }
    else if (hp < 5) { r1 = x; b1 = c; }
    else { r1 = c; b1 = x; }
    const m = l - c / 2;
    return [
      Math.round(Math.max(0, Math.min(1, r1 + m)) * 255),
      Math.round(Math.max(0, Math.min(1, g1 + m)) * 255),
      Math.round(Math.max(0, Math.min(1, b1 + m)) * 255)
    ];
  }

  function updateLikedCoverTint(hexColor, mode, intensity, brightness) {
    const styleKey = state.paletteStyle || 'classic';
    const monoBr = typeof state.monoBrightness === 'number' ? state.monoBrightness : 100;
    const key = `${hexColor}_${mode}_${intensity}_${brightness}_${styleKey}_${monoBr}`;
    if (key === _lastLikedTintKey) return;

    const runTransform = () => {
      if (!_likedBaseData || !_likedBaseCanvas) return;
      _lastLikedTintKey = key;
      const rgb = hexToRgb(hexColor || '#5247d1');
      const targetHsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
      const style = PALETTE_STYLES[styleKey] || PALETTE_STYLES.classic;
      const intensityFactor = Math.max(0, Math.min(1, (typeof intensity === 'number' ? intensity : 85) / 100));
      const isMono = intensityFactor < 0.08 || (styleKey === 'neutral' && intensityFactor < 0.05);
      const brFactor = (typeof brightness === 'number' ? brightness : 20) / 100;
      const monoFactor = monoBr / 100;

      const w = _likedBaseCanvas.width;
      const h = _likedBaseCanvas.height;
      const ctx = _likedBaseCanvas.getContext('2d');
      const outImg = ctx.createImageData(w, h);
      const src = _likedBaseData;
      const dst = outImg.data;
      const baseRefHue = 252;
      const hueSpread = style.secHueShift ? 0.55 : 0.35;
      const satBoost = (style.priSatScale || 1.0) * intensityFactor * (0.65 + (targetHsl.s / 100) * 0.65);

      for (let i = 0; i < src.length; i += 4) {
        const r = src[i] / 255;
        const g = src[i + 1] / 255;
        const b = src[i + 2] / 255;
        const a = src[i + 3];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const d = max - min;
        const l = (max + min) / 2;
        const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
        let hDeg = 0;
        if (d > 0) {
          if (max === r) hDeg = ((g - b) / d + (g < b ? 6 : 0)) * 60;
          else if (max === g) hDeg = ((b - r) / d + 2) * 60;
          else hDeg = ((r - g) / d + 4) * 60;
        }

        const heartPreserve = Math.max(0, Math.min(1, Math.pow(Math.max(0, (l - 0.58) / 0.42), 1.35) * Math.pow(Math.max(0, 1 - s * 1.35), 1.2)));

        let newH, newS, newL;
        if (isMono) {
          newH = 0;
          newS = 0;
          const mScale = mode === 'light' ? (0.45 + monoFactor * 0.45) : (0.35 + monoFactor * 0.55);
          newL = Math.max(0.05, Math.min(0.96, l * mScale));
        } else {
          let deltaH = ((hDeg - baseRefHue + 540) % 360) - 180;
          newH = (targetHsl.h + deltaH * hueSpread + (style.secHueShift || 0) * (l * 0.25) + 360) % 360;
          newS = Math.max(0, Math.min(1, s * satBoost * 1.15));
          const lOffset = (brFactor - 0.3) * 0.14;
          newL = Math.max(0.04, Math.min(0.95, l + lOffset * (1 - Math.abs(2 * l - 1))));
        }

        const [tr, tg, tb] = hslToRgbTuple(newH, newS, newL);
        dst[i]     = Math.round(tr * (1 - heartPreserve) + src[i] * heartPreserve);
        dst[i + 1] = Math.round(tg * (1 - heartPreserve) + src[i + 1] * heartPreserve);
        dst[i + 2] = Math.round(tb * (1 - heartPreserve) + src[i + 2] * heartPreserve);
        dst[i + 3] = a;
      }

      ctx.putImageData(outImg, 0, 0);
      const dataUrl = _likedBaseCanvas.toDataURL('image/png');
      document.documentElement.style.setProperty('--liked-cover-img', `url("${dataUrl}")`);
      const heroHex = isMono
        ? hslToHex(0, 0, Math.round(25 + monoFactor * 35))
        : hslToHex(targetHsl.h, Math.min(100, Math.round(65 * intensityFactor * (style.priSatScale || 1))), mode === 'light' ? 52 : 42);
      document.documentElement.style.setProperty('--liked-hero-accent', heroHex);
    };

    if (_likedBaseData) {
      runTransform();
    } else if (!_likedBaseImg) {
      _likedBaseImg = new Image();
      _likedBaseImg.crossOrigin = 'Anonymous';
      _likedBaseImg.onload = () => {
        try {
          const size = 200;
          _likedBaseCanvas = document.createElement('canvas');
          _likedBaseCanvas.width = size;
          _likedBaseCanvas.height = size;
          const ctx = _likedBaseCanvas.getContext('2d');
          ctx.drawImage(_likedBaseImg, 0, 0, size, size);
          _likedBaseData = new Uint8ClampedArray(ctx.getImageData(0, 0, size, size).data);
          runTransform();
        } catch (_) {}
      };
      _likedBaseImg.src = '../../assets/liked.png';
    }
  }

  var _localBaseImg = null;
  var _localBaseCanvas = null;
  var _localBaseData = null;
  var _lastLocalTintKey = '';

  function updateLocalCoverTint(hexColor, mode, intensity, brightness) {
    const styleKey = state.paletteStyle || 'classic';
    const monoBr = typeof state.monoBrightness === 'number' ? state.monoBrightness : 100;
    const rawStoredInt = localStorage.getItem('riff_theme_intensity');
    const effInt = (typeof intensity === 'number' && !Number.isNaN(intensity))
      ? intensity
      : (rawStoredInt !== null ? parseInt(rawStoredInt, 10) : 85);
    const key = `${hexColor}_${mode}_${effInt}_${brightness}_${styleKey}_${monoBr}`;
    if (key === _lastLocalTintKey) return;

    const runTransform = () => {
      if (!_localBaseData || !_localBaseCanvas) return;
      _lastLocalTintKey = key;
      const rgb = hexToRgb(hexColor || '#5247d1');
      const targetHsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
      const style = PALETTE_STYLES[styleKey] || PALETTE_STYLES.classic;
      const intensityFactor = Math.max(0, Math.min(1, effInt / 100));
      const isMono = intensityFactor < 0.08 || (styleKey === 'neutral' && intensityFactor < 0.05) || document.body.classList.contains('intensity-zero');
      const brFactor = (typeof brightness === 'number' ? brightness : 20) / 100;
      const monoFactor = monoBr / 100;

      const w = _localBaseCanvas.width;
      const h = _localBaseCanvas.height;
      const ctx = _localBaseCanvas.getContext('2d');
      const outImg = ctx.createImageData(w, h);
      const src = _localBaseData;
      const dst = outImg.data;
      const baseRefHue = 252;
      const hueSpread = style.secHueShift ? 0.55 : 0.35;
      const satBoost = (style.priSatScale || 1.0) * intensityFactor * (0.65 + (targetHsl.s / 100) * 0.65);

      for (let i = 0; i < src.length; i += 4) {
        const r = src[i] / 255;
        const g = src[i + 1] / 255;
        const b = src[i + 2] / 255;
        const a = src[i + 3];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const d = max - min;
        const l = (max + min) / 2;
        const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
        let hDeg = 0;
        if (d > 0) {
          if (max === r) hDeg = ((g - b) / d + (g < b ? 6 : 0)) * 60;
          else if (max === g) hDeg = ((b - r) / d + 2) * 60;
          else hDeg = ((r - g) / d + 4) * 60;
        }

        const iconPreserve = Math.max(0, Math.min(1, Math.pow(Math.max(0, (l - 0.58) / 0.42), 1.35) * Math.pow(Math.max(0, 1 - s * 1.35), 1.2)));

        let newH, newS, newL;
        if (isMono) {
          newH = 0;
          newS = 0;
          const mScale = mode === 'light' ? (0.45 + monoFactor * 0.45) : (0.35 + monoFactor * 0.55);
          newL = Math.max(0.05, Math.min(0.96, l * mScale));
        } else {
          let deltaH = ((hDeg - baseRefHue + 540) % 360) - 180;
          newH = (targetHsl.h + deltaH * hueSpread + (style.secHueShift || 0) * (l * 0.25) + 360) % 360;
          newS = Math.max(0, Math.min(1, s * satBoost * 1.15));
          const lOffset = (brFactor - 0.3) * 0.14;
          newL = Math.max(0.04, Math.min(0.95, l + lOffset * (1 - Math.abs(2 * l - 1))));
        }

        const [tr, tg, tb] = hslToRgbTuple(newH, newS, newL);
        if (isMono) {
          const iconGray = Math.round((src[i] + src[i + 1] + src[i + 2]) / 3);
          dst[i]     = Math.round(tr * (1 - iconPreserve) + iconGray * iconPreserve);
          dst[i + 1] = Math.round(tg * (1 - iconPreserve) + iconGray * iconPreserve);
          dst[i + 2] = Math.round(tb * (1 - iconPreserve) + iconGray * iconPreserve);
        } else {
          dst[i]     = Math.round(tr * (1 - iconPreserve) + src[i] * iconPreserve);
          dst[i + 1] = Math.round(tg * (1 - iconPreserve) + src[i + 1] * iconPreserve);
          dst[i + 2] = Math.round(tb * (1 - iconPreserve) + src[i + 2] * iconPreserve);
        }
        dst[i + 3] = a;
      }

      ctx.putImageData(outImg, 0, 0);
      const dataUrl = _localBaseCanvas.toDataURL('image/png');
      document.documentElement.style.setProperty('--local-cover-img', `url("${dataUrl}")`);
      const heroHex = isMono
        ? hslToHex(0, 0, Math.round(25 + monoFactor * 35))
        : hslToHex(targetHsl.h, Math.min(100, Math.round(65 * intensityFactor * (style.priSatScale || 1))), mode === 'light' ? 52 : 42);
      document.documentElement.style.setProperty('--local-hero-accent', heroHex);
    };

    if (_localBaseData) {
      runTransform();
    } else if (!_localBaseImg) {
      _localBaseImg = new Image();
      _localBaseImg.crossOrigin = 'Anonymous';
      _localBaseImg.onload = () => {
        try {
          const size = 200;
          _localBaseCanvas = document.createElement('canvas');
          _localBaseCanvas.width = size;
          _localBaseCanvas.height = size;
          const ctx = _localBaseCanvas.getContext('2d');
          ctx.drawImage(_localBaseImg, 0, 0, size, size);
          _localBaseData = new Uint8ClampedArray(ctx.getImageData(0, 0, size, size).data);
          runTransform();
        } catch (_) {}
      };
      _localBaseImg.src = '../../assets/local.png';
    }
  }

  function updateThemeFromState() {
    if (state.themeMode === 'auto') {
      const coverThumb = (state.currentTrack && (typeof getTrackThumbUrl === 'function' ? getTrackThumbUrl(state.currentTrack) : state.currentTrack.thumbnail)) || '';
      if (coverThumb) {
        analyzeCover(coverThumb).then(analysis => {
          if (state.themeMode !== 'auto') return;

          const derivedMode = analysis.luminance > 0.58 ? 'light' : 'dark';
          const derivedIntensity = Math.min(85, Math.max(20, Math.round(analysis.saturation * 100 * 0.9)));
          let derivedBrightness;
          if (derivedMode === 'dark') {
            derivedBrightness = Math.min(60, Math.max(40, Math.round(40 + (Math.min(0.58, analysis.luminance) / 0.58) * 20)));
          } else {
            const normLum = Math.max(0, Math.min(1, (analysis.luminance - 0.58) / (1 - 0.58)));
            derivedBrightness = Math.min(75, Math.max(55, Math.round(55 + normLum * 20)));
          }

          applyTheme(analysis.accent, derivedMode, derivedIntensity, derivedBrightness, analysis.accent2, true);
        });
      } else {
        applyTheme(state.themeAccent, 'dark', state.themeIntensity, state.themeBrightness, null, true);
      }
    } else {
      applyTheme(state.themeAccent, state.themeMode, state.themeIntensity, state.themeBrightness, null, false);
    }

    if (el.themeModeBtns) {
      el.themeModeBtns.forEach(btn => btn.classList.toggle('active', btn.dataset.themeMode === state.themeMode));
    }
  }


  function applyBannerFit(fit) {
    const root = document.documentElement;
    const val = fit || 'zoom';
    if (val === 'fit') {
      root.style.setProperty('--banner-fit', 'contain');
      root.style.setProperty('--banner-object-fit', 'contain');
      root.style.setProperty('--banner-scale', 'none');
    } else if (val === 'stretch') {
      root.style.setProperty('--banner-fit', '100% 100%');
      root.style.setProperty('--banner-object-fit', 'fill');
      root.style.setProperty('--banner-scale', 'none');
    } else {
      root.style.setProperty('--banner-fit', 'cover');
      root.style.setProperty('--banner-object-fit', 'cover');
      root.style.setProperty('--banner-scale', 'scale(1.06)');
    }
  }
  window.applyBannerFit = applyBannerFit;

  var SF_FONT_STACK = window.SF_FONT_STACK || '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Helvetica Neue", sans-serif';
  window.SF_FONT_STACK = SF_FONT_STACK;

  function ensureInterFontLoaded() {
    if (!document.getElementById('font-inter') && !document.getElementById('riff-font-inter')) {
      const link = document.createElement('link');
      link.id = 'riff-font-inter';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400..600&display=swap';
      document.head.appendChild(link);
    }
  }

  function ensureGoogleFontLoaded() {
    if (!document.getElementById('font-google-sans')) {
      const link = document.createElement('link');
      link.id = 'font-google-sans';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Google+Sans:wght@400;500;600&family=Google+Sans+Text:wght@400;500;600&display=swap';
      document.head.appendChild(link);
    }
  }

  function ensureSfFontLoaded() {
    if (!document.getElementById('riff-font-sf-pro')) {
      const link = document.createElement('link');
      link.id = 'riff-font-sf-pro';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.cdnfonts.com/css/sf-pro-display';
      document.head.appendChild(link);
    }
  }

  function applyFont(font) {
    const f = (typeof font === 'string' && font) ? font : (localStorage.getItem('riff_font') || 'inter');
    if (typeof state !== 'undefined' && state) {
      state.riffFont = f;
    }
    let stack = '"Inter", system-ui, -apple-system, "Segoe UI", sans-serif';
    if (f === 'google') {
      ensureGoogleFontLoaded();
      stack = "'Google Sans', 'Google Sans Text', 'Inter', system-ui, -apple-system, 'Segoe UI', sans-serif";
    } else if (f === 'sf') {
      ensureSfFontLoaded();
      stack = SF_FONT_STACK;
    } else if (f === 'system') {
      stack = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
    } else {
      ensureInterFontLoaded();
    }
    document.documentElement.style.setProperty('--font-ui', stack);
    document.documentElement.style.setProperty('--font-family', stack);
    const normF = (f === 'google' || f === 'sf' || f === 'system') ? f : 'inter';
    if (typeof window.syncInterfaceFontDropdownUI === 'function') {
      window.syncInterfaceFontDropdownUI(normF);
    }
    const fontOptGoogle = document.getElementById('font-opt-google');
    const fontOptSf = document.getElementById('font-opt-sf');
    const fontOptSystem = document.getElementById('font-opt-system');
    const fontOptInter = document.getElementById('font-opt-inter');
    if (fontOptGoogle) fontOptGoogle.classList.toggle('active', normF === 'google');
    if (fontOptSf) fontOptSf.classList.toggle('active', normF === 'sf');
    if (fontOptSystem) fontOptSystem.classList.toggle('active', normF === 'system');
    if (fontOptInter) fontOptInter.classList.toggle('active', normF === 'inter');
  }
  window.applyFont = applyFont;

  function applyBannerFit(fit) {
    const root = document.documentElement;
    const val = fit || 'zoom';
    if (val === 'fit') {
      root.style.setProperty('--banner-fit', 'contain');
      root.style.setProperty('--banner-object-fit', 'contain');
      root.style.setProperty('--banner-scale', 'none');
    } else if (val === 'stretch') {
      root.style.setProperty('--banner-fit', '100% 100%');
      root.style.setProperty('--banner-object-fit', 'fill');
      root.style.setProperty('--banner-scale', 'none');
    } else {
      root.style.setProperty('--banner-fit', 'cover');
      root.style.setProperty('--banner-object-fit', 'cover');
      root.style.setProperty('--banner-scale', 'scale(1.06)');
    }
  }
  window.applyBannerFit = applyBannerFit;

  var savedBannerBlur = parseInt(localStorage.getItem('riff_banner_blur') || '3', 10);
  var savedBannerOpacity = parseInt(localStorage.getItem('riff_banner_opacity') || '100', 10);
  var savedBannerFade = parseInt(localStorage.getItem('riff_banner_fade') || '100', 10);
  var savedBannerFit = localStorage.getItem('riff_banner_fit') || 'zoom';

  document.documentElement.style.setProperty('--banner-blur', `${savedBannerBlur}px`);
  document.documentElement.style.setProperty('--banner-opacity', `${savedBannerOpacity / 100}`);
  document.documentElement.style.setProperty('--banner-fade-base', `${savedBannerFade}%`);
  document.documentElement.style.setProperty('--banner-fade-end', `${savedBannerFade}%`);
  applyBannerFit(savedBannerFit);

  function applyUiOpacity() {
    const rawUi = parseInt(localStorage.getItem('riff_ui_alpha') || '100', 10);
    const uiAlpha = Math.max(20, Math.min(100, isNaN(rawUi) ? 100 : rawUi));

    document.documentElement.style.setProperty('--ui-alpha', `${uiAlpha}%`);
    document.documentElement.style.setProperty('--text-alpha', `100%`);
    document.body.classList.toggle('ui-translucent', uiAlpha < 100);

    if (el.sliderUiAlpha) el.sliderUiAlpha.value = uiAlpha;
    if (el.valUiAlpha) el.valUiAlpha.textContent = `${uiAlpha}%`;

    const rawBlur = parseInt(localStorage.getItem('riff_panel_blur') ?? '24', 10);
    const panelBlur = Math.max(0, Math.min(48, isNaN(rawBlur) ? 24 : rawBlur));
    document.documentElement.style.setProperty('--panel-blur', `${panelBlur}px`);
    document.body.style.setProperty('--panel-blur', `${panelBlur}px`);
    document.body.classList.toggle('no-panel-blur', panelBlur <= 0);
    if (el.sliderPanelBlur) el.sliderPanelBlur.value = panelBlur;
    if (el.valPanelBlur) el.valPanelBlur.textContent = `${panelBlur}px`;

    const savedPlayBtnBg = localStorage.getItem('riff_play_btn_bg') !== 'false';
    document.body.classList.toggle('play-btn-nobg', !savedPlayBtnBg);
    if (el.btnPlayBtnBg) el.btnPlayBtnBg.classList.toggle('active', savedPlayBtnBg);

    document.body.classList.remove('home-next-to-search');
    const btnHomeNext = document.getElementById('btn-home-next-to-search');
    if (btnHomeNext) btnHomeNext.classList.remove('active');
  }

  applyUiOpacity();

  updateThemeFromState();

  if (state.themeMode !== 'auto') {
    if (el.sliderIntensity) el.sliderIntensity.value = state.themeIntensity;
    if (el.valIntensity) el.valIntensity.textContent = state.themeIntensity + '%';
    if (el.sliderBrightness) el.sliderBrightness.value = state.themeBrightness;
    if (el.valBrightness) el.valBrightness.textContent = state.themeBrightness + '%';
  }


  function applyVisualEffects() {
    const v = (state && state.vfx) || (typeof defaultVfx !== 'undefined' ? defaultVfx : { ambientGlow: true, bassPulse: false, vinylSpin: false, lyricsSpotlight: true });
    if (!v) return;

    if (el.coverContainer) {
      el.coverContainer.classList.toggle('vinyl-mode', !!v.vinylSpin);
      el.coverContainer.classList.toggle('spinning', !!v.vinylSpin && state.isPlaying);
    }
    document.body.classList.toggle('vfx-spotlight-on', !!v.lyricsSpotlight);
    syncVisualSettingsUI();
  }

  function syncVisualSettingsUI() {
    const v = (state && state.vfx) || (typeof defaultVfx !== 'undefined' ? defaultVfx : { ambientGlow: true, bassPulse: false, vinylSpin: false, lyricsSpotlight: true });
    if (!v) return;
    const vfxList = [
      { id: 'vfx-pulse', key: 'bassPulse' },
      { id: 'vfx-vinyl', key: 'vinylSpin' },
      { id: 'vfx-spotlight', key: 'lyricsSpotlight' }
    ];

    vfxList.forEach(item => {
      const card = document.getElementById(`card-${item.id}`);
      const badge = document.getElementById(`badge-${item.id}`);
      const btn = document.getElementById(`toggle-${item.id}`);
      const isEnabled = v[item.key];

      if (card) card.classList.toggle('enabled', !!isEnabled);
      if (badge) badge.textContent = isEnabled ? 'on' : 'off';
      if (btn) {
        btn.classList.toggle('active', !!isEnabled);
        
      }
    });
  }

  var EQ_BAND_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];


  function ensureMonoBrightnessSliderDOM() {
    ensureUiPackStyles();
    if (document.getElementById('slider-theme-mono-brightness')) return;
    const brItem = el.sliderBrightness ? el.sliderBrightness.closest('.setting-item') : document.getElementById('slider-theme-brightness')?.closest('.setting-item');
    if (!brItem || !brItem.parentNode) return;
    const item = document.createElement('div');
    item.className = 'setting-item';
    item.id = 'setting-item-mono-brightness';
    const val = typeof state.monoBrightness === 'number' ? state.monoBrightness : 100;
    item.innerHTML = `
      <div class="setting-item-top">
        <span class="setting-name">Monochrome brightness</span>
        <span class="setting-value" id="val-theme-mono-brightness">${val}%</span>
      </div>
      <input type="range" class="theme-brightness-slider pill-range" id="slider-theme-mono-brightness" min="0" max="100" step="1" value="${val}">
      <div class="setting-hints"><span>Muted</span><span>Default</span><span>Pure white</span></div>
    `;
    brItem.parentNode.insertBefore(item, brItem.nextSibling);
    const input = item.querySelector('#slider-theme-mono-brightness');
    const valDisplay = item.querySelector('#val-theme-mono-brightness');
    const onMonoChange = (e) => {
      const v = parseInt(e.target.value, 10);
      state.monoBrightness = v;
      if (valDisplay) valDisplay.textContent = v + '%';
      localStorage.setItem('riff_theme_mono_brightness', v.toString());
      updateThemeFromState();
    };
    input.addEventListener('input', onMonoChange);
    input.addEventListener('change', onMonoChange);
    if (typeof enhanceSliders === 'function') enhanceSliders(item);
    if (typeof window.initSettingsSegmentedControls === 'function') window.initSettingsSegmentedControls(item);
  }
  ensureMonoBrightnessSliderDOM();

  if (el.sliderScale) {
    el.sliderScale.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      state.uiScale = val;
      if (el.valScale) el.valScale.textContent = `${val}%`;
    });
    el.sliderScale.addEventListener('change', (e) => {
      const val = parseInt(e.target.value, 10);
      state.uiScale = val;
      if (el.valScale) el.valScale.textContent = `${val}%`;
      localStorage.setItem('devsize_ui_scale', val.toString());
      requestAnimationFrame(() => {
        applyScale(val);
        requestAnimationFrame(resizeCanvases);
      });
    });
  }

  if (el.sliderFontScale) {
    el.sliderFontScale.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      if (el.valFontScale) el.valFontScale.textContent = `${val}%`;
      document.documentElement.style.setProperty('--font-scale', ((val / 100) * 0.95 * 1.25).toString());
      localStorage.setItem('riff_font_scale', val.toString());
      requestAnimationFrame(updateEngineWidthVar);
    });
  }

  function applyAppFontWeight(weight) {
    let w = parseInt(weight, 10);
    if (!Number.isFinite(w)) w = 400;
    w = Math.min(600, Math.max(400, Math.round(w / 100) * 100));
    const root = document.documentElement;
    root.style.setProperty('--app-font-weight', String(w));
    root.style.setProperty('--app-font-weight-medium', '500');
    root.style.setProperty('--app-font-weight-semibold', '600');
    root.style.setProperty('--app-font-weight-bold', '600');
    const sl = document.getElementById('slider-font-weight');
    const vl = document.getElementById('val-font-weight');
    if (sl && String(sl.value) !== String(w)) sl.value = String(w);
    if (vl) vl.textContent = String(w);
    return w;
  }
  window.applyAppFontWeight = applyAppFontWeight;

  applyAppFontWeight(localStorage.getItem('riff_font_weight') || '400');

  var sliderFontWeight = document.getElementById('slider-font-weight');
  if (sliderFontWeight) {
    const onFontWeight = (e) => {
      const w = applyAppFontWeight(e.target.value);
      localStorage.setItem('riff_font_weight', String(w));
    };
    sliderFontWeight.addEventListener('input', onFontWeight);
    sliderFontWeight.addEventListener('change', onFontWeight);
  }

  var FONT_DROPDOWN_META = {
    inter: {
      label: 'Inter',
      icon: '<span class="font-dd-glyph font-dd-glyph-inter">I</span>'
    },
    google: {
      label: 'Google Sans',
      icon: '<svg class="font-dd-icon" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="0.9"><path d="M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z"/></svg>'
    },
    sf: {
      label: 'SF Pro',
      icon: '<svg class="font-dd-icon" width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="0.8"><path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.97 6.37c.61-.75 1.04-1.8 0.92-2.85-.9.04-2 .6-2.65 1.35-.58.66-1.09 1.73-.96 2.76 1.01.08 2.08-.51 2.69-1.26z"/></svg>'
    },
    system: {
      label: 'System',
      icon: '<svg class="font-dd-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8"/><path d="M12 16v4"/></svg>'
    }
  };
  function syncInterfaceFontDropdownUI(fontKey) {
    const key = FONT_DROPDOWN_META[fontKey] ? fontKey : 'inter';
    const meta = FONT_DROPDOWN_META[key];
    const iconEl = document.getElementById('interface-font-icon');
    const labelEl = document.getElementById('interface-font-label');
    if (iconEl) iconEl.innerHTML = meta.icon;
    if (labelEl) labelEl.textContent = meta.label;
    const menu = document.getElementById('interface-font-menu');
    if (menu) {
      menu.querySelectorAll('.m3-dropdown-option').forEach((opt) => {
        opt.classList.toggle('selected', opt.dataset.value === key);
      });
    }
  }
  window.syncInterfaceFontDropdownUI = syncInterfaceFontDropdownUI;
  var interfaceFontDropdown = document.getElementById('interface-font-dropdown');
  var interfaceFontTrigger = document.getElementById('interface-font-trigger');
  var interfaceFontMenu = document.getElementById('interface-font-menu');
  if (interfaceFontDropdown && interfaceFontTrigger && interfaceFontMenu) {
    interfaceFontMenu.querySelectorAll('.m3-dropdown-option').forEach((opt) => {
      const val = opt.dataset.value;
      const meta = FONT_DROPDOWN_META[val];
      if (meta) {
        opt.innerHTML = '<span class="font-dd-option-row"><span class="font-dd-option-icon">' + meta.icon + '</span><span>' + meta.label + '</span></span>';
      }
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        interfaceFontDropdown.classList.remove('open');
        const row = interfaceFontDropdown.closest('.setting-item');
        if (row) row.classList.remove('is-dropdown-open', 'dropdown-parent-open');
        const grp = interfaceFontDropdown.closest('.m3-group');
        if (grp) grp.classList.remove('is-dropdown-open', 'dropdown-parent-open');
        const sec = interfaceFontDropdown.closest('.settings-section');
        if (sec) sec.classList.remove('is-dropdown-open', 'dropdown-parent-open');
        localStorage.setItem('riff_font', val);
        applyFont(val);
        syncInterfaceFontDropdownUI(val);
      });
    });
    interfaceFontTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = !interfaceFontDropdown.classList.contains('open');
      document.querySelectorAll('.m3-dropdown.open').forEach((d) => {
        if (d !== interfaceFontDropdown) {
          d.classList.remove('open');
          const r = d.closest('.setting-item');
          if (r) r.classList.remove('is-dropdown-open', 'dropdown-parent-open');
          const g = d.closest('.m3-group');
          if (g) g.classList.remove('is-dropdown-open', 'dropdown-parent-open');
          const s = d.closest('.settings-section');
          if (s) s.classList.remove('is-dropdown-open', 'dropdown-parent-open');
        }
      });
      interfaceFontDropdown.classList.toggle('open', willOpen);
      const row = interfaceFontDropdown.closest('.setting-item');
      if (row) row.classList.toggle('is-dropdown-open', willOpen);
      if (row) row.classList.toggle('dropdown-parent-open', willOpen);
      const grp = interfaceFontDropdown.closest('.m3-group');
      if (grp) grp.classList.toggle('is-dropdown-open', willOpen);
      if (grp) grp.classList.toggle('dropdown-parent-open', willOpen);
      const sec = interfaceFontDropdown.closest('.settings-section');
      if (sec) sec.classList.toggle('is-dropdown-open', willOpen);
      if (sec) sec.classList.toggle('dropdown-parent-open', willOpen);
    });
    document.addEventListener('click', () => {
      if (interfaceFontDropdown.classList.contains('open')) {
        interfaceFontDropdown.classList.remove('open');
        const row = interfaceFontDropdown.closest('.setting-item');
        if (row) row.classList.remove('is-dropdown-open', 'dropdown-parent-open');
        const grp = interfaceFontDropdown.closest('.m3-group');
        if (grp) grp.classList.remove('is-dropdown-open', 'dropdown-parent-open');
        const sec = interfaceFontDropdown.closest('.settings-section');
        if (sec) sec.classList.remove('is-dropdown-open', 'dropdown-parent-open');
      }
    });
  }
  applyFont(localStorage.getItem('riff_font') || 'inter');
  syncInterfaceFontDropdownUI(localStorage.getItem('riff_font') || 'inter');

  var classicItem = document.getElementById('btn-classic-track-rows')?.closest('.setting-item');
  if (classicItem) classicItem.remove();

  var artFontDesc = document.querySelector('#setting-art-font-row .setting-item-top div span:nth-child(2)');
  if (artFontDesc) artFontDesc.remove();

  document.querySelectorAll('#setting-riff-library .riff-beta-badge, #setting-riff-library-streaming .riff-beta-badge').forEach(b => b.remove());


  function syncBgVideoPlayback() {
    const v = document.querySelector('#custom-bg video');
    if (!v) return;
    const hidden = document.hidden || document.body.classList.contains('perf');
    if (hidden) v.pause(); else v.play().catch(() => {});
  }
  document.addEventListener('visibilitychange', syncBgVideoPlayback);
  if (window.electronAPI && window.electronAPI.onWindowVisibility) window.electronAPI.onWindowVisibility(() => syncBgVideoPlayback());

  function updateCustomBg() {
    const bgUrl = localStorage.getItem('riff_bg_url') || '';
    const opacityVal = parseInt(localStorage.getItem('riff_bg_opacity') ?? '100', 10);
    const blurVal = parseInt(localStorage.getItem('riff_bg_blur') ?? '0', 10);
    const isVideo = /\.(mp4|webm)($|\?)/i.test(bgUrl);
    document.body.classList.toggle('has-video-bg', isVideo && !!bgUrl);
    document.body.classList.toggle('has-custom-bg', !!bgUrl);

    if (sliderBgOpacity) sliderBgOpacity.value = opacityVal;
    if (valBgOpacity) valBgOpacity.textContent = `${opacityVal}%`;
    if (sliderBgBlur) sliderBgBlur.value = blurVal;
    if (valBgBlur) valBgBlur.textContent = `${blurVal}px`;

    const customBg = document.getElementById('custom-bg');
    if (!customBg) return;

    if (!bgUrl) {
      document.body.classList.remove('has-custom-bg');
      document.body.classList.remove('has-video-bg');
      customBg.innerHTML = '';
      customBg.style.display = 'none';
      if (btnRemoveCustomBg) btnRemoveCustomBg.disabled = true;
      syncBgVideoPlayback();
      return;
    }

    if (btnRemoveCustomBg) btnRemoveCustomBg.disabled = false;
    customBg.style.display = 'block';
    customBg.style.opacity = (opacityVal / 100).toString();
    customBg.style.filter = 'none';

    const currentMedia = customBg.firstElementChild;
    const tag = isVideo ? 'VIDEO' : 'IMG';

    if (!currentMedia || currentMedia.tagName !== tag || currentMedia.src !== bgUrl) {
      customBg.innerHTML = '';
      if (isVideo) {
        const vid = document.createElement('video');
        vid.src = bgUrl;
        vid.preload = 'auto';
        vid.autoplay = true;
        vid.loop = true;
        vid.muted = true;
        vid.playsInline = true;
        vid.disablePictureInPicture = true;
        vid.setAttribute('disableRemotePlayback', '');
        vid.addEventListener('loadedmetadata', () => {
          if (vid.videoWidth * vid.videoHeight > 1920 * 1080 * 1.2) {
            showToast('This background video is larger than 1080p and may stutter. A 1080p file plays smoother.', 'info');
          }
        }, { once: true });
        vid.play().catch(() => {});
        customBg.appendChild(vid);
      } else {
        const img = document.createElement('img');
        img.src = bgUrl;
        customBg.appendChild(img);
      }
    }

    const media = customBg.firstElementChild;
    if (media) {
      const q = blurVal > 0 ? 4 : 1;
      media.style.width = `${100 / q}%`;
      media.style.height = `${100 / q}%`;
      media.style.transformOrigin = '0 0';
      media.style.transform = q > 1 ? `scale(${q * 1.06}) translate(-3%, -3%)` : 'none';
      media.style.filter = blurVal > 0 ? `blur(${blurVal / q}px)` : 'none';
    }
    syncBgVideoPlayback();
  }

  function currentUiAlpha() { return Number(document.getElementById('slider-ui-alpha').value); }
  function setUiAlphaViaSlider(v) { const s = document.getElementById('slider-ui-alpha'); if (!s) return; s.value = v; s.dispatchEvent(new Event('input', { bubbles: true })); }
  function backgroundActive() { return !!localStorage.getItem('riff_bg_url') || getAdv('cover_bg', false); }
  function onBackgroundChanged(kind, enabled) {
    if (kind === 'cover') return;
    if (document.body.classList.contains('light') || document.body.getAttribute('data-theme') === 'light') return;
    if (!getAdv('ui_alpha_auto', true)) return;
    if (enabled) {
      const now = currentUiAlpha();
      if (now > 50) { localStorage.setItem('riff_ui_alpha_prev', String(now)); setUiAlphaViaSlider(50); localStorage.setItem('riff_ui_alpha_auto', '50'); }
    } else if (!backgroundActive()) {
      const auto = localStorage.getItem('riff_ui_alpha_auto'), prev = localStorage.getItem('riff_ui_alpha_prev');
      if (auto !== null && prev !== null && currentUiAlpha() === Number(auto)) setUiAlphaViaSlider(Number(prev));
      localStorage.removeItem('riff_ui_alpha_auto'); localStorage.removeItem('riff_ui_alpha_prev');
    }
  }

  var btnChooseCustomBg = document.getElementById('btn-choose-custom-bg');
  var btnRemoveCustomBg = document.getElementById('btn-remove-custom-bg');
  var sliderBgOpacity = document.getElementById('slider-bg-opacity');
  var valBgOpacity = document.getElementById('val-bg-opacity');
  var sliderBgBlur = document.getElementById('slider-bg-blur');
  var valBgBlur = document.getElementById('val-bg-blur');

  if (btnChooseCustomBg) {
    btnChooseCustomBg.addEventListener('click', async () => {
      if (window.electronAPI && window.electronAPI.pickMedia) {
        const url = await window.electronAPI.pickMedia();
        if (url) {
          localStorage.setItem('riff_bg_url', url);
          updateCustomBg();
          onBackgroundChanged('custom', true);
          if (typeof window.syncBannersDependentVisibility === 'function') window.syncBannersDependentVisibility();
          if (typeof window.flushSync === 'function') window.flushSync();
        }
      }
    });
  }

  if (btnRemoveCustomBg) {
    btnRemoveCustomBg.addEventListener('click', () => {
      localStorage.removeItem('riff_bg_url');
      updateCustomBg();
      onBackgroundChanged('custom', false);
      if (typeof window.syncBannersDependentVisibility === 'function') window.syncBannersDependentVisibility();
      if (typeof window.flushSync === 'function') window.flushSync();
    });
  }

  if (sliderBgOpacity) {
    const onBgOpacity = (e) => {
      const v = parseInt(e.target.value, 10);
      if (valBgOpacity) valBgOpacity.textContent = `${v}%`;
      localStorage.setItem('riff_bg_opacity', String(v));
      const customBg = document.getElementById('custom-bg');
      if (customBg) customBg.style.opacity = (v / 100).toString();
    };
    sliderBgOpacity.addEventListener('input', onBgOpacity);
    sliderBgOpacity.addEventListener('change', onBgOpacity);
  }

  if (sliderBgBlur) {
    const onBgBlur = (e) => {
      const v = parseInt(e.target.value, 10);
      if (valBgBlur) valBgBlur.textContent = `${v}px`;
      localStorage.setItem('riff_bg_blur', String(v));
      const customBg = document.getElementById('custom-bg');
      if (customBg) {
        customBg.style.filter = 'none';
        const media = customBg.firstElementChild;
        if (media) {
          const q = v > 0 ? 4 : 1;
          media.style.width = `${100 / q}%`;
          media.style.height = `${100 / q}%`;
          media.style.transformOrigin = '0 0';
          media.style.transform = q > 1 ? `scale(${q * 1.06}) translate(-3%, -3%)` : 'none';
          media.style.filter = v > 0 ? `blur(${v / q}px)` : 'none';
        }
      }
    };
    sliderBgBlur.addEventListener('input', onBgBlur);
    sliderBgBlur.addEventListener('change', onBgBlur);
  }

  updateCustomBg();

  function syncBannersDependentVisibility() {
    const coverBgBtn = document.querySelector('#view-settings [data-adv="cover_bg"]');
    const isCoverBgOn = typeof getAdv === 'function'
      ? Boolean(getAdv('cover_bg', false))
      : Boolean(coverBgBtn && coverBgBtn.classList.contains('active'));
    const isDriftOn = localStorage.getItem('riff_cover_bg_drift') !== 'false';
    const hasCustomBg = Boolean((localStorage.getItem('riff_bg_url') || '').trim());

    const coverBrightRow = document.getElementById('slider-cover-bg-brightness')?.closest('.setting-item');
    const coverBlurRow = document.getElementById('setting-cover-bg-blur') || document.getElementById('slider-cover-bg-blur')?.closest('.setting-item');
    const coverDriftRow = document.getElementById('setting-cover-bg-drift');
    const coverSpeedRow = document.getElementById('setting-cover-bg-speed');
    const customBlurRow = document.getElementById('slider-bg-blur')?.closest('.setting-item');
    const customOpacityRow = document.getElementById('slider-bg-opacity')?.closest('.setting-item');

    if (coverBrightRow) coverBrightRow.classList.toggle('setting-row-hidden', !isCoverBgOn);
    if (coverBlurRow) coverBlurRow.classList.toggle('setting-row-hidden', !isCoverBgOn);
    if (coverDriftRow) coverDriftRow.classList.toggle('setting-row-hidden', !isCoverBgOn);
    if (coverSpeedRow) coverSpeedRow.classList.toggle('setting-row-hidden', !(isCoverBgOn && isDriftOn));
    if (customBlurRow) customBlurRow.classList.toggle('setting-row-hidden', !hasCustomBg);
    if (customOpacityRow) customOpacityRow.classList.toggle('setting-row-hidden', !hasCustomBg);
  }
  window.syncBannersDependentVisibility = syncBannersDependentVisibility;

  const coverBgAdvBtn = document.querySelector('#view-settings [data-adv="cover_bg"]');
  if (coverBgAdvBtn && !coverBgAdvBtn._bannersVisBound) {
    coverBgAdvBtn._bannersVisBound = true;
    coverBgAdvBtn.addEventListener('click', () => {
      setTimeout(syncBannersDependentVisibility, 0);
    });
  }
  syncBannersDependentVisibility();
  setTimeout(syncBannersDependentVisibility, 0);
  setTimeout(syncBannersDependentVisibility, 400);

  var sliderCoverBgBrightness = document.getElementById('slider-cover-bg-brightness');
  var valCoverBgBrightness = document.getElementById('val-cover-bg-brightness');
  if (sliderCoverBgBrightness) {
    const savedBrightness = parseInt(localStorage.getItem('riff_cover_bg_brightness') ?? '58', 10);
    sliderCoverBgBrightness.value = savedBrightness;
    if (valCoverBgBrightness) valCoverBgBrightness.textContent = `${savedBrightness}%`;
    document.documentElement.style.setProperty('--cover-bg-brightness', (savedBrightness / 100).toString());

    const onCoverBrightness = (e) => {
      const v = parseInt(e.target.value, 10);
      if (valCoverBgBrightness) valCoverBgBrightness.textContent = `${v}%`;
      localStorage.setItem('riff_cover_bg_brightness', String(v));
      document.documentElement.style.setProperty('--cover-bg-brightness', (v / 100).toString());
    };
    sliderCoverBgBrightness.addEventListener('input', onCoverBrightness);
    sliderCoverBgBrightness.addEventListener('change', onCoverBrightness);
  }

  var savedCoverBgBlur = parseInt(localStorage.getItem('riff_cover_bg_blur') ?? '75', 10);
  if (!Number.isFinite(savedCoverBgBlur)) savedCoverBgBlur = 75;
  savedCoverBgBlur = Math.min(120, Math.max(10, savedCoverBgBlur));
  document.documentElement.style.setProperty('--cover-bg-blur', `${savedCoverBgBlur}px`);

  var sliderCoverBgBlur = document.getElementById('slider-cover-bg-blur');
  var valCoverBgBlur = document.getElementById('val-cover-bg-blur');
  if (sliderCoverBgBlur) {
    sliderCoverBgBlur.min = '10';
    sliderCoverBgBlur.max = '120';
    sliderCoverBgBlur.step = '1';
    sliderCoverBgBlur.value = String(savedCoverBgBlur);
    if (valCoverBgBlur) valCoverBgBlur.textContent = `${savedCoverBgBlur}px`;

    let lastAppliedCoverBlurVal = savedCoverBgBlur;
    const onCoverBlur = (e) => {
      let v = parseInt(e.target.value, 10);
      if (!Number.isFinite(v)) v = 75;
      v = Math.min(120, Math.max(10, v));
      if (valCoverBgBlur) valCoverBgBlur.textContent = `${v}px`;
      if (v === lastAppliedCoverBlurVal) return;
      lastAppliedCoverBlurVal = v;
      localStorage.setItem('riff_cover_bg_blur', String(v));
      document.documentElement.style.setProperty('--cover-bg-blur', `${v}px`);
      if (activeCoverBgUrl && getAdv('cover_bg', false)) {
        setCoverBg(activeCoverBgUrl, true);
      }
    };
    sliderCoverBgBlur.addEventListener('input', onCoverBlur);
    sliderCoverBgBlur.addEventListener('change', onCoverBlur);
  }

  document.body.classList.remove('cover-bg-drift');

  function ensureCoverBgSettingsDOM() {
    const oldDrift = document.getElementById('setting-cover-bg-drift');
    if (oldDrift) oldDrift.remove();
    const oldSpeed = document.getElementById('setting-cover-bg-speed');
    if (oldSpeed) oldSpeed.remove();
  }
  window.ensureCoverBgSettingsDOM = ensureCoverBgSettingsDOM;
  ensureCoverBgSettingsDOM();

  updateActiveCoverBg();

  registerFx(document.getElementById('home-ambient'), 'ambient', document.getElementById('view-discover'));
  document.body.classList.toggle('no-clip-fx', !getAdv('clip_fx', false));
  document.body.classList.toggle('no-page-glow', !getAdv('page_glow_gradients', true));
  applyFxClip();

  var sliderMeshBrightness = document.getElementById('slider-mesh-brightness');
  var valMeshBrightness = document.getElementById('val-mesh-brightness');
  if (sliderMeshBrightness) {
    sliderMeshBrightness.value = state.meshBrightness;
    if (valMeshBrightness) valMeshBrightness.textContent = `${state.meshBrightness}%`;
    sliderMeshBrightness.addEventListener('input', (e) => {
      const v = parseInt(e.target.value, 10);
      if (valMeshBrightness) valMeshBrightness.textContent = `${v}%`;
    });
    sliderMeshBrightness.addEventListener('change', (e) => {
      const v = parseInt(e.target.value, 10);
      state.meshBrightness = v;
      if (valMeshBrightness) valMeshBrightness.textContent = `${v}%`;
      localStorage.setItem('riff_mesh_brightness', v.toString());
      updateThemeFromState();
    });
  }

  var DEFAULT_MESH_CFG = {
    p1: { x: 20, y: 0 },
    p2: { x: 85, y: 5 },
    speed: 0,
    blur: 0
  };

  var meshCfg = { ...DEFAULT_MESH_CFG };
  try {
    const raw = localStorage.getItem('riff_mesh_cfg');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.p1 && parsed.p2) {
        meshCfg = {
          p1: { x: Math.max(0, Math.min(100, Number(parsed.p1.x) ?? 20)), y: Math.max(0, Math.min(100, Number(parsed.p1.y) ?? 0)) },
          p2: { x: Math.max(0, Math.min(100, Number(parsed.p2.x) ?? 85)), y: Math.max(0, Math.min(100, Number(parsed.p2.y) ?? 5)) },
          speed: Math.max(0, Math.min(100, Number(parsed.speed) || 0)),
          blur: Math.max(0, Math.min(60, Number(parsed.blur) || 0))
        };
      }
    }
  } catch (_) {}

  function applyMeshCfg(cfg, save = true) {
    meshCfg = cfg;
    const root = document.documentElement;
    root.style.setProperty('--mesh-p1x', `${cfg.p1.x}%`);
    root.style.setProperty('--mesh-p1y', `${cfg.p1.y}%`);
    root.style.setProperty('--mesh-p2x', `${cfg.p2.x}%`);
    root.style.setProperty('--mesh-p2y', `${cfg.p2.y}%`);
    const speedDur = cfg.speed > 0 ? `${(120 / (cfg.speed * 0.2 + 1)).toFixed(1)}s` : '0s';
    root.style.setProperty('--mesh-speed', speedDur);
    root.style.setProperty('--mesh-blur', `${cfg.blur}px`);

    const d1 = document.getElementById('mesh-dot-1');
    const d2 = document.getElementById('mesh-dot-2');
    if (d1) {
      d1.style.left = `${cfg.p1.x}%`;
      d1.style.top = `${cfg.p1.y}%`;
    }
    if (d2) {
      d2.style.left = `${cfg.p2.x}%`;
      d2.style.top = `${cfg.p2.y}%`;
    }

    const slSpeed = document.getElementById('slider-mesh-speed');
    const vlSpeed = document.getElementById('val-mesh-speed');
    if (slSpeed) slSpeed.value = cfg.speed;
    if (vlSpeed) vlSpeed.textContent = cfg.speed === 0 ? '0 (static)' : `${cfg.speed}`;

    const slBlur = document.getElementById('slider-mesh-blur');
    const vlBlur = document.getElementById('val-mesh-blur');
    if (slBlur) slBlur.value = cfg.blur;
    if (vlBlur) vlBlur.textContent = `${cfg.blur}px`;

    if (save) {
      localStorage.setItem('riff_mesh_cfg', JSON.stringify(cfg));
    }
  }

  applyMeshCfg(meshCfg, false);

  var btnConfigureMesh = document.getElementById('btn-configure-mesh');
  var meshModal = document.getElementById('mesh-customizer-modal');
  var btnCloseMeshModal = document.getElementById('btn-close-mesh-modal');
  var btnResetMesh = document.getElementById('btn-reset-mesh');
  var sliderMeshSpeed = document.getElementById('slider-mesh-speed');
  var sliderMeshBlur = document.getElementById('slider-mesh-blur');

  function openMeshModal() {
    if (!meshModal) return;
    const card = meshModal.querySelector('.settings-card') || meshModal;
    if (card) {
      card.classList.remove('liquid-surface', 'liquid-x', 'liquid-y', 'liquid-open', 'liquid-closing');
    }
    const previewBg = document.getElementById('mesh-preview-bg');
    const meshA = document.getElementById('bg-mesh-a');
    const meshB = document.getElementById('bg-mesh-b');
    const curBg = (activeMeshLayer === 'a' ? meshB : meshA)?.style.background || meshA?.style.background;
    if (previewBg && curBg) previewBg.style.background = curBg;

    applyMeshCfg(meshCfg, false);
    openModal(meshModal);
  }

  function closeMeshModal() {
    if (!meshModal) return;
    const card = meshModal.querySelector('.settings-card') || meshModal;
    if (card) {
      card.classList.remove('liquid-surface', 'liquid-x', 'liquid-y', 'liquid-open', 'liquid-closing');
    }
    closeModal(meshModal);
  }

  if (btnConfigureMesh) btnConfigureMesh.addEventListener('click', openMeshModal);
  if (btnCloseMeshModal) btnCloseMeshModal.addEventListener('click', closeMeshModal);
  if (meshModal) {
    meshModal.addEventListener('click', (e) => {
      if (e.target === meshModal) closeMeshModal();
    });
  }

  if (sliderMeshSpeed) {
    sliderMeshSpeed.addEventListener('input', (e) => {
      meshCfg.speed = parseInt(e.target.value, 10);
      applyMeshCfg(meshCfg, true);
    });
  }

  if (sliderMeshBlur) {
    sliderMeshBlur.addEventListener('input', (e) => {
      meshCfg.blur = parseInt(e.target.value, 10);
      applyMeshCfg(meshCfg, true);
    });
  }

  if (btnResetMesh) {
    btnResetMesh.addEventListener('click', () => {
      applyMeshCfg({
        p1: { x: 20, y: 0 },
        p2: { x: 85, y: 5 },
        speed: 0,
        blur: 0
      }, true);
    });
  }

  var previewBox = document.getElementById('mesh-preview-box');
  var dot1 = document.getElementById('mesh-dot-1');
  var dot2 = document.getElementById('mesh-dot-2');

  function attachDotDrag(dotEl, key) {
    if (!dotEl || !previewBox) return;
    let isDragging = false;

    dotEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      isDragging = true;
      dotEl.setPointerCapture(e.pointerId);
      dotEl.style.cursor = 'grabbing';
      dotEl.focus();
    });

    dotEl.addEventListener('pointermove', (e) => {
      if (!isDragging) return;
      const rect = previewBox.getBoundingClientRect();
      const x = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
      const y = Math.max(0, Math.min(100, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
      meshCfg[key] = { x, y };
      applyMeshCfg(meshCfg, true);
    });

    const endDrag = (e) => {
      if (isDragging) {
        isDragging = false;
        try { dotEl.releasePointerCapture(e.pointerId); } catch (_) {}
        dotEl.style.cursor = 'grab';
      }
    };
    dotEl.addEventListener('pointerup', endDrag);
    dotEl.addEventListener('pointercancel', endDrag);

    dotEl.addEventListener('keydown', (e) => {
      let dx = 0, dy = 0;
      if (e.key === 'ArrowLeft') dx = -1;
      else if (e.key === 'ArrowRight') dx = 1;
      else if (e.key === 'ArrowUp') dy = -1;
      else if (e.key === 'ArrowDown') dy = 1;
      else return;
      e.preventDefault();
      const cur = meshCfg[key];
      const x = Math.max(0, Math.min(100, cur.x + dx));
      const y = Math.max(0, Math.min(100, cur.y + dy));
      meshCfg[key] = { x, y };
      applyMeshCfg(meshCfg, true);
    });
  }

  attachDotDrag(dot1, 'p1');
  attachDotDrag(dot2, 'p2');

  var paletteDropdown = document.getElementById('palette-style-dropdown');
  var paletteTrigger = document.getElementById('palette-style-trigger');
  var paletteLabel = document.getElementById('palette-style-trigger-label');
  var paletteMenu = document.getElementById('palette-style-menu');
  if (paletteDropdown && paletteTrigger && paletteMenu) {
    const currentStyle = state.paletteStyle || 'classic';
    const styleObj = PALETTE_STYLES[currentStyle] || PALETTE_STYLES.classic;
    if (paletteLabel) paletteLabel.textContent = styleObj.label;
    paletteMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
      opt.classList.toggle('selected', opt.dataset.value === currentStyle);
    });

    paletteTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      paletteDropdown.classList.toggle('open');
    });

    paletteMenu.querySelectorAll('.m3-dropdown-option').forEach(opt => {
      opt.addEventListener('click', (e) => {
        e.stopPropagation();
        const val = opt.dataset.value;
        state.paletteStyle = val;
        localStorage.setItem('riff_palette_style', state.paletteStyle);
        if (paletteLabel) paletteLabel.textContent = opt.textContent;
        paletteMenu.querySelectorAll('.m3-dropdown-option').forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
        paletteDropdown.classList.remove('open');
        updateThemeFromState();
      });
    });

    document.addEventListener('click', () => {
      paletteDropdown.classList.remove('open');
    });
  }

  var btnToggleAdv = document.getElementById('btn-toggle-adv-section');
  var advWrapper = document.getElementById('adv-collapsible-wrapper');
  if (btnToggleAdv && advWrapper) {
    const isAdvOpen = localStorage.getItem('riff_adv_open') === 'true';
    if (isAdvOpen) {
      btnToggleAdv.classList.add('is-open');
      advWrapper.classList.add('is-open');
    }
    btnToggleAdv.addEventListener('click', () => {
      const nowOpen = advWrapper.classList.toggle('is-open');
      btnToggleAdv.classList.toggle('is-open', nowOpen);
      localStorage.setItem('riff_adv_open', nowOpen ? 'true' : 'false');
    });
  }

  var advButtons = document.querySelectorAll('.effect-switch-btn[data-adv]');
  advButtons.forEach(btn => {
    const key = btn.dataset.adv;
    const defaultVal = key === 'reduce_motion' ? systemPrefersReducedMotion() : (key === 'mesh_gradient' || key === 'mesh_cover_color' || key === 'clip_fx' || key === 'intensity_bg' || key === 'hide_titlebar' || key === 'classic_sidebar' || key === 'cover_bg' || key === 'track_banners') ? false : true;
    const currentVal = getAdv(key, defaultVal);
    btn.classList.toggle('active', currentVal);

    btn.addEventListener('click', () => {
      const newVal = !btn.classList.contains('active');
      document.querySelectorAll(`.effect-switch-btn[data-adv="${key}"]`).forEach(b => b.classList.toggle('active', newVal));
      setAdv(key, newVal);

      if (key === 'reduce_motion') {
        setDisableAnimations(newVal, false);
      } else if (key === 'classic_sidebar') {
        document.body.classList.toggle('classic-sidebar', !!newVal);
        setTimeout(() => {
          if (typeof updateNavIndicator === 'function') updateNavIndicator(false);
          if (typeof resizeCanvases === 'function') resizeCanvases();
        }, 260);
      } else if (key === 'hide_titlebar') {
        document.body.classList.toggle('hide-titlebar', !!newVal);
      } else if (key === 'autohide_timestamps') {
        document.body.classList.toggle('keep-bar-timestamps', !newVal);
      } else if (key === 'intensity_bg') {
        updateThemeFromState();
      } else if (key === 'mesh_gradient') {
        updateThemeFromState();
      } else if (key === 'mesh_follow_intensity') {
        lastMeshKey = '';
        if (lastMeshArgs) updateMeshGradient(...lastMeshArgs);
      } else if (key === 'mesh_cover_color') {
        refreshMeshCover();
        lastMeshKey = '';
        if (lastMeshArgs) updateMeshGradient(...lastMeshArgs);
      } else if (key === 'cover_bg') {
        updateActiveCoverBg();
        if (typeof onBackgroundChanged === 'function') onBackgroundChanged('cover', newVal);
      } else if (key === 'clip_fx') {
        document.body.classList.toggle('no-clip-fx', !newVal);
        applyFxClip();
      } else if (key === 'page_glow_gradients') {
        document.body.classList.toggle('no-page-glow', !newVal);
      } else if (key === 'albums') {
        if (!newVal && state.currentView === 'album') {
          const target = (state.previousView && state.previousView !== 'album') ? state.previousView : 'discover';
          switchView(target);
        }
      } else if (key === 'my_wave' || key === 'jump_back' || key === 'fav_artists') {
        initHomeHero();
        if (newVal) loadHomePage();
        applyHomeLayout();
      } else if (key === 'my_wave_ambient') {
        const homeAmb = document.getElementById('home-ambient');
        if (homeAmb) homeAmb.style.display = newVal ? '' : 'none';
        const ambientEl = document.getElementById('my-wave-ambient-light');
        if (ambientEl) ambientEl.style.display = newVal ? '' : 'none';
        const jumpAmbient = document.getElementById('jump-ambient-light');
        if (jumpAmbient) jumpAmbient.style.display = newVal ? '' : 'none';
      } else if (key === 'banners' || key === 'track_banners') {
        const bannerR = document.getElementById('right-panel-banner');
        const bannerP = document.getElementById('playlist-header-banner');
        const showR = getAdv('banners', true) && getAdv('track_banners', false);
        const showP = getAdv('banners', true);
        if (bannerR) {
          bannerR.style.display = showR ? '' : 'none';
          if (!showR) {
            bannerR.style.opacity = '0';
            const vid = bannerR.querySelector('video.banner-video');
            if (vid) vid.remove();
          }
        }
        if (bannerP) {
          bannerP.style.display = showP ? '' : 'none';
          if (!showP) {
            bannerP.style.opacity = '0';
          }
        }
        if (showR && state.currentTrack) {
          updateRightPanelBanner(getTrackThumbUrl(state.currentTrack));
        }
        if (state.isTvKaraokeOpen) syncTvBanner();
      } else if (key === 'karaoke_words') {
        renderLyricsView();
      } else if (key === 'track_credits' || key === 'credits_fallback') {
        updateRightPanelCredits(state.currentTrack);
      }
    });
  });

  var btnSearchArtists = document.getElementById('btn-search-artists');
  if (btnSearchArtists) {
    btnSearchArtists.classList.toggle('active', localStorage.getItem('riff_search_artists') !== '0');
    btnSearchArtists.addEventListener('click', () => {
      const v = !btnSearchArtists.classList.contains('active');
      btnSearchArtists.classList.toggle('active', v);
      localStorage.setItem('riff_search_artists', v ? '1' : '0');
    });
  }

  var btnClassicTrackRows = document.getElementById('btn-classic-track-rows');
  if (btnClassicTrackRows) {
    const isClassic = localStorage.getItem('riff_classic_track_rows') === '1';
    btnClassicTrackRows.classList.toggle('active', isClassic);
    document.body.classList.toggle('classic-track-rows', isClassic);
    btnClassicTrackRows.addEventListener('click', () => {
      const on = !document.body.classList.contains('classic-track-rows');
      document.body.classList.toggle('classic-track-rows', on);
      btnClassicTrackRows.classList.toggle('active', on);
      localStorage.setItem('riff_classic_track_rows', on ? '1' : '0');
    });
  }

  var btnSpTableCols = document.getElementById('btn-sp-table-cols');
  if (btnSpTableCols) {
    const isColsOn = localStorage.getItem('riff_sp_table_cols') !== '0';
    btnSpTableCols.classList.toggle('active', isColsOn);
    document.body.classList.toggle('hide-sp-table-cols', !isColsOn);
    btnSpTableCols.addEventListener('click', () => {
      const on = !btnSpTableCols.classList.contains('active');
      btnSpTableCols.classList.toggle('active', on);
      document.body.classList.toggle('hide-sp-table-cols', !on);
      localStorage.setItem('riff_sp_table_cols', on ? '1' : '0');
    });
  }

  var btnShowSourceLogo = document.getElementById('btn-show-source-logo');
  var showSourceLogo = localStorage.getItem('riff_show_source_logo') === '1';
  document.body.classList.toggle('show-source-logo', showSourceLogo);
  if (btnShowSourceLogo) {
    btnShowSourceLogo.classList.toggle('active', showSourceLogo);
    btnShowSourceLogo.addEventListener('click', () => {
      const next = !document.body.classList.contains('show-source-logo');
      document.body.classList.toggle('show-source-logo', next);
      btnShowSourceLogo.classList.toggle('active', next);
      localStorage.setItem('riff_show_source_logo', next ? '1' : '0');
    });
  }

  var btnLyricsFullscreenOnly = document.getElementById('btn-lyrics-fullscreen-only');
  if (btnLyricsFullscreenOnly) {
    btnLyricsFullscreenOnly.classList.toggle('active', isLyricsFullscreenOnly());
    document.body.classList.toggle('lyrics-fullscreen-only', isLyricsFullscreenOnly());
    btnLyricsFullscreenOnly.addEventListener('click', () => {
      const next = !btnLyricsFullscreenOnly.classList.contains('active');
      btnLyricsFullscreenOnly.classList.toggle('active', next);
      localStorage.setItem('riff_lyrics_fullscreen_only', next ? '1' : '0');
      document.body.classList.toggle('lyrics-fullscreen-only', next);
      updateRightPanelCredits(state.currentTrack);
    });
  }

  localStorage.setItem('riff_smooth_presets', 'true');
  var sidebarEl = document.getElementById('sidebar') || (el && el.sidebar);
  if (sidebarEl) {
    sidebarEl.classList.add('no-nav-anim');
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        sidebarEl.classList.remove('no-nav-anim');
      });
    });
  }

  var btnShowLocal = document.getElementById('btn-show-local');

  function setDisableAnimations(on, showFeedback = false) {
    const disabled = !!on;
    isDisableAnimations = disabled;
    window.isDisableAnimations = disabled;
    localStorage.setItem('riff_disable_animations', disabled ? '1' : '0');
    localStorage.setItem('riff_perf_mode', disabled ? '1' : '0');
    if (typeof setAdv === 'function') setAdv('reduce_motion', disabled);
    if (document.body) {
      document.body.classList.toggle('perf', disabled);
      document.body.classList.toggle('reduce-motion', disabled);
    }
    document.documentElement.classList.toggle('force-reduced-motion', disabled);
    if (typeof applyPerfMode === 'function') applyPerfMode(disabled);
    if (typeof applyReducedMotionSetting === 'function') applyReducedMotionSetting();

    const btn = document.getElementById('btn-disable-animations');
    if (btn) btn.classList.toggle('active', disabled);
    const oldPerfBtn = document.getElementById('btn-perf-mode');
    if (oldPerfBtn) oldPerfBtn.classList.toggle('active', disabled);
    document.querySelectorAll('.effect-switch-btn[data-adv="reduce_motion"]').forEach((b) => {
      b.classList.toggle('active', disabled);
    });
    if (typeof syncTvkAmbientPlayback === 'function') syncTvkAmbientPlayback();
    if (typeof window.syncTvkBraccatoAnimationState === 'function') window.syncTvkBraccatoAnimationState();
  }
  window.setDisableAnimations = setDisableAnimations;

  function syncAnimationPreferences() {
    const disabled = localStorage.getItem('riff_disable_animations') === '1';
    setDisableAnimations(disabled, false);
  }
  window.syncAnimationPreferences = syncAnimationPreferences;

  function ensureDisableAnimationsDOM() {
    const pane = document.querySelector('#view-settings .settings-section[data-cat="interface"] .m3-group')
      || document.querySelector('#view-settings .settings-section[data-cat="interface"]');
    if (!pane) return;

    let item = document.getElementById('setting-disable-animations');
    if (!item) {
      item = document.createElement('div');
      item.className = 'setting-item';
      item.id = 'setting-disable-animations';
      item.style.cssText = 'flex-direction: column; align-items: stretch;';
      item.innerHTML = '<div class="setting-item-top" style="align-items: center; justify-content: space-between;"><div style="display: flex; flex-direction: column; gap: 2px;"><span class="setting-name" data-i18n>Disable animations</span><span style="font-size: calc(12px * var(--font-scale, 1)); color: var(--md-sys-color-outline);" data-i18n>Reduces CPU & GPU usage and feels more responsive, but no smooth animations.</span></div><button class="effect-switch-btn" id="btn-disable-animations" type="button"><span class="thumb"></span></button></div>';
      pane.insertBefore(item, pane.firstChild);

      const btnDisable = document.getElementById('btn-disable-animations');
      if (btnDisable) {
        btnDisable.addEventListener('click', () => {
          const next = !btnDisable.classList.contains('active');
          setDisableAnimations(next, true);
        });
      }
    }

    const btnDisable = document.getElementById('btn-disable-animations');
    if (btnDisable) btnDisable.classList.toggle('active', isDisableAnimations);

    const oldPerf = document.getElementById('btn-perf-mode');
    if (oldPerf) {
      const oldItem = oldPerf.closest('.setting-item');
      if (oldItem && oldItem !== item) oldItem.style.display = 'none';
    }
  }
  window.ensureDisableAnimationsDOM = ensureDisableAnimationsDOM;

  setDisableAnimations(isDisableAnimations, false);

  var btnPerfMode = document.getElementById('btn-perf-mode');
  if (btnPerfMode) {
    btnPerfMode.addEventListener('click', () => {
      const next = !btnPerfMode.classList.contains('active');
      setDisableAnimations(next);
    });
  }

  var btnWavyProgress = document.getElementById('btn-wavy-progress');
  var btnProgressKnob = document.getElementById('btn-progress-knob');
  var btnProgressBg = document.getElementById('btn-progress-bg');

  if (btnWavyProgress) {
    btnWavyProgress.addEventListener('click', () => {
      const isWavy = localStorage.getItem('riff_wavy_progress') === 'true';
      const next = !isWavy;
      localStorage.setItem('riff_wavy_progress', next ? 'true' : 'false');
      updateWavyProgressUI();
      hasDrawnPausedFrame = false;
    });
  }

  if (btnProgressKnob) {
    btnProgressKnob.addEventListener('click', () => {
      const isKnob = localStorage.getItem('riff_progress_knob') === 'true';
      const next = !isKnob;
      localStorage.setItem('riff_progress_knob', next ? 'true' : 'false');
      updateProgressKnobUI();
      hasDrawnPausedFrame = false;
      if (!animationFrameId && typeof startVisualizers === 'function') startVisualizers();
    });
  }

  if (btnProgressBg) {
    btnProgressBg.addEventListener('click', () => {
      const isBg = localStorage.getItem('riff_progress_bg') !== 'false';
      const next = !isBg;
      localStorage.setItem('riff_progress_bg', next ? 'true' : 'false');
      updateProgressBgUI();
      hasDrawnPausedFrame = false;
      if (!animationFrameId && typeof startVisualizers === 'function') startVisualizers();
    });
  }

  if (typeof updateWavyProgressUI === 'function') updateWavyProgressUI();
  if (typeof updateProgressKnobUI === 'function') updateProgressKnobUI();
  if (typeof updateProgressBgUI === 'function') updateProgressBgUI();

  var btnTrayOnClose = document.getElementById('btn-tray-on-close');
  var storedTrayOnClose = localStorage.getItem('riff_tray_on_close');
  var savedTrayOnClose = storedTrayOnClose !== null
    ? storedTrayOnClose === 'true'
    : /Windows|Mac/.test(navigator.userAgent);
  if (btnTrayOnClose) {
    btnTrayOnClose.classList.toggle('active', savedTrayOnClose);
    btnTrayOnClose.addEventListener('click', () => {
      const next = !btnTrayOnClose.classList.contains('active');
      btnTrayOnClose.classList.toggle('active', next);
      localStorage.setItem('riff_tray_on_close', next ? 'true' : 'false');
      if (window.electronAPI && window.electronAPI.setTrayOnClose) {
        window.electronAPI.setTrayOnClose(next);
      }
    });
  }
  if (window.electronAPI && window.electronAPI.setTrayOnClose) {
    window.electronAPI.setTrayOnClose(savedTrayOnClose);
  }

  var btnMultiInstance = document.getElementById('btn-multi-instance');
  if (btnMultiInstance && window.electronAPI && window.electronAPI.getMultiInstance) {
    window.electronAPI.getMultiInstance().then((on) => btnMultiInstance.classList.toggle('active', !!on));
    btnMultiInstance.addEventListener('click', () => {
      const next = !btnMultiInstance.classList.contains('active');
      btnMultiInstance.classList.toggle('active', next);
      window.electronAPI.setMultiInstance(next);
      showToast(next ? 'Multiple instances will be allowed after restart' : 'Single instance mode after restart', 'info');
    });
  }

  var btnGlobalShortcuts = document.getElementById('btn-global-shortcuts');
  if (btnGlobalShortcuts && window.electronAPI && window.electronAPI.getGlobalShortcuts) {
    window.electronAPI.getGlobalShortcuts().then((on) => btnGlobalShortcuts.classList.toggle('active', !!on));
    btnGlobalShortcuts.addEventListener('click', () => {
      const next = !btnGlobalShortcuts.classList.contains('active');
      btnGlobalShortcuts.classList.toggle('active', next);
      window.electronAPI.setGlobalShortcuts(next);
    });
  }


  function applyCustomStyles() {
    document.querySelectorAll('style[data-riff-custom]').forEach((n) => n.remove());
    customThemes.filter((t) => t.enabled).forEach((t) => {
      const s = document.createElement('style');
      s.dataset.riffCustom = 'theme';
      s.dataset.themeId = t.id;
      s.textContent = t.css;
      document.head.appendChild(s);
    });
    const userCss = localStorage.getItem('riff_custom_css') || '';
    if (userCss.trim()) {
      const s = document.createElement('style');
      s.dataset.riffCustom = 'user';
      s.textContent = userCss;
      document.head.appendChild(s);
    }
    if (typeof refreshCachedThemeColors === 'function') refreshCachedThemeColors();
  }

  function resetCustomStyling() {
    const userCss = localStorage.getItem('riff_custom_css') || '';
    if (userCss.trim()) localStorage.setItem('riff_custom_css_backup', userCss);
    localStorage.removeItem('riff_custom_css');
    customThemes.forEach((t) => { t.enabled = false; });
    if (window.electronAPI && window.electronAPI.disableAllThemes) window.electronAPI.disableAllThemes();
    if (typeof cssEditorInstance !== 'undefined' && cssEditorInstance) cssEditorInstance.setValue('');
    if (window.electronAPI && window.electronAPI.disableAllPlugins) window.electronAPI.disableAllPlugins();
    pluginsCache.forEach((p) => { p.enabled = false; stopPlugin(p, true); });
    renderPluginCards();
    applyCustomStyles();
    renderThemeCards();
    showToast('Custom CSS, themes and plugins reset (Ctrl+Shift+R)', 'info');
  }

  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyR') {
      e.preventDefault();
      e.stopPropagation();
      resetCustomStyling();
    }
  }, true);

  async function mountThemePreview(host, themeCss) {
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    root.textContent = '';
    const baseStyle = document.createElement('style');
    baseStyle.textContent = `
      :host { display: block; width: 100%; height: 100%; position: relative; overflow: hidden; background: #121214; font-family: sans-serif; }
      .ct-mini { width: 100%; height: 100%; display: grid; grid-template-columns: 26% 1fr; grid-template-rows: 1fr 22%; gap: 4px; padding: 6px; box-sizing: border-box; background: var(--md-sys-color-background, #121214); color: var(--md-sys-color-on-surface, #e6e6e8); }
      .m-sb { background: var(--md-sys-color-surface-container, #1e1f22); border-radius: 6px; padding: 5px; display: flex; flex-direction: column; gap: 4px; }
      .m-pill { height: 8px; border-radius: 4px; background: var(--md-sys-color-primary, #5247d1); width: 70%; }
      .m-row { height: 6px; border-radius: 3px; background: var(--md-sys-color-surface-container-high, #28292c); }
      .m-main { background: var(--md-sys-color-surface-container-low, #1a1b1e); border-radius: 6px; padding: 6px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; align-content: start; }
      .m-card { aspect-ratio: 1; border-radius: 5px; background: var(--md-sys-color-surface-container-high, #28292c); }
      .m-bar { grid-column: 1 / -1; background: var(--md-sys-color-surface-container, #1e1f22); border-radius: 6px; display: flex; align-items: center; justify-content: center; gap: 6px; padding: 0 8px; }
      .m-play { width: 12px; height: 12px; border-radius: 50%; background: var(--md-sys-color-primary, #5247d1); }
      .m-line { flex: 1; height: 3px; border-radius: 2px; background: var(--md-sys-color-primary, #5247d1); opacity: 0.75; }
    `;
    const userStyle = document.createElement('style');
    userStyle.textContent = String(themeCss || '')
      .replace(/:root/g, ':host, .ct-mini')
      .replace(/(^|[\s,{};])html(?![\w-])/g, '$1:host')
      .replace(/(^|[\s,{};])body(?![\w-])/g, '$1.ct-mini');
    const mini = document.createElement('div');
    mini.className = 'ct-mini ' + document.body.className;
    mini.innerHTML = '<div class="m-sb"><div class="m-pill"></div><div class="m-row"></div><div class="m-row"></div></div><div class="m-main"><div class="m-card"></div><div class="m-card"></div><div class="m-card"></div></div><div class="m-bar"><div class="m-play"></div><div class="m-line"></div></div>';
    root.append(baseStyle, userStyle, mini);
  }

  function renderThemeCards() {
    const list = document.getElementById('custom-themes-list');
    if (!list) return;
    list.innerHTML = '';
    if (!customThemes.length) {
      const empty = document.createElement('div');
      empty.className = 'ct-empty';
      empty.textContent = 'No themes yet. Click Add and choose a .css file.';
      list.appendChild(empty);
      return;
    }
    customThemes.forEach((t) => {
      const card = document.createElement('div');
      card.className = 'ct-card';
      card.innerHTML = '<div class="ct-preview"></div><div class="ct-info"><div class="ct-name"></div><div class="ct-meta"></div></div><button class="btn-icon-pill ct-remove" title="Remove"><svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z"/></svg></button><button class="effect-switch-btn"><span class="thumb"></span></button>';
      card.querySelector('.ct-name').textContent = t.name;
      card.querySelector('.ct-meta').textContent = [t.author && `by ${t.author}`, t.description].filter(Boolean).join(' · ');
      const preview = card.querySelector('.ct-preview');
      preview.style.aspectRatio = `${window.innerWidth} / ${window.innerHeight}`;
      const toggle = card.querySelector('.effect-switch-btn');
      toggle.classList.toggle('active', !!t.enabled);
      toggle.addEventListener('click', () => {
        t.enabled = !t.enabled;
        toggle.classList.toggle('active', t.enabled);
        window.electronAPI.setThemeEnabled(t.id, t.enabled);
        applyCustomStyles();
      });
      card.querySelector('.ct-remove').addEventListener('click', () => {
        window.electronAPI.removeTheme(t.id);
        customThemes = customThemes.filter((x) => x.id !== t.id);
        applyCustomStyles();
        renderThemeCards();
      });
      list.appendChild(card);
      mountThemePreview(preview, t.css);
    });
  }

  async function loadCustomThemes() {
    if (!window.electronAPI || !window.electronAPI.listThemes) {
      applyCustomStyles();
      return;
    }
    customThemes = await window.electronAPI.listThemes();
    applyCustomStyles();
  }

  var btnAddTheme = document.getElementById('btn-add-theme');
  if (btnAddTheme && window.electronAPI && window.electronAPI.importThemes) {
    btnAddTheme.addEventListener('click', async () => {
      const added = await window.electronAPI.importThemes();
      if (!added.length) return;
      customThemes.push(...added);
      renderThemeCards();
    });
  }

  var loadedPlugins = new Map();
  var pluginListeners = [];
  var shuffleProvider = null;

  async function setHomeAmbient(url) {
    const box = document.getElementById('home-ambient');
    if (!box) return;
    const layers = box.querySelectorAll('.home-ambient-layer');
    if (!url) {
      currentAmbientUrl = null;
      layers.forEach(l => {
        l.classList.remove('on');
        l.style.background = '';
      });
      return;
    }
    currentAmbientUrl = url;
    try {
      const [c1, c2] = await getCoverDominantColors(url);
      if (currentAmbientUrl !== url) return;
      const next = layers[ambientIdx ^ 1];
      const prev = layers[ambientIdx];
      const gradient = `radial-gradient(circle 550px at 28% 35%, ${c1} 0%, transparent 68%), radial-gradient(circle 550px at 72% 65%, ${c2} 0%, transparent 68%)`;
      if (next) {
        next.style.backgroundImage = 'none';
        next.style.background = gradient;
        next.classList.add('on');
      }
      if (prev) {
        prev.classList.remove('on');
      }
      ambientIdx ^= 1;
    } catch (e) {
      console.warn('Ambient error:', e);
    }
  }

  function syncHomeAmbientVisibility() {
    const ambient = document.getElementById('home-ambient');
    if (!ambient) return;
    const isDiscoverActive = state.currentView === 'discover' && el.viewDiscover && el.viewDiscover.classList.contains('active');
    const isSearchShowing = el.searchResultsContainer && !el.searchResultsContainer.classList.contains('hidden');
    if (el.viewDiscover) el.viewDiscover.classList.toggle('has-search-results', Boolean(isSearchShowing));
    const isDiscoverEmptyShowing = el.discoverEmpty && !el.discoverEmpty.classList.contains('hidden');
    const hasModes = typeof availableModes === 'function' ? availableModes().length > 0 : true;
    const isAmbientEnabled = getAdv('my_wave_ambient', true);

    const shouldShow = isDiscoverActive && !isSearchShowing && isDiscoverEmptyShowing && hasModes && isAmbientEnabled;
    ambient.classList.toggle('ambient-hidden', !shouldShow);
    ambient.style.display = shouldShow ? '' : 'none';
  }

  async function updateAmbientLight(ambientEl, thumbnailUrl) {
    let url = '';
    if (typeof thumbnailUrl === 'string') {
      url = thumbnailUrl;
    } else if (typeof ambientEl === 'string') {
      if (ambientEl === 'my-wave-ambient-light' || ambientEl === 'jump-ambient-light') {
        url = typeof thumbnailUrl === 'string' ? thumbnailUrl : '';
      } else {
        url = ambientEl;
      }
    } else if (ambientEl && typeof ambientEl === 'object' && typeof thumbnailUrl === 'string') {
      url = thumbnailUrl;
    }

    syncHomeAmbientVisibility();
    setHomeAmbient(url);
  }

  var currentWaveFocusedIndex = 0;


    var likedBaseImg = null;
    var likedCanvas = null;
    var likedBasePixels = null;
    var lastTintSig = '';

    var hslToRgbArr = (h, s, l) => {
      const c = (1 - Math.abs(2 * l - 1)) * s;
      const hp = (((h % 360) + 360) % 360) / 60;
      const x = c * (1 - Math.abs((hp % 2) - 1));
      let r1 = 0, g1 = 0, b1 = 0;
      if (hp < 1) { r1 = c; g1 = x; }
      else if (hp < 2) { r1 = x; g1 = c; }
      else if (hp < 3) { g1 = c; b1 = x; }
      else if (hp < 4) { g1 = x; b1 = c; }
      else if (hp < 5) { r1 = x; b1 = c; }
      else { r1 = c; b1 = x; }
      const m = l - c / 2;
      return [
        Math.round(Math.max(0, Math.min(1, r1 + m)) * 255),
        Math.round(Math.max(0, Math.min(1, g1 + m)) * 255),
        Math.round(Math.max(0, Math.min(1, b1 + m)) * 255)
      ];
    };

    var refreshLikedCoverTint = () => {
      const accent = document.documentElement.style.getPropertyValue('--md-sys-color-primary')?.trim() || state.themeAccent || '#5247d1';
      const mode = document.body.classList.contains('theme-light') ? 'light' : 'dark';
      const intensity = state.themeIntensity ?? 85;
      const brightness = state.themeBrightness ?? 20;
      const monoBr = state.monoBrightness ?? 100;
      const styleKey = state.paletteStyle || 'classic';
      const sig = `${accent}|${mode}|${intensity}|${brightness}|${monoBr}|${styleKey}`;
      if (sig === lastTintSig && likedBasePixels) return;

      const applyPixels = () => {
        if (!likedBasePixels || !likedCanvas) return;
        lastTintSig = sig;
        const rgb = hexToRgb(accent.startsWith('#') ? accent : (state.themeAccent || '#5247d1'));
        const thsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
        const style = PALETTE_STYLES[styleKey] || PALETTE_STYLES.classic;
        const intF = Math.max(0, Math.min(1, intensity / 100));
        const isMono = intF < 0.08 || (styleKey === 'neutral' && intF < 0.05);
        const brF = brightness / 100;
        const monoF = monoBr / 100;
        const ctx = likedCanvas.getContext('2d');
        const out = ctx.createImageData(likedCanvas.width, likedCanvas.height);
        const dst = out.data;

        for (let i = 0; i < likedBasePixels.length; i += 4) {
          const r = likedBasePixels[i] / 255;
          const g = likedBasePixels[i + 1] / 255;
          const b = likedBasePixels[i + 2] / 255;
          const a = likedBasePixels[i + 3];
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const d = max - min;
          const l = (max + min) / 2;
          const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
          let h = 0;
          if (d > 0) {
            if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
            else if (max === g) h = ((b - r) / d + 2) * 60;
            else h = ((r - g) / d + 4) * 60;
          }
          const heartKeep = Math.max(0, Math.min(1, Math.pow(Math.max(0, (l - 0.58) / 0.42), 1.35) * Math.pow(Math.max(0, 1 - s * 1.35), 1.2)));
          let nh, ns, nl;
          if (isMono) {
            nh = 0;
            ns = 0;
            nl = Math.max(0.05, Math.min(0.96, l * (mode === 'light' ? (0.45 + monoF * 0.45) : (0.35 + monoF * 0.55))));
          } else {
            const dh = ((h - 252 + 540) % 360) - 180;
            nh = (thsl.h + dh * (style.secHueShift ? 0.55 : 0.35) + (style.secHueShift || 0) * l * 0.25 + 360) % 360;
            ns = Math.max(0, Math.min(1, s * (style.priSatScale || 1) * intF * 1.2));
            nl = Math.max(0.04, Math.min(0.95, l + (brF - 0.3) * 0.14 * (1 - Math.abs(2 * l - 1))));
          }
          const [tr, tg, tb] = hslToRgbArr(nh, ns, nl);
          dst[i]     = Math.round(tr * (1 - heartKeep) + likedBasePixels[i] * heartKeep);
          dst[i + 1] = Math.round(tg * (1 - heartKeep) + likedBasePixels[i + 1] * heartKeep);
          dst[i + 2] = Math.round(tb * (1 - heartKeep) + likedBasePixels[i + 2] * heartKeep);
          dst[i + 3] = a;
        }
        ctx.putImageData(out, 0, 0);
        document.documentElement.style.setProperty('--liked-cover-img', `url("${likedCanvas.toDataURL('image/png')}")`);
        const heroHex = isMono
          ? hslToHex(0, 0, Math.round(25 + monoF * 35))
          : hslToHex(thsl.h, Math.min(100, Math.round(65 * intF * (style.priSatScale || 1))), mode === 'light' ? 52 : 42);
        document.documentElement.style.setProperty('--liked-hero-accent', heroHex);
      };

      if (likedBasePixels) {
        applyPixels();
      } else if (!likedBaseImg) {
        likedBaseImg = new Image();
        likedBaseImg.crossOrigin = 'Anonymous';
        likedBaseImg.onload = () => {
          likedCanvas = document.createElement('canvas');
          likedCanvas.width = 200;
          likedCanvas.height = 200;
          const ctx = likedCanvas.getContext('2d');
          ctx.drawImage(likedBaseImg, 0, 0, 200, 200);
          likedBasePixels = new Uint8ClampedArray(ctx.getImageData(0, 0, 200, 200).data);
          applyPixels();
        };
        likedBaseImg.src = '../../assets/liked.png';
      }
    };
    var localBaseImg = null;
    var localCanvas = null;
    var localBasePixels = null;
    var lastLocalTintSig = '';

    var refreshLocalCoverTint = () => {
      const accent = document.documentElement.style.getPropertyValue('--md-sys-color-primary')?.trim() || state.themeAccent || '#5247d1';
      const mode = document.body.classList.contains('theme-light') ? 'light' : 'dark';
      const rawStoredInt = localStorage.getItem('riff_theme_intensity');
      const intensity = (typeof state.themeIntensity === 'number' && !Number.isNaN(state.themeIntensity))
        ? state.themeIntensity
        : (rawStoredInt !== null ? parseInt(rawStoredInt, 10) : 85);
      const brightness = state.themeBrightness ?? 20;
      const monoBr = state.monoBrightness ?? 100;
      const styleKey = state.paletteStyle || 'classic';
      const sig = `${accent}|${mode}|${intensity}|${brightness}|${monoBr}|${styleKey}`;
      if (sig === lastLocalTintSig && localBasePixels) return;

      const applyPixels = () => {
        if (!localBasePixels || !localCanvas) return;
        lastLocalTintSig = sig;
        const rgb = hexToRgb(accent.startsWith('#') ? accent : (state.themeAccent || '#5247d1'));
        const thsl = rgbToHsl(rgb.r, rgb.g, rgb.b);
        const style = PALETTE_STYLES[styleKey] || PALETTE_STYLES.classic;
        const intF = Math.max(0, Math.min(1, intensity / 100));
        const isMono = intF < 0.08 || (styleKey === 'neutral' && intF < 0.05) || document.body.classList.contains('intensity-zero');
        const brF = brightness / 100;
        const monoF = monoBr / 100;
        const ctx = localCanvas.getContext('2d');
        const out = ctx.createImageData(localCanvas.width, localCanvas.height);
        const dst = out.data;

        for (let i = 0; i < localBasePixels.length; i += 4) {
          const r = localBasePixels[i] / 255;
          const g = localBasePixels[i + 1] / 255;
          const b = localBasePixels[i + 2] / 255;
          const a = localBasePixels[i + 3];
          const max = Math.max(r, g, b), min = Math.min(r, g, b);
          const d = max - min;
          const l = (max + min) / 2;
          const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
          let h = 0;
          if (d > 0) {
            if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
            else if (max === g) h = ((b - r) / d + 2) * 60;
            else h = ((r - g) / d + 4) * 60;
          }
          const iconKeep = Math.max(0, Math.min(1, Math.pow(Math.max(0, (l - 0.58) / 0.42), 1.35) * Math.pow(Math.max(0, 1 - s * 1.35), 1.2)));
          let nh, ns, nl;
          if (isMono) {
            nh = 0;
            ns = 0;
            nl = Math.max(0.05, Math.min(0.96, l * (mode === 'light' ? (0.45 + monoF * 0.45) : (0.35 + monoF * 0.55))));
          } else {
            const dh = ((h - 252 + 540) % 360) - 180;
            nh = (thsl.h + dh * (style.secHueShift ? 0.55 : 0.35) + (style.secHueShift || 0) * l * 0.25 + 360) % 360;
            ns = Math.max(0, Math.min(1, s * (style.priSatScale || 1) * intF * 1.2));
            nl = Math.max(0.04, Math.min(0.95, l + (brF - 0.3) * 0.14 * (1 - Math.abs(2 * l - 1))));
          }
          const [tr, tg, tb] = hslToRgbArr(nh, ns, nl);
          if (isMono) {
            const iconGray = Math.round((localBasePixels[i] + localBasePixels[i + 1] + localBasePixels[i + 2]) / 3);
            dst[i]     = Math.round(tr * (1 - iconKeep) + iconGray * iconKeep);
            dst[i + 1] = Math.round(tg * (1 - iconKeep) + iconGray * iconKeep);
            dst[i + 2] = Math.round(tb * (1 - iconKeep) + iconGray * iconKeep);
          } else {
            dst[i]     = Math.round(tr * (1 - iconKeep) + localBasePixels[i] * iconKeep);
            dst[i + 1] = Math.round(tg * (1 - iconKeep) + localBasePixels[i + 1] * iconKeep);
            dst[i + 2] = Math.round(tb * (1 - iconKeep) + localBasePixels[i + 2] * iconKeep);
          }
          dst[i + 3] = a;
        }
        ctx.putImageData(out, 0, 0);
        document.documentElement.style.setProperty('--local-cover-img', `url("${localCanvas.toDataURL('image/png')}")`);
        const heroHex = isMono
          ? hslToHex(0, 0, Math.round(25 + monoF * 35))
          : hslToHex(thsl.h, Math.min(100, Math.round(65 * intF * (style.priSatScale || 1))), mode === 'light' ? 52 : 42);
        document.documentElement.style.setProperty('--local-hero-accent', heroHex);
      };

      if (localBasePixels) {
        applyPixels();
      } else if (!localBaseImg) {
        localBaseImg = new Image();
        localBaseImg.crossOrigin = 'Anonymous';
        localBaseImg.onload = () => {
          localCanvas = document.createElement('canvas');
          localCanvas.width = 200;
          localCanvas.height = 200;
          const ctx = localCanvas.getContext('2d');
          ctx.drawImage(localBaseImg, 0, 0, 200, 200);
          localBasePixels = new Uint8ClampedArray(ctx.getImageData(0, 0, 200, 200).data);
          applyPixels();
        };
        localBaseImg.src = '../../assets/local.png';
      }
    };

    refreshLikedCoverTint();
    refreshLocalCoverTint();
    let _tintObsTimer = 0;
    let _lastObsPrimary = document.documentElement.style.getPropertyValue('--md-sys-color-primary')?.trim() || '';
    new MutationObserver(() => {
      const curPrimary = document.documentElement.style.getPropertyValue('--md-sys-color-primary')?.trim() || '';
      if (curPrimary === _lastObsPrimary) return;
      _lastObsPrimary = curPrimary;
      if (_tintObsTimer) clearTimeout(_tintObsTimer);
      _tintObsTimer = setTimeout(() => {
        _tintObsTimer = 0;
        refreshLikedCoverTint();
        refreshLocalCoverTint();
      }, 120);
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });



window.generateM3Palette = generateM3Palette;
window.analyzeCover = analyzeCover;
window.applyTheme = applyTheme;
window.updateThemeFromState = updateThemeFromState;
window.updateActiveCoverBg = updateActiveCoverBg;
window.setCoverBg = setCoverBg;
window.refreshCachedThemeColors = refreshCachedThemeColors;

