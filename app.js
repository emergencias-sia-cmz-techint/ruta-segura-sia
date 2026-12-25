(() => {
'use strict';

const $ = id => document.getElementById(id);
const KEY = 'sia_vial_registros_v1';

const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCIh4WJHYx0J5FLVqStRj9wSkxH2RQ5yVs',
  authDomain: 'ruta-segura-cmz2.firebaseapp.com',
  projectId: 'ruta-segura-cmz2',
  storageBucket: 'ruta-segura-cmz2.firebasestorage.app',
  messagingSenderId: '1055658840272',
  appId: '1:1055658840272:web:e9ac4cefcb3c825c734ed5'
};

const COLLECTION = 'registros';
const FIRESTORE_BASE =
  `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG.projectId}/databases/(default)/documents`;
const FIRESTORE_URL = `${FIRESTORE_BASE}/${COLLECTION}?key=${encodeURIComponent(FIREBASE_CONFIG.apiKey)}`;

let storage = null;
let records = [];
let person = null;
let calc = null;
let cloudSyncing = false;
let pollTimer = null;

try {
  const test = '__sia_test__';
  localStorage.setItem(test, '1');
  localStorage.removeItem(test);
  storage = localStorage;
  const raw = JSON.parse(storage.getItem(KEY) || '[]');
  if (Array.isArray(raw)) records = raw;
} catch (_) {
  storage = null;
}

function save() {
  if (!storage) return false;
  try {
    storage.setItem(KEY, JSON.stringify(records));
    return true;
  } catch (_) {
    storage = null;
    return false;
  }
}

function toFirestoreValue(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number' && Number.isFinite(v)) {
    return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  }
  return { stringValue: String(v) };
}

function fromFirestoreValue(val) {
  if (!val || typeof val !== 'object') return '';
  if ('stringValue' in val) return val.stringValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  return '';
}

function docToRecord(doc) {
  const fields = doc && doc.fields ? doc.fields : {};
  if (!fields.codigo && !fields.estacion) return null;
  const out = {};
  Object.keys(fields).forEach(k => {
    out[k] = fromFirestoreValue(fields[k]);
  });
  out._docId = doc.name ? doc.name.split('/').pop() : '';
  return out;
}

function dedupeRecords(list) {
  const map = new Map();
  list.forEach((r, idx) => {
    if (!r || (!r.codigo && !r.estacion)) return;
    const key = r._docId || `${r.fecha || ''}|${r.codigo || ''}|${r.estacion || ''}|${idx}`;
    if (!map.has(key)) map.set(key, r);
  });
  return [...map.values()].sort((a, b) => String(a.fecha || '').localeCompare(String(b.fecha || '')));
}

