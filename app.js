// ═══════════════════════════════════════════
//  STATE
// ═══════════════════════════════════════════
const state = {
  timezones: [],       // [{id, city}]
  selectedTime: new Date(),
  isLive: true,
  nextId: 1,
  dragId: null,
  tlDragging: false,
  tlActiveTZ: null,
};

// ═══════════════════════════════════════════
//  TIME UTILITIES
// ═══════════════════════════════════════════
function getLocalParts(date, tz) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    weekday: 'short', hour12: true
  }).formatToParts(date);
  const get = t => f.find(p => p.type === t)?.value ?? '';
  return {
    year: get('year'), month: get('month'), day: get('day'),
    hour: get('hour'), minute: get('minute'), second: get('second'),
    weekday: get('weekday'), dayPeriod: get('dayPeriod'),
  };
}

function getUTCOffsetMinutes(date, tz) {
  const utc = new Date(date.toLocaleString('en-US', {timeZone: 'UTC'}));
  const loc = new Date(date.toLocaleString('en-US', {timeZone: tz}));
  return Math.round((loc - utc) / 60000);
}

function offsetString(mins) {
  if (mins === 0) return 'UTC';
  const sign = mins > 0 ? '+' : '-';
  const a = Math.abs(mins);
  const h = Math.floor(a / 60), m = a % 60;
  return `UTC${sign}${h}${m ? ':' + String(m).padStart(2, '0') : ''}`;
}

function getTimeFraction(date, tz) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).formatToParts(date);
  const get = t => parseInt(f.find(p => p.type === t)?.value ?? 0);
  const h = get('hour') % 24; // guard against locale returning '24'
  return (h * 3600 + get('minute') * 60 + get('second')) / 86400;
}

// Convert a 0-1 timeline fraction (in given tz's local day) to a UTC Date
function fractionToDate(fraction, tz) {
  const totalMins = Math.round(fraction * 24 * 60 / 15) * 15;
  const clipped = Math.max(0, Math.min(totalMins, 24 * 60 - 15));
  const h = String(Math.floor(clipped / 60)).padStart(2, '0');
  const m = String(clipped % 60).padStart(2, '0');

  // Get the current calendar date in this timezone
  const dp = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(state.selectedTime);
  const get = t => dp.find(p => p.type === t)?.value;

  // Build ISO string with explicit offset so JS parses it as the right UTC moment
  const offMins = getUTCOffsetMinutes(state.selectedTime, tz);
  const sign = offMins >= 0 ? '+' : '-';
  const abs = Math.abs(offMins);
  const oh = String(Math.floor(abs / 60)).padStart(2, '0');
  const om = String(abs % 60).padStart(2, '0');

  return new Date(`${get('year')}-${get('month')}-${get('day')}T${h}:${m}:00${sign}${oh}:${om}`);
}

// ═══════════════════════════════════════════
//  URL SYNC
// ═══════════════════════════════════════════
function syncURL() {
  const val = state.timezones
    .map(t => encodeURIComponent(t.city.tz) + '|' + encodeURIComponent(t.city.name))
    .join(',');
  history.replaceState(null, '', val ? '#' + val : location.pathname + location.search);
}

function loadFromURL() {
  const hash = location.hash.slice(1);
  if (!hash) return;
  for (const part of hash.split(',')) {
    const sep = part.indexOf('|');
    if (sep === -1) continue;
    const tz = decodeURIComponent(part.slice(0, sep));
    const name = decodeURIComponent(part.slice(sep + 1));
    const city = CITIES.find(c => c.tz === tz && c.name === name)
               || CITIES.find(c => c.tz === tz);
    if (city) addTimezone(city, false);
  }
}

// ═══════════════════════════════════════════
//  TIMEZONE MANAGEMENT
// ═══════════════════════════════════════════
function addTimezone(city, doSync = true) {
  if (state.timezones.some(t => t.city.tz === city.tz && t.city.name === city.name)) return;
  state.timezones.push({id: state.nextId++, city});
  rebuildList();
  if (doSync) syncURL();
  updateEmpty();
}

function removeTimezone(id) {
  state.timezones = state.timezones.filter(t => t.id !== id);
  rebuildList();
  syncURL();
  updateEmpty();
}

