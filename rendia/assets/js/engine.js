/* ==========================================================================
   Rendia · Motor de simulación de ingresos pasivos
   Simulación Monte Carlo mensual con modelos específicos por método.
   Sin dependencias externas.
   ========================================================================== */

const Engine = (() => {
  'use strict';

  /* ---------- Aleatoriedad determinista (semilla) ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(rng) {
    let u = 0, v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  /** Shock multiplicativo de media 1 (lognormal corregida). */
  function shock(rng, sigma) {
    if (sigma <= 0) return 1;
    return Math.exp(gauss(rng) * sigma - (sigma * sigma) / 2);
  }
  /**
   * Factor de ejecución: incertidumbre que NO se diluye con el tiempo.
   * Se sortea una sola vez por escenario y representa nicho, criterio y suerte.
   * Sin él, promediar cientos de meses haría que todo proyecto pareciese exitoso.
   */
  function executionFactor(rng, sigma) {
    return shock(rng, sigma);
  }
  const SQRT12 = Math.sqrt(12);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const zeros = n => new Array(n).fill(0);

  /* ---------- Definición de métodos ----------
     Cada método declara:
       traits  → ejes cualitativos del radar (0-100)
       params  → controles editables por el usuario
       sim()   → devuelve {invest[], income[], spend[], asset[], hours}
     Convención de arrays: índice 0 = mes 0 (puesta en marcha), 1..n = meses.
       invest[t] → capital que sale de tu bolsillo ese mes
       income[t] → caja neta que entra ese mes (ya con gastos e impuestos)
       spend[t]  → gastos operativos e impuestos pagados ese mes (coste, no capital)
       asset[t]  → valor liquidable acumulado al cierre del mes
  --------------------------------------------------------------------- */

  const METHODS = [
    /* ------------------------------------------------ AFILIADOS ------ */
    {
      id: 'afiliados',
      name: 'Marketing de afiliados',
      short: 'Afiliados',
      tag: 'Digital',
      color: '#C8912F',
      dash: 'none',
      icon: 'link',
      desc: 'Contenido que recomienda productos de terceros a cambio de una comisión por venta.',
      note: 'Modela indexación lenta los primeros meses, crecimiento logístico con techo de tráfico y riesgo de actualización del algoritmo de Google.',
      traits: { pasividad: 55, liquidez: 45, escalabilidad: 92, barrera: 88 },
      params: [
        { k: 'setup', label: 'Inversión inicial', v: 600, min: 0, max: 15000, step: 50, u: '€', help: 'Dominio, hosting, plantilla, herramientas SEO.' },
        { k: 'opex', label: 'Gasto mensual', v: 250, min: 0, max: 4000, step: 10, u: '€/mes', help: 'Redacción, enlaces, suscripciones.' },
        { k: 'visits', label: 'Visitas iniciales', v: 800, min: 0, max: 100000, step: 100, u: '/mes' },
        { k: 'growth', label: 'Crecimiento de tráfico', v: 12, min: 0, max: 40, step: 0.5, u: '%/mes' },
        { k: 'ceiling', label: 'Techo de tráfico', v: 120000, min: 5000, max: 2000000, step: 5000, u: 'vis.', help: 'Tamaño máximo realista de tu nicho.' },
        { k: 'ctr', label: 'CTR al enlace', v: 4, min: 0.1, max: 25, step: 0.1, u: '%' },
        { k: 'cvr', label: 'Conversión a venta', v: 3.5, min: 0.1, max: 20, step: 0.1, u: '%' },
        { k: 'com', label: 'Comisión media', v: 28, min: 1, max: 800, step: 1, u: '€' },
        { k: 'tax', label: 'Impuestos s/ beneficio', v: 22, min: 0, max: 50, step: 1, u: '%' },
        { k: 'hours', label: 'Dedicación', v: 25, min: 0, max: 200, step: 1, u: 'h/mes' }
      ],
      sim(p, c, rng) {
        const n = c.months;
        const invest = zeros(n + 1), income = zeros(n + 1), spend = zeros(n + 1), asset = zeros(n + 1);
        invest[0] = p.setup;
        let v = p.visits;
        const exec = executionFactor(rng, 0.62);        // acierto de nicho y de contenido
        const g = (p.growth / 100) * exec;
        const ceil = Math.max(p.ceiling * Math.min(1.6, exec), p.visits + 1);
        const conv = (p.ctr / 100) * (p.cvr / 100) * Math.min(1.8, exec);
        const recent = [];
        for (let t = 1; t <= n; t++) {
          v = v * (1 + g * (1 - v / ceil));
          v = Math.max(0, v * shock(rng, 0.17));
          if (rng() < 0.015) v *= 0.55;                 // core update de Google
          const ramp = t <= 4 ? 0.25 + 0.75 * (t / 4) : 1;
          const bruto = v * ramp * conv * p.com;
          const antes = bruto - p.opex;
          const impuesto = antes > 0 ? antes * (p.tax / 100) : 0;
          income[t] = antes - impuesto;
          spend[t] = p.opex + impuesto;
          recent.push(Math.max(0, income[t]));
          if (recent.length > 6) recent.shift();
          const media = recent.reduce((a, b) => a + b, 0) / recent.length;
          asset[t] = media * 30;                        // múltiplo real de venta de webs (~30x)
        }
        return { invest, income, spend, asset, hours: p.hours };
      }
    },

    /* ----------------------------------------------- DIVIDENDOS ------ */
    {
      id: 'dividendos',
      name: 'Cartera de dividendos',
      short: 'Dividendos',
      tag: 'Financiero',
      color: '#5B8DB8',
      dash: '6 3',
      icon: 'trending',
      desc: 'Acciones y ETFs que reparten beneficios de forma periódica.',
      note: 'Volatilidad de precio lognormal, retención fiscal sobre el dividendo y opción de reinversión automática (DRIP).',
      traits: { pasividad: 96, liquidez: 92, escalabilidad: 70, barrera: 72 },
      params: [
        { k: 'capital', label: 'Capital inicial', v: 10000, min: 0, max: 1000000, step: 500, u: '€' },
        { k: 'monthly', label: 'Aportación mensual', v: 300, min: 0, max: 10000, step: 25, u: '€/mes' },
        { k: 'yield', label: 'Rentabilidad por dividendo', v: 4.2, min: 0, max: 12, step: 0.1, u: '%/año' },
        { k: 'capgain', label: 'Revalorización', v: 4, min: -5, max: 15, step: 0.5, u: '%/año' },
        { k: 'vol', label: 'Volatilidad', v: 15, min: 1, max: 45, step: 1, u: '%/año', help: 'Desviación típica anual del precio.' },
        { k: 'tax', label: 'Retención', v: 19, min: 0, max: 45, step: 1, u: '%' },
        { k: 'drip', label: 'Reinvertir dividendos', v: 1, min: 0, max: 1, step: 1, u: 'sí/no', bool: true },
        { k: 'hours', label: 'Dedicación', v: 1, min: 0, max: 40, step: 0.5, u: 'h/mes' }
      ],
      sim(p, c, rng) {
        const n = c.months;
        const invest = zeros(n + 1), income = zeros(n + 1), spend = zeros(n + 1), asset = zeros(n + 1), flow = zeros(n + 1);
        invest[0] = p.capital; asset[0] = p.capital;
        let V = p.capital;
        const sig = p.vol / 100 / SQRT12, y = p.yield / 100 / 12;
        for (let t = 1; t <= n; t++) {
          V *= 1 + p.capgain / 100 / 12;
          V *= shock(rng, sig);
          if (rng() < 0.003) V *= 0.8;                  // corrección severa de mercado
          V = Math.max(0, V + p.monthly);
          invest[t] = p.monthly;
          const bruto = V * y;
          spend[t] = bruto * (p.tax / 100);             // retención en origen
          const div = bruto - spend[t];
          flow[t] = div;                               // renta generada, se cobre o se reinvierta
          if (p.drip) V += div;                        // reinvertido: no llega a tu bolsillo
          else income[t] = div;
          asset[t] = V;
        }
        return { invest, income, spend, asset, flow, hours: p.hours };
      }
    },

    /* --------------------------------------------- INMOBILIARIO ------ */
    {
      id: 'inmobiliario',
      name: 'Alquiler inmobiliario',
      short: 'Inmobiliario',
      tag: 'Activo real',
      color: '#6BA15E',
      dash: '2 4',
      icon: 'home',
      desc: 'Compra apalancada de vivienda para alquiler de larga duración.',
      note: 'Incluye hipoteca francesa, vacancia estocástica, averías puntuales, reducción del 50 % del IRPF por vivienda habitual y coste de venta.',
      traits: { pasividad: 72, liquidez: 18, escalabilidad: 38, barrera: 12 },
      params: [
        { k: 'price', label: 'Precio del inmueble', v: 140000, min: 20000, max: 1500000, step: 5000, u: '€' },
        { k: 'down', label: 'Entrada', v: 20, min: 0, max: 100, step: 1, u: '%' },
        { k: 'fees', label: 'Gastos de compra', v: 11, min: 0, max: 20, step: 0.5, u: '%', help: 'ITP, notaría, registro, gestoría.' },
        { k: 'rate', label: 'Interés hipoteca', v: 3.2, min: 0, max: 10, step: 0.1, u: '%' },
        { k: 'years', label: 'Plazo hipoteca', v: 25, min: 5, max: 40, step: 1, u: 'años' },
        { k: 'rent', label: 'Alquiler mensual', v: 750, min: 100, max: 8000, step: 25, u: '€/mes' },
        { k: 'rentGrowth', label: 'Subida del alquiler', v: 2.5, min: 0, max: 10, step: 0.1, u: '%/año' },
        { k: 'fixed', label: 'Gastos fijos anuales', v: 1800, min: 0, max: 20000, step: 100, u: '€/año', help: 'IBI, comunidad, seguro.' },
        { k: 'maint', label: 'Mantenimiento', v: 6, min: 0, max: 25, step: 0.5, u: '% alquiler' },
        { k: 'vacancy', label: 'Vacancia', v: 6, min: 0, max: 40, step: 1, u: '%', help: 'Probabilidad de mes sin inquilino.' },
        { k: 'appr', label: 'Revalorización', v: 2.5, min: -3, max: 10, step: 0.1, u: '%/año' },
        { k: 'irpf', label: 'IRPF marginal', v: 30, min: 0, max: 50, step: 1, u: '%' },
        { k: 'hours', label: 'Dedicación', v: 3, min: 0, max: 60, step: 0.5, u: 'h/mes' }
      ],
      sim(p, c, rng) {
        const n = c.months;
        const invest = zeros(n + 1), income = zeros(n + 1), spend = zeros(n + 1), asset = zeros(n + 1);
        const entrada = p.price * (p.down / 100);
        invest[0] = entrada + p.price * (p.fees / 100);
        let debt = p.price - entrada;
        const r = p.rate / 100 / 12, N = p.years * 12;
        const cuota = debt > 0 && r > 0 ? (debt * r) / (1 - Math.pow(1 + r, -N)) : debt / N;
        let value = p.price, rent = p.rent;
        asset[0] = p.price * 0.93 - debt;
        for (let t = 1; t <= n; t++) {
          value *= (1 + p.appr / 100 / 12) * shock(rng, 0.06 / SQRT12);
          rent *= 1 + p.rentGrowth / 100 / 12;
          const ocupado = rng() < p.vacancy / 100 ? 0 : 1;
          const cobrado = rent * ocupado;
          const averia = rng() < 0.02 ? 400 + rng() * 1600 : 0;
          const gastos = p.fixed / 12 + rent * (p.maint / 100) + averia;
          const interes = debt * r;
          let pago = 0;
          if (t <= N && debt > 0.01) {
            pago = Math.min(cuota, debt + interes);
            debt = Math.max(0, debt - (pago - interes));
          }
          const base = Math.max(0, cobrado - gastos - interes) * 0.5; // reducción 50 % vivienda
          const impuesto = base * (p.irpf / 100);
          const cf = cobrado - gastos - pago - impuesto;
          spend[t] = gastos + impuesto + interes;       // coste real: no construye patrimonio
          if (cf >= 0) income[t] = cf; else { income[t] = 0; invest[t] = -cf; }
          asset[t] = value * 0.93 - debt;               // neto de costes de venta
        }
        return { invest, income, spend, asset, hours: p.hours };
      }
    },

    /* -------------------------------------------- INFOPRODUCTOS ------ */
    {
      id: 'infoproducto',
      name: 'Curso o infoproducto',
      short: 'Infoproducto',
      tag: 'Digital',
      color: '#9A86C4',
      dash: '8 3 2 3',
      icon: 'book',
      desc: 'Formación grabada una vez y vendida de forma indefinida.',
      note: 'Crecimiento con saturación de audiencia, decaimiento si no se renueva el contenido, reembolsos y comisión de plataforma.',
      traits: { pasividad: 66, liquidez: 40, escalabilidad: 95, barrera: 74 },
      params: [
        { k: 'setup', label: 'Coste de producción', v: 2500, min: 0, max: 40000, step: 100, u: '€' },
        { k: 'price', label: 'Precio de venta', v: 149, min: 5, max: 5000, step: 5, u: '€' },
        { k: 'sales0', label: 'Ventas iniciales', v: 6, min: 0, max: 500, step: 1, u: '/mes' },
        { k: 'growth', label: 'Crecimiento de ventas', v: 9, min: -10, max: 40, step: 0.5, u: '%/mes' },
        { k: 'cap', label: 'Techo de ventas', v: 120, min: 5, max: 5000, step: 5, u: '/mes' },
        { k: 'ads', label: 'Inversión en captación', v: 300, min: 0, max: 10000, step: 25, u: '€/mes' },
        { k: 'fee', label: 'Comisión plataforma', v: 8, min: 0, max: 50, step: 1, u: '%' },
        { k: 'refund', label: 'Tasa de reembolso', v: 6, min: 0, max: 40, step: 0.5, u: '%' },
        { k: 'tax', label: 'Impuestos s/ beneficio', v: 22, min: 0, max: 50, step: 1, u: '%' },
        { k: 'hours', label: 'Dedicación', v: 12, min: 0, max: 200, step: 1, u: 'h/mes' }
      ],
      sim(p, c, rng) {
        const n = c.months;
        const invest = zeros(n + 1), income = zeros(n + 1), spend = zeros(n + 1), asset = zeros(n + 1);
        invest[0] = p.setup;
        let s = p.sales0;
        const exec = executionFactor(rng, 0.7);         // encaje producto-mercado
        const g = (p.growth / 100) * exec;
        const cap = Math.max(p.cap * Math.min(1.6, exec), p.sales0 + 1);
        const recent = [];
        for (let t = 1; t <= n; t++) {
          s = s * (1 + g * (1 - s / cap));
          s = Math.max(0, s * shock(rng, 0.24));
          const efectivas = s * (1 - p.refund / 100);
          const facturado = efectivas * p.price;
          const comision = facturado * (p.fee / 100);
          const antes = facturado - comision - p.ads;
          const impuesto = antes > 0 ? antes * (p.tax / 100) : 0;
          income[t] = antes - impuesto;
          spend[t] = comision + p.ads + impuesto;
          recent.push(Math.max(0, income[t]));
          if (recent.length > 6) recent.shift();
          asset[t] = (recent.reduce((a, b) => a + b, 0) / recent.length) * 24;
        }
        return { invest, income, spend, asset, hours: p.hours };
      }
    },

    /* ----------------------------------------------- ECOMMERCE ------- */
    {
      id: 'ecommerce',
      name: 'Tienda online / dropshipping',
      short: 'E-commerce',
      tag: 'Digital',
      color: '#CF7A55',
      dash: '10 4',
      icon: 'cart',
      desc: 'Venta de producto físico con tráfico comprado a publicidad.',
      note: 'El resultado depende críticamente del ROAS, que se erosiona al escalar la inversión publicitaria.',
      traits: { pasividad: 24, liquidez: 42, escalabilidad: 88, barrera: 78 },
      params: [
        { k: 'setup', label: 'Inversión inicial', v: 1500, min: 0, max: 60000, step: 100, u: '€' },
        { k: 'ads', label: 'Inversión publicitaria', v: 800, min: 50, max: 50000, step: 50, u: '€/mes' },
        { k: 'adsGrowth', label: 'Escalado de anuncios', v: 6, min: 0, max: 30, step: 0.5, u: '%/mes' },
        { k: 'roas', label: 'ROAS', v: 2.4, min: 0.5, max: 8, step: 0.1, u: 'x', help: 'Ingreso generado por cada euro invertido.' },
        { k: 'decay', label: 'Erosión del ROAS', v: 1.2, min: 0, max: 8, step: 0.1, u: '%/mes' },
        { k: 'margin', label: 'Margen bruto', v: 35, min: 5, max: 90, step: 1, u: '%' },
        { k: 'fixed', label: 'Costes fijos', v: 150, min: 0, max: 5000, step: 10, u: '€/mes' },
        { k: 'tax', label: 'Impuestos s/ beneficio', v: 22, min: 0, max: 50, step: 1, u: '%' },
        { k: 'hours', label: 'Dedicación', v: 40, min: 0, max: 250, step: 1, u: 'h/mes' }
      ],
      sim(p, c, rng) {
        const n = c.months;
        const invest = zeros(n + 1), income = zeros(n + 1), spend = zeros(n + 1), asset = zeros(n + 1);
        invest[0] = p.setup;
        let ads = p.ads;
        let roas = p.roas * executionFactor(rng, 0.42);  // calidad de oferta y creatividades
        const recent = [];
        for (let t = 1; t <= n; t++) {
          ads *= 1 + p.adsGrowth / 100;
          roas *= 1 - p.decay / 100;
          const roasReal = Math.max(0, roas * shock(rng, 0.2));
          const ventas = ads * roasReal;
          const coste = ventas * (1 - p.margin / 100);  // coste de la mercancía
          const antes = ventas - coste - ads - p.fixed;
          const impuesto = antes > 0 ? antes * (p.tax / 100) : 0;
          income[t] = antes - impuesto;
          spend[t] = coste + ads + p.fixed + impuesto;
          recent.push(Math.max(0, income[t]));
          if (recent.length > 6) recent.shift();
          asset[t] = (recent.reduce((a, b) => a + b, 0) / recent.length) * 20;
        }
        return { invest, income, spend, asset, hours: p.hours };
      }
    },

    /* ------------------------------------------------ CONTENIDO ------ */
    {
      id: 'contenido',
      name: 'Canal de contenido con publicidad',
      short: 'Contenido',
      tag: 'Digital',
      color: '#C56B86',
      dash: '1 3',
      icon: 'video',
      desc: 'YouTube, blog o pódcast monetizado con publicidad y patrocinios.',
      note: 'Alta varianza: unos pocos contenidos virales concentran la mayor parte de los ingresos.',
      traits: { pasividad: 30, liquidez: 30, escalabilidad: 90, barrera: 90 },
      params: [
        { k: 'setup', label: 'Equipo inicial', v: 900, min: 0, max: 20000, step: 50, u: '€' },
        { k: 'opex', label: 'Gasto mensual', v: 80, min: 0, max: 3000, step: 10, u: '€/mes' },
        { k: 'views', label: 'Visualizaciones iniciales', v: 5000, min: 0, max: 500000, step: 500, u: '/mes' },
        { k: 'growth', label: 'Crecimiento', v: 14, min: 0, max: 50, step: 0.5, u: '%/mes' },
        { k: 'ceiling', label: 'Techo de audiencia', v: 900000, min: 20000, max: 20000000, step: 20000, u: 'vis.' },
        { k: 'rpm', label: 'RPM', v: 4.5, min: 0.2, max: 40, step: 0.1, u: '€/1000', help: 'Ingreso por cada mil visualizaciones.' },
        { k: 'sponsor', label: 'Patrocinios', v: 250, min: 0, max: 20000, step: 50, u: '€/mes' },
        { k: 'tax', label: 'Impuestos s/ beneficio', v: 22, min: 0, max: 50, step: 1, u: '%' },
        { k: 'hours', label: 'Dedicación', v: 45, min: 0, max: 250, step: 1, u: 'h/mes' }
      ],
      sim(p, c, rng) {
        const n = c.months;
        const invest = zeros(n + 1), income = zeros(n + 1), spend = zeros(n + 1), asset = zeros(n + 1);
        invest[0] = p.setup;
        let v = p.views;
        const exec = executionFactor(rng, 0.8);         // el formato conecta o no conecta
        const g = (p.growth / 100) * exec;
        const ceil = Math.max(p.ceiling * Math.min(2, exec), p.views + 1);
        const recent = [];
        for (let t = 1; t <= n; t++) {
          v = v * (1 + g * (1 - v / ceil));
          v = Math.max(0, v * shock(rng, 0.34));         // varianza alta: virales
          if (rng() < 0.03) v *= 2.4;                    // pico viral
          const escala = Math.min(1, v / Math.max(1, p.views * 4));
          const bruto = (v / 1000) * p.rpm + p.sponsor * escala;
          const antes = bruto - p.opex;
          const impuesto = antes > 0 ? antes * (p.tax / 100) : 0;
          income[t] = antes - impuesto;
          spend[t] = p.opex + impuesto;
          recent.push(Math.max(0, income[t]));
          if (recent.length > 6) recent.shift();
          asset[t] = (recent.reduce((a, b) => a + b, 0) / recent.length) * 18;
        }
        return { invest, income, spend, asset, hours: p.hours };
      }
    },

    /* ----------------------------------------------- RENTA FIJA ------ */
    {
      id: 'rentafija',
      name: 'Depósito y renta fija',
      short: 'Renta fija',
      tag: 'Financiero',
      color: '#8B93A7',
      dash: '4 4',
      icon: 'shield',
      desc: 'Depósitos, letras del Tesoro y fondos monetarios.',
      note: 'Referencia de riesgo mínimo. Sirve como suelo contra el que medir cualquier otro método.',
      traits: { pasividad: 99, liquidez: 80, escalabilidad: 45, barrera: 82 },
      params: [
        { k: 'capital', label: 'Capital inicial', v: 10000, min: 0, max: 1000000, step: 500, u: '€' },
        { k: 'monthly', label: 'Aportación mensual', v: 300, min: 0, max: 10000, step: 25, u: '€/mes' },
        { k: 'tae', label: 'TAE', v: 2.8, min: 0, max: 8, step: 0.05, u: '%/año' },
        { k: 'drift', label: 'Variación de tipos', v: -0.3, min: -2, max: 2, step: 0.1, u: '%/año', help: 'Cuánto cambia la TAE cada año.' },
        { k: 'tax', label: 'Retención', v: 19, min: 0, max: 45, step: 1, u: '%' },
        { k: 'hours', label: 'Dedicación', v: 0.3, min: 0, max: 20, step: 0.1, u: 'h/mes' }
      ],
      sim(p, c, rng) {
        const n = c.months;
        const invest = zeros(n + 1), income = zeros(n + 1), spend = zeros(n + 1), asset = zeros(n + 1), flow = zeros(n + 1);
        invest[0] = p.capital; asset[0] = p.capital;
        let V = p.capital, tae = p.tae;
        for (let t = 1; t <= n; t++) {
          tae = Math.max(0, tae + p.drift / 12 + gauss(rng) * 0.05);
          V += p.monthly; invest[t] = p.monthly;
          const bruto = V * (tae / 100 / 12);
          spend[t] = bruto * (p.tax / 100);
          flow[t] = bruto - spend[t];
          V += flow[t];                                 // capitaliza dentro del producto
          asset[t] = V;
        }
        return { invest, income, spend, asset, flow, hours: p.hours };
      }
    },

    /* ------------------------------------------------ P2P ------------ */
    {
      id: 'p2p',
      name: 'Préstamos P2P',
      short: 'P2P',
      tag: 'Financiero',
      color: '#4E9C93',
      dash: '3 3 8 3',
      icon: 'users',
      desc: 'Financiación directa a particulares o empresas a través de plataformas.',
      note: 'El interés nominal es alto, pero la tasa de impago y el riesgo de quiebra de plataforma se comen buena parte del rendimiento.',
      traits: { pasividad: 88, liquidez: 40, escalabilidad: 60, barrera: 84 },
      params: [
        { k: 'capital', label: 'Capital inicial', v: 8000, min: 0, max: 500000, step: 250, u: '€' },
        { k: 'monthly', label: 'Aportación mensual', v: 200, min: 0, max: 10000, step: 25, u: '€/mes' },
        { k: 'rate', label: 'Interés nominal', v: 9.5, min: 1, max: 20, step: 0.1, u: '%/año' },
        { k: 'default', label: 'Tasa de impago', v: 4, min: 0, max: 25, step: 0.1, u: '%/año' },
        { k: 'platform', label: 'Riesgo de plataforma', v: 0.6, min: 0, max: 5, step: 0.1, u: '%/año', help: 'Probabilidad anual de quiebra con pérdida del 60 %.' },
        { k: 'tax', label: 'Retención', v: 19, min: 0, max: 45, step: 1, u: '%' },
        { k: 'hours', label: 'Dedicación', v: 2, min: 0, max: 40, step: 0.5, u: 'h/mes' }
      ],
      sim(p, c, rng) {
        const n = c.months;
        const invest = zeros(n + 1), income = zeros(n + 1), spend = zeros(n + 1), asset = zeros(n + 1), flow = zeros(n + 1);
        invest[0] = p.capital; asset[0] = p.capital;
        let V = p.capital;
        for (let t = 1; t <= n; t++) {
          V += p.monthly; invest[t] = p.monthly;
          const int = V * (p.rate / 100 / 12);
          const perdida = V * (p.default / 100 / 12) * (0.6 + rng() * 0.9);
          V -= perdida;
          if (rng() < p.platform / 100 / 12) V *= 0.4;   // quiebra de la plataforma
          spend[t] = Math.max(0, int) * (p.tax / 100);
          flow[t] = Math.max(0, int) - spend[t];
          V += flow[t];
          asset[t] = Math.max(0, V);
        }
        return { invest, income, spend, asset, flow, hours: p.hours };
      }
    },

    /* ------------------------------------------------ CRIPTO --------- */
    {
      id: 'staking',
      name: 'Staking de criptoactivos',
      short: 'Staking',
      tag: 'Alto riesgo',
      color: '#B0A24C',
      dash: '2 6',
      icon: 'bolt',
      desc: 'Bloqueo de criptomonedas para validar red a cambio de recompensas.',
      note: 'La recompensa es predecible; el precio del subyacente no. Incluye eventos de caída severa.',
      traits: { pasividad: 90, liquidez: 62, escalabilidad: 70, barrera: 86 },
      params: [
        { k: 'capital', label: 'Capital inicial', v: 5000, min: 0, max: 500000, step: 250, u: '€' },
        { k: 'monthly', label: 'Aportación mensual', v: 100, min: 0, max: 10000, step: 25, u: '€/mes' },
        { k: 'apy', label: 'Recompensa', v: 6, min: 0, max: 40, step: 0.1, u: '%/año' },
        { k: 'drift', label: 'Tendencia del precio', v: 8, min: -40, max: 60, step: 1, u: '%/año' },
        { k: 'vol', label: 'Volatilidad', v: 70, min: 10, max: 160, step: 5, u: '%/año' },
        { k: 'crash', label: 'Riesgo de colapso', v: 1.2, min: 0, max: 10, step: 0.1, u: '%/mes', help: 'Probabilidad mensual de caída del 60 %.' },
        { k: 'tax', label: 'Retención', v: 19, min: 0, max: 45, step: 1, u: '%' },
        { k: 'hours', label: 'Dedicación', v: 2, min: 0, max: 40, step: 0.5, u: 'h/mes' }
      ],
      sim(p, c, rng) {
        const n = c.months;
        const invest = zeros(n + 1), income = zeros(n + 1), spend = zeros(n + 1), asset = zeros(n + 1), flow = zeros(n + 1);
        invest[0] = p.capital; asset[0] = p.capital;
        let V = p.capital;
        const sig = p.vol / 100 / SQRT12;
        for (let t = 1; t <= n; t++) {
          V *= 1 + p.drift / 100 / 12;
          V *= shock(rng, sig);
          if (rng() < p.crash / 100) V *= 0.4;
          V = Math.max(0, V + p.monthly);
          invest[t] = p.monthly;
          const bruto = V * (p.apy / 100 / 12);
          spend[t] = bruto * (p.tax / 100);
          flow[t] = bruto - spend[t];
          V += flow[t];
          asset[t] = V;
        }
        return { invest, income, spend, asset, flow, hours: p.hours };
      }
    }
  ];

  /* ---------- Métricas de una trayectoria ---------- */
  function pathMetrics(r, cfg) {
    const n = cfg.months;
    const spend = r.spend || zeros(n + 1);
    const flow = r.flow || r.income;               // renta generada, se cobre o se reinvierta
    const profit = zeros(n + 1), monthly = zeros(n + 1);
    let ci = 0, cv = 0, cs = 0;
    let breakeven = -1, peak = -Infinity, maxDD = 0;
    for (let t = 0; t <= n; t++) {
      ci += r.income[t]; cv += r.invest[t]; cs += spend[t];
      monthly[t] = flow[t];
      const infl = cfg.real ? Math.pow(1 + cfg.inflation / 100, -t / 12) : 1;
      profit[t] = (ci - cv + r.asset[t]) * infl;
      if (breakeven < 0 && t > 0 && ci >= cv) breakeven = t;
      if (profit[t] > peak) peak = profit[t];
      if (peak > 0) maxDD = Math.max(maxDD, (peak - profit[t]) / peak);
    }
    const final = profit[n];
    // Capital total comprometido: lo aportado de tu bolsillo + todos los costes operativos
    const deployed = cv + cs;
    const roi = (final / Math.max(1, deployed)) * 100;
    const years = n / 12;
    const cagr = years > 0
      ? (Math.pow(Math.max(0.0001, (Math.max(1, deployed) + final) / Math.max(1, deployed)), 1 / years) - 1) * 100
      : 0;
    const win = Math.min(12, n);
    const last12 = monthly.slice(n - win + 1).reduce((a, b) => a + b, 0) / win;
    const totalHours = r.hours * n;
    return {
      profit, monthly,
      final, invested: cv, spent: cs, deployed, roi, cagr,
      breakeven, maxDD: maxDD * 100,
      passiveMonthly: last12,
      perHour: totalHours > 0 ? final / totalHours : null,
      hours: r.hours
    };
  }

  function percentile(sorted, q) {
    if (!sorted.length) return 0;
    const i = (sorted.length - 1) * q;
    const lo = Math.floor(i), hi = Math.ceil(i);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
  }

  /* ---------- Simulación Monte Carlo de un método ---------- */
  function runMethod(method, values, cfg) {
    const runs = cfg.runs;
    const n = cfg.months;
    const perMonth = Array.from({ length: n + 1 }, () => []);
    const finals = [], rois = [], bes = [], dds = [], passives = [], hoursV = [];
    let sample = null;

    for (let r = 0; r < runs; r++) {
      const rng = mulberry32((cfg.seed * 2654435761 + r * 40503 + hashStr(method.id)) >>> 0);
      const raw = method.sim(values, cfg, rng);
      const m = pathMetrics(raw, cfg);
      for (let t = 0; t <= n; t++) perMonth[t].push(m.profit[t]);
      finals.push(m.final); rois.push(m.roi);
      bes.push(m.breakeven < 0 ? n + 999 : m.breakeven);
      dds.push(m.maxDD); passives.push(m.passiveMonthly);
      hoursV.push(m.hours);
      if (r === 0) sample = m;
    }

    const p10 = zeros(n + 1), p25 = zeros(n + 1), p50 = zeros(n + 1), p75 = zeros(n + 1), p90 = zeros(n + 1);
    for (let t = 0; t <= n; t++) {
      const s = perMonth[t].sort((a, b) => a - b);
      p10[t] = percentile(s, 0.10); p25[t] = percentile(s, 0.25);
      p50[t] = percentile(s, 0.50);
      p75[t] = percentile(s, 0.75); p90[t] = percentile(s, 0.90);
    }
    const sf = [...finals].sort((a, b) => a - b);
    const sb = [...bes].sort((a, b) => a - b);
    const sp = [...passives].sort((a, b) => a - b);
    const sd = [...dds].sort((a, b) => a - b);
    const sr = [...rois].sort((a, b) => a - b);
    const lossProb = finals.filter(v => v < 0).length / runs * 100;
    const beMed = percentile(sb, 0.5);
    const spread = percentile(sf, 0.9) - percentile(sf, 0.1);
    const medFinal = percentile(sf, 0.5);

    return {
      id: method.id, method,
      band: { p10, p25, p50, p75, p90 },
      final: medFinal,
      finalP10: percentile(sf, 0.1),
      finalP90: percentile(sf, 0.9),
      roi: percentile(sr, 0.5),
      cagr: sample.cagr,
      invested: sample.invested,
      deployed: sample.deployed,
      spent: sample.spent,
      breakeven: beMed > n ? null : Math.round(beMed),
      maxDD: percentile(sd, 0.5),
      passiveMonthly: percentile(sp, 0.5),
      hours: sample.hours,
      perHour: sample.hours > 0 ? medFinal / (sample.hours * n) : null,
      lossProb,
      volatility: medFinal !== 0 ? Math.abs(spread / Math.max(1, Math.abs(medFinal))) : 0,
      monthlySeries: sample.monthly
    };
  }

  function hashStr(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }

  /** Ejecuta todos los métodos activos y devuelve resultados + ranking. */
  function runAll(active, valuesById, cfg) {
    const results = active.map(m => runMethod(m, valuesById[m.id], cfg));
    // Puntuación compuesta 0-100 para el ranking
    const maxFinal = Math.max(...results.map(r => r.final), 1);
    const minFinal = Math.min(...results.map(r => r.final), 0);
    results.forEach(r => {
      const rentab = ((r.final - minFinal) / Math.max(1, maxFinal - minFinal)) * 100;
      const riesgo = clamp(100 - r.lossProb * 2 - r.maxDD * 0.7, 0, 100);
      const pasiv = clamp(100 - r.hours * 2.2, 0, 100);
      r.score = clamp(rentab * 0.5 + riesgo * 0.28 + pasiv * 0.22, 0, 100);
      r.axes = {
        Rentabilidad: clamp(rentab, 0, 100),
        Seguridad: riesgo,
        Pasividad: pasiv,
        Liquidez: r.method.traits.liquidez,
        Escalabilidad: r.method.traits.escalabilidad,
        'Baja barrera': r.method.traits.barrera
      };
    });
    results.sort((a, b) => b.final - a.final);
    return results;
  }

  return { METHODS, runAll, mulberry32 };
})();
