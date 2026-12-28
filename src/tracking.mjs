import {clamp,cross,dot,unit,inverse} from './math.mjs'
import {videoStamp} from './plate-clock.mjs'
import {sceneAt,sourceTime} from './project.mjs'

import {I3,similarityH} from './vision.mjs'
import {guidedPoints,unwrapRelative,constrainPins} from './track-guides.mjs'
import {fieldStep,residualWarp,containsFrame,smoothExtras} from './warp-field.mjs'
import {solveStructure,planeCamera} from './camera-solve.mjs'

// Optical flow, multiview camera reconstruction and inverse stabilization.
const RAD = Math.PI / 180

// 会话级运动分析内存缓存（切换摄像机/2D跟踪/稳定器或重复打开弹窗无需重跑解码）
const analysisStore = new Map()
const MAX_CACHED_ANALYSES = 3
const motionBytes=r=>(r?.grayFrames||[]).reduce((n,f)=>n+f.byteLength,0)+(r?.frameThumbs||[]).reduce((n,s)=>n+(s?.length||0)*2,0)+(r?.cloud||[]).reduce((n,t)=>n+t.obs.length*96,0)
export function motionCacheKey(p, layer, start, end, detailed = false, options={}) {
  if (!p || !layer) return ''
  const transforms=['x','y','z','scale','scaleX','scaleY','rx','ry','rz','ax','ay','w','h','speed','source','origin','stretch','physics','distance','gravity','bounce','velocity','spin','drift','three','bind','parent','expr']
  const rows=[]
  const seen=new Set()
  for(let a=layer;a&&!seen.has(a.id);a=p.layers?.find(t=>t.id===a.parent)){
    seen.add(a.id)
    rows.push([a.id,transforms.map(k=>a[k]),[...transforms,'position'].map(k=>a.k?.[k])])
    if(a.mirrorX||a.mirrorY||a.reversed||a.remapOn||a.planePin||a.fx?.some(f=>f.enabled&&f.type==='flowSlow')||Object.values(a.exprDisabled||{}).some(Boolean)){
      rows.push([!!a.mirrorX,!!a.mirrorY,!!a.reversed,a.remapOn&&[a.timeRemap,a.k.timeRemap],a.slowPercent,!!a.fx?.find(f=>f.type==='flowSlow')?.enabled,a.planePin,a.exprDisabled])
    }
  }
  if(layer.three)rows.push(p.layers?.filter(a=>a.type==='camera'))
  return JSON.stringify([layer.asset,p.width,p.height,p.fps,start,end,detailed,rows,options.exclude||null,options.focalMm||35,!!options.estimateFocal,!!options.flatten,options.analysisWidth||0,options.maxSamples||0])
}

export function getCachedAnalysis(key) {
  if (!key || !analysisStore.has(key)) return null
  const hit = analysisStore.get(key)
  analysisStore.delete(key)
  analysisStore.set(key, hit)
  return hit
}

export function setCachedAnalysis(key, result) {
  if (!key || !result) return
  if (analysisStore.has(key)) analysisStore.delete(key)
  let total=motionBytes(result)
  for(const r of analysisStore.values())total+=motionBytes(r)
  while (analysisStore.size && (analysisStore.size >= MAX_CACHED_ANALYSES || total>220*1024*1024)) {
    total-=motionBytes(analysisStore.values().next().value)
    analysisStore.delete(analysisStore.keys().next().value)
  }
  analysisStore.set(key, result)
}

export function clearMotionCache() {
  analysisStore.clear()
}

function gaussBlur(src, w, h) {
  const k = [1 / 16, 4 / 16, 6 / 16, 4 / 16, 1 / 16]
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const row = y * w
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let j = -2; j <= 2; j++) s += src[row + clamp(x + j, 0, w - 1)] * k[j + 2]
      tmp[row + x] = s
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let j = -2; j <= 2; j++) s += tmp[clamp(y + j, 0, h - 1) * w + x] * k[j + 2]
      out[y * w + x] = s
    }
  }
  return out
}

export function buildPyramid(gray, w, h, levels = 3) {
  const base = gray instanceof Float32Array ? gaussBlur(gray, w, h) : gaussBlur(Float32Array.from(gray), w, h)
  const pyr = [{ w, h, data: base }]
  for (let l = 1; l < levels; l++) {
    const prev = pyr[l - 1]
    if (prev.w < 24 || prev.h < 24) break
    const nw = Math.max(8, prev.w >> 1), nh = Math.max(8, prev.h >> 1)
    const out = new Float32Array(nw * nh), pw = prev.w, ph = prev.h, ps = prev.data
    for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
      const sx = Math.min(pw - 2, x * 2), sy = Math.min(ph - 2, y * 2), i = y * nw + x
      out[i] = (ps[sy * pw + sx] + ps[sy * pw + sx + 1] + ps[(sy + 1) * pw + sx] + ps[(sy + 1) * pw + sx + 1]) * 0.25
    }
    pyr.push({ w: nw, h: nh, data: out })
  }
  return pyr
}

function gradients(level) {
  const { w, h, data } = level
  const ix = new Float32Array(w * h), iy = new Float32Array(w * h)
  for (let y = 1; y < h - 1; y++) {
    const row = y * w
    for (let x = 1; x < w - 1; x++) {
      const i = row + x
      ix[i] = (data[i + 1] - data[i - 1]) * 0.5
      iy[i] = (data[i + w] - data[i - w]) * 0.5
    }
  }
  return { ix, iy }
}

function bilinear(data, w, h, x, y) {
  const fx = clamp(x, 0, w - 1.001), fy = clamp(y, 0, h - 1.001)
  const x0 = fx | 0, y0 = fy | 0, tx = fx - x0, ty = fy - y0, i = y0 * w + x0
  const a = data[i], b = data[i + 1], c = data[i + w], d = data[i + w + 1]
  return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty
}

// Shi-Tomasi 角点：结构张量最小特征值 + 3x3 局部极大 + 可选分区均衡采样（防止角点全部挤在单一前景物体上）。
export function detectCorners(gray, w, h, opts = {}) {
  const max = opts.max ?? 80
  const minDist = opts.minDist ?? Math.max(5, Math.round(Math.min(w, h) / 42))
  const quality = opts.quality ?? 0.02
  const border = opts.border ?? Math.max(5, Math.round(Math.min(w, h) / 36))
  const useGrid = !!opts.grid
  if (w < 16 || h < 16) return []
  const base = buildPyramid(gray, w, h, 1)[0].data
  const { ix, iy } = gradients({ w, h, data: base })
  const r = 2, side = 2 * r + 1, scores = new Float32Array(w * h)
  const x0=Math.max(border,Math.floor(opts.bounds?.x??border)),x1=Math.min(w-border,Math.ceil(opts.bounds?.u??w-border))
  const y0=Math.max(border,Math.floor(opts.bounds?.y??border)),y1=Math.min(h-border,Math.ceil(opts.bounds?.v??h-border))
  let peak = 0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    if(opts.accept&&!opts.accept(x,y))continue
    let a = 0, b = 0, c = 0
    for (let v = -r; v <= r; v++) {
      let idx = (y + v) * w + (x - r)
      for (let u = 0; u < side; u++, idx++) {
        const gx = ix[idx], gy = iy[idx]
        a += gx * gx; b += gx * gy; c += gy * gy
      }
    }
    const tr = a + c, diff = a - c, disc = Math.sqrt(diff * diff + 4 * b * b)
    const s = (tr - disc) * 0.5
    if (s > 0) { scores[y * w + x] = s; if (s > peak) peak = s }
  }
  if (peak <= 0) return []
  const th = Math.max(peak * quality, 1e-3)
  const cand = []
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const s = scores[y * w + x]
    if (s < th) continue
    let isMax = true
    for (let v = -1; v <= 1 && isMax; v++) for (let u = -1; u <= 1; u++) {
      if ((u || v) && scores[(y + v) * w + x + u] > s) { isMax = false; break }
    }
    if (isMax) {
      // 二次抛物线亚像素峰值细化
      const sx1 = scores[y * w + x - 1], sx2 = scores[y * w + x + 1]
      const sy1 = scores[(y - 1) * w + x], sy2 = scores[(y + 1) * w + x]
      const dx = (sx1 + sx2 - 2 * s) < -1e-6 ? clamp(0.5 * (sx1 - sx2) / (sx1 + sx2 - 2 * s), -0.45, 0.45) : 0
      const dy = (sy1 + sy2 - 2 * s) < -1e-6 ? clamp(0.5 * (sy1 - sy2) / (sy1 + sy2 - 2 * s), -0.45, 0.45) : 0
      cand.push({ x: useGrid ? x + dx : x, y: useGrid ? y + dy : y, s })
    }
  }
  cand.sort((p, q) => q.s - p.s)
  const kept = [], d2 = minDist * minDist
  const accept = c => {
    for (const k of kept) {
      const dx = k.x - c.x, dy = k.y - c.y
      if (dx * dx + dy * dy < d2) return false
    }
    kept.push(c)
    return true
  }
  if (useGrid && cand.length > max) {
    const gx = 4, gy = 3, quota = Math.max(2, Math.floor(max / (gx * gy)))
    const buckets = Array.from({ length: gx * gy }, () => [])
    for (const c of cand) {
      const bi = clamp(Math.floor((opts.bounds?(c.y-y0)/(y1-y0):c.y/h)*gy), 0, gy - 1) * gx + clamp(Math.floor((opts.bounds?(c.x-x0)/(x1-x0):c.x/w)*gx), 0, gx - 1)
      buckets[bi].push(c)
    }
    for (let roundIdx = 0; roundIdx < quota && kept.length < max; roundIdx++) {
      for (let b = 0; b < buckets.length && kept.length < max; b++) {
        const list = buckets[b]
        while (list.length) {
          const item = list.shift()
          if (accept(item)) break
        }
      }
    }
  }
  for (const c of cand) {
    if (kept.length >= max) break
    accept(c)
  }
  return kept
}