// ═══════════════════════════════════════════
//  RENDERING
// ═══════════════════════════════════════════
function updateEmpty() {
  document.getElementById('empty').style.display =
    state.timezones.length ? 'none' : 'block';
}

function rebuildList() {
  const list = document.getElementById('tz-list');
  list.innerHTML = '';
  state.timezones.forEach(tz => list.appendChild(createRow(tz)));
  updateDisplays();
}

const LABEL_HOURS = [0, 3, 6, 9, 12, 15, 18, 21];
function fmtHourLabel(h) {
  if (h === 0) return '12am';
  if (h < 12) return h + 'am';
  if (h === 12) return '12pm';
  return (h - 12) + 'pm';
}

function createRow(tz) {
  const row = document.createElement('div');
  row.className = 'tz-row';
  row.dataset.id = tz.id;

  // Drag handle
  const handle = document.createElement('div');
  handle.className = 'drag-handle';
  handle.title = 'Drag to reorder';
  handle.innerHTML = `<svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor">
    <rect x="1" y="2" width="3" height="3" rx="1"/><rect x="6" y="2" width="3" height="3" rx="1"/>
    <rect x="1" y="7" width="3" height="3" rx="1"/><rect x="6" y="7" width="3" height="3" rx="1"/>
    <rect x="1" y="12" width="3" height="3" rx="1"/><rect x="6" y="12" width="3" height="3" rx="1"/>
  </svg>`;

  // Info panel
  const info = document.createElement('div');
  info.className = 'tz-info';
  info.innerHTML = `
    <div class="tz-city">${tz.city.name}</div>
    <div class="tz-region">${tz.city.region}</div>
    <div class="tz-time" data-time></div>
    <div class="tz-meta">
      <span class="tz-date" data-date></span>
      <span class="tz-offset" data-offset></span>
    </div>`;

  // Timeline wrapper
  const tlWrap = document.createElement('div');
  tlWrap.className = 'tz-timeline-wrap';

  // Hour labels
  const labels = document.createElement('div');
  labels.className = 'tl-labels';
  LABEL_HOURS.forEach(h => {
    const lbl = document.createElement('span');
    lbl.className = 'tl-label';
    lbl.style.left = (h / 24 * 100) + '%';
    lbl.textContent = fmtHourLabel(h);
    labels.appendChild(lbl);
  });

  // Timeline background
  const tlBg = document.createElement('div');
  tlBg.className = 'tl-bg';

  // Tick marks (every hour, major every 3)
  for (let h = 1; h < 24; h++) {
    const tick = document.createElement('div');
    tick.className = h % 3 === 0 ? 'tl-tick major' : 'tl-tick';
    tick.style.left = (h / 24 * 100) + '%';
    tlBg.appendChild(tick);
  }

  // Cursor
  const cursor = document.createElement('div');
  cursor.className = 'tl-cursor';
  const cursorLabel = document.createElement('div');
  cursorLabel.className = 'tl-cursor-label';
  cursor.appendChild(cursorLabel);
  tlBg.appendChild(cursor);

  tlWrap.appendChild(labels);
  tlWrap.appendChild(tlBg);

  // Remove button
  const rmBtn = document.createElement('button');
  rmBtn.className = 'remove-btn';
  rmBtn.innerHTML = '&times;';
  rmBtn.title = 'Remove';
  rmBtn.addEventListener('click', e => { e.stopPropagation(); removeTimezone(tz.id); });

  row.appendChild(handle);
  row.appendChild(info);
  row.appendChild(tlWrap);
  row.appendChild(rmBtn);

  // ── Timeline interaction ──
  function tlFraction(clientX) {
    const rect = tlBg.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  }

  function startTLDrag(clientX) {
    state.tlDragging = true;
    state.tlActiveTZ = tz;
    state.isLive = false;
    document.getElementById('now-btn').classList.remove('live');
    state.selectedTime = fractionToDate(tlFraction(clientX), tz.city.tz);
    updateDisplays();
  }

  tlBg.addEventListener('mousedown', e => {
    e.stopPropagation(); // prevent row drag
    startTLDrag(e.clientX);
  });

  tlBg.addEventListener('touchstart', e => {
    e.preventDefault();
    startTLDrag(e.touches[0].clientX);
  }, {passive: false});

  // ── Row drag-to-reorder ──
  row.draggable = true;

  // Track whether the mousedown was in the draggable zone (handle or info panel)
  let dragAllowed = false;
  row.addEventListener('mousedown', e => {
    dragAllowed = handle.contains(e.target) || info.contains(e.target);
  });

  row.addEventListener('dragstart', e => {
    if (!dragAllowed) { e.preventDefault(); return; }
    state.dragId = tz.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(tz.id));
    requestAnimationFrame(() => row.classList.add('dragging'));
  });

  row.addEventListener('dragend', () => {
    state.dragId = null;
    document.querySelectorAll('.tz-row').forEach(r => r.classList.remove('dragging', 'drag-over'));
  });

  row.addEventListener('dragover', e => {
    e.preventDefault();
    if (state.dragId !== null && state.dragId !== tz.id) {
      document.querySelectorAll('.tz-row.drag-over').forEach(r => r.classList.remove('drag-over'));
      row.classList.add('drag-over');
      e.dataTransfer.dropEffect = 'move';
    }
  });

  row.addEventListener('dragleave', e => {
    if (!row.contains(e.relatedTarget)) row.classList.remove('drag-over');
  });

  row.addEventListener('drop', e => {
    e.preventDefault();
    if (state.dragId !== null && state.dragId !== tz.id) {
      const fromIdx = state.timezones.findIndex(t => t.id === state.dragId);
      const toIdx = state.timezones.findIndex(t => t.id === tz.id);
      if (fromIdx !== -1 && toIdx !== -1) {
        const [moved] = state.timezones.splice(fromIdx, 1);
        state.timezones.splice(toIdx, 0, moved);
        rebuildList();
        syncURL();
      }
    }
  });

  return row;
}