async function pushRecordToCloud(record) {
  const body = { fields: {} };
  Object.keys(record).forEach(k => {
    if (k === '_docId') return;
    body.fields[k] = toFirestoreValue(record[k]);
  });

  const res = await fetch(`${FIRESTORE_URL}&documentId=${encodeURIComponent(record._docId)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

async function pullRecordsFromCloud(silent = true) {
  if (cloudSyncing) return records.length;
  cloudSyncing = true;
  try {
    const res = await fetch(`${FIRESTORE_URL}&pageSize=300`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const docs = Array.isArray(data.documents) ? data.documents : [];
    const cloudRows = docs.map(docToRecord).filter(Boolean);

    const localOnly = records.filter(r => r._pendingCloud);
    records = dedupeRecords([...cloudRows, ...localOnly]);
    save();
    render();
    return records.length;
  } catch (_) {
    if (!silent) {
      const aviso = $('estadoActualizacion');
      if (aviso) {
        aviso.textContent =
          `Sin conexión con Firestore; mostrando copia local (${records.length} registros).`;
      }
    }
    return records.length;
  } finally {
    cloudSyncing = false;
  }
}

function add(entry) {
  if (!person) return false;
  const docId = `reg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const record = {
    _docId: docId,
    fecha: new Date().toISOString(),
    codigo: person.codigo,
    nombre: person.nombre,
    zona: person.zona,
    turno: person.turno,
    ...entry
  };

  records.push({ ...record, _pendingCloud: true });
  const persisted = save();
  render();

  pushRecordToCloud(record)
    .then(() => {
      records = records.map(r =>
        r._docId === docId ? { ...r, _pendingCloud: false } : r
      );
      save();
      pullRecordsFromCloud(true);
    })
    .catch(() => {
      const aviso = $('estadoActualizacion');
      if (aviso) {
        aviso.textContent =
          'Guardado local; pendiente de sincronizar con Firestore.';
      }
    });

  return persisted;
}

function fmt(x, d = 1) {
  const n = Number(x);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('es-CL', {
    minimumFractionDigits: d,
    maximumFractionDigits: d
  });
}

function page(id) {
  document.querySelectorAll('.panel').forEach(el =>
    el.classList.toggle('active', el.id === id)
  );
  document.querySelectorAll('[data-page]').forEach(btn =>
    btn.classList.toggle('active', btn.dataset.page === id)
  );
  if (id === 'dashboard') {
    pullRecordsFromCloud(true);
    dashboard();
  }
  if (id === 'resultados') {
    pullRecordsFromCloud(true);
    render();
  }
}

document.querySelectorAll('[data-page]').forEach(btn => {
  btn.addEventListener('click', () => page(btn.dataset.page));
});

function ready() {
  if (person) return true;
  alert('Primero registra al participante.');
  page('inicio');
  return false;
}

function validarRUT(valor) {
  const limpio = String(valor || '').replace(/[.\s]/g, '').toUpperCase();
  const match = /^([0-9]{7,8})-([0-9K])$/.exec(limpio);
  if (!match) return null;

  const cuerpo = match[1];
  if (Number(cuerpo) === 0) return null;

  let suma = 0;
  let factor = 2;

  for (let i = cuerpo.length - 1; i >= 0; i--) {
    suma += Number(cuerpo[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }

  const resto = 11 - (suma % 11);
  const dv = resto === 11 ? '0' : resto === 10 ? 'K' : String(resto);
  return dv === match[2] ? `${cuerpo}-${dv}` : null;
}

$('sesion').addEventListener('click', () => {
  const rutInput = $('rut').value.trim();
  const nombre = $('nombre').value.trim();
  const validado = validarRUT(rutInput);

  if (!validado) {
    alert('RUT inválido: verifica el número y el dígito verificador');
    $('rut').focus();
    return;
  }

  if (nombre.length < 3) {
    alert('Ingresa el nombre completo.');
    $('nombre').focus();
    return;
  }

  person = {
    codigo: validado,
    nombre,
    zona: $('zona').value,
    turno: $('turno').value.trim()
  };

  $('rut').value = validado;
  $('activo').textContent =
    `Activo: ${nombre} · ${validado} · ${person.zona} · ${person.turno || 'Sin empresa'}`;

  calc = null;
  $('guardarDet').disabled = true;
  $('resDetencion').classList.add('hidden');
  resetReaccion();
  page('reaccion');
});

// ESTACIÓN 1: REACCIÓN

let fase = 0;
let trials = [[], []];
let state = 'idle';
let timer = null;
let start = 0;
let early = 0;

function resetReaccion() {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  fase = 0;
  trials = [[], []];
  state = 'idle';
  early = 0;

  $('resReaccion').classList.add('hidden');
  $('doble').classList.add('hidden');
  $('ensayo').disabled = false;
  $('senal').className = 'signal';
  $('senal').textContent = 'Esperando inicio';
  $('instruccion').textContent = 'Pulsa «Iniciar ensayo».';
  updateReaccion();
}

function updateReaccion() {
  $('fase').textContent = ['Referencia', 'Atención dividida', 'Finalizada'][fase];
  $('conteo').textContent = fase === 2 ? '10 / 10' : `${trials[fase].length} / 5`;
  $('ultima').textContent =
    fase < 2 && trials[fase].length
      ? `${Math.round(trials[fase].at(-1))} ms`
      : '—';
}

function median(arr) {
  const sorted = [...arr].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function beginEnsayo() {
  if (!ready() || state === 'wait' || state === 'go' || fase === 2) return;

  state = 'wait';
  $('ensayo').disabled = true;
  $('senal').className = 'signal wait';
  $('senal').textContent = 'Espera la señal roja…';
  $('instruccion').textContent = 'No anticipes la respuesta.';

  if (fase === 1) {
    $('doble').classList.remove('hidden');
    $('numeros').textContent = Array.from(
      { length: 8 },
      () => Math.floor(Math.random() * 9) + 1
    ).join(' · ');
  } else {
    $('doble').classList.add('hidden');
  }

  const delay = 1400 + Math.random() * 2200;

  timer = setTimeout(() => {
    timer = null;
    state = 'go';
    $('senal').className = 'signal go';
    $('senal').textContent = '¡PRESIONA AHORA!';
    start = performance.now();
  }, delay);
}

function pressSenal() {
  if (state === 'wait') {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    state = 'idle';
    early++;

    $('senal').className = 'signal';
    $('senal').textContent = 'Anticipación, repite';
    $('instruccion').textContent =
      `Anticipación detectada (${early} acumulada${early === 1 ? '' : 's'}). Pulsa «Iniciar ensayo» para repetir.`;
    $('ensayo').disabled = false;
    return;
  }

  if (state !== 'go') return;

  const ms = performance.now() - start;
  state = 'idle';
  $('ensayo').disabled = false;

  if (ms < 100 || ms > 5000) {
    $('senal').className = 'signal';
    $('senal').textContent = 'Fuera de rango';
    $('instruccion').textContent =
      'Respuesta fuera de rango (100–5000 ms), repite el ensayo.';
    return;
  }

  $('senal').className = 'signal done';
  $('senal').textContent = `${fmt(ms, 0)} ms`;

  trials[fase].push(ms);
  updateReaccion();

  if (trials[fase].length === 5) {
    if (fase === 0) {
      fase = 1;
      updateReaccion();
      $('instruccion').textContent =
        'Ahora realiza la tarea de atención dividida.';
    } else {
      fase = 2;
      updateReaccion();
      $('ensayo').disabled = true;
      $('doble').classList.add('hidden');

      const refMed = median(trials[0]);
      const divMed = median(trials[1]);
      const diff = divMed - refMed;
      const equiv80 = (diff / 1000) * (80 / 3.6);

      $('resReaccion').classList.remove('hidden');
      $('resReaccion').textContent =
        `Referencia: ${fmt(refMed, 0)} ms. Atención dividida: ${fmt(divMed, 0)} ms. Diferencia: ${fmt(diff, 0)} ms. Equivalencia a 80 km/h: ${fmt(equiv80, 2)} m. Anticipaciones: ${early}. No equivale a tiempo real de frenado.`;

      const persisted = add({
        estacion: 'Reacción',
        referencia_ms: Math.round(refMed),
        dividida_ms: Math.round(divMed),
        diferencia_ms: Math.round(diff),
        metros_80: equiv80.toFixed(2),
        anticipados: early,
        resultado: `${fmt(diff, 0)} ms; ${fmt(equiv80, 2)} m a 80 km/h`
      });

      alert(
        persisted
          ? 'Resultado de reacción guardado y sincronizado.'
          : 'Resultado registrado solo en memoria. Descarga el CSV antes de cerrar.'
      );
    }
  }
}

$('ensayo').addEventListener('click', beginEnsayo);
$('reiniciar').addEventListener('click', resetReaccion);

$('senal').addEventListener('pointerdown', e => {
  e.preventDefault();
  pressSenal();
});

$('senal').addEventListener('keydown', e => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    pressSenal();
  }
});

// ESTACIÓN 2: DETENCIÓN

function readNum(id, min, max) {
  const raw = $(id).value.trim();
  if (!raw) return null;
  const val = Number(raw);
  return Number.isFinite(val) && val >= min && val <= max ? val : null;
}

['vel', 'estim', 't', 'a'].forEach(id => {
  ['input', 'change'].forEach(evt => {
    $(id).addEventListener(evt, () => {
      calc = null;
      $('guardarDet').disabled = true;
      $('resDetencion').classList.add('hidden');
    });
  });
});

$('calcular').addEventListener('click', () => {
  if (!ready()) return;

  const v = readNum('vel', 1, 200);
  const e = readNum('estim', 0, 10000);
  const t = readNum('t', 0.1, 10);
  const a = readNum('a', 0.5, 10);

  if ([v, e, t, a].some(x => x === null)) {
    alert('Revisa los valores de la estimación y parámetros.');
    return;
  }

  const ms = v / 3.6;
  const dr = ms * t;
  const df = (ms * ms) / (2 * a);
  const dt = dr + df;
  const dif = e - dt;

  calc = { v, e, t, a, dr, df, dt, dif };

  $('dr').textContent = `${fmt(dr)} m`;
  $('df').textContent = `${fmt(df)} m`;
  $('dt').textContent = `${fmt(dt)} m`;

  $('marca').style.left =
    `${Math.max(0, Math.min(100, (dr / dt) * 100))}%`;

  $('comparar').textContent =
    `Estimaste ${fmt(e)} m. El modelo calcula ${fmt(dt)} m. ${
      dif < 0
        ? `Subestimaste ${fmt(-dif)} m.`
        : dif > 0
          ? `Sobreestimaste ${fmt(dif)} m.`
          : 'Coincide con el modelo.'
    }`;

  $('resDetencion').classList.remove('hidden');
  $('guardarDet').disabled = false;
});

$('guardarDet').addEventListener('click', () => {
  if (!calc || !ready()) return;

  const c = calc;

  const persisted = add({
    estacion: 'Detención',
    velocidad_kmh: c.v,
    estimacion_m: c.e,
    reaccion_s: c.t,
    desaceleracion_ms2: c.a,
    distancia_reaccion_m: c.dr.toFixed(2),
    distancia_frenado_m: c.df.toFixed(2),
    distancia_total_m: c.dt.toFixed(2),
    error_estimacion_m: c.dif.toFixed(2),
    resultado: `${c.v} km/h; total ${fmt(c.dt)} m; error ${fmt(c.dif)} m`
  });

  $('guardarDet').disabled = true;
  calc = null;

  alert(
    persisted
      ? 'Resultado guardado y sincronizado.'
      : 'Resultado registrado solo en memoria. Descarga el CSV antes de cerrar.'
  );
});

// DASHBOARD Y RESULTADOS

function latest(rows) {
  const map = new Map();

  rows.forEach(r => {
    if (
      r.codigo &&
      (!map.has(r.codigo) ||
        String(r.fecha) >= String(map.get(r.codigo).fecha))
    ) {
      map.set(r.codigo, r);
    }
  });

  return [...map.values()];
}

function toNum(x) {
  if (x === null || x === undefined || String(x).trim() === '') return null;
  const y = Number(x);
  return Number.isFinite(y) ? y : null;
}

function avg(arr) {
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function bars(id, items) {
  const el = $(id);
  el.replaceChildren();

  if (!items.length) {
    el.textContent = 'Sin datos registrados.';
    return;
  }

  const max = Math.max(1, ...items.map(x => x.v));

  items.forEach(x => {
    const row = document.createElement('div');
    row.className = 'bar-row';

    const name = document.createElement('span');
    name.textContent = x.label;

    const track = document.createElement('div');
    track.className = 'track';

    const fill = document.createElement('div');
    fill.className = 'fill';
    fill.style.width = `${(Math.max(0, x.v) / max) * 100}%`;

    track.append(fill);

    const val = document.createElement('strong');
    val.textContent = x.text ?? x.v;

    row.append(name, track, val);
    el.append(row);
  });
}

function filters() {
  [
    ['fZona', 'zona', 'Todas'],
    ['fTurno', 'turno', 'Todos']
  ].forEach(([id, key, label]) => {
    const el = $(id);
    const old = el.value;

    const values = [
      ...new Set(records.map(r => r[key]).filter(Boolean))
    ].sort();

    el.replaceChildren();

    const def = document.createElement('option');
    def.value = '';
    def.textContent = label;
    el.append(def);

    values.forEach(v => {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      el.append(opt);
    });

    el.value = values.includes(old) ? old : '';
  });
}

function dashboard() {
  filters();

  const zonaFilter = $('fZona').value;
  const turnoFilter = $('fTurno').value;

  const rows = records.filter(r =>
    (!zonaFilter || r.zona === zonaFilter) &&
    (!turnoFilter || r.turno === turnoFilter)
  );

  const p = latest(rows);
  const rr = latest(rows.filter(r => r.estacion === 'Reacción'));
  const dd = latest(rows.filter(r => r.estacion === 'Detención'));

  const ra = new Set(rr.map(r => r.codigo));
  const de = new Set(dd.map(r => r.codigo));

  $('kPersonas').textContent = p.length;
  $('kR').textContent = ra.size;
  $('kD').textContent = de.size;
  $('kAmbas').textContent = [...ra].filter(x => de.has(x)).length;

  const zones = {};
  p.forEach(r => {
    zones[r.zona] = (zones[r.zona] || 0) + 1;
  });

  bars(
    'bZonas',
    Object.entries(zones).map(([label, v]) => ({ label, v }))
  );

  const valid = rr
    .map(r => [toNum(r.referencia_ms), toNum(r.dividida_ms)])
    .filter(x => x[0] !== null && x[1] !== null);

  if (valid.length) {
    const a = avg(valid.map(x => x[0]));
    const b = avg(valid.map(x => x[1]));

    $('kBase').textContent = `${fmt(a, 0)} ms`;
    $('kDiv').textContent = `${fmt(b, 0)} ms`;
    $('kDif').textContent = `${fmt(b - a, 0)} ms`;

    bars('bReaccion', [
      { label: 'Referencia', v: a, text: `${fmt(a, 0)} ms` },
      { label: 'Dividida', v: b, text: `${fmt(b, 0)} ms` }
    ]);
  } else {
    ['kBase', 'kDiv', 'kDif'].forEach(id => {
      $(id).textContent = '—';
    });
    bars('bReaccion', []);
  }

  const errs = dd
    .map(r => toNum(r.error_estimacion_m))
    .filter(x => x !== null);

  if (errs.length) {
    const under = errs.filter(x => x < 0);
    const over = errs.filter(x => x > 0);

    $('kSub').textContent = `${under.length} / ${errs.length}`;
    $('kSubM').textContent =
      under.length ? `${fmt(avg(under.map(x => -x)))} m` : '0 m';
    $('kAbs').textContent = `${fmt(avg(errs.map(Math.abs)))} m`;

    bars('bErrores', [
      { label: 'Subestimación', v: under.length },
      { label: 'Sobreestimación', v: over.length },
      { label: 'Coincidencia', v: errs.length - under.length - over.length }
    ]);
  } else {
    ['kSub', 'kSubM', 'kAbs'].forEach(id => {
      $(id).textContent = '—';
    });
    bars('bErrores', []);
  }
}

$('fZona').addEventListener('change', dashboard);
$('fTurno').addEventListener('change', dashboard);

$('actualizar').addEventListener('click', async () => {
  const aviso = $('estadoActualizacion');
  await pullRecordsFromCloud(false);

  aviso.textContent =
    `Indicadores y gráficas actualizados: ${records.length} registros. ` +
    `${new Date().toLocaleTimeString('es-CL')}. ` +
    'Sincronizado con Firestore.';
});

window.addEventListener('storage', e => {
  if (e.key === KEY) {
    try {
      const parsed = e.newValue ? JSON.parse(e.newValue) : [];
      if (Array.isArray(parsed)) {
        records = parsed;
        render();
      }
    } catch (_) {}
  }
});

function render() {
  $('total').textContent = `${records.length} registros`;

  const tbody = $('filas');
  tbody.replaceChildren();

  records.slice(-100).reverse().forEach(r => {
    const tr = document.createElement('tr');

    const fechaTxt =
      r.fecha && !Number.isNaN(Date.parse(r.fecha))
        ? new Date(r.fecha).toLocaleString('es-CL')
        : (r.fecha || '');

    [
      fechaTxt,
      r.codigo,
      r.nombre || '',
      r.zona,
      r.turno || '',
      r.estacion,
      r.resultado
    ].forEach(v => {
      const td = document.createElement('td');
      td.textContent = v || '';
      tr.append(td);
    });

    tbody.append(tr);
  });

  dashboard();
}

function quote(v) {
  let s = String(v ?? '');
  if (/^[=+@\-\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replaceAll('"', '""')}"`;
}

$('csv').addEventListener('click', () => {
  if (!records.length) {
    alert('No hay registros.');
    return;
  }

  const cols = [
    'fecha', 'codigo', 'nombre', 'zona', 'turno', 'estacion', 'resultado',
    'referencia_ms', 'dividida_ms', 'diferencia_ms', 'metros_80', 'anticipados',
    'velocidad_kmh', 'estimacion_m', 'reaccion_s', 'desaceleracion_ms2',
    'distancia_reaccion_m', 'distancia_frenado_m', 'distancia_total_m',
    'error_estimacion_m'
  ];

  const header = cols.map(k =>
    quote(
      k === 'turno'
        ? 'empresa'
        : k === 'zona'
          ? 'tipo_participante'
          : k
    )
  ).join(';');

  const lines = records.map(r =>
    cols.map(k => quote(r[k])).join(';')
  );

  const text = `\uFEFF${[header, ...lines].join('\r\n')}`;

  const url = URL.createObjectURL(
    new Blob([text], { type: 'text/csv;charset=utf-8' })
  );

  const a = document.createElement('a');
  a.href = url;
  a.download =
    `ruta_segura_resultados_${new Date().toISOString().slice(0, 10)}.csv`;

  a.click();

  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('solicitarBorrado').addEventListener('click', () => {
  if (!records.length) {
    $('mensajeBorrado').textContent = 'No hay resultados para borrar.';
    return;
  }

  $('confirmacion').classList.remove('hidden');
  $('mensajeBorrado').textContent = 'Confirma o cancela el borrado.';
});

$('cancelar').addEventListener('click', () => {
  $('confirmacion').classList.add('hidden');
  $('mensajeBorrado').textContent = 'Borrado cancelado.';
});

$('confirmar').addEventListener('click', () => {
  records = [];
  let warning = '';

  if (storage) {
    try {
      storage.removeItem(KEY);
    } catch (_) {
      warning =
        ' No se pudo eliminar una copia persistente; abre el archivo fuera del visor restringido para gestionar ese almacenamiento.';
    }
  }

  $('confirmacion').classList.add('hidden');
  render();

  $('mensajeBorrado').textContent =
    (warning
      ? 'Resultados quitados de la vista, pero no se pudo borrar la copia persistente.'
      : 'Copia local eliminada (los registros en Firestore se mantienen intactos).') + warning;
});

render();
pullRecordsFromCloud(true);
pollTimer = setInterval(() => {
  if (document.visibilityState === 'visible') {
    pullRecordsFromCloud(true);
  }
}, 8000);

window.addEventListener('beforeunload', () => {
  if (pollTimer !== null) clearInterval(pollTimer);
});

})();