function trackPoint(prev, next, grads, px, py, win, iters, minNcc, guess) {
  const L = prev.length - 1, r = win, side = 2 * r + 1, n = side * side
  const w0 = next[0].w, h0 = next[0].h
  const coarse = 1 << L
  let x = px / coarse, y = py / coarse, dx = (guess?.dx || 0) / coarse, dy = (guess?.dy || 0) / coarse
  const maxStep = guess?.maxStep ?? 1.5
  for (let l = L; l >= 0; l--) {
    if (l < L) { x *= 2; y *= 2; dx *= 2; dy *= 2 }
    const P = prev[l], N = next[l], G = grads[l], pw = P.w, ph = P.h
    if (x < 0 || y < 0 || x > pw - 1 || y > ph - 1) return null
    const T = new Float32Array(n)
    let t = 0, mean = 0
    for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) {
      const val = bilinear(P.data, pw, ph, x + u, y + v)
      T[t++] = val; mean += val
    }
    mean /= n
    let tv = 0
    for (let i = 0; i < n; i++) { const d = T[i] - mean; tv += d * d }
    if (tv < n * 1.5) return null
    for (let it = 0; it < iters; it++) {
      let gxx = 0, gxy = 0, gyy = 0, bx = 0, by = 0
      t = 0
      for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) {
        const qx = x + dx + u, qy = y + dy + v
        const val = bilinear(N.data, pw, ph, qx, qy)
        const gx = bilinear(G.ix, pw, ph, qx, qy), gy = bilinear(G.iy, pw, ph, qx, qy)
        const e = T[t++] - val
        gxx += gx * gx; gxy += gx * gy; gyy += gy * gy; bx += gx * e; by += gy * e
      }
      const det = gxx * gyy - gxy * gxy
      if (!(det > 1e-6)) break
      const ddx = clamp((gyy * bx - gxy * by) / det, -maxStep, maxStep)
      const ddy = clamp((gxx * by - gxy * bx) / det, -maxStep, maxStep)
      dx += ddx; dy += ddy
      if (ddx * ddx + ddy * ddy < 1e-4) break
    }
    if (l === 0) {
      const rx = px + dx, ry = py + dy
      if (rx < 1 || ry < 1 || rx > w0 - 2 || ry > h0 - 2) return null
      let sumA = 0, sumB = 0, sumAB = 0, sumAA = 0, sumBB = 0
      t = 0
      for (let v = -r; v <= r; v++) for (let u = -r; u <= r; u++) {
        const a = T[t++], b = bilinear(N.data, pw, ph, rx + u, ry + v)
        sumA += a; sumB += b; sumAB += a * b; sumAA += a * a; sumBB += b * b
      }
      const cov = sumAB - sumA * sumB / n
      const va = sumAA - sumA * sumA / n, vb = sumBB - sumB * sumB / n
      const ncc = va > 1e-6 && vb > 1e-6 ? cov / Math.sqrt(va * vb) : 0
      if (ncc < minNcc) return null
      return { x: rx, y: ry, ncc }
    }
  }
  return null
}

export function trackPoints(prevPyr, nextPyr, points, opts = {}) {
  const win = opts.win ?? 3, iters = opts.iters ?? 6, minNcc = opts.minNcc ?? 0.45
  const fbMax = opts.bidirectional ? (opts.fbThreshold ?? 1.65) : 0
  const grads = nextPyr.map(gradients)
  const backGrads = fbMax > 0 ? prevPyr.map(gradients) : null
  const pairs = []
  for (const pt of points) {
    const r = trackPoint(prevPyr, nextPyr, grads, pt.x, pt.y, win, iters, minNcc,opts.predict?.(pt))
    if (!r) continue
    if (fbMax > 0) {
      const back = trackPoint(nextPyr, prevPyr, backGrads, r.x, r.y, win, Math.max(4, iters - 1), minNcc * 0.85, { dx: pt.x - r.x, dy: pt.y - r.y })
      if (!back || Math.hypot(back.x - pt.x, back.y - pt.y) > fbMax) continue
    }
    pairs.push({ x0: pt.x, y0: pt.y, x1: r.x, y1: r.y, ncc: r.ncc, id: pt.id })
  }
  return pairs
}

function fitSimilarity(pairs, indices) {
  let mx = 0, my = 0, nx = 0, ny = 0, n = 0
  for (const i of indices) {
    const p = pairs[i]
    mx += p.x0; my += p.y0; nx += p.x1; ny += p.y1; n++
  }
  if (!n) return null
  mx /= n; my /= n; nx /= n; ny /= n
  let den = 0, a = 0, b = 0
  for (const i of indices) {
    const p = pairs[i], px = p.x0 - mx, py = p.y0 - my, qx = p.x1 - nx, qy = p.y1 - ny
    den += px * px + py * py
    a += px * qx + py * qy
    b += px * qy - py * qx
  }
  if (den < 1e-9) return null
  a /= den; b /= den
  return { a, b, tx: nx - (a * mx - b * my), ty: ny - (b * mx + a * my) }
}

// 从内点残差分解单应透视梯形畸变 (gx, gy)、CMOS 卷帘快门水平斜切 (sh) 与子空间径向变形场 (sw)。
function estimateHigherOrderWarp(pairs, inlierIndices, sim, w, h) {
  if (!inlierIndices || inlierIndices.length < 6) return { gx: 0, gy: 0, sh: 0, sw: 0 }
  const cx = w * 0.5, cy = h * 0.5, L = Math.max(w, h) * 0.5
  // 1. 对称扫描线果冻斜切 sh：在消除相似变换后回归 du 关于 normalized y 的线性斜率
  let syy = 0, sduy = 0
  const items = []
  for (const idx of inlierIndices) {
    const p = pairs[idx]
    const qhatX = sim.a * p.x0 - sim.b * p.y0 + sim.tx
    const qhatY = sim.b * p.x0 + sim.a * p.y0 + sim.ty
    const u = (qhatX - cx) / L, v = (qhatY - cy) / L
    const du = (p.x1 - qhatX) / L, dv = (p.y1 - qhatY) / L
    syy += v * v
    sduy += du * v
    items.push({ u, v, du, dv })
  }
  const sh = clamp(sduy / (syy + 0.35), -0.18, 0.18)

  // 2. 透视梯形畸变 (gx, gy): du_rem ≈ -u^2 gx - u v gy, dv ≈ -u v gx - v^2 gy
  let m00 = 0.45, m01 = 0, m11 = 0.45, b0 = 0, b1 = 0
  for (const it of items) {
    const du = it.du - sh * it.v, dv = it.dv
    const ax0 = -it.u * it.u, ax1 = -it.u * it.v
    const ay0 = -it.u * it.v, ay1 = -it.v * it.v
    m00 += ax0 * ax0 + ay0 * ay0
    m01 += ax0 * ax1 + ay0 * ay1
    m11 += ax1 * ax1 + ay1 * ay1
    b0 += ax0 * du + ay0 * dv
    b1 += ax1 * du + ay1 * dv
  }
  const det = m00 * m11 - m01 * m01
  const gx = det > 1e-8 ? clamp((m11 * b0 - m01 * b1) / det, -0.25, 0.25) : 0
  const gy = det > 1e-8 ? clamp((m00 * b1 - m01 * b0) / det, -0.25, 0.25) : 0

  // 3. 子空间非刚性径向场 sw: d_rem ≈ sw * r^2 * [u, v]
  let wNum = 0, wDen = 0.4
  for (const it of items) {
    const rdu = it.du - sh * it.v + it.u * it.u * gx + it.u * it.v * gy
    const rdv = it.dv + it.u * it.v * gx + it.v * it.v * gy
    const r2 = it.u * it.u + it.v * it.v
    wNum += r2 * (it.u * rdu + it.v * rdv)
    wDen += r2 * r2 * r2
  }
  const sw = clamp(wNum / wDen, -0.2, 0.2)
  return { gx, gy, sh, sw }
}

// 确定性 RANSAC + Procrustes：从前后帧特征对中估计相似变换（及内点索引）。
export function estimateSimilarity(pairs, opts = {}) {
  const threshold = opts.threshold ?? 1.6, minInliers = opts.minInliers ?? 6
  const n = pairs.length
  if (n < 2) return null
  let seed = (opts.seed ?? 20240517) >>> 0
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
  const residuals = model => {
    const errs = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const p = pairs[i]
      const ex = model.a * p.x0 - model.b * p.y0 + model.tx - p.x1
      const ey = model.b * p.x0 + model.a * p.y0 + model.ty - p.y1
      errs[i] = Math.hypot(ex, ey)
    }
    return errs
  }
  let best = null, bestCount = 0
  const maxIter = Math.min(240, Math.max(36, n * 4))
  for (let it = 0; it < maxIter; it++) {
    const i = (rand() * n) | 0
    let j = (rand() * n) | 0
    if (j === i) j = (j + 1) % n
    const p = pairs[i], q = pairs[j]
    const px = q.x0 - p.x0, py = q.y0 - p.y0
    const qx = q.x1 - p.x1, qy = q.y1 - p.y1
    const den = px * px + py * py
    if (den < 1.5) continue
    const a = (px * qx + py * qy) / den, b = (px * qy - py * qx) / den
    const s = Math.hypot(a, b)
    if (s < 0.55 || s > 1.8) continue
    const model = { a, b, tx: p.x1 - (a * p.x0 - b * p.y0), ty: p.y1 - (b * p.x0 + a * p.y0) }
    const errs = residuals(model)
    let count = 0
    for (let k = 0; k < n; k++) if (errs[k] <= threshold) count++
    if (count > bestCount) { bestCount = count; best = model }
  }
  if (!best) return null
  let model = best
  for (let pass = 0; pass < 3; pass++) {
    const errs = residuals(model), inl = []
    for (let i = 0; i < n; i++) if (errs[i] <= threshold) inl.push(i)
    if (inl.length < minInliers) return null
    const next = fitSimilarity(pairs, inl)
    if (!next) break
    model = next
  }
  const errs = residuals(model), inl = []
  let sum = 0
  for (let i = 0; i < n; i++) if (errs[i] <= threshold) { inl.push(i); sum += errs[i] * errs[i] }
  if (inl.length < minInliers) return null
  const s = Math.hypot(model.a, model.b)
  if (s < 0.55 || s > 1.8) return null
  return { ...model, inliers: inl.length, inlierIndices: inl, rms: Math.sqrt(sum / inl.length) }
}