function updateDisplays() {
  const now = state.selectedTime;
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

  state.timezones.forEach(tz => {
    const row = document.querySelector(`.tz-row[data-id="${tz.id}"]`);
    if (!row) return;

    const p = getLocalParts(now, tz.city.tz);
    const offMins = getUTCOffsetMinutes(now, tz.city.tz);
    const frac = getTimeFraction(now, tz.city.tz);

    row.querySelector('[data-time]').textContent = `${p.hour}:${p.minute} ${p.dayPeriod}`;
    row.querySelector('[data-date]').textContent =
      `${p.weekday}, ${months[parseInt(p.month) - 1]} ${parseInt(p.day)}`;
    row.querySelector('[data-offset]').textContent = offsetString(offMins);

    const cursor = row.querySelector('.tl-cursor');
    cursor.style.left = (frac * 100) + '%';
    cursor.querySelector('.tl-cursor-label').textContent = `${p.hour}:${p.minute}`;
  });
}

// ═══════════════════════════════════════════
//  SEARCH
// ═══════════════════════════════════════════
let searchResults = [];
let searchIdx = -1;

function filterCities(q) {
  q = q.toLowerCase().trim();
  if (!q) return [];
  const seen = new Set();
  const out = [];

  // Exact name starts with → highest priority
  for (const c of CITIES) {
    const key = c.name + '|' + c.tz;
    if (!seen.has(key) && c.name.toLowerCase().startsWith(q)) {
      out.push(c); seen.add(key);
    }
  }
  // Region starts with
  for (const c of CITIES) {
    const key = c.name + '|' + c.tz;
    if (!seen.has(key) && c.region.toLowerCase().startsWith(q)) {
      out.push(c); seen.add(key);
    }
  }
  // Name contains
  for (const c of CITIES) {
    const key = c.name + '|' + c.tz;
    if (!seen.has(key) && c.name.toLowerCase().includes(q)) {
      out.push(c); seen.add(key);
    }
  }
  // Region contains
  for (const c of CITIES) {
    const key = c.name + '|' + c.tz;
    if (!seen.has(key) && c.region.toLowerCase().includes(q)) {
      out.push(c); seen.add(key);
    }
  }

  return out.slice(0, 8);
}

