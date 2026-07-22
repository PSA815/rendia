/* ==========================================================================
   Rendia · Gráficos SVG a medida (sin dependencias)
   Todos los gráficos son responsive, accesibles por teclado y ofrecen
   alternativa en tabla de datos.
   ========================================================================== */

const Charts = (() => {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  };
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const nf = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
  const eur = v => {
    const a = Math.abs(v);
    if (a >= 1000000) return (v / 1000000).toFixed(a >= 10000000 ? 0 : 1).replace('.', ',') + ' M€';
    if (a >= 1000) return (v / 1000).toFixed(a >= 10000 ? 0 : 1).replace('.', ',') + 'k€';
    return nf.format(Math.round(v)) + ' €';
  };
  const eurFull = v => new Intl.NumberFormat('es-ES', {
    style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always'
  }).format(v);

  function niceTicks(min, max, count = 5) {
    if (min === max) { min -= 1; max += 1; }
    const span = max - min;
    const raw = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const norm = raw / mag;
    const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
    const start = Math.floor(min / step) * step;
    const ticks = [];
    for (let v = start; v <= max + step * 0.5; v += step) ticks.push(v);
    return ticks;
  }

  function monthLabel(t) {
    if (t === 0) return 'Inicio';
    if (t % 12 === 0) return `Año ${t / 12}`;
    return `Mes ${t}`;
  }

  /* ======================================================================
     LINE CHART · evolución del beneficio acumulado
     series: [{id, label, color, dash, values:[], band:{p10,p90}|null}]
     ====================================================================== */
  function line(host, series, opts = {}) {
    host.innerHTML = '';
    if (!series.length) return emptyState(host, 'Activa al menos un método para ver la proyección.');

    const W = host.clientWidth || 800;
    const H = opts.height || 380;
    const m = { t: 18, r: 18, b: 34, l: 62 };
    const iw = Math.max(10, W - m.l - m.r), ih = H - m.t - m.b;
    const n = series[0].values.length - 1;

    // El dominio lo fijan las medianas. La banda puede ensancharlo, pero sólo
    // hasta un 60 % extra: si no, un percentil 90 disparado aplasta el resto.
    let min = Infinity, max = -Infinity;
    series.forEach(s => s.values.forEach(v => { if (v < min) min = v; if (v > max) max = v; }));
    if (min > 0) min = 0;
    const span = (max - min) || 1;
    series.forEach(s => {
      if (!s.band) return;
      s.band.hi.forEach(v => { if (v > max) max = Math.min(v, max + span * 0.45); });
      s.band.lo.forEach(v => { if (v < min) min = Math.max(v, min - span * 0.45); });
    });
    max += (max - min) * 0.08 || 1;

    const ticks = niceTicks(min, max, 5);
    const yMin = Math.min(min, ticks[0]), yMax = Math.max(max, ticks[ticks.length - 1]);
    const X = t => m.l + (t / Math.max(1, n)) * iw;
    const Y = v => m.t + ih - ((v - yMin) / (yMax - yMin)) * ih;

    const svg = el('svg', {
      viewBox: `0 0 ${W} ${H}`, width: '100%', height: H,
      role: 'img', class: 'chart chart--line',
      'aria-label': opts.ariaLabel || 'Evolución del beneficio acumulado por método'
    });

    // Recorte del área de trazado: nada se dibuja fuera de los ejes
    const clipId = 'clip-' + Math.random().toString(36).slice(2, 8);
    const defs = el('defs');
    const cp = el('clipPath', { id: clipId });
    cp.appendChild(el('rect', { x: m.l, y: m.t - 4, width: iw, height: ih + 8 }));
    defs.appendChild(cp);
    svg.appendChild(defs);
    const plot = el('g', { 'clip-path': `url(#${clipId})` });

    // Rejilla + eje Y
    ticks.forEach(v => {
      svg.appendChild(el('line', { x1: m.l, x2: m.l + iw, y1: Y(v), y2: Y(v), class: v === 0 ? 'grid grid--zero' : 'grid' }));
      const tx = el('text', { x: m.l - 10, y: Y(v) + 4, class: 'axis-label', 'text-anchor': 'end' });
      tx.textContent = eur(v);
      svg.appendChild(tx);
    });

    // Eje X
    const stepX = n <= 24 ? 6 : n <= 60 ? 12 : 24;
    for (let t = 0; t <= n; t += stepX) {
      const tx = el('text', { x: X(t), y: H - 10, class: 'axis-label', 'text-anchor': 'middle' });
      tx.textContent = t === 0 ? '0' : `${t / 12 % 1 === 0 ? t / 12 + ' a' : t + ' m'}`;
      svg.appendChild(tx);
    }

    // Banda intercuartílica del método destacado: la mitad central de los escenarios
    series.forEach(s => {
      if (!s.band) return;
      let d = `M ${X(0)} ${Y(s.band.hi[0])}`;
      for (let t = 1; t <= n; t++) d += ` L ${X(t)} ${Y(s.band.hi[t])}`;
      for (let t = n; t >= 0; t--) d += ` L ${X(t)} ${Y(s.band.lo[t])}`;
      d += ' Z';
      plot.appendChild(el('path', { d, fill: s.color, opacity: 0.18, class: 'band' }));
      [s.band.lo, s.band.hi].forEach(edge => {
        let e = `M ${X(0)} ${Y(edge[0])}`;
        for (let t = 1; t <= n; t++) e += ` L ${X(t)} ${Y(edge[t])}`;
        plot.appendChild(el('path', {
          d: e, fill: 'none', stroke: s.color, 'stroke-width': 1.2,
          'stroke-dasharray': '2 4', opacity: 0.8
        }));
      });
    });

    // Líneas · la serie destacada se pinta la última para quedar por encima
    const paths = [];
    [...series].sort((a, b) => (a.emphasis ? 1 : 0) - (b.emphasis ? 1 : 0)).forEach(s => {
      let d = `M ${X(0)} ${Y(s.values[0])}`;
      for (let t = 1; t <= n; t++) d += ` L ${X(t)} ${Y(s.values[t])}`;
      const p = el('path', {
        d, fill: 'none', stroke: s.color, 'stroke-width': s.emphasis ? 3 : 2,
        'stroke-linejoin': 'round', 'stroke-linecap': 'round', class: 'series-line',
        opacity: s.dim ? 0.28 : 1
      });
      if (s.dash && s.dash !== 'none') p.setAttribute('stroke-dasharray', s.dash);
      if (!reduceMotion()) {
        const len = 2600;
        p.style.strokeDasharray = s.dash && s.dash !== 'none' ? s.dash : `${len}`;
        if (!s.dash || s.dash === 'none') {
          p.style.strokeDashoffset = len;
          requestAnimationFrame(() => {
            p.style.transition = 'stroke-dashoffset 900ms cubic-bezier(.22,1,.36,1)';
            p.style.strokeDashoffset = '0';
          });
        }
      }
      plot.appendChild(p);
      paths.push({ s, p });
    });
    svg.appendChild(plot);

    // Interacción: crosshair + tooltip
    const cross = el('line', { class: 'crosshair', y1: m.t, y2: m.t + ih, x1: m.l, x2: m.l });
    cross.style.opacity = '0';
    svg.appendChild(cross);
    const dots = series.map(s => {
      const c = el('circle', { r: 4.5, fill: 'var(--surface)', stroke: s.color, 'stroke-width': 2.5, class: 'dot', cx: m.l, cy: m.t });
      c.style.opacity = '0';
      svg.appendChild(c); return c;
    });

    host.appendChild(svg);
    const tip = document.createElement('div');
    tip.className = 'chart-tip';
    tip.setAttribute('role', 'status');
    tip.setAttribute('aria-live', 'polite');
    host.appendChild(tip);

    function show(t) {
      t = Math.round(Math.max(0, Math.min(n, t)));
      cross.setAttribute('x1', X(t)); cross.setAttribute('x2', X(t));
      cross.style.opacity = '1';
      series.forEach((s, i) => {
        dots[i].setAttribute('cx', X(t)); dots[i].setAttribute('cy', Y(s.values[t]));
        dots[i].style.opacity = s.dim ? 0.3 : 1;
      });
      const rows = [...series]
        .map(s => ({ s, v: s.values[t] }))
        .sort((a, b) => b.v - a.v)
        .map(r => `<div class="tip-row"><span class="tip-key"><i style="background:${r.s.color}"></i>${r.s.label}</span><b>${eurFull(r.v)}</b></div>`)
        .join('');
      tip.innerHTML = `<div class="tip-head">${monthLabel(t)}</div>${rows}`;
      tip.classList.add('is-visible');
      const px = X(t) / W * host.clientWidth;
      tip.style.left = Math.min(host.clientWidth - tip.offsetWidth - 8, Math.max(8, px + 16)) + 'px';
    }
    function hide() {
      tip.classList.remove('is-visible');
      cross.style.opacity = '0';
      dots.forEach(d => d.style.opacity = '0');
    }

    const toT = clientX => {
      const r = svg.getBoundingClientRect();
      return ((clientX - r.left) / r.width * W - m.l) / iw * n;
    };
    svg.addEventListener('pointermove', e => show(toT(e.clientX)));
    svg.addEventListener('pointerleave', hide);

    // Teclado: flechas recorren el eje temporal
    svg.setAttribute('tabindex', '0');
    let kt = n;
    svg.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight') { kt = Math.min(n, kt + 1); show(kt); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { kt = Math.max(0, kt - 1); show(kt); e.preventDefault(); }
      if (e.key === 'Home') { kt = 0; show(kt); e.preventDefault(); }
      if (e.key === 'End') { kt = n; show(kt); e.preventDefault(); }
      if (e.key === 'Escape') hide();
    });
    svg.addEventListener('focus', () => show(kt));
    svg.addEventListener('blur', hide);
  }

  /* ======================================================================
     BAR CHART horizontal · comparación de una magnitud
     ====================================================================== */
  function bars(host, data, opts = {}) {
    host.innerHTML = '';
    if (!data.length) return emptyState(host, 'Sin datos que comparar.');

    const rowH = 38, W = host.clientWidth || 600;
    const m = { t: 6, r: 96, b: 24, l: 132 };
    const H = m.t + m.b + data.length * rowH;
    const iw = Math.max(20, W - m.l - m.r);
    const maxV = Math.max(...data.map(d => Math.abs(d.value)), 1);
    const hasNeg = data.some(d => d.value < 0);
    const zeroX = hasNeg ? m.l + iw * 0.25 : m.l;
    const scale = hasNeg ? iw * 0.75 / maxV : iw / maxV;

    const svg = el('svg', {
      viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, role: 'img', class: 'chart chart--bars',
      'aria-label': opts.ariaLabel || 'Comparación por método'
    });

    if (hasNeg) svg.appendChild(el('line', { x1: zeroX, x2: zeroX, y1: m.t, y2: H - m.b, class: 'grid grid--zero' }));

    data.forEach((d, i) => {
      const y = m.t + i * rowH;
      const w = Math.abs(d.value) * scale;
      const x = d.value < 0 ? zeroX - w : zeroX;

      const lbl = el('text', { x: m.l - 12, y: y + rowH / 2 + 4, class: 'axis-label axis-label--strong', 'text-anchor': 'end' });
      lbl.textContent = d.label;
      svg.appendChild(lbl);

      const track = el('rect', { x: zeroX, y: y + 8, width: Math.max(1, w), height: rowH - 18, rx: 5, fill: d.color, opacity: 0.9 });
      if (!reduceMotion()) {
        track.setAttribute('width', 1);
        requestAnimationFrame(() => {
          track.style.transition = `width 600ms cubic-bezier(.22,1,.36,1) ${i * 45}ms, x 600ms cubic-bezier(.22,1,.36,1) ${i * 45}ms`;
          track.setAttribute('width', Math.max(1, w)); track.setAttribute('x', x);
        });
      } else { track.setAttribute('x', x); }
      const title = el('title'); title.textContent = `${d.label}: ${eurFull(d.value)}`;
      track.appendChild(title);
      svg.appendChild(track);

      const val = el('text', { x: (d.value < 0 ? zeroX - w : zeroX + w) + (d.value < 0 ? -8 : 8), y: y + rowH / 2 + 4, class: 'bar-value', 'text-anchor': d.value < 0 ? 'end' : 'start' });
      val.textContent = d.format ? d.format(d.value) : eur(d.value);
      svg.appendChild(val);
    });

    host.appendChild(svg);
  }

  /* ======================================================================
     RADAR · perfil multidimensional (máx. 3 series recomendadas)
     ====================================================================== */
  function radar(host, series, axes, opts = {}) {
    host.innerHTML = '';
    if (!series.length) return emptyState(host, 'Sin datos.');

    const W = host.clientWidth || 420;
    const H = opts.height || 340;
    const cx = W / 2, cy = H / 2 + 4;
    const R = Math.min(W, H) / 2 - 52;
    const k = axes.length;
    const ang = i => (Math.PI * 2 * i) / k - Math.PI / 2;
    const pt = (i, v) => [cx + Math.cos(ang(i)) * R * (v / 100), cy + Math.sin(ang(i)) * R * (v / 100)];

    const svg = el('svg', {
      viewBox: `0 0 ${W} ${H}`, width: '100%', height: H, role: 'img', class: 'chart chart--radar',
      'aria-label': opts.ariaLabel || 'Perfil comparado por dimensiones'
    });

    [25, 50, 75, 100].forEach(lvl => {
      const pts = axes.map((_, i) => pt(i, lvl).join(',')).join(' ');
      svg.appendChild(el('polygon', { points: pts, class: 'radar-grid' }));
    });
    axes.forEach((a, i) => {
      const [x, y] = pt(i, 100);
      svg.appendChild(el('line', { x1: cx, y1: cy, x2: x, y2: y, class: 'radar-spoke' }));
      const [lx, ly] = pt(i, 124);
      const t = el('text', {
        x: lx, y: ly + 4, class: 'axis-label',
        'text-anchor': Math.abs(lx - cx) < 6 ? 'middle' : lx > cx ? 'start' : 'end'
      });
      t.textContent = a;
      svg.appendChild(t);
    });

    series.forEach((s, si) => {
      const pts = axes.map((a, i) => pt(i, Math.max(2, s.values[a] ?? 0)).join(' ')).join(' L ');
      const d = `M ${pts} Z`;
      svg.appendChild(el('path', { d, fill: s.color, 'fill-opacity': 0.16, stroke: s.color, 'stroke-width': 2, 'stroke-dasharray': s.dash && s.dash !== 'none' ? s.dash : '', class: 'radar-shape', style: reduceMotion() ? '' : `animation: radarIn 520ms cubic-bezier(.22,1,.36,1) ${si * 90}ms both` }));
      axes.forEach((a, i) => {
        const [x, y] = pt(i, Math.max(2, s.values[a] ?? 0));
        const c = el('circle', { cx: x, cy: y, r: 3, fill: s.color });
        const ti = el('title'); ti.textContent = `${s.label} · ${a}: ${Math.round(s.values[a] ?? 0)}/100`;
        c.appendChild(ti); svg.appendChild(c);
      });
    });

    host.appendChild(svg);
  }

  /* ======================================================================
     SPARKLINE · miniatura en tabla
     ====================================================================== */
  function sparkline(values, color, w = 88, h = 26) {
    const min = Math.min(...values), max = Math.max(...values);
    const span = max - min || 1;
    const X = i => (i / (values.length - 1)) * (w - 2) + 1;
    const Y = v => h - 2 - ((v - min) / span) * (h - 4);
    let d = `M ${X(0)} ${Y(values[0])}`;
    for (let i = 1; i < values.length; i++) d += ` L ${X(i)} ${Y(values[i])}`;
    return `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true" class="spark"><path d="${d}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  }

  function emptyState(host, msg) {
    const d = document.createElement('div');
    d.className = 'chart-empty';
    d.innerHTML = `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 3v18h18"/><path d="M7 15l4-5 3 3 5-7"/></svg><p>${msg}</p>`;
    host.appendChild(d);
  }

  return { line, bars, radar, sparkline, eur, eurFull, monthLabel };
})();