function fillPoses(poses) {
  const n = poses.length
  if (!n) return
  const tx = [], ty = [], rot = [], ls = [], gx = [], gy = [], sh = [], sw = [], valid = []
  for (const p of poses) {
    const s = Math.max(1e-4, Math.hypot(p.a, p.b))
    tx.push(p.tx); ty.push(p.ty); rot.push(Math.atan2(p.b, p.a)); ls.push(Math.log(s))
    gx.push(p.gx || 0); gy.push(p.gy || 0); sh.push(p.sh || 0); sw.push(p.sw || 0)
    valid.push(p.valid)
  }
  for (let i = 1; i < n; i++) {
    while (rot[i] - rot[i - 1] > Math.PI) rot[i] -= 2 * Math.PI
    while (rot[i] - rot[i - 1] < -Math.PI) rot[i] += 2 * Math.PI
  }
  const anyValid = valid.some(Boolean)
  if (!anyValid) {
    for (let i = 0; i < n; i++) {
      poses[i].a = 1; poses[i].b = 0; poses[i].tx = 0; poses[i].ty = 0
      poses[i].gx = 0; poses[i].gy = 0; poses[i].sh = 0; poses[i].sw = 0
      poses[i].filled = true
    }
    return
  }
  for (let i = 0; i < n; i++) {
    if (valid[i]) continue
    let lo = i - 1, hi = i + 1
    while (lo >= 0 && !valid[lo]) lo--
    while (hi < n && !valid[hi]) hi++
    poses[i].filled = true
    if (lo < 0 && hi >= n) continue
    if (lo < 0) {
      tx[i] = tx[hi]; ty[i] = ty[hi]; rot[i] = rot[hi]; ls[i] = ls[hi]
      gx[i] = gx[hi]; gy[i] = gy[hi]; sh[i] = sh[hi]; sw[i] = sw[hi]
      continue
    }
    if (hi >= n) {
      tx[i] = tx[lo]; ty[i] = ty[lo]; rot[i] = rot[lo]; ls[i] = ls[lo]
      gx[i] = gx[lo]; gy[i] = gy[lo]; sh[i] = sh[lo]; sw[i] = sw[lo]
      continue
    }
    const t = (i - lo) / (hi - lo)
    tx[i] = tx[lo] + (tx[hi] - tx[lo]) * t
    ty[i] = ty[lo] + (ty[hi] - ty[lo]) * t
    rot[i] = rot[lo] + (rot[hi] - rot[lo]) * t
    ls[i] = ls[lo] + (ls[hi] - ls[lo]) * t
    gx[i] = gx[lo] + (gx[hi] - gx[lo]) * t
    gy[i] = gy[lo] + (gy[hi] - gy[lo]) * t
    sh[i] = sh[lo] + (sh[hi] - sh[lo]) * t
    sw[i] = sw[lo] + (sw[hi] - sw[lo]) * t
  }
  for (let i = 0; i < n; i++) {
    const s = Math.exp(ls[i])
    poses[i].a = s * Math.cos(rot[i]); poses[i].b = s * Math.sin(rot[i])
    poses[i].tx = tx[i]; poses[i].ty = ty[i]
    poses[i].gx = gx[i]; poses[i].gy = gy[i]; poses[i].sh = sh[i]; poses[i].sw = sw[i]
  }
}

// 从多帧轨迹云构建 AE 风格 3D 特征点质量评估（重投影误差、寿命、视差相对深度）与 3 点局部平面网格。
function summarizeTrackCloud(tracks, poses, w, h) {
  const cloud = []
  for (const tr of tracks.values()) {
    if (tr.obs.length < 2) continue
    // 把每个观测逆投影回第 0 帧坐标系求一致性误差与视差深度
    let sx = 0, sy = 0
    const back = []
    for (const o of tr.obs) {
      const p = poses[o.f]
      const det = Math.max(1e-6, p.a * p.a + p.b * p.b)
      const dx = o.x - p.tx, dy = o.y - p.ty
      const x0 = (p.a * dx + p.b * dy) / det
      const y0 = (-p.b * dx + p.a * dy) / det
      sx += x0; sy += y0
      back.push({ f: o.f, x0, y0, x: o.x, y: o.y, inlier: o.inlier })
    }
    const mx = sx / back.length, my = sy / back.length
    let err2 = 0, inliers = 0
    for (const b of back) {
      const ex = b.x0 - mx, ey = b.y0 - my
      err2 += ex * ex + ey * ey
      if (b.inlier) inliers++
    }
    const rms = Math.sqrt(err2 / back.length)
    const inlierRatio = inliers / back.length
    // Do not infer depth from optical-flow residuals. Only triangulated tracks
    // are given a non-zero depth after verifying reprojection in multiple views.
    const relDepth=0
    cloud.push({
      id: tr.id,
      x: mx, y: my,
      s: tr.score || 1,
      rms,
      lifespan: tr.obs.length,
      inlierRatio,
      foreground: inlierRatio < 0.45 && rms > 1.8,
      relDepth,
      obs: tr.obs,
    })
  }
  cloud.sort((a, b) => (b.inlierRatio - a.inlierRatio) || (b.lifespan - a.lifespan) || (a.rms - b.rms))
  return cloud
}

// 在高置信背景特征点上生成局部近邻 3 点平面（用于 AE 式 3D 靶标环悬停与点选）
export function buildPlanarTriangles(points, w, h) {
  const valid = (points || []).filter(p => !p.foreground && (p.rms ?? 0) <= 2.6).slice(0, 72)
  if (valid.length < 3) return []
  const maxEdge = Math.hypot(w, h) * 0.36, minArea = Math.max(24, w * h * 0.0008)
  const tris = [], seen = new Set()
  for (let i = 0; i < valid.length; i++) {
    const a = valid[i]
    const near = []
    for (let j = 0; j < valid.length; j++) {
      if (i === j) continue
      const d = Math.hypot(valid[j].x - a.x, valid[j].y - a.y)
      if (d > 4 && d <= maxEdge) near.push({ j, d })
    }
    near.sort((p, q) => p.d - q.d)
    const cap = Math.min(near.length, 5)
    for (let u = 0; u < cap; u++) {
      for (let v = u + 1; v < cap; v++) {
        const j = near[u].j, k = near[v].j
        const ids = [i, j, k].sort((x, y) => x - y)
        const key = ids.join('_')
        if (seen.has(key)) continue
        const p0 = valid[ids[0]], p1 = valid[ids[1]], p2 = valid[ids[2]]
        const area2 = Math.abs((p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x))
        if (area2 * 0.5 < minArea) continue
        // 拒绝过于狭长的退化三角形
        const e0 = Math.hypot(p1.x - p0.x, p1.y - p0.y)
        const e1 = Math.hypot(p2.x - p1.x, p2.y - p1.y)
        const e2 = Math.hypot(p0.x - p2.x, p0.y - p2.y)
        const longest = Math.max(e0, e1, e2)
        if (area2 / (longest * longest) < 0.16) continue
        seen.add(key)
        tris.push({
          indices: ids,
          points: [p0, p1, p2],
          cx: (p0.x + p1.x + p2.x) / 3,
          cy: (p0.y + p1.y + p2.y) / 3,
          radius: (e0 + e1 + e2) / 6,
          rms: ((p0.rms || 0) + (p1.rms || 0) + (p2.rms || 0)) / 3,
        })
      }
    }
  }
  return tris
}

// 逐帧跟踪灰度序列，返回相对于第一帧的累计位姿、高阶透视/快门/子空间场与 3D 轨迹特征云。
export function trackGrayFrames(frames, w, h, opts = {}) {
  if (!frames || !frames.length) throw Error('没有可分析的画面')
  const detailed = !!opts.detailed
  const maxPoints = opts.maxPoints ?? (detailed ? 280 : 135)
  const levels = opts.levels ?? (detailed ? 5 : 4)
  const win = opts.win ?? (detailed ? 4 : 3)
  const iters = opts.iters ?? (detailed ? 8 : 6)
  const threshold = opts.threshold ?? (detailed ? 1.5 : 1.7)
  const minInliers = opts.minInliers ?? 6, minNcc = opts.minNcc ?? 0.45
  const minDist = opts.minDist ?? Math.max(4, Math.round(Math.min(w, h) / (detailed ? 54 : 42)))
  const reopt = Math.max(minInliers * 3, Math.round(maxPoints * .62))
  const blocked=(x,y)=>opts.exclude?.some(b=>x/w>=b[0]&&y/h>=b[1]&&x/w<=b[2]&&y/h<=b[3])
  const cuts=[]

  let nextTrackId = 1
  const tracks = new Map()
  const spawnPoints = (fGray, frameIdx, existing = []) => {
    const raw = detectCorners(fGray, w, h, { max: opts.exclude?.length?maxPoints*2:maxPoints, minDist, grid:true }).filter(p=>!blocked(p.x,p.y)).slice(0,maxPoints)
    if (!existing.length) {
      return raw.map(pt => {
        const id = nextTrackId++
        tracks.set(id, { id, score: pt.s, obs: [{ f: frameIdx, x: pt.x, y: pt.y, inlier: true }] })
        return { ...pt, id }
      })
    }
    const merged = existing.slice()
    const d2 = minDist * minDist
    for (const pt of raw) {
      if (merged.length >= maxPoints) break
      let ok = true
      for (const e of merged) {
        const dx = e.x - pt.x, dy = e.y - pt.y
        if (dx * dx + dy * dy < d2) { ok = false; break }
      }
      if (ok) {
        const id = nextTrackId++
        tracks.set(id, { id, score: pt.s, obs: [{ f: frameIdx, x: pt.x, y: pt.y, inlier: true }] })
        merged.push({ ...pt, id })
      }
    }
    return merged
  }

  let prevPyr = buildPyramid(frames[0], w, h, levels)
  let points = spawnPoints(frames[0], 0)
  const firstPoints = points.map(p => ({ x: p.x, y: p.y, s: p.s, id: p.id }))
  let A = 1, B = 0, TX = 0, TY = 0, GX = 0, GY = 0, SW = 0
  const poses = [{ H:I3(), a: 1, b: 0, tx: 0, ty: 0, gx: 0, gy: 0, sh: 0, sw: 0, rms: 0, valid: true }]
  let trackSum = 0, trackFrames = 0, inlierSum = 0, inlierFrames = 0, rmsSum = 0, valid = 0

  for (let i = 1; i < frames.length; i++) {
    const curPyr = buildPyramid(frames[i], w, h, levels)
    const pairs = points.length >= 2 ? trackPoints(prevPyr, curPyr, points, { win, iters, minNcc, bidirectional:true,fbThreshold:detailed?1.05:1.5 }).filter(t=>!blocked(t.x1,t.y1)) : []
    if(i%3===0||i===frames.length-1)opts.onProgress?.({phase:'flow',index:i+1,total:frames.length})
    const model = pairs.length >= minInliers ? estimateSimilarity(pairs, { threshold, minInliers }) : null
    if (model) {
      const { a, b, tx, ty } = model
      const ho = estimateHigherOrderWarp(pairs, model.inlierIndices, model, w, h)
      const nA = a * A - b * B, nB = b * A + a * B
      const nTX = a * TX - b * TY + tx, nTY = b * TX + a * TY + ty
      A = nA; B = nB; TX = nTX; TY = nTY
      GX = clamp(GX + ho.gx, -0.45, 0.45)
      GY = clamp(GY + ho.gy, -0.45, 0.45)
      SW = clamp(SW * 0.92 + ho.sw, -0.35, 0.35)
      poses.push({ a: A, b: B, tx: TX, ty: TY, gx: GX, gy: GY, sh: ho.sh, sw: SW, rms: model.rms, valid: true })
      const pose=poses.at(-1)
      fieldStep(pairs,tracks,model,poses[i-1],pose,w,h,i)
      pose.inliers=model.inliers;pose.features=pairs.length
      trackSum += pairs.length; trackFrames++
      inlierSum += model.inliers; inlierFrames++
      rmsSum += model.rms
      valid++
      const inlierSet = new Set(model.inlierIndices)
      const next = []
      for (let pi = 0; pi < pairs.length; pi++) {
        const p = pairs[pi]
        const ex = model.a * p.x0 - model.b * p.y0 + model.tx - p.x1
        const ey = model.b * p.x0 + model.a * p.y0 + model.ty - p.y1
        const isInl = inlierSet.has(pi) || Math.hypot(ex, ey) <= threshold * 1.25
        if (p.id && tracks.has(p.id)) {
          tracks.get(p.id).obs.push({ f: i, x: p.x1, y: p.y1, inlier: isInl })
        }
        // Keep high-quality parallax observations. The multiview fit rejects
        // independently moving features instead of discarding near objects.
        if (isInl || p.ncc>.78) next.push({ x: p.x1, y: p.y1, id: p.id })
      }
      points = next.length >= reopt ? next : spawnPoints(frames[i], i, next)
    } else {
      let diff=0,n=0
      for(let j=0;j<w*h;j+=41){diff+=Math.abs(frames[i][j]-frames[i-1][j]);n++}
      const cut=points.length>=minInliers&&detectCorners(frames[i],w,h,{max:10}).length>=minInliers&&diff/n>32&&pairs.length<Math.max(6,points.length*.18)
      if(cut){cuts.push(i);A=1;B=TX=TY=GX=GY=SW=0}
      poses.push({ H:cut?I3():poses.at(-1).H,cut,a: A, b: B, tx: TX, ty: TY, gx: GX, gy: GY, sh: 0, sw: SW, rms: 0, valid: cut, features:pairs.length,inliers:0 })
      points = spawnPoints(frames[i], i)
    }
    prevPyr = curPyr
  }
  fillPoses(poses)
  const cloud = summarizeTrackCloud(tracks, poses, w, h)
  // 用多帧统计后的重投影误差与深度回填 firstPoints，便于 UI 按置信度着色
  let structure=null
  if(opts.reconstruct!==false){
    opts.onProgress?.({phase:'solve',index:0,total:1})
    structure=cuts.length?{reason:'片段包含切镜，请分段求解摄像机'}:solveStructure(cloud,frames.length,w,h,{...opts,onCalibration:(index,total)=>opts.onProgress?.({phase:'lens',index,total}),onProgress:(index,total)=>opts.onProgress?.({phase:'solve',index,total})})
  }
  const world=new Map((structure?.world||[]).map(pt=>[pt.id,pt]))
  const byId = new Map(cloud.map(c => [c.id, c]))
  for (const fp of firstPoints) {
    const info = byId.get(fp.id)
    if (info) {
      fp.rms = info.rms
      fp.lifespan = info.lifespan
      fp.inlierRatio = info.inlierRatio
      fp.relDepth = info.relDepth
      fp.foreground = info.foreground
      const pt=world.get(fp.id)
      if(pt){
        Object.assign(fp,{solved:true,world:pt.X,relDepth:pt.relDepth,rms:pt.rms,foreground:false})
        Object.assign(info,{solved:true,relDepth:pt.relDepth,rms:pt.rms,foreground:false})
      }else if(structure?.kind)fp.foreground=true
    }
  }
  firstPoints.sort((a,b)=>Number(!!b.solved)-Number(!!a.solved)||(b.lifespan||0)-(a.lifespan||0)||(a.rms||0)-(b.rms||0))
  const planes = buildPlanarTriangles(firstPoints.length >= 3 ? firstPoints : cloud, w, h)
  const avgRms = inlierFrames ? rmsSum / inlierFrames : 0
  return {
    poses, firstPoints, cloud, planes,structure,cuts,
    stats: {
      frames: frames.length, validTransitions: valid,
      avgPoints: trackFrames ? trackSum / trackFrames : 0,
      avgInliers: inlierFrames ? inlierSum / inlierFrames : 0,
      solveError: avgRms,
      detailed,
    },
  }
}

