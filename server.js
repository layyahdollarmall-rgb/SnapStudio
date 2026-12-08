require('dotenv').config();
const express = require('express');
const cors = require('cors');
const multer = require('multer');
const sharp = require('sharp');
const AdmZip = require('adm-zip');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { fal } = require('@fal-ai/client');

const tmpDir = path.join(__dirname, 'tmp');
if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

const keysFile = path.join(__dirname, 'keys.json');
const { createClient } = require('@supabase/supabase-js');
const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://sybbjpjbrsxbvcwnoboe.supabase.co').trim();
const SUPABASE_SERVICE_ROLE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const sbAdmin = SUPABASE_SERVICE_ROLE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
  : null;

async function dbGetKey(key) {
  if (sbAdmin) {
    const { data, error } = await sbAdmin.from('snap_keys').select('*').eq('key_code', key).maybeSingle();
    if (!error && data) return { credits: data.credits, label: data.label, createdAt: data.created_at };
    return null;
  }
  const keys = loadKeys();
  return keys[key] || null;
}

async function dbGetAllKeys() {
  if (sbAdmin) {
    const { data, error } = await sbAdmin.from('snap_keys').select('*').order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    const out = {};
    for (const row of data || []) {
      out[row.key_code] = { credits: row.credits, label: row.label, createdAt: row.created_at };
    }
    return out;
  }
  return loadKeys();
}

async function dbCreateKey(key, credits, label) {
  const createdAt = new Date().toISOString();
  if (sbAdmin) {
    const { error } = await sbAdmin.from('snap_keys').insert({ key_code: key, credits, label, created_at: createdAt });
    if (error) throw new Error(error.message);
    return { credits, label, createdAt };
  }
  const keys = loadKeys();
  keys[key] = { credits, label, createdAt };
  saveKeys(keys);
  return keys[key];
}

async function dbDeleteKey(key) {
  if (sbAdmin) {
    const { error } = await sbAdmin.from('snap_keys').delete().eq('key_code', key);
    if (error) throw new Error(error.message);
    return;
  }
  const keys = loadKeys();
  if (keys[key]) { delete keys[key]; saveKeys(keys); }
}

async function dbDeductCredits(key, cost) {
  if (sbAdmin) {
    const current = await dbGetKey(key);
    if (!current) return null;
    const nextCredits = Math.max(0, current.credits - cost);
    const { error } = await sbAdmin.from('snap_keys').update({ credits: nextCredits }).eq('key_code', key);
    if (error) throw new Error(error.message);
    return nextCredits;
  }
  const keys = loadKeys();
  if (!keys[key]) return null;
  keys[key].credits = Math.max(0, keys[key].credits - cost);
  saveKeys(keys);
  return keys[key].credits;
}
const ADMIN_PASS = process.env.ADMIN_PASS || 'mahi2026';

function loadKeys() {
  if (!fs.existsSync(keysFile)) {
    const initial = {
      'SNAP-MAHI-VIP': { credits: 500, label: 'Owner Master Key', createdAt: new Date().toISOString() }
    };
    fs.writeFileSync(keysFile, JSON.stringify(initial, null, 2));
    return initial;
  }
  try {
    return JSON.parse(fs.readFileSync(keysFile, 'utf8'));
  } catch {
    return {};
  }
}

function saveKeys(data) {
  fs.writeFileSync(keysFile, JSON.stringify(data, null, 2));
}

function getEngineCost(engine) {
  if (engine === 'pro') return 1;
  if (engine === 'ultra') return 2;
  return 0;
}

if (process.env.FAL_KEY) {
  fal.config({ credentials: process.env.FAL_KEY });
}

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 50 }
});

