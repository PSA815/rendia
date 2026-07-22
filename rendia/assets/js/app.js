/* ==========================================================================
   Rendia · Aplicación
   Estado → simulación → render. Todo cliente, sin build.
   ========================================================================== */

(() => {
  'use strict';

  const $ = s => document.querySelector(s);
  const { METHODS, runAll } = Engine;
  const { eur, eurFull, sparkline } = Charts;

  const nfPct = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
  const nfNum = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });

  /* ---------------------------------------------------------------- Estado */
  const DEFAULTS = {};
  METHODS.forEach(m => {
    DEFAULTS[m.id] = Object.fromEntries(m.params.map(p => [p.k, p.v]));
  });

  const state = {
    values: structuredClone(DEFAULTS),
    active: new Set(['afiliados', 'dividendos', 'inmobiliario', 'infoproducto']),
    hidden: new Set(),            // ocultos sólo en el gráfico (leyenda)
    selected: 'afiliados',
    months: 120,
    inflation: 2.5,
    runs: 300,
    real: true,
    seed: 7,
    metric: 'profit',
    sort: { key: 'final', dir: 'desc' }
  };

  let results = [];

  /* ------------------------------------------------------------- Utilidades */
  const methodById = id => METHODS.find(m => m.id === id);
  const yearsLabel = m => m % 12 === 0 ? `${m / 12} año${m / 12 === 1 ? '' : 's'}` : `${m} meses`;

  function formatParam(p, v) {
    if (p.bool) return v ? 'Sí' : 'No';
    if (p.step >= 1) return new Intl.NumberFormat('es-ES').format(v);
    return nfNum.format(v);
  }

  /* --------------------------------------------------------- Panel métodos */
  function renderMethodList() {
    const ul = $('#methodList');
    ul.innerHTML = '';
    METHODS.forEach(m => {
      const li = document.createElement('li');
      const on = state.active.has(m.id);
      const res = results.find(r => r.id === m.id);

      const item = document.createElement('div');
      item.className = 'method-item' + (state.selected === m.id ? ' is-selected' : '') + (on ? '' : ' is-off');
      item.style.setProperty('--m-color', m.color);

      item.innerHTML = `
        <span class="method-item__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><use href="#i-${m.icon}"/></svg>
        </span>
        <button type="button" class="method-item__body" style="background:none;border:0;padding:0;cursor:pointer;text-align:left">
          <span class="method-item__name">${m.name}</span>
          <span class="method-item__meta">${on && res ? eur(res.final) + ' · ' + m.tag : m.tag}</span>
        </button>
        <button type="button" class="method-item__toggle" aria-pressed="${on}" aria-label="${on ? 'Desactivar' : 'Activar'} ${m.name}"></button>
      `;

      item.querySelector('.method-item__body').addEventListener('click', () => {
        state.selected = m.id;
        if (!state.active.has(m.id)) { state.active.add(m.id); simulate(); }
        else { renderMethodList(); renderParams(); renderCharts(); }
      });
      item.querySelector('.method-item__toggle').addEventListener('click', () => {
        if (state.active.has(m.id)) {
          if (state.active.size === 1) return;      // siempre al menos uno
          state.active.delete(m.id);
        } else {
          state.active.add(m.id);
          state.selected = m.id;
        }
        simulate();
      });

      li.appendChild(item);
      ul.appendChild(li);
    });
    $('#activeCount').textContent = state.active.size;
  }

  /* ------------------------------------------------------- Panel parámetros */
  function renderParams() {
    const m = methodById(state.selected);
    const host = $('#paramPanel');
    host.style.setProperty('--m-color', m.color);
    host.innerHTML = `
      <p class="params__desc">${m.desc}</p>
      <p class="params__note">${m.note}</p>
      <div id="paramFields"></div>
    `;
    const fields = host.querySelector('#paramFields');

    m.params.forEach(p => {
      const v = state.values[m.id][p.k];
      const row = document.createElement('div');
      row.className = 'param';
      const id = `p-${m.id}-${p.k}`;

      if (p.bool) {
        row.innerHTML = `
          <label class="switch" style="min-height:auto">
            <input type="checkbox" id="${id}" ${v ? 'checked' : ''}>
            <span class="switch__track" aria-hidden="true"><span class="switch__thumb"></span></span>
            <span class="switch__label">${p.label}${p.help ? `<span class="switch__hint">${p.help}</span>` : ''}</span>
          </label>`;
        row.querySelector('input').addEventListener('change', e => {
          state.values[m.id][p.k] = e.target.checked ? 1 : 0;
          simulate();
        });
      } else {
        row.innerHTML = `
          <div class="param__top">
            <label class="param__label" for="${id}">${p.label}</label>
            <span class="param__value">
              <input type="number" id="${id}-num" value="${v}" min="${p.min}" max="${p.max}" step="${p.step}"
                     aria-label="${p.label} en ${p.u}" inputmode="decimal">
              <span class="param__unit">${p.u}</span>
            </span>
          </div>
          <input type="range" id="${id}" min="${p.min}" max="${p.max}" step="${p.step}" value="${v}"
                 aria-label="${p.label}">
          ${p.help ? `<p class="param__help">${p.help}</p>` : ''}
        `;
        const range = row.querySelector('input[type="range"]');
        const num = row.querySelector('input[type="number"]');
        const commit = (val, syncRange, syncNum) => {
          const clamped = Math.min(p.max, Math.max(p.min, Number(val) || 0));
          state.values[m.id][p.k] = clamped;
          if (syncRange) range.value = clamped;
          if (syncNum) num.value = clamped;
          scheduleSimulate();
        };
        range.addEventListener('input', e => commit(e.target.value, false, true));
        num.addEventListener('change', e => commit(e.target.value, true, true));
      }
      fields.appendChild(row);
    });
  }

  /* -------------------------------------------------------------- KPIs */
  function renderKpis() {
    const r = results.find(x => x.id === state.selected) || results[0];
    const host = $('#kpiStrip');
    if (!r) { host.innerHTML = ''; return; }

    const sign = v => v >= 0 ? 'kpi--pos' : 'kpi--neg';
    const cards = [
      {
        label: `Beneficio a ${yearsLabel(state.months)}`,
        value: eurFull(r.final),
        sub: `Rango probable ${eur(r.finalP10)} — ${eur(r.finalP90)}`,
        cls: sign(r.final)
      },
      {
        label: 'Ingreso pasivo mensual',
        value: eurFull(r.passiveMonthly),
        sub: 'Media neta del último año',
        cls: ''
      },
      {
        label: 'ROI sobre el capital',
        value: `${nfPct.format(r.roi)} %`,
        sub: `${eur(r.deployed)} comprometidos (${eur(r.invested)} de tu bolsillo + ${eur(r.spent)} de gastos)`,
        cls: sign(r.roi)
      },
      {
        label: 'Rentabilidad por hora',
        value: r.perHour === null || !isFinite(r.perHour) ? '—' : eurFull(r.perHour) + '/h',
        sub: `${nfNum.format(r.hours)} h/mes de dedicación`,
        cls: r.perHour === null ? '' : sign(r.perHour)
      },
      {
        label: 'Riesgo de perder dinero',
        value: `${nfPct.format(r.lossProb)} %`,
        sub: `Caída máxima mediana ${nfPct.format(r.maxDD)} %`,
        cls: r.lossProb > 25 ? 'kpi--neg' : ''
      }
    ];

    host.innerHTML = cards.map(c => `
      <div class="kpi ${c.cls}">
        <p class="kpi__label"><span style="width:8px;height:8px;border-radius:2px;background:${r.method.color};display:inline-block"></span>${c.label}</p>
        <p class="kpi__value">${c.value}</p>
        <p class="kpi__sub">${c.sub}</p>
      </div>`).join('');
  }

  /* ------------------------------------------------------------ Gráficos */
  function renderCharts() {
    const visible = results.filter(r => !state.hidden.has(r.id));

    /* Línea principal */
    const series = visible.map(r => ({
      id: r.id,
      label: r.method.short,
      color: r.method.color,
      dash: r.method.dash,
      emphasis: r.id === state.selected,
      dim: results.length > 1 && r.id !== state.selected && state.metric === 'profit' && false,
      values: state.metric === 'profit' ? r.band.p50 : cumulativeIncome(r),
      band: r.id === state.selected && state.metric === 'profit'
        ? { lo: r.band.p25, hi: r.band.p75 }
        : null
    }));
    Charts.line($('#chartMain'), series, {
      height: window.innerWidth < 720 ? 300 : 400,
      ariaLabel: state.metric === 'profit'
        ? 'Evolución del patrimonio neto acumulado de cada método a lo largo del horizonte'
        : 'Evolución del ingreso mensual neto de cada método'
    });

    /* Leyenda interactiva */
    const legend = $('#legendMain');
    legend.innerHTML = '';
    results.forEach(r => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'legend__btn' + (r.id === state.selected ? ' is-focus' : '');
      b.style.setProperty('--l-color', r.method.color);
      b.setAttribute('aria-pressed', String(!state.hidden.has(r.id)));
      b.innerHTML = `<span class="legend__swatch" aria-hidden="true"></span>${r.method.short}`;
      b.addEventListener('click', () => {
        if (state.hidden.has(r.id)) state.hidden.delete(r.id);
        else if (results.length - state.hidden.size > 1) state.hidden.add(r.id);
        renderCharts();
      });
      li.appendChild(b);
      legend.appendChild(li);
    });

    /* Barras */
    Charts.bars($('#chartBars'), results.map(r => ({
      label: r.method.short, value: r.final, color: r.method.color
    })), { ariaLabel: 'Beneficio neto final por método' });

    /* Radar: top 3 */
    const axes = ['Rentabilidad', 'Seguridad', 'Pasividad', 'Liquidez', 'Escalabilidad', 'Baja barrera'];
    Charts.radar($('#chartRadar'), results.slice(0, 3).map(r => ({
      label: r.method.short, color: r.method.color, dash: r.method.dash, values: r.axes
    })), axes, { height: 330, ariaLabel: 'Perfil comparado de los tres métodos más rentables' });
  }

  function cumulativeIncome(r) {
    // Media móvil de 3 meses del ingreso neto, para una lectura menos ruidosa
    const s = r.monthlySeries, out = new Array(s.length).fill(0);
    for (let i = 0; i < s.length; i++) {
      const a = Math.max(0, i - 2);
      let sum = 0; for (let j = a; j <= i; j++) sum += s[j];
      out[i] = sum / (i - a + 1);
    }
    return out;
  }

  /* --------------------------------------------------------- Lectura auto */
  function renderInsight() {
    const host = $('#insightCard');
    if (results.length < 1) { host.innerHTML = ''; return; }

    const best = results[0];
    const second = results[1];
    const hourly = [...results]
      .filter(r => r.perHour !== null && isFinite(r.perHour))
      .sort((a, b) => b.perHour - a.perHour);
    const byHour = hourly[0], leastHourly = hourly[hourly.length - 1];
    const safest = [...results].sort((a, b) => a.lossProb - b.lossProb || b.final - a.final)[0];
    const fastest = [...results].filter(r => r.breakeven !== null).sort((a, b) => a.breakeven - b.breakeven)[0];

    const diff = second ? best.final - second.final : 0;
    const items = [];

    if (second) {
      const nexo = best.hours > second.hours
        ? `pero exige ${nfNum.format(best.hours)} h/mes frente a ${nfNum.format(second.hours)} h/mes`
        : best.hours < second.hours
          ? `y además te ocupa menos: ${nfNum.format(best.hours)} h/mes frente a ${nfNum.format(second.hours)} h/mes`
          : `con la misma dedicación, ${nfNum.format(best.hours)} h/mes`;
      items.push(`<b>${best.method.name}</b> supera a ${second.method.name} por ${eurFull(diff)} al cabo de ${yearsLabel(state.months)}, ${nexo}.`);
    }
    if (byHour && leastHourly && byHour !== leastHourly) {
      items.push(`Por cada hora que le dedicas, <b>${byHour.method.name}</b> es el que mejor paga: ${eurFull(byHour.perHour)}/hora, frente a ${eurFull(leastHourly.perHour)}/hora de ${leastHourly.method.name}.`);
    }
    items.push(`El más estable es <b>${safest.method.name}</b>, con un ${nfPct.format(safest.lossProb)} % de escenarios en pérdidas. ${best.lossProb > safest.lossProb + 8 ? `El ganador asume bastante más riesgo: ${nfPct.format(best.lossProb)} %.` : 'El ganador no asume un riesgo mucho mayor.'}`);
    if (fastest) {
      const cuando = fastest.breakeven < 12
        ? 'en menos de un año'
        : `en ${nfNum.format(fastest.breakeven / 12)} años`;
      items.push(`<b>${fastest.method.name}</b> es el primero en recuperar todo lo aportado: mes ${fastest.breakeven}, ${cuando}.`);
    }
    items.push(`En el peor decil, <b>${best.method.short}</b> se queda en ${eur(best.finalP10)}; en el mejor, alcanza ${eur(best.finalP90)}. Esa horquilla es el precio de la incertidumbre.`);

    host.innerHTML = `
      <p class="insight__title">
        <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><use href="#i-info"/></svg>
        Lectura de la simulación
      </p>
      <p class="insight__lead">Con tus supuestos, el método más rentable a ${yearsLabel(state.months)} es <b>${best.method.name}</b>, con un beneficio neto mediano de ${eurFull(best.final)}.</p>
      <ul class="insight__list">
        ${items.map(t => `<li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><use href="#i-check"/></svg><span>${t}</span></li>`).join('')}
      </ul>`;
  }

  /* ------------------------------------------------------------- Ranking */
  // Todos los comparadores ordenan de menor a mayor; "desc" simplemente invierte.
  const SORTERS = {
    rank: (a, b) => a.final - b.final,
    name: (a, b) => a.method.name.localeCompare(b.method.name, 'es'),
    final: (a, b) => a.final - b.final,
    roi: (a, b) => a.roi - b.roi,
    passive: (a, b) => a.passiveMonthly - b.passiveMonthly,
    be: (a, b) => (a.breakeven ?? 9e9) - (b.breakeven ?? 9e9),
    hours: (a, b) => a.hours - b.hours,
    perhour: (a, b) => (a.perHour ?? -9e9) - (b.perHour ?? -9e9),
    loss: (a, b) => a.lossProb - b.lossProb
  };
  // Columnas donde el primer clic debe mostrar el valor más pequeño primero
  const ASC_FIRST = new Set(['name', 'be', 'hours', 'loss']);

  function renderTable() {
    const body = $('#rankBody');
    const ranks = new Map(results.map((r, i) => [r.id, i + 1]));
    const rows = [...results].sort(SORTERS[state.sort.key] || SORTERS.final);
    if (state.sort.dir === 'desc') rows.reverse();

    body.innerHTML = rows.map(r => {
      const riskPill = r.lossProb < 8 ? 'low' : r.lossProb < 25 ? 'mid' : 'high';
      const spark = sparkline(r.band.p50.filter((_, i) => i % Math.max(1, Math.round(r.band.p50.length / 40)) === 0), r.method.color);
      return `
        <tr>
          <td><span class="rank-badge rank-badge--${ranks.get(r.id)}">${ranks.get(r.id)}</span></td>
          <td>
            <span class="cell-method">
              <span class="cell-method__dot" style="background:${r.method.color}" aria-hidden="true"></span>
              <span><span class="cell-method__name">${r.method.name}</span><span class="cell-method__tag">${r.method.tag}</span></span>
            </span>
          </td>
          <td>${spark}</td>
          <td class="num ${r.final >= 0 ? 'val-pos' : 'val-neg'}"><strong>${eurFull(r.final)}</strong></td>
          <td class="num ${r.roi >= 0 ? 'val-pos' : 'val-neg'}">${nfPct.format(r.roi)} %</td>
          <td class="num">${eurFull(r.passiveMonthly)}</td>
          <td class="num">${r.breakeven === null
            ? `<span style="color:var(--fg-faint)" title="Dentro del horizonte simulado no llegas a cobrar en efectivo todo lo aportado: o el rendimiento se reinvierte, o el flujo de caja aún no lo cubre.">No llega</span>`
            : 'Mes ' + r.breakeven}</td>
          <td class="num">${nfNum.format(r.hours)}</td>
          <td class="num">${r.perHour === null || !isFinite(r.perHour) ? '—' : eurFull(r.perHour)}</td>
          <td class="num"><span class="pill pill--${riskPill}">${nfPct.format(r.lossProb)} %</span></td>
        </tr>`;
    }).join('');
  }

  document.querySelectorAll('.th-sort').forEach(th => {
    th.querySelector('button').addEventListener('click', () => {
      const key = th.dataset.sort;
      state.sort = state.sort.key === key
        ? { key, dir: state.sort.dir === 'desc' ? 'asc' : 'desc' }
        : { key, dir: ASC_FIRST.has(key) ? 'asc' : 'desc' };
      document.querySelectorAll('.th-sort').forEach(o => o.setAttribute('aria-sort', 'none'));
      th.setAttribute('aria-sort', state.sort.dir === 'desc' ? 'descending' : 'ascending');
      renderTable();
    });
  });

  /* ------------------------------------------------------------ Simulación */
  /* Dos pasadas: una rápida mientras el usuario arrastra (respuesta inmediata)
     y otra a plena precisión cuando se detiene. Con 9 métodos, 900 escenarios y
     240 meses una pasada completa ronda los 650 ms: bloquearía el arrastre. */
  const DRAFT_RUNS = 120;
  let raf = null, settle = null;

  function scheduleSimulate() {
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { raf = null; simulate({ draft: true }); });
    clearTimeout(settle);
    settle = setTimeout(() => simulate(), 320);
  }

  function simulate(opts = {}) {
    const draft = !!opts.draft && state.runs > DRAFT_RUNS;
    document.body.classList.toggle('is-drafting', draft);
    const cfg = {
      months: state.months, inflation: state.inflation,
      runs: draft ? DRAFT_RUNS : state.runs, real: state.real, seed: state.seed
    };
    const active = METHODS.filter(m => state.active.has(m.id));
    if (!active.some(m => m.id === state.selected)) state.selected = active[0].id;
    state.hidden = new Set([...state.hidden].filter(id => state.active.has(id)));

    results = runAll(active, state.values, cfg);

    renderMethodList();
    renderParams();
    renderKpis();
    renderCharts();
    renderInsight();
    renderTable();
  }

  /* ------------------------------------------------------ Controles globales */
  function bindRange(id, outId, onChange, fmt) {
    const input = $(id), out = $(outId);
    const sync = () => { out.textContent = fmt(Number(input.value)); };
    input.addEventListener('input', () => { sync(); onChange(Number(input.value)); scheduleSimulate(); });
    sync();
  }

  bindRange('#gMonths', '#gMonthsOut', v => state.months = v, v => yearsLabel(v));
  bindRange('#gInflation', '#gInflationOut', v => state.inflation = v, v => `${nfNum.format(v)} %`);
  bindRange('#gRuns', '#gRunsOut', v => {
    state.runs = v;
    document.querySelectorAll('.js-runs').forEach(e => e.textContent = v);
    $('#heroRuns').textContent = v;
  }, v => `${v} escenarios`);

  $('#gReal').addEventListener('change', e => { state.real = e.target.checked; simulate(); });
  $('#gSeed').addEventListener('click', () => { state.seed = Math.floor(Math.random() * 1e6) + 1; simulate(); });

  document.querySelectorAll('.seg__btn').forEach(b => {
    b.addEventListener('click', () => {
      document.querySelectorAll('.seg__btn').forEach(o => o.classList.remove('is-active'));
      b.classList.add('is-active');
      state.metric = b.dataset.metric;
      renderCharts();
    });
  });

  $('#resetAll').addEventListener('click', () => {
    state.values = structuredClone(DEFAULTS);
    state.hidden.clear();
    simulate();
  });

  /* Exportación CSV */
  $('#exportCsv').addEventListener('click', () => {
    const sep = ';';
    const head = ['Metodo', 'Beneficio neto (EUR)', 'Capital comprometido (EUR)', 'ROI (%)',
      'Ingreso mensual (EUR)', 'Recupera caja (mes)', 'Horas/mes', 'EUR/hora',
      'Prob. perdida (%)', 'Percentil 10 (EUR)', 'Percentil 90 (EUR)'];
    const rows = results.map(r => [
      r.method.name, Math.round(r.final), Math.round(r.deployed), r.roi.toFixed(1),
      Math.round(r.passiveMonthly), r.breakeven ?? '', r.hours,
      r.perHour === null ? '' : Math.round(r.perHour),
      r.lossProb.toFixed(1), Math.round(r.finalP10), Math.round(r.finalP90)
    ]);
    const meta = [
      ['Rendia - simulacion de ingresos pasivos'],
      ['Horizonte (meses)', state.months],
      ['Inflacion (%)', state.inflation],
      ['Escenarios', state.runs],
      ['Euros constantes', state.real ? 'si' : 'no'],
      []
    ];
    const csv = '﻿' + [...meta, head, ...rows].map(r => r.join(sep)).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url; a.download = `rendia-simulacion-${state.months}m.csv`;
    a.click(); URL.revokeObjectURL(url);
  });

  /* Tema */
  const root = document.documentElement;
  const savedTheme = localStorage.getItem('rendia-theme');
  if (savedTheme) root.setAttribute('data-theme', savedTheme);
  else if (window.matchMedia('(prefers-color-scheme: light)').matches) root.setAttribute('data-theme', 'light');

  function syncThemeLabel() {
    const dark = root.getAttribute('data-theme') === 'dark';
    $('#themeToggle').setAttribute('aria-label', dark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
    document.querySelector('meta[name="theme-color"]').setAttribute('content', dark ? '#0B0E14' : '#FBFAF7');
  }
  $('#themeToggle').addEventListener('click', () => {
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    localStorage.setItem('rendia-theme', next);
    syncThemeLabel();
    renderCharts();
  });
  syncThemeLabel();

  /* Redibujado responsive */
  let rt = null;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => renderCharts(), 180);
  });

  /* Arranque */
  simulate();
})();