// 跟踪单个选定特征：支持从任意参考帧 refIndex 向前后双向跟踪，并以全局位姿预测作为初值引导。
export function trackFeature(frames, w, h, seed, opts = {}) {
  if (!frames || !frames.length) throw Error('没有可跟踪的画面')
  if (!seed || !Number.isFinite(seed.x) || !Number.isFinite(seed.y)) throw Error('没有选择跟踪点')
  const levels = opts.levels ?? 3, win = clamp(Math.round(opts.win ?? 5), 2, 16)
  const iters = opts.iters ?? 10, minNcc = opts.minNcc ?? 0.35
  const maxStep = clamp(opts.searchScale ?? 1.8, 1.2, 4.5)
  const poses = opts.poses || null
  const n = frames.length
  const refIdx = clamp(Math.round(opts.refIndex ?? 0), 0, n - 1)
  const sx = clamp(seed.x, 1, w - 2), sy = clamp(seed.y, 1, h - 2)

  if(opts.guides?.length){
    const points=guidedPoints(frames,w,h,{x:sx,y:sy},opts,trackFeature)
    return featureSummary(points,refIdx)
  }

  // 将参考帧 refIdx 上的特征点先换算回第 0 帧基准，从而对任意帧 i 都能用全局位姿预测
  let base0 = { x: sx, y: sy }
  if (poses?.[refIdx]) {
    const pr = poses[refIdx], det = Math.max(1e-6, pr.a * pr.a + pr.b * pr.b)
    base0 = {
      x: (pr.a * (sx - pr.tx) + pr.b * (sy - pr.ty)) / det,
      y: (-pr.b * (sx - pr.tx) + pr.a * (sy - pr.ty)) / det,
    }
  }
  const predict = i => {
    const p = poses?.[i]
    if (!p) return null
    return { x: p.a * base0.x - p.b * base0.y + p.tx, y: p.b * base0.x + p.a * base0.y + p.ty }
  }

  const points = new Array(n)
  points[refIdx] = { x: sx, y: sy, ok: true, ncc: 1 }
  const getPyr = i => buildPyramid(frames[i], w, h, levels)

  const sweep = (from, to, step) => {
    let prevPyr = getPyr(from)
    let cur = { x: points[from].x, y: points[from].y }
    let prevPred = predict(from) || { x: cur.x, y: cur.y }
    for (let i = from + step; step > 0 ? i <= to : i >= to; i += step) {
      const nextPyr = getPyr(i)
      const pred = predict(i) || { x: cur.x, y: cur.y }
      const dxg = clamp(pred.x - prevPred.x, -w, w), dyg = clamp(pred.y - prevPred.y, -h, h)
      const grads = nextPyr.map(gradients)
      const r = trackPoint(prevPyr, nextPyr, grads, cur.x, cur.y, win, iters, minNcc, { dx: dxg, dy: dyg, maxStep })
      let found = null
      if (r && r.x > 1 && r.y > 1 && r.x < w - 2 && r.y < h - 2) {
        found = { x: r.x, y: r.y, ncc: r.ncc, ok: true }
      } else if (poses?.[i]) {
        found = { x: clamp(pred.x, 1, w - 2), y: clamp(pred.y, 1, h - 2), ncc: 0, ok: false }
      } else {
        found = { x: cur.x, y: cur.y, ncc: 0, ok: false }
      }
      points[i] = found
      cur = { x: found.x, y: found.y }
      prevPred = pred
      prevPyr = nextPyr
    }
  }
  if (refIdx < n - 1) sweep(refIdx, n - 1, 1)
  if (refIdx > 0) sweep(refIdx, 0, -1)

  return featureSummary(points,refIdx)
}
function featureSummary(points,refIdx){
  const n=points.length,sx=points[refIdx].x,sy=points[refIdx].y
  let tracked = 0, path = 0, nccSum = 0
  for (let i = 0; i < n; i++) {
    if (points[i].ok) { tracked++; nccSum += points[i].ncc }
    if (i > 0 && (points[i].ok || points[i - 1].ok)) {
      path += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
    }
  }
  return {
    seed: { x: sx, y: sy }, refIndex: refIdx, points,
    stats: { frames: n, tracked, path, avgNcc: tracked ? nccSum / tracked : 0 },
  }
}

// AE 级 2D 单点 / 双点运动跟踪解算：从 1 个跟踪点（仅位置）或 2 个跟踪点（位置 + 旋转 + 缩放）生成图层变换轨道。
export function buildPointTrack(trackA, trackB, frameNumbers, analysisSize, p, opts = {}) {
  if (!trackA?.points?.length || !frameNumbers?.length) throw Error('缺少主跟踪点轨迹')
  const sx = analysisSize?.scaleX || 1, sy = analysisSize?.scaleY || 1
  const refIdx = clamp(Math.round(opts.refIndex ?? trackA.refIndex ?? 0), 0, trackA.points.length - 1)
  const useTwo = !!(trackB?.points?.length === trackA.points.length && opts.trackRotScale !== false)
  const offX = opts.offsetX || 0, offY = opts.offsetY || 0
  const smooth = clamp(opts.smooth ?? 0, 0, 100)

  const a0 = { x: trackA.points[refIdx].x / sx, y: trackA.points[refIdx].y / sy }
  const b0 = useTwo ? { x: trackB.points[refIdx].x / sx, y: trackB.points[refIdx].y / sy } : null
  const baseVec = useTwo ? { x: b0.x - a0.x, y: b0.y - a0.y } : null
  const baseDist = useTwo ? Math.max(2, Math.hypot(baseVec.x, baseVec.y)) : 1
  const baseAng = useTwo ? Math.atan2(baseVec.y, baseVec.x) : 0
  const mid0 = useTwo ? { x: (a0.x + b0.x) * 0.5, y: (a0.y + b0.y) * 0.5 } : a0

  let raw = trackA.points.map((pa, i) => {
    const ax = pa.x / sx, ay = pa.y / sy
    if (!useTwo) {
      return { f: frameNumbers[i], tx: ax + offX, ty: ay + offY, rot: 0, s: 1 }
    }
    const pb = trackB.points[i], bx = pb.x / sx, by = pb.y / sy
    const vx = bx - ax, vy = by - ay
    const dist = Math.max(1, Math.hypot(vx, vy))
    const rot = Math.atan2(vy, vx) - baseAng
    const sc = clamp(dist / baseDist, 0.1, 10)
    const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5
    const c = Math.cos(rot), sn = Math.sin(rot)
    return {
      f: frameNumbers[i],
      tx: mx + sc * (c * offX - sn * offY),
      ty: my + sc * (sn * offX + c * offY),
      rot,
      s: sc,
    }
  })
  if(useTwo)unwrapRelative(raw,refIdx)
  if (smooth > 0) raw = constrainPins(raw,smoothSamples(raw,smooth),trackA,useTwo?trackB:null,refIdx)
  const keys = raw.map(k => ({
    f: k.f,
    x: k.tx,
    y: k.ty,
    rz: opts.applyRotation === false ? 0 : k.rot / RAD,
    scale: opts.applyScale === false ? 100 : k.s * 100,
  }))
  return {
    start: frameNumbers[0],
    end: frameNumbers[frameNumbers.length - 1],
    twoPoint: useTwo,
    anchorOrigin: mid0,
    keys,
    summary: {
      x: rangeOf(keys, k => k.x - mid0.x),
      y: rangeOf(keys, k => k.y - mid0.y),
      rot: rangeOf(keys, k => k.rz),
      scale: rangeOf(keys, k => k.scale),
    },
  }
}