const LUXURY_SCENES = [
  {
    name: 'beige_pedestal',
    prompt: 'resting on a minimalist round beige cylindrical pedestal against a warm camel-tan studio backdrop with soft golden studio lighting and gentle shadows',
    bgCenter: '#d8b48c',
    bgEdge: '#9e744c'
  },
  {
    name: 'pastel_blue_block',
    prompt: 'placed on a crisp white architectural geometric block against a soft pastel powder-blue studio wall with clean modern daylight lighting',
    bgCenter: '#d5e6f0',
    bgEdge: '#8cb3cc'
  },
  {
    name: 'dark_charcoal',
    prompt: 'on a sleek matte dark charcoal studio surface against a moody dark graphite gradient wall with dramatic luxury rim lighting and glossy reflections',
    bgCenter: '#3a3f47',
    bgEdge: '#15181d'
  },
  {
    name: 'cream_silk',
    prompt: 'resting gently on softly draped ivory cream silk fabric with delicate folds, warm diffused editorial lighting, and natural soft shadows',
    bgCenter: '#f3ece2',
    bgEdge: '#c8bfb2'
  },
  {
    name: 'black_marble',
    prompt: 'displayed on a polished black marble cylindrical plinth with subtle white veining against a clean soft taupe-gray studio wall',
    bgCenter: '#d4cfc9',
    bgEdge: '#9e978f'
  },
  {
    name: 'wood_window_sunlight',
    prompt: 'on a rich polished warm wooden tabletop with aesthetic afternoon window sunlight beams and soft dappled shadows across a warm blurred interior',
    bgCenter: '#c99768',
    bgEdge: '#613c21'
  },
  {
    name: 'natural_wood_sunbeams',
    prompt: 'perched on a rustic natural cut wood pedestal with warm golden hour sunbeams and a softly blurred sunlit boutique background',
    bgCenter: '#d6b68a',
    bgEdge: '#7a5c38'
  },
  {
    name: 'terracotta_amber',
    prompt: 'on a smooth warm sandstone surface against a rich warm amber-terracotta studio backdrop with soft directional key lighting',
    bgCenter: '#c98e63',
    bgEdge: '#734427'
  },
  {
    name: 'ivory_stone_plinth',
    prompt: 'standing on a clean matte ivory travertine stone plinth against a minimalist warm off-white studio wall with crisp architectural shadows',
    bgCenter: '#ebe6de',
    bgEdge: '#bdb5a8'
  },
  {
    name: 'blush_editorial',
    prompt: 'on a sleek minimalist matte surface against a soft warm blush-taupe editorial studio backdrop with refined fashion-magazine lighting',
    bgCenter: '#e6d3d1',
    bgEdge: '#b0918e'
  }
];

let singleMixCounter = 0;

function getTargetDimensions(preset) {
  if (preset === 'tiktok-3x4') return { width: 1200, height: 1600, ratio: '3:4' };
  if (preset === 'reels-9x16') return { width: 1080, height: 1920, ratio: '9:16' };
  return { width: 1200, height: 1200, ratio: '1:1' };
}

function buildGenerativePrompt(preset, sceneIndex = 0) {
  if (preset === 'luxury-mix') {
    const scene = LUXURY_SCENES[sceneIndex % LUXURY_SCENES.length];
    return `Remove any hands, fingers, or original background clutter completely and seamlessly reconstruct any hidden parts of the product. Place the product perfectly upright, straight, centered, and prominent in commercial hero framing, ${scene.prompt}. Match the lighting, color temperature, and subtle reflections on the product naturally to the scene. Keep all original text, logos, fonts, artwork, colors, and proportions 100% identical, razor-sharp, and completely undistorted. Luxury commercial product photography, crisp micro-contrast, zero noise.`;
  }

  let bgInstruction = 'on a pure solid white (#FFFFFF) commercial e-commerce studio background with a tight, symmetrical contact shadow strictly underneath the base only and zero side shadows';
  if (preset === 'soft-neutral') {
    bgInstruction = 'on a clean soft neutral light-gray studio seamless backdrop with a gentle radial gradient and soft grounded contact shadow underneath';
  } else if (preset === 'bokeh-blur') {
    bgInstruction = 'on a sleek minimalist surface with a softly blurred luxury studio bokeh background and natural grounded contact shadow';
  }
  return `Remove any hands, fingers, or background clutter completely and seamlessly reconstruct any hidden parts of the product packaging. Place the product perfectly upright, straight, centered, and large in tight close-up hero framing filling 85% of the frame ${bgInstruction}. Enhance the product with high-end commercial studio polish: rich, vibrant, punchy colors, crisp micro-contrast, subtle glossy sheen, and clean specular highlights along the edges for a bold 3D pop-out look. Use professional multi-point softbox and subtle rim lighting so the product stands out sharply. Keep all original text, logos, fonts, artwork, and proportions 100% identical, razor-sharp, and completely undistorted. Luxury Amazon/Shopify hero product photography, studio-grade sharpness, zero noise.`;
}