function renderDropdown(cities) {
  const dd = document.getElementById('dropdown');
  searchResults = cities;
  searchIdx = -1;
  dd.innerHTML = '';

  if (!cities.length) {
    dd.classList.remove('open');
    return;
  }

  cities.forEach((city, i) => {
    const item = document.createElement('div');
    item.className = 'result-item';

    const left = document.createElement('div');
    left.className = 'result-left';
    left.innerHTML = `<div class="result-city">${city.name}</div>
                      <div class="result-region">${city.region}</div>`;

    const p = getLocalParts(new Date(), city.tz);
    const timeEl = document.createElement('div');
    timeEl.className = 'result-time';
    timeEl.textContent = `${p.hour}:${p.minute} ${p.dayPeriod}`;

    item.appendChild(left);
    item.appendChild(timeEl);

    item.addEventListener('mousedown', e => {
      e.preventDefault();
      addTimezone(city);
      document.getElementById('search').value = '';
      dd.classList.remove('open');
    });

    dd.appendChild(item);
  });

  dd.classList.add('open');
}

function setActiveResult(idx) {
  searchIdx = idx;
  document.querySelectorAll('#dropdown .result-item').forEach((el, i) => {
    el.classList.toggle('active', i === idx);
  });
}

// ═══════════════════════════════════════════
//  GLOBAL MOUSE / TOUCH FOR TIMELINE DRAG
// ═══════════════════════════════════════════
document.addEventListener('mousemove', e => {
  if (!state.tlDragging || !state.tlActiveTZ) return;
  const row = document.querySelector(`.tz-row[data-id="${state.tlActiveTZ.id}"]`);
  if (!row) return;
  const tlBg = row.querySelector('.tl-bg');
  const rect = tlBg.getBoundingClientRect();
  const f = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  state.selectedTime = fractionToDate(f, state.tlActiveTZ.city.tz);
  updateDisplays();
});

document.addEventListener('mouseup', () => { state.tlDragging = false; });

document.addEventListener('touchmove', e => {
  if (!state.tlDragging || !state.tlActiveTZ) return;
  e.preventDefault();
  const row = document.querySelector(`.tz-row[data-id="${state.tlActiveTZ.id}"]`);
  if (!row) return;
  const tlBg = row.querySelector('.tl-bg');
  const rect = tlBg.getBoundingClientRect();
  const f = Math.max(0, Math.min(1, (e.touches[0].clientX - rect.left) / rect.width));
  state.selectedTime = fractionToDate(f, state.tlActiveTZ.city.tz);
  updateDisplays();
}, {passive: false});

document.addEventListener('touchend', () => { state.tlDragging = false; });

// ═══════════════════════════════════════════
//  INIT
// ═══════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  const search = document.getElementById('search');
  const dd = document.getElementById('dropdown');
  const nowBtn = document.getElementById('now-btn');

  // Search events
  search.addEventListener('input', e => renderDropdown(filterCities(e.target.value)));

  search.addEventListener('keydown', e => {
    if (!dd.classList.contains('open')) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveResult(Math.min(searchIdx + 1, searchResults.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveResult(Math.max(searchIdx - 1, -1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const city = searchIdx >= 0 ? searchResults[searchIdx] : searchResults[0];
      if (city) { addTimezone(city); search.value = ''; dd.classList.remove('open'); }
    } else if (e.key === 'Escape') {
      dd.classList.remove('open');
    }
  });

  search.addEventListener('blur', () => setTimeout(() => dd.classList.remove('open'), 150));
  search.addEventListener('focus', () => { if (search.value) renderDropdown(filterCities(search.value)); });

  // Now button
  nowBtn.addEventListener('click', () => {
    state.isLive = true;
    state.selectedTime = new Date();
    nowBtn.classList.add('live');
    updateDisplays();
  });

  // Load from URL or set defaults
  loadFromURL();
  if (state.timezones.length === 0) {
    ['Auckland', 'Sydney', 'Rome', 'London', 'Mexico City', 'Los Angeles'].forEach(name => {
      const city = CITIES.find(c => c.name === name);
      if (city) addTimezone(city, false);
    });
    syncURL();
  }
  updateEmpty();

  // Live clock tick
  setInterval(() => {
    if (state.isLive) {
      state.selectedTime = new Date();
      updateDisplays();
    }
  }, 1000);
});