// The solve fixes its reference centre at (width / 2, height / 2, -D).
// The plate transform is already baked into the analysis pixels. Applying the
// layer transform again would move the point twice, especially for a parented
// video or one scaled to fit. Prefer the actual bundle-adjusted point.
export function trackedPointWorld(plan,layer,p,sx,sy,depthOffset=0,world=null){
  if(plan?.solved&&Array.isArray(world)&&world.length===3&&world.every(Number.isFinite))
    return {x:world[0],y:world[1],z:world[2]}
  if(!p||!layer||!plan?.keys?.length)return {x:sx,y:sy,z:0}
  const D=p.width*(plan.focalMm||35)/36
  const k=clamp(1+(depthOffset||0),.1,8)
  return {x:p.width/2+(sx-p.width/2)*k,y:p.height/2+(sy-p.height/2)*k,z:D*(k-1)}
}

// 从正交基 [U, V, F] 反求与 math.mjs rotate(rx, ry, rz) 完全一致的欧拉角（度）
function eulerFromBasis(U, V, F) {
  const ry = Math.asin(clamp(-U[2], -1, 1)) / RAD
  const cy = Math.cos(ry * RAD)
  let rx, rz
  if (Math.abs(cy) > 1e-4) {
    rx = Math.atan2(V[2], F[2]) / RAD
    rz = Math.atan2(U[1], U[0]) / RAD
  } else {
    rx = 0
    rz = Math.atan2(-V[0], V[1]) / RAD
  }
  return { rx, ry, rz }
}

// AE 级 3D 平面靶环解算：由选定的 3 点平面（或单点局部邻域 + 透视坡度）解算世界位置、法线与 3D 朝向 (rx, ry, rz)。
export function trackedPlaneTransform(plan, layer, p, target, opts = {}) {
  const cx = target?.x ?? p.width / 2, cy = target?.y ?? p.height / 2
  const relDepth = opts.useDepth !== false ? (target?.relDepth || 0) : 0
  const center = trackedPointWorld(plan, layer, p, cx, cy, relDepth,opts.useDepth===false?null:target?.world)
  if (!opts.alignPlane || !target?.planePoints || target.planePoints.length < 3) {
    return { ...center, rx: 0, ry: 0, rz: 0, normal: [0, 0, -1] }
  }
  const pts3 = target.planePoints.map(pt => {
    const wpt = trackedPointWorld(plan, layer, p, pt.x, pt.y, opts.useDepth===false?0:pt.relDepth || 0,opts.useDepth===false?null:pt.world)
    return [wpt.x, wpt.y, wpt.z]
  })
  const e1 = [pts3[1][0] - pts3[0][0], pts3[1][1] - pts3[0][1], pts3[1][2] - pts3[0][2]]
  const e2 = [pts3[2][0] - pts3[0][0], pts3[2][1] - pts3[0][1], pts3[2][2] - pts3[0][2]]
  let F = unit(cross(e1, e2))
  // 确保局部 +Z 朝远离摄像机的画面内部 (+Z)，使文字正面朝向镜头 (-Z)
  if (F[2] < 0) F = [-F[0], -F[1], -F[2]]
  if (Math.hypot(...F) < 0.5 || F[2] < 0.18) {
    return { ...center, rx: 0, ry: 0, rz: 0, normal: [0, 0, -1] }
  }
  if(opts.useDepth!==false&&plan.solved){
    // Intersect the anchor ray with the selected plane. A screen centroid at
    // the average depth is not in general on the triangle.
    const D=p.width*(plan.focalMm||35)/36,eye=[p.width/2,p.height/2,-D],ray=[cx-eye[0],cy-eye[1],D]
    const depth=dot(F,pts3[0].map((a,i)=>a-eye[i]))/dot(F,ray)
    if(depth>.1&&depth<8){
      center.x=eye[0]+ray[0]*depth;center.y=eye[1]+ray[1]*depth;center.z=D*(depth-1)
    }
  }
  // 保持水平文字基线尽量平行于世界水平线（无多余歪头翻滚）
  let U = cross([0, 1, 0], F)
  if (Math.hypot(...U) < 1e-3) U = [1, 0, 0]
  else U = unit(U)
  if (U[0] < 0) U = [-U[0], -U[1], -U[2]]
  const V = unit(cross(F, U))
  const { rx, ry, rz } = eulerFromBasis(U, V, F)
  return { ...center, rx, ry, rz, normal: [-F[0], -F[1], -F[2]] }
}

// 把分析分辨率下的位姿换算成合成像素、以画面中心为原点的样本（携带透视、卷帘快门与子空间参数）。
export function posesToSamples(poses, frames, scaleX, scaleY, width, height) {
  const cx = width / 2, cy = height / 2
  const out = []
  for (let i = 0; i < poses.length; i++) {
    const p = poses[i], s = Math.max(1e-4, Math.hypot(p.a, p.b))
    const rot = Math.atan2(p.b, p.a)
    const tx = p.a * cx - p.b * cy + p.tx / scaleX - cx
    const ty = p.b * cx + p.a * cy + p.ty / scaleY - cy
    out.push({
      f: frames[i], tx, ty, rot, s,H:p.H,field:p.field,cut:p.cut,valid:p.valid,
      gx: p.gx || 0, gy: p.gy || 0,
      sh: p.sh || 0, sw: p.sw || 0,
      rms: p.rms || 0,
    })
  }
  for (let i = 1; i < out.length; i++) {
    while (out[i].rot - out[i - 1].rot > Math.PI) out[i].rot -= 2 * Math.PI
    while (out[i].rot - out[i - 1].rot < -Math.PI) out[i].rot += 2 * Math.PI
  }
  return out
}

function rangeOf(list, get) {
  let lo = Infinity, hi = -Infinity
  for (const x of list) {
    const v = get(x)
    if (Number.isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v }
  }
  return Number.isFinite(lo) ? [lo, hi] : [0, 0]
}

// 高斯平滑相机/画面累计位姿；平滑强度 0..100+ 映射到以帧计的核宽（支持全通道透视与子空间场平滑）。
export function smoothSamples(samples, strength) {
  const n = samples.length
  if (!n) return []
  const st = clamp(strength, 0, 200)
  if (st <= 0) return samples.map(x => ({ ...x }))
  const span = Math.max(1, samples[n - 1].f - samples[0].f)
  const sigma = (st / 100) * clamp(span / 6, 2, 36)
  const rot = samples.map(s => s.rot), ls = samples.map(s => Math.log(Math.max(1e-4, s.s)))
  for (let i = 1; i < n; i++) {
    while (rot[i] - rot[i - 1] > Math.PI) rot[i] -= 2 * Math.PI
    while (rot[i] - rot[i - 1] < -Math.PI) rot[i] += 2 * Math.PI
  }
  const out = [], span0 = samples[0].f, span1 = samples[n - 1].f
  for (let i = 0; i < n; i++) {
    let wsum = 0, tx = 0, ty = 0, rt = 0, l = 0, gx = 0, gy = 0, sw = 0
    for (let k = Math.max(-n,i-Math.ceil(sigma*5)-1); k < Math.min(2*n,i+Math.ceil(sigma*5)+2); k++) {
      let src, fm
      if (k < 0) { src = -k; if (src >= n) continue; fm = 2 * span0 - samples[src].f }
      else if (k >= n) { src = 2 * n - 1 - k; if (src < 0) continue; fm = 2 * span1 - samples[src].f }
      else { src = k; fm = samples[k].f }
      const d = (fm - samples[i].f) / sigma
      const w = Math.exp(-0.5 * d * d)
      if (w < 1e-4) continue
      const smp = samples[src]
      wsum += w
      tx += smp.tx * w; ty += smp.ty * w; rt += rot[src] * w; l += ls[src] * w
      gx += (smp.gx || 0) * w; gy += (smp.gy || 0) * w; sw += (smp.sw || 0) * w
    }
    out.push({
      f: samples[i].f,
      tx: tx / wsum, ty: ty / wsum, rot: rt / wsum, s: Math.exp(l / wsum),
      gx: gx / wsum, gy: gy / wsum, sh: 0, sw: sw / wsum,
    })
  }
  return smoothExtras(out,samples,strength)
}

// 用欧拉角 (rx, ry, rz 度) 旋转向量 [vx, vy, vz]（与 math.mjs rotate 完全同构）
function rotVec(rx, ry, rz, vx, vy, vz) {
  const a = Math.cos(rx * RAD), b = Math.sin(rx * RAD)
  const c = Math.cos(ry * RAD), d = Math.sin(ry * RAD)
  const e = Math.cos(rz * RAD), f = Math.sin(rz * RAD)
  return [
    (e * c) * vx + (e * d * b - f * a) * vy + (e * d * a + f * b) * vz,
    (f * c) * vx + (f * d * b + e * a) * vy + (f * d * a - e * b) * vz,
    (-d) * vx + (c * b) * vy + (c * a) * vz,
  ]
}