async function applyWatermarkIfPresent(imageBuffer, watermarkBuffer, targetW) {
  if (!watermarkBuffer) return imageBuffer;
  try {
    const wmWidth = Math.max(100, Math.round(targetW * 0.15));
    const pad = Math.round(targetW * 0.03);
    const wmPrepared = await sharp(watermarkBuffer)
      .resize(wmWidth, wmWidth, { fit: 'inside', withoutEnlargement: true })
      .ensureAlpha()
      .extend({
        top: 0,
        left: 0,
        right: pad,
        bottom: pad,
        background: { r: 0, g: 0, b: 0, alpha: 0 }
      })
      .png()
      .toBuffer();

    return sharp(imageBuffer)
      .composite([{ input: wmPrepared, gravity: 'southeast', blend: 'over' }])
      .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
      .toBuffer();
  } catch (e) {
    console.error('[Watermark Error]', e.message);
    return imageBuffer;
  }
}

async function autoStraightenCutout(pngBuffer) {
  const { data, info } = await sharp(pngBuffer)
    .resize(300, 300, { fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = info;
  if (width < 20 || height < 20) return pngBuffer;

  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    alpha[i] = data[i * channels + 3];
  }

  const bins = new Float64Array(180);
  let totalWeight = 0;
  const margin = 6;

  for (let y = margin; y < height - margin; y++) {
    for (let x = margin; x < width - margin; x++) {
      const i = y * width + x;
      const gx =
        -alpha[i - width - 1] + alpha[i - width + 1]
        - 2 * alpha[i - 1] + 2 * alpha[i + 1]
        - alpha[i + width - 1] + alpha[i + width + 1];
      const gy =
        -alpha[i - width - 1] - 2 * alpha[i - width] - alpha[i - width + 1]
        + alpha[i + width - 1] + alpha[i + width] + alpha[i + width + 1];

      const mag = Math.hypot(gx, gy);
      if (mag < 120) continue;

      let deg = Math.atan2(gy, gx) * (180 / Math.PI);
      while (deg > 45) deg -= 90;
      while (deg < -45) deg += 90;

      const bin = Math.min(179, Math.max(0, Math.floor((deg + 45) * 2)));
      bins[bin] += mag;
      totalWeight += mag;
    }
  }

  if (totalWeight < 500) return pngBuffer;

  let bestBin = 90;
  let bestScore = 0;
  for (let b = 0; b < 180; b++) {
    let sum = 0;
    for (let k = -2; k <= 2; k++) {
      sum += bins[(b + k + 180) % 180];
    }
    if (sum > bestScore) {
      bestScore = sum;
      bestBin = b;
    }
  }

  const avgBin = (totalWeight / 180) * 5;
  const detectedTilt = (bestBin / 2) - 45;
  const rotAngle = -detectedTilt;

  if (bestScore < avgBin * 1.15 || Math.abs(rotAngle) < 1.5 || Math.abs(rotAngle) > 42) {
    return pngBuffer;
  }

  return sharp(pngBuffer)
    .rotate(rotAngle, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
}

function makeStudioBackdropSvg(width, height, preset, sceneIndex = 0) {
  let wallTop = '#e2e8f0';
  let wallMid = '#f1f5f9';
  let floorTop = '#cbd5e1';
  let floorBot = '#94a3b8';
  let glowColor = '#ffffff';
  let glowOpacity = 0.72;
  let beamOpacity = 0.22;

  if (preset === 'luxury-mix') {
    const themes = [
      { wallTop: '#8c6239', wallMid: '#c99e72', floorTop: '#b88b5e', floorBot: '#6b4524', glow: '#fff3e0', go: 0.68, bo: 0.24 }, // 1. Warm Beige Studio
      { wallTop: '#5b86a6', wallMid: '#a7cce0', floorTop: '#8bb4cc', floorBot: '#466a85', glow: '#f0f9ff', go: 0.75, bo: 0.25 }, // 2. Pastel Blue Luxury
      { wallTop: '#0f1115', wallMid: '#262b33', floorTop: '#1c2026', floorBot: '#090b0e', glow: '#94a3b8', go: 0.34, bo: 0.16 }, // 3. Matte Dark Charcoal
      { wallTop: '#b5a898', wallMid: '#e8dfd5', floorTop: '#d6cbbd', floorBot: '#998c7c', glow: '#ffffff', go: 0.78, bo: 0.22 }, // 4. Cream Silk Editorial
      { wallTop: '#5e5a55', wallMid: '#a39d95', floorTop: '#262626', floorBot: '#0d0d0d', glow: '#f5f0eb', go: 0.65, bo: 0.22 }, // 5. Black Marble Stage
      { wallTop: '#5c361b', wallMid: '#a86e42', floorTop: '#7a4722', floorBot: '#381e0c', glow: '#ffdfba', go: 0.62, bo: 0.28 }, // 6. Warm Wood & Sunlight
      { wallTop: '#6b5335', wallMid: '#bd9a6d', floorTop: '#8f6c43', floorBot: '#4a351d', glow: '#fff4d6', go: 0.66, bo: 0.26 }, // 7. Golden Hour Boutique
      { wallTop: '#69361e', wallMid: '#ba724c', floorTop: '#945332', floorBot: '#4a2310', glow: '#ffe4cc', go: 0.60, bo: 0.24 }, // 8. Terracotta Amber
      { wallTop: '#a69d91', wallMid: '#ded8ce', floorTop: '#ccc4b8', floorBot: '#8c8376', glow: '#ffffff', go: 0.78, bo: 0.22 }, // 9. Ivory Stone Plinth
      { wallTop: '#8f6c6a', wallMid: '#d6b6b4', floorTop: '#bd9896', floorBot: '#6e4e4c', glow: '#fff0f0', go: 0.70, bo: 0.24 }  // 10. Blush Fashion Studio
    ];
    const t = themes[sceneIndex % themes.length];
    wallTop = t.wallTop;
    wallMid = t.wallMid;
    floorTop = t.floorTop;
    floorBot = t.floorBot;
    glowColor = t.glow;
    glowOpacity = t.go;
    beamOpacity = t.bo;
  }

  const horizonY = Math.round(height * 0.73);
  const cx = Math.round(width * 0.50);
  const glowY = Math.round(height * 0.47);
  const shadowY = Math.round(height * 0.875);

  return Buffer.from(`
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="wallGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="${wallTop}"/>
          <stop offset="55%" stop-color="${wallMid}"/>
          <stop offset="100%" stop-color="${wallTop}" stop-opacity="0.92"/>
        </linearGradient>

        <linearGradient id="floorGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="${floorTop}"/>
          <stop offset="45%" stop-color="${floorBot}"/>
          <stop offset="100%" stop-color="${floorBot}"/>
        </linearGradient>

        <radialGradient id="backHalo" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="${glowColor}" stop-opacity="${glowOpacity}"/>
          <stop offset="45%" stop-color="${glowColor}" stop-opacity="${(glowOpacity * 0.42).toFixed(2)}"/>
          <stop offset="100%" stop-color="${glowColor}" stop-opacity="0"/>
        </radialGradient>

        <linearGradient id="spotBeam" x1="15%" y1="0%" x2="65%" y2="100%">
          <stop offset="0%" stop-color="#ffffff" stop-opacity="${beamOpacity}"/>
          <stop offset="60%" stop-color="#ffffff" stop-opacity="${(beamOpacity * 0.25).toFixed(2)}"/>
          <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
        </linearGradient>

        <radialGradient id="floorGlow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="${glowColor}" stop-opacity="0.38"/>
          <stop offset="100%" stop-color="${glowColor}" stop-opacity="0"/>
        </radialGradient>

        <radialGradient id="vignette" cx="50%" cy="46%" r="72%">
          <stop offset="55%" stop-color="#000000" stop-opacity="0"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0.34"/>
        </radialGradient>

        <radialGradient id="ambientShadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.34"/>
          <stop offset="55%" stop-color="#000000" stop-opacity="0.14"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
        </radialGradient>

        <radialGradient id="castShadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.28"/>
          <stop offset="65%" stop-color="#000000" stop-opacity="0.08"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
        </radialGradient>

        <radialGradient id="contactShadow" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#000000" stop-opacity="0.58"/>
          <stop offset="60%" stop-color="#000000" stop-opacity="0.22"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
        </radialGradient>
      </defs>

      <!-- 1. Studio Wall -->
      <rect width="${width}" height="${horizonY}" fill="url(#wallGrad)"/>

      <!-- 2. Overhead Volumetric Spotlight -->
      <polygon points="${Math.round(width*0.05)},0 ${Math.round(width*0.62)},0 ${Math.round(width*0.92)},${horizonY} ${Math.round(width*0.18)},${horizonY}" fill="url(#spotBeam)"/>

      <!-- 3. 3D Studio Floor / Surface -->
      <rect y="${horizonY}" width="${width}" height="${height - horizonY}" fill="url(#floorGrad)"/>
      <rect y="${horizonY - 2}" width="${width}" height="4" fill="${glowColor}" fill-opacity="0.22"/>

      <!-- 4. Product Backlight Halo (3D Pop-Out Glow) -->
      <ellipse cx="${cx}" cy="${glowY}" rx="${Math.round(width * 0.44)}" ry="${Math.round(height * 0.36)}" fill="url(#backHalo)"/>

      <!-- 5. Floor Light Bounce -->
      <ellipse cx="${cx}" cy="${Math.round(height * 0.85)}" rx="${Math.round(width * 0.46)}" ry="${Math.round(height * 0.09)}" fill="url(#floorGlow)"/>

      <!-- 6. Soft Studio Vignette -->
      <rect width="${width}" height="${height}" fill="url(#vignette)"/>

      <!-- 7. 3-Layer Grounded Commercial Shadow -->
      <ellipse cx="${Math.round(cx + width * 0.05)}" cy="${shadowY + 6}" rx="${Math.round(width * 0.34)}" ry="${Math.round(height * 0.045)}" fill="url(#castShadow)"/>
      <ellipse cx="${cx}" cy="${shadowY}" rx="${Math.round(width * 0.27)}" ry="${Math.round(height * 0.032)}" fill="url(#ambientShadow)"/>
      <ellipse cx="${cx}" cy="${shadowY - 3}" rx="${Math.round(width * 0.17)}" ry="${Math.round(height * 0.015)}" fill="url(#contactShadow)"/>
    </svg>
  `);
}

async function removeBackgroundLocal(buffer) {
  const normalizedPng = await sharp(buffer)
    .rotate()
    .resize(1400, 1400, { fit: 'inside', withoutEnlargement: true })
    .png()
    .toBuffer();

  const id = `${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const inPath = path.join(tmpDir, `snap_in_${id}.png`);
  const outPath = path.join(tmpDir, `snap_out_${id}.png`);
  fs.writeFileSync(inPath, normalizedPng);

  try {
    await new Promise((resolve, reject) => {
      execFile(process.execPath, [path.join(__dirname, 'bg-worker.js'), inPath, outPath], { timeout: 180000 }, (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr || err.message));
        resolve();
      });
    });
    return fs.readFileSync(outPath);
  } finally {
    if (fs.existsSync(inPath)) fs.unlinkSync(inPath);
    if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
  }
}

async function removeBackgroundWithFal(buffer) {
  if (!process.env.FAL_KEY) throw new Error('Studio Pro requires FAL_KEY in .env');
  const normalizedJpg = await sharp(buffer)
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 92 })
    .toBuffer();

  const dataUri = `data:image/jpeg;base64,${normalizedJpg.toString('base64')}`;
  const result = await fal.subscribe('fal-ai/bria/background/remove', {
    input: { image_url: dataUri }
  });

  const outUrl = result?.data?.image?.url || result?.image?.url;
  if (!outUrl) throw new Error('Fal.ai did not return an image URL');

  const resp = await fetch(outUrl);
  if (!resp.ok) throw new Error('Failed to download Fal.ai cutout');
  return Buffer.from(await resp.arrayBuffer());
}

async function generateStudioUltraWithFal(buffer, preset = 'white-1x1', sceneIndex = 0) {
  if (!process.env.FAL_KEY) throw new Error('Studio Ultra requires FAL_KEY in .env');

  const { width: targetW, height: targetH, ratio } = getTargetDimensions(preset);
  const normalizedJpg = await sharp(buffer)
    .rotate()
    .resize(1536, 1536, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 95 })
    .toBuffer();

  const dataUri = `data:image/jpeg;base64,${normalizedJpg.toString('base64')}`;
  const prompt = buildGenerativePrompt(preset, sceneIndex);

  console.log(`[Studio Ultra] Running FLUX.1 Kontext Pro (${ratio} | ${preset})...`);

  const result = await fal.subscribe('fal-ai/flux-pro/kontext', {
    input: {
      prompt,
      image_url: dataUri,
      aspect_ratio: ratio,
      output_format: 'jpeg',
      guidance_scale: 3.5
    }
  });

  const outUrl = result?.data?.images?.[0]?.url || result?.images?.[0]?.url;
  if (!outUrl) throw new Error('Fal.ai Studio Ultra did not return an image URL');

  const imgResp = await fetch(outUrl);
  if (!imgResp.ok) throw new Error('Failed to download Studio Ultra image');
  const rawBuffer = Buffer.from(await imgResp.arrayBuffer());

  return sharp(rawBuffer)
    .resize(targetW, targetH, { fit: 'cover' })
    .sharpen({ sigma: 0.9, m1: 1.2, m2: 0.4 })
    .jpeg({ quality: 96, chromaSubsampling: '4:4:4' })
    .toBuffer();
}

async function generateStudioFreeWithHF(buffer, preset = 'white-1x1', sceneIndex = 0) {
  const { width: targetW, height: targetH } = getTargetDimensions(preset);
  const normalizedJpg = await sharp(buffer)
    .rotate()
    .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 92 })
    .toBuffer();

  const tmpPath = path.join(tmpDir, `hf_in_${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`);
  fs.writeFileSync(tmpPath, normalizedJpg);

  try {
    const { Client, handle_file } = await import('@gradio/client');
    const prompt = buildGenerativePrompt(preset, sceneIndex);
    const sceneLabel = preset === 'luxury-mix' ? `${preset}:${LUXURY_SCENES[sceneIndex % LUXURY_SCENES.length].name}` : preset;
    console.log(`[Studio Magic FREE] Connecting to Hugging Face FLUX.1 Kontext Dev (${sceneLabel})...`);

    const client = await Client.connect('black-forest-labs/FLUX.1-Kontext-dev', {
      token: process.env.HF_TOKEN || undefined
    });

    const result = await client.predict('/infer', {
      input_image: handle_file(tmpPath),
      prompt,
      seed: 0,
      randomize_seed: true,
      guidance_scale: 2.5,
      steps: 28
    });

    const outItem = result?.data?.[0];
    const outUrl = typeof outItem === 'string' ? outItem : outItem?.url;
    if (!outUrl) throw new Error('Hugging Face did not return an image URL (Space may be busy)');

    const imgResp = await fetch(outUrl);
    if (!imgResp.ok) throw new Error('Failed to download Hugging Face image');
    const rawBuffer = Buffer.from(await imgResp.arrayBuffer());

    if (preset === 'white-1x1' || preset === 'tiktok-3x4' || preset === 'reels-9x16') {
      const innerW = Math.round(targetW * 0.86);
      const innerH = Math.round(targetH * 0.86);
      const trimmed = await sharp(rawBuffer)
        .trim({ threshold: 28 })
        .resize(innerW, innerH, { fit: 'inside', withoutEnlargement: false })
        .toBuffer();

      return sharp({
        create: { width: targetW, height: targetH, channels: 3, background: { r: 255, g: 255, b: 255 } }
      })
        .composite([{ input: trimmed, gravity: 'center' }])
        .sharpen({ sigma: 1.0, m1: 1.3, m2: 0.4 })
        .jpeg({ quality: 96, chromaSubsampling: '4:4:4' })
        .toBuffer();
    }

    return sharp(rawBuffer)
      .resize(targetW, targetH, { fit: 'cover' })
      .sharpen({ sigma: 0.9, m1: 1.2, m2: 0.4 })
      .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
      .toBuffer();
  } finally {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  }
}

async function processProductImage(buffer, preset = 'white-1x1', engine = 'standard', sceneIndex = 0, watermarkBuffer = null) {
  const { width, height } = getTargetDimensions(preset);
  let finalBuf;

  if (engine === 'ultra') {
    finalBuf = await generateStudioUltraWithFal(buffer, preset, sceneIndex);
  } else if (engine === 'hf-free') {
    finalBuf = await generateStudioFreeWithHF(buffer, preset, sceneIndex);
  } else {
    const innerW = Math.round(width * 0.80);
    const innerH = Math.round(height * 0.80);

    const subjectBuffer = engine === 'pro'
      ? await removeBackgroundWithFal(buffer)
      : await removeBackgroundLocal(buffer);

    const straightened = await autoStraightenCutout(subjectBuffer);

    const cleanProduct = await sharp(straightened)
      .trim()
      .linear(1.08, -7)
      .modulate({ brightness: 1.04, saturation: 1.12 })
      .sharpen({ sigma: 1.1, m1: 1.4, m2: 0.5 })
      .resize(innerW, innerH, { fit: 'inside', withoutEnlargement: false })
      .png()
      .toBuffer();

    if (preset === 'bokeh-blur') {
      const blurredBg = await sharp(buffer)
        .rotate()
        .resize(width, height, { fit: 'cover' })
        .blur(26)
        .modulate({ brightness: 0.88 })
        .toBuffer();

      finalBuf = await sharp(blurredBg)
        .composite([{ input: cleanProduct, gravity: 'center' }])
        .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
        .toBuffer();
    } else if (preset === 'white-1x1' || preset === 'tiktok-3x4' || preset === 'reels-9x16') {
      const whiteShadow = Buffer.from(`
        <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
          <defs>
            <radialGradient id="a" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#000000" stop-opacity="0.24"/>
              <stop offset="65%" stop-color="#000000" stop-opacity="0.08"/>
              <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
            </radialGradient>
          </defs>
          <rect width="${width}" height="${height}" fill="#ffffff"/>
          <ellipse cx="${Math.round(width/2)}" cy="${Math.round(height*0.895)}" rx="${Math.round(width*0.28)}" ry="${Math.round(height*0.032)}" fill="url(#a)"/>
        </svg>
      `);
      finalBuf = await sharp(whiteShadow)
        .composite([{ input: cleanProduct, gravity: 'center' }])
        .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
        .toBuffer();
    } else {
      finalBuf = await sharp(makeStudioBackdropSvg(width, height, preset, sceneIndex))
        .composite([{ input: cleanProduct, gravity: 'center' }])
        .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
        .toBuffer();
    }
  }

  return applyWatermarkIfPresent(finalBuf, watermarkBuffer, width);
}

// === ACCESS KEY & CREDITS API ===
app.post('/api/key-status', async (req, res) => {
  try {
    const key = (req.body.accessKey || '').trim().toUpperCase();
    const record = key ? await dbGetKey(key) : null;
    if (!record) return res.status(404).json({ ok: false, error: 'Invalid Access Key' });
    res.json({ ok: true, key, credits: record.credits, label: record.label });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// === ADMIN PANEL API ===
app.post('/api/admin/keys', async (req, res) => {
  if (req.body.password !== ADMIN_PASS) return res.status(401).json({ error: 'Wrong Admin Password' });
  try {
    res.json({ ok: true, keys: await dbGetAllKeys() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/create-key', async (req, res) => {
  if (req.body.password !== ADMIN_PASS) return res.status(401).json({ error: 'Wrong Admin Password' });
  try {
    const credits = Math.max(1, parseInt(req.body.credits, 10) || 100);
    const label = (req.body.label || 'Client Key').trim();
    const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
    const newKey = `SNAP-${rand.slice(0, 4)}-${rand.slice(4, 8)}`;
    const data = await dbCreateKey(newKey, credits, label);
    res.json({ ok: true, key: newKey, data });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/delete-key', async (req, res) => {
  if (req.body.password !== ADMIN_PASS) return res.status(401).json({ error: 'Wrong Admin Password' });
  try {
    const key = (req.body.key || '').trim();
    await dbDeleteKey(key);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// === SINGLE & SEQUENTIAL BULK PROCESSOR ===
const singleUpload = upload.fields([
  { name: 'image', maxCount: 1 },
  { name: 'watermark', maxCount: 1 }
]);

app.post('/api/process-single', singleUpload, async (req, res) => {
  try {
    const imgFile = req.files?.image?.[0];
    const wmFile = req.files?.watermark?.[0];
    if (!imgFile) return res.status(400).json({ error: 'No image uploaded' });

    const preset = req.body.preset || 'white-1x1';
    const engine = req.body.engine || 'standard';
    const accessKey = (req.body.accessKey || '').trim().toUpperCase();
    const cost = getEngineCost(engine);

    let keyRecord = null;
    if (cost > 0) {
      keyRecord = accessKey ? await dbGetKey(accessKey) : null;
      if (!keyRecord) {
        return res.status(402).json({ error: 'Pro/Ultra requires an Access Key. Click "Upgrade $5" to get credits!' });
      }
      if (keyRecord.credits < cost) {
        return res.status(402).json({ error: `Not enough credits (Need ${cost}, Left ${keyRecord.credits}). Please top up!` });
      }
    }

    const explicitIdx = req.body.sceneIndex !== undefined ? parseInt(req.body.sceneIndex, 10) : null;
    const sceneIdx = preset === 'luxury-mix'
      ? (Number.isInteger(explicitIdx) ? explicitIdx : (singleMixCounter++ % LUXURY_SCENES.length))
      : 0;

    const outBuffer = await processProductImage(imgFile.buffer, preset, engine, sceneIdx, wmFile?.buffer || null);

    let remainingCredits = null;
    if (cost > 0 && keyRecord) {
      remainingCredits = await dbDeductCredits(accessKey, cost);
    }

    const baseName = path.parse(imgFile.originalname).name.replace(/[^a-zA-Z0-9_-]/g, '_');
    res.json({
      ok: true,
      engine,
      preset,
      remainingCredits,
      dataUrl: `data:image/jpeg;base64,${outBuffer.toString('base64')}`,
      filename: `${baseName}_${engine}_${preset}.jpg`
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

// Fallback direct ZIP endpoint
app.post('/api/process-bulk', upload.array('images', 50), async (req, res) => {
  try {
    if (!req.files || !req.files.length) return res.status(400).json({ error: 'No images uploaded' });
    const preset = req.body.preset || 'white-1x1';
    const engine = req.body.engine || 'standard';
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="SnapStudio_${engine}_${preset}_Pack.zip"`);

    const zip = new AdmZip();
    for (let i = 0; i < req.files.length; i++) {
      const f = req.files[i];
      const outBuffer = await processProductImage(f.buffer, preset, engine, i);
      const baseName = path.parse(f.originalname).name.replace(/[^a-zA-Z0-9_-]/g, '_');
      zip.addFile(`${i + 1}_${baseName}_${preset}.jpg`, outBuffer);
    }
    res.send(zip.toBuffer());
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

loadKeys();
const PORT = process.env.PORT || 5055;
app.listen(PORT, () => {
  console.log(`SnapStudio 1:1 SaaS running at http://localhost:${PORT} [Credits + Admin + Slider + Live Bulk Ready]`);
});