// 由跟踪样本反求 AE 级 3D 摄像机关键帧：
// - solveMode: 'planar' (默认无透视分量时精确 2.5D) | '3d' / 'auto' (6-DOF 3D 透视平移+摇移俯仰) | 'tripod' (云台纯旋转)
// - shotType: 'fixed' (默认 35mm 或自动估计) | 'custom' (指定焦距 mm) | 'variable' (变焦镜头：锁定 Z，驱动 focal 轨道)
export function buildCameraTrack(samples, p, opts = {}) {
  if (!samples || !samples.length) throw Error('没有跟踪数据')
  const solveMode = opts.solveMode || 'planar'
  const shotType = opts.shotType || 'fixed'
  const baseFocalMm = shotType === 'custom' ? clamp(opts.focalMm ?? 35, 10, 300) : shotType==='estimate'?opts.structure?.calibration?.mm||35:35
  const D = p.width * baseFocalMm / 36
  const L = Math.max(p.width, p.height) * 0.5
  const src = (opts.smooth ?? 0) > 0 ? smoothSamples(samples, opts.smooth) : samples
  let has3DRot = false,previousPlane=null
  let rmsAcc = 0, rmsCount = 0

  const geometry=opts.structure
  const use3D=(solveMode==='3d'||solveMode==='auto')&&shotType!=='variable'
  const solved=use3D&&geometry?.kind==='structure'&&geometry.keys.length===src.length&&Math.abs(baseFocalMm-geometry.focalMm)<.001
  const factor=p.width/(opts.analysisWidth||p.width)
  const level=clamp((opts.smooth||0)/100,0,1)
  const keys = src.map((k,i) => {
    if(solved){
      has3DRot=true
      const key={...geometry.keys[i],f:k.f}
      if(level>0){
        const sigma=level*Math.max(1,Math.min(src.length/6,24)),radius=Math.ceil(sigma*3)
        for(const prop of ['x','y','z','rx','ry','rz']){
          let sum=0,total=0
          for(let j=Math.max(0,i-radius);j<=Math.min(src.length-1,i+radius);j++){
            const w=Math.exp(-.5*((j-i)/sigma)**2)
            sum+=geometry.keys[j][prop]*w;total+=w
          }
          key[prop]=sum/total
        }
      }
      return {...key,x:key.x*factor,y:p.height/2+(key.y-(opts.analysisHeight||p.height)/2)*factor,z:key.z*factor}
    }
    if (k.rms > 0) { rmsAcc += k.rms; rmsCount++ }
    const rz = -k.rot / RAD
    const focal = shotType === 'variable' ? clamp(baseFocalMm * k.s, 8, 400) : baseFocalMm
    const effS = shotType === 'variable' ? 1 : k.s

    if(k.H&&shotType!=='variable'&&(solveMode==='tripod'||solveMode==='3d'||solveMode==='auto')){
      const plane=planeCamera(k.H,p.width,p.height,baseFocalMm,previousPlane,solveMode==='tripod')
      previousPlane=plane
      if(Math.abs(plane.rx)+Math.abs(plane.ry)>.0001)has3DRot=true
      return {...plane,f:k.f}
    }
    if (solveMode === 'tripod') {
      // 云台纯旋转：相机位置固定在 (W/2, H/2, -D)，画面位移全部解算为镜头摇移 ry / 俯仰 rx
      const ry = -Math.atan2(k.tx, D) / RAD
      const rx = Math.atan2(k.ty, D) / RAD
      if (Math.abs(rx) > 1e-4 || Math.abs(ry) > 1e-4) has3DRot = true
      return { f: k.f, x: p.width / 2, y: p.height / 2, z: -D, rx, ry, rz, focal }
    }

    if ((solveMode === '3d' || solveMode === 'auto') && (Math.abs(k.gx || 0) > 1e-5 || Math.abs(k.gy || 0) > 1e-5)) {
      // 6-DOF 透视反求：由单应梯形分量恢复相机 Pan (ry) 与 Tilt (rx)，并精确补偿相机世界原点 C 使首帧平面中心严丝合缝
      const ry = clamp(Math.atan((D / L) * (k.gx || 0) * 0.45) / RAD, -45, 45)
      const rx = clamp(-Math.atan((D / L) * (k.gy || 0) * 0.45) / RAD, -45, 45)
      if (Math.abs(rx) > 1e-4 || Math.abs(ry) > 1e-4) has3DRot = true
      const [dx, dy, dz] = rotVec(rx, ry, rz, k.tx / effS, k.ty / effS, D / effS)
      return { f: k.f, x: p.width / 2 - dx, y: p.height / 2 - dy, z: -dz, rx, ry, rz, focal }
    }

    // 精确 2.5D 相似相机反求（与静态平面投影误差 < 1e-6）
    const c = Math.cos(k.rot), sn = Math.sin(k.rot)
    const dx = -(c * k.tx + sn * k.ty) / effS
    const dy = -(-sn * k.tx + c * k.ty) / effS
    return { f: k.f, x: p.width / 2 + dx, y: p.height / 2 + dy, z: -D / effS, rx: 0, ry: 0, rz, focal }
  })

  const fovDeg = 2 * Math.atan(18 / baseFocalMm) / RAD
  return {
    start: samples[0].f,
    end: samples[samples.length - 1].f,
    solveMode,
    shotType,
    focalMm: baseFocalMm,
    calibration:shotType==='estimate'?geometry?.calibration:null,
    fovDeg,
    has3DRot,
    variableZoom: shotType === 'variable',
    solved:!!solved,
    solution:solved?'三维重建':shotType==='variable'?'变焦匹配':solveMode==='tripod'?'云台旋转':use3D?'平面透视':'平面匹配',
    fallback:use3D&&!solved?geometry?.reason||'暂未获得有效三维解':'',
    solveError: solved?geometry.rms*factor:rmsCount?rmsAcc/rmsCount*factor:0,
    keys,
    summary: {
      x: rangeOf(keys, k => k.x - p.width / 2),
      y: rangeOf(keys, k => k.y - p.height / 2),
      rx: rangeOf(keys, k => k.rx || 0),
      ry: rangeOf(keys, k => k.ry || 0),
      rot: rangeOf(keys, k => k.rz),
      scale: rangeOf(samples, k => k.s),
      focal: rangeOf(keys, k => k.focal || baseFocalMm),
    },
  }
}

function needCrop(v, T, half) {
  if (v > 1e-6) { const d = half - T; return d > 1e-6 ? v / d : Infinity }
  if (v < -1e-6) { const d = half + T; return d > 1e-6 ? -v / d : Infinity }
  return 1
}

function frameCornersInside(kFrame, cropK, W, H) {
  return containsFrame(kFrame,cropK,W,H)
}

function minCropForFrame(kFrame, W, H, maxCrop = 3) {
  const hasHigher = !!kFrame.map || Math.abs(kFrame.perspX || 0) > 1e-4 || Math.abs(kFrame.perspY || 0) > 1e-4 ||
    Math.abs(kFrame.shutter || 0) > 1e-4 || Math.abs(kFrame.subspace || 0) > 1e-4
  if (!hasHigher) {
    let c = 1
    const a = kFrame.s * Math.cos(kFrame.rot), b = kFrame.s * Math.sin(kFrame.rot)
    const hw = W / 2, hh = H / 2
    for (const [cx, cy] of [[-hw, -hh], [hw, -hh], [-hw, hh], [hw, hh]]) {
      const wx = a * cx - b * cy, wy = b * cx + a * cy
      c = Math.max(c, needCrop(wx, kFrame.tx, hw), needCrop(wy, kFrame.ty, hh))
    }
    return Number.isFinite(c) ? clamp(c, 1, maxCrop) : maxCrop
  }
  if (frameCornersInside(kFrame, 1, W, H)) return 1
  let lo = 1, hi = maxCrop
  if (!frameCornersInside(kFrame, hi, W, H)) return maxCrop
  for (let it = 0; it < 16; it++) {
    const mid = (lo + hi) * 0.5
    if (frameCornersInside(kFrame, mid, W, H)) hi = mid
    else lo = mid
  }
  return hi
}

// AE 级变形稳定器 VFX 烘焙：
// - result: 'smooth' (平滑运动) | 'noMotion' (无运动锁定)
// - method: 'position' (仅位置) | 'psr' (位置、缩放、旋转) | 'perspective' (透视) | 'subspace' (子空间变形)
// - framing: 'stabilizeOnly' (仅稳定) | 'crop' (稳定、裁切) | 'autoScale' (稳定、裁切、自动缩放) | 'synthesize' (稳定、合成边缘)
// - rollingShutter: 0..100% 卷帘快门果冻抑制
// - cropBalance: 0..100% 裁切更少 <-> 平滑更多（低值在峰值大幅晃动处自适应收敛轨迹以减少画面放大损失）
// - maxScale: 最大允许放大百分比（默认 300%，UI 可设如 125%..200%）
// - additionalScale: 附加缩放百分比（默认 100%）
// - envelopeCrop: 动态呼吸包络缩放（避免单个颠簸导致全片全程放大）
// - invert: 反向稳定（把原片抖动重新赋予已稳定合成）
export function buildStabilizer(samples, opts, p) {
  if (!samples || !samples.length) throw Error('没有跟踪数据')
  const resultMode = opts?.result || 'smooth'
  const method = opts?.method || 'psr'
  const strength = resultMode === 'noMotion' ? 100 : clamp(opts?.strength ?? 60, 0, 200)
  const framing = opts?.framing || (opts?.crop === false ? 'stabilizeOnly' : 'autoScale')
  const autoCrop = framing === 'autoScale'
  const maxScale = clamp((opts?.maxScale ?? 300) / 100, 1, 4)
  const addScale = clamp((opts?.additionalScale ?? 100) / 100, 0.25, 3)
  const rsStrength = clamp((opts?.rollingShutter ?? (method === 'subspace' ? 100 : 0)) / 100, 0, 1.5)
  const cropBalance = clamp(opts?.cropBalance ?? 100, 0, 100) / 100
  const envelopeCrop = !!opts?.envelopeCrop && autoCrop
  const invert = !!opts?.invert

  let target
  if (resultMode === 'noMotion') {
    const refF = opts?.refFrame ?? samples[0].f
    let best = samples[0], bd = Infinity
    for (const s of samples) { const d = Math.abs(s.f - refF); if (d < bd) { bd = d; best = s } }
    target = samples.map(s => ({ ...best, f: s.f }))
  } else {
    target = smoothSamples(samples, strength)
    // "裁切更少 <-> 平滑更多"：当偏离过大时柔和拉回平滑目标，防止单次剧烈甩镜把全片放大到极限
    if (cropBalance < 0.999 && strength > 0) {
      const limitX = p.width * (0.008 + 0.12 * cropBalance)
      const limitY = p.height * (0.008 + 0.12 * cropBalance)
      target = target.map((t, i) => {
        const raw = samples[i]
        const dx = raw.tx - t.tx, dy = raw.ty - t.ty
        const kx = Math.abs(dx) > limitX ? limitX / Math.abs(dx) : 1
        const ky = Math.abs(dy) > limitY ? limitY / Math.abs(dy) : 1
        const k = Math.min(kx, ky)
        if (k >= 1) return t
        const blend = (1 - k) * (1 - 0.55 * cropBalance)
        return {
          ...t,
          tx: t.tx + dx * blend,
          ty: t.ty + dy * blend,
          rot: t.rot + (raw.rot - t.rot) * blend * 0.65,
          s: t.s + (raw.s - t.s) * blend * 0.65,
        }
      })
    }
  }

  // Independent paths on either side of a hard cut prevent cross-shot drift.
  if(samples.some((s,i)=>i>0&&s.cut)){
    const boundaries=[0,...samples.flatMap((s,i)=>i&&s.cut?[i]:[]),samples.length]
    for(let j=0;j<boundaries.length-1;j++){
      const a=boundaries[j],b=boundaries[j+1]
      const subplan=buildStabilizer(samples.slice(a,b),opts,p)
      for(let i=a;i<b;i++)target[i]=subplan.targetTrajectory[i-a]
    }
  }
  const useRotScale = method !== 'position'
  const usePersp = method === 'perspective' || method === 'subspace'
  const useSubspace = method === 'subspace'

  const keys = samples.map((k, i) => {
    const t = target[i]
    let s = useRotScale ? k.s / Math.max(1e-4, t.s) : 1
    let rot = useRotScale ? k.rot - t.rot : 0
    if (invert) { s = 1 / Math.max(1e-4, s); rot = -rot }
    const a = s * Math.cos(rot), b = s * Math.sin(rot)
    let tx = k.tx - (a * t.tx - b * t.ty)
    let ty = k.ty - (b * t.tx + a * t.ty)
    if (invert) {
      const ia = Math.cos(rot) * s, ib = Math.sin(rot) * s
      tx = -(ia * (k.tx - t.tx) - ib * (k.ty - t.ty))
      ty = -(ib * (k.tx - t.tx) + ia * (k.ty - t.ty))
    }
    const perspX = strength <= 0 || !usePersp ? 0 : clamp(((k.gx || 0) - (t.gx || 0)) * (invert ? -400 : 400), -100, 100)
    const perspY = strength <= 0 || !usePersp ? 0 : clamp(((k.gy || 0) - (t.gy || 0)) * (invert ? -400 : 400), -100, 100)
    const shutter = strength <= 0 || rsStrength <= 0 ? 0 : clamp(-(k.sh || 0) * rsStrength * (invert ? -500 : 500), -150, 150)
    const subspace = strength <= 0 || !useSubspace ? 0 : clamp(((k.sw || 0) - (t.sw || 0)) * (invert ? -600 : 600), -150, 150)
    if(invert){const ix=t.tx-(a*k.tx-b*k.ty),iy=t.ty-(b*k.tx+a*k.ty);tx=ix;ty=iy}
    const key={ f: k.f, tx, ty, rot, s, perspX, perspY, shutter, subspace, crop: 1 }
    if(usePersp&&strength>0)residualWarp(k,t,key,p.width,{invert,method})
    return key
  })

  // 计算每帧所需的最小不露边放大倍率
  const W = p.width, H = p.height
  const perFrameNeed = keys.map(k => (strength > 0 ? minCropForFrame(k, W, H, maxScale) : 1))
  const peakNeed = perFrameNeed.reduce((m, v) => Math.max(m, v), 1)
  const safeStaticCrop = peakNeed<=1.00001?1:clamp(peakNeed * 1.012, 1, maxScale)

  let crop = 1
  const edgeMode = framing === 'synthesize' ? 2 : framing === 'crop' ? 1 : 0
  if (autoCrop && strength > 0) {
    crop = clamp(safeStaticCrop * addScale, 0.25, maxScale)
    if (envelopeCrop && keys.length > 2) {
      // 平滑动态包络放大：仅在剧烈抖动段落温和推近，平稳段落回落保留更广画幅
      const env = smoothSamples(keys.map((k, idx) => ({ f: k.f, tx: 0, ty: 0, rot: 0, s: perFrameNeed[idx] * 1.015 })), 65)
      let maxEnv = 1
      for (let i = 0; i < keys.length; i++) {
        const c = clamp(Math.max(perFrameNeed[i] * 1.012, env[i].s) * addScale, 1, maxScale)
        keys[i].crop = c
        if (c > maxEnv) maxEnv = c
      }
      crop = maxEnv
    } else {
      for (const k of keys) k.crop = crop
    }
  } else if (framing === 'crop' && strength > 0) {
    // "稳定、裁切"：不放大画面像素，用裁切窗口比安全内框遮住游走黑边（传给 p2.x = safeStaticCrop 供边缘模式 1 计算静态安全窗）
    crop = clamp(1 * addScale, 0.25, maxScale)
    for (const k of keys) { k.crop = crop; k.safeWindow = safeStaticCrop }
  } else {
    crop = clamp(1 * addScale, 0.25, maxScale)
    for (const k of keys) k.crop = crop
  }

  // 计算抖动高频残差衰减率供 UI 遥测展示
  const highFreqRms = arr => {
    if (arr.length < 3) return 0
    let acc = 0
    for (let i = 1; i < arr.length - 1; i++) {
      const lapX = arr[i].tx - 0.5 * (arr[i - 1].tx + arr[i + 1].tx)
      const lapY = arr[i].ty - 0.5 * (arr[i - 1].ty + arr[i + 1].ty)
      acc += lapX * lapX + lapY * lapY
    }
    return Math.sqrt(acc / (arr.length - 2))
  }
  const rawJitter = highFreqRms(samples)
  const outJitter = highFreqRms(target)
  const reduction = rawJitter > 1e-3 ? clamp((1 - outJitter / rawJitter) * 100, 0, 100) : (strength > 0 ? 100 : 0)

  return {
    result: resultMode,
    method,
    framing,
    edgeMode,
    envelopeCrop,
    safeWindow: safeStaticCrop,
    strength,
    crop,
    keys,
    targetTrajectory: target,
    start: samples[0].f,
    end: samples[samples.length - 1].f,
    clipped:autoCrop?keys.filter(k=>!containsFrame(k,k.crop,W,H)).length:0,
    telemetry: {
      rawJitter,
      outJitter,
      reduction,
    },
    summary: {
      x: rangeOf(keys, k => k.tx),
      y: rangeOf(keys, k => k.ty),
      rot: rangeOf(keys, k => k.rot / RAD),
      scale: rangeOf(keys, k => k.s * 100),
      persp: rangeOf(keys, k => Math.hypot(k.perspX || 0, k.perspY || 0)),
      shutter: rangeOf(keys, k => k.shutter || 0),
      crop,
    },
  }
}

// ---------------------------------------------------------------------------
// 浏览器层：从素材资源读取隐藏 video 元素，按合成中的位置逐帧绘制并灰度化 + 生成交互缩略帧序列。
// ---------------------------------------------------------------------------

function cancelled() {
  return Object.assign(Error('已取消分析'), { name: 'AbortError' })
}

function waitEvent(el, event, timeout, signal) {
  return new Promise((resolve, reject) => {
    let done = false
    const finish = (err) => {
      if (done) return
      done = true
      clearTimeout(timer)
      el.removeEventListener(event, ok)
      el.removeEventListener('error', bad)
      signal?.removeEventListener('abort', abort)
      if (err) reject(err); else resolve()
    }
    const ok = () => finish()
    const bad = () => finish(Error('无法解码素材画面'))
    const abort = () => finish(cancelled())
    const timer = setTimeout(() => finish(Error('读取素材超时')), timeout)
    if (signal?.aborted) return finish(cancelled())
    el.addEventListener(event, ok)
    el.addEventListener('error', bad)
    signal?.addEventListener('abort', abort)
  })
}

async function seekVideo(v, t, signal) {
  if (signal?.aborted) throw cancelled()
  if (v.readyState < 1) await waitEvent(v, 'loadedmetadata', 15000, signal)
  if (v.readyState < 2) await waitEvent(v, 'loadeddata', 15000, signal)
  const target = clamp(t, 0, Math.max(0, (v.duration || 0) - 0.001))
  if (Math.abs(v.currentTime - target) > 0.0005) {
    const done = waitEvent(v, 'seeked', 15000, signal)
    v.currentTime = target
    await done
    if (v.readyState < 2) await waitEvent(v, 'loadeddata', 15000, signal)
  }
}

function workerJob(data,signal,onProgress,transfer=false){
  return new Promise((resolve,reject)=>{
    if(signal?.aborted)return reject(cancelled())
    const worker=new Worker(new URL('tracking-worker.js',document.baseURI))
    const finish=(err,result)=>{
      signal?.removeEventListener('abort',abort)
      worker.terminate()
      if(err)reject(err);else resolve(result)
    }
    const abort=()=>finish(cancelled())
    signal?.addEventListener('abort',abort,{once:true})
    worker.onmessage=({data})=>{
      if(data.progress){onProgress?.(data.progress);return}
      finish(data.error?Error(data.error):null,data)
    }
    worker.onerror=e=>{e.preventDefault();finish(Error('分析进程异常，请缩短片段重试。'+(e.message||'')))}
    worker.onmessageerror=()=>finish(Error('无法接收分析结果，请降低分析精度重试'))
    try{worker.postMessage(data,transfer?data.frames.map(a=>a.buffer):[])}catch(e){finish(e)}
  })
}
export async function trackPairAsync(analysis,seeds,win,signal){
  const {w,h}=analysis.analysisSize
  const opts={win,poses:analysis.poses.map(({a,b,tx,ty,H})=>({a,b,tx,ty,H}))}
  const data=await workerJob({job:'pair',frames:analysis.grayFrames,w,h,seeds,opts},signal)
  return data.result
}
export async function trackFeatureAsync(analysis,seed,win,signal){
  const {w,h}=analysis.analysisSize
  const data=await workerJob({job:'point',frames:analysis.grayFrames,w,h,seed,opts:{win,refIndex:seed.ref||0,poses:analysis.poses.map(({a,b,tx,ty})=>({a,b,tx,ty}))}},signal)
  return data.result
}
const motionSurface=new WeakMap()
// Perspective-correct resampling for footage already tilted/orbited in a 3D
// composition. An affine three-corner draw is exact only at constant depth.
function projectFrame(ctx,video,info,Lw,Lh,W,H,layer){
  const w=ctx.canvas.width,h=ctx.canvas.height,srcAspect=(video.videoWidth||video.width||Lw)/(video.videoHeight||video.height||Lh)
  const extent=Math.min(1280,Math.max(w,h)*2)
  const tw=Math.max(1,Math.round(extent*Math.min(1,srcAspect))),th=Math.max(1,Math.round(extent/Math.max(1,srcAspect)))
  let tmp=motionSurface.get(ctx)
  if(!tmp){
    tmp=document.createElement('canvas').getContext('2d',{willReadFrequently:true})
    motionSurface.set(ctx,tmp)
  }
  if(tmp.canvas.width!==tw||tmp.canvas.height!==th){tmp.canvas.width=tw;tmp.canvas.height=th}
  tmp.setTransform(layer.mirrorX?-1:1,0,0,layer.mirrorY?-1:1,layer.mirrorX?tw:0,layer.mirrorY?th:0)
  tmp.drawImage(video,0,0,tw,th)
  const img=tmp.getImageData(0,0,tw,th).data,dst=ctx.createImageData(w,h),out=dst.data
  const m=inverse(info.mat),iz=info.inverseDepth
  for(let y=0;y<h;y++){
    const py=(y+.5)/h-.5,Y=py*H/info.zoom
    for(let x=0;x<w;x++){
      const px=(x+.5)/w-.5,X=px*W/info.zoom,a=(x+y*w)*4
      const depth=iz[0]*px+iz[1]*py+iz[2]
      out[a+3]=255
      if(depth<=0||depth>10)continue
      const u=((m[0]*X+m[4]*Y+m[8])/depth+m[12])/Lw+.5
      const v=((m[1]*X+m[5]*Y+m[9])/depth+m[13])/Lh+.5
      if(u<0||u>1||v<0||v>1)continue
      const fx=clamp(u*tw-.5,0,tw-1),fy=clamp(v*th-.5,0,th-1)
      const x0=fx|0,y0=fy|0,x1=Math.min(x0+1,tw-1),y1=Math.min(y0+1,th-1)
      const ix=fx-x0,iy=fy-y0,b=(y0*tw+x0)*4,c=(y0*tw+x1)*4,d=(y1-y0)*tw*4
      for(let j=0;j<3;j++)out[a+j]=((1-ix)*img[b+j]+ix*img[c+j])*(1-iy)+((1-ix)*img[b+d+j]+ix*img[c+d+j])*iy
    }
  }
  ctx.putImageData(dst,0,0)
}
export function drawMotionFrame(ctx,v,sourceProject,layer,f){
  const aw=ctx.canvas.width,ah=ctx.canvas.height,scaleX=aw/sourceProject.width,scaleY=ah/sourceProject.height
  const sc=sceneAt(sourceProject,f)
  const at=sc.map.get(layer.id)||layer,info=sc.info(at)
  const Lw = at.w > 0 ? at.w : (v.videoWidth || sourceProject.width)
  const Lh = at.h > 0 ? at.h : (v.videoHeight || sourceProject.height)
  if(Math.abs(info.mat[2])+Math.abs(info.mat[6])>1e-7||info.depth<=.01)return projectFrame(ctx,v,info,Lw,Lh,sourceProject.width,sourceProject.height,at)
  const hw = Lw / 2, hh = Lh / 2
  const a0 = info.project(-hw, -hh, 0), b0 = info.project(hw, -hh, 0), c0 = info.project(-hw, hh, 0)
  const A = [a0[0] * scaleX, a0[1] * scaleY], B = [b0[0] * scaleX, b0[1] * scaleY], C = [c0[0] * scaleX, c0[1] * scaleY]
  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = '#000000'
  ctx.fillRect(0, 0, aw, ah)
  ctx.setTransform((B[0] - A[0]) / Lw, (B[1] - A[1]) / Lw, (C[0] - A[0]) / Lh, (C[1] - A[1]) / Lh, A[0], A[1])
  if(at.mirrorX||at.mirrorY){
    ctx.translate(at.mirrorX?Lw:0,at.mirrorY?Lh:0)
    ctx.scale(at.mirrorX?-1:1,at.mirrorY?-1:1)
  }
  ctx.drawImage(v, 0, 0, Lw, Lh)
  ctx.restore()
}
export async function analyzeVideoMotion(opts) {
  const { p, layer, signal, onProgress, detailed = false } = opts
  if (!layer || layer.type !== 'video') throw Error('只能分析视频图层')
  const { resources } = await import('./media.mjs')
  const res = resources.get(layer.asset)
  if (!res || !res.url) throw Error('素材尚未加载，无法分析')
  const start = clamp(Math.round(opts.start ?? 0), 0, p.frames - 1)
  const end = clamp(Math.round(opts.end ?? p.frames - 1), start, p.frames - 1)
  const cacheKey = opts.plane?'':motionCacheKey(p, layer, start, end, detailed,opts)
  if (opts.useCache && cacheKey) {
    const hit = getCachedAnalysis(cacheKey)
    if (hit) return hit
  }

  const span = end - start + 1
  if(span<2)throw Error('至少需要连续的两帧画面，请扩大分析范围')
  const longest=clamp(opts.analysisWidth??(detailed?640:400),96,960)
  const scale=Math.min(longest/Math.max(p.width,p.height),Math.max(.02,Math.sqrt(132000000/(p.width*p.height*Math.min(1800,span)))))
  const aw=Math.max(48,Math.round(p.width*scale)),ah=Math.max(36,Math.round(p.height*scale))
  const maxSamples=opts.maxSamples??Math.min(1800,Math.floor(145000000/(aw*ah)))
  if(opts.plane&&(span>maxSamples||span*aw*ah>150000000))throw Error('逐帧分析最多可取 '+maxSamples+' 帧，请先缩短分析范围或使用工作区')
  const step = Math.max(1, Math.ceil(span / maxSamples))
  const frames = []
  for (let f = start; f <= end; f += step) frames.push(f)
  if (frames[frames.length - 1] !== end) frames.push(end)

  const scaleX = aw / p.width
  const scaleY = ah / p.height
  const canvas = document.createElement('canvas')
  canvas.width = aw; canvas.height = ah
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const v = document.createElement('video')
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'
  v.src = res.url
  try {
    v.load?.()
    if (v.readyState < 2) await waitEvent(v, 'loadeddata', 18000, signal)
    const sourceProject=opts.flatten&&layer.three?{...p,layers:p.layers.map(l=>l.id===layer.id?{...l,three:false}:l)}:p
    let grayFrames = []
    const frameThumbs = [],stamps=[]
    const thumbStride = 1
    let firstImage = null
    for (let i = 0; i < frames.length; i++) {
      if (signal?.aborted) throw cancelled()
      const f = frames[i]
      const mid = .0005
      await seekVideo(v, sourceTime(p, layer, f) + mid, signal)
      drawMotionFrame(ctx,v,sourceProject,layer,f)
      stamps.push(videoStamp(v))
      const img = ctx.getImageData(0, 0, aw, ah).data
      const gray = new Uint8ClampedArray(aw * ah)
      for (let k = 0, pk = 0; k < gray.length; k++, pk += 4) gray[k] = img[pk] * 0.2126 + img[pk + 1] * 0.7152 + img[pk + 2] * 0.0722
      grayFrames.push(gray)
      if(opts.plane){
        onProgress?.({index:i+1,total:frames.length,phase:'decode',frame:i})
        if(i%8===7)await new Promise(r=>setTimeout(r,0))
        continue
      }
      if (i === 0) firstImage = new ImageData(new Uint8ClampedArray(img), aw, ah)
      if (i % thumbStride === 0 || i === frames.length - 1) {
        try { frameThumbs[i] = canvas.toDataURL('image/jpeg', 0.72) } catch {}
      }
      onProgress?.({ index: i + 1, total: frames.length, phase: 'decode' })
      if(i%8===7)await new Promise(r => setTimeout(r, 0))
    }
    if(opts.plane){
      const data=await workerJob({job:'plane',frames:grayFrames,w:aw,h:ah,opts:{...opts.plane,detailed}},signal,onProgress,true)
      return {rows:data.result,width:aw,height:ah}
    }
    onProgress?.({phase:'flow',index:0,total:frames.length})
    const data=await workerJob({job:'flow',frames:grayFrames,w:aw,h:ah,opts:{detailed,exclude:opts.exclude,focalMm:opts.focalMm||35,estimateFocal:opts.estimateFocal}},signal,onProgress,true)
    const tracked=data.result
    grayFrames=data.frames
    if (frames.length > 1 && tracked.stats.validTransitions === 0) throw Error('未能跟踪到足够的画面特征，请换一段纹理更丰富的视频')
    const samples = posesToSamples(tracked.poses, frames, scaleX, scaleY, p.width, p.height)
    let previewUrl = '', frameUrl = ''
    try {
      const pc = document.createElement('canvas')
      pc.width = aw; pc.height = ah
      const pg = pc.getContext('2d')
      if (firstImage) pg.putImageData(firstImage, 0, 0)
      else { pg.fillStyle = '#000000'; pg.fillRect(0, 0, aw, ah) }
      try { frameUrl = pc.toDataURL('image/jpeg', 0.86) } catch {}
      const last = tracked.poses[tracked.poses.length - 1]
      const dotR = Math.max(1.4, aw / 240), lw = Math.max(1, aw / 320)
      pg.lineWidth = lw
      for (const pt of tracked.firstPoints) {
        if (pt.foreground) continue
        const ex = last.a * pt.x - last.b * pt.y + last.tx, ey = last.b * pt.x + last.a * pt.y + last.ty
        pg.strokeStyle = 'rgba(245,165,36,.62)'
        pg.beginPath(); pg.moveTo(pt.x, pt.y); pg.lineTo(ex, ey); pg.stroke()
        pg.fillStyle = '#f5a524'; pg.beginPath(); pg.arc(pt.x, pt.y, dotR, 0, Math.PI * 2); pg.fill()
        pg.fillStyle = '#7fb0e8'; pg.beginPath(); pg.arc(ex, ey, dotR, 0, Math.PI * 2); pg.fill()
      }
      previewUrl = pc.toDataURL('image/jpeg', 0.82)
    } catch {}
    // On constrained machines allow missing JPEG thumbnails without losing the solve.
    let lastThumb = frameUrl
    for (let i = 0; i < frames.length; i++) {
      if (frameThumbs[i]) lastThumb = frameThumbs[i]
      else frameThumbs[i] = lastThumb
    }
    const result = {
      cacheKey,
      start, end, frameNumbers: frames, samples,stamps,
      stats: {
        frames: span, samples: frames.length, step,
        avgPoints: tracked.stats.avgPoints, avgInliers: tracked.stats.avgInliers,
        validTransitions: tracked.stats.validTransitions,
        solveError: tracked.stats.solveError / Math.max(1e-4, scaleX),
        detailed,
      },
      frameUrl, previewUrl, frameThumbs, previewSize: [aw, ah],
      firstPoints: tracked.firstPoints,
      cloud: tracked.cloud,structure:tracked.structure,cuts:tracked.cuts,
      planes: tracked.planes,
      poses: tracked.poses,
      grayFrames, analysisSize: { w: aw, h: ah, scaleX, scaleY },
    }
    if (cacheKey) setCachedAnalysis(cacheKey, result)
    return result
  } finally {
    try { v.pause?.(); v.removeAttribute('src'); v.load?.() } catch {}
  }
}
