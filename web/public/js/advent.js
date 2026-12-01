(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] === true) n.setAttribute(k, '');
      else if (attrs[k] !== false && attrs[k] != null) n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.append(c); });
    return n;
  }

  var config = null, catalog = { items: [], packs: [], roles: [], channels: [], guildId: '' };
  var claims = [], raffles = [], publication = {}, serverDate = null;
  var selected = 1, dirty = false, saving = false, pollTimer = null;
  var KIND = { item: 'Objet inventaire', pack: 'Pack spécial', libre: 'Objet libre' };

  async function api(url, opts) {
    opts = opts || {};
    opts.credentials = 'same-origin';
    var res;
    try { res = await fetch(url, opts); } catch (e) { throw Object.assign(new Error('Réseau indisponible : le Dashboard ne répond pas.'), { status: 0 }); }
    var data = null;
    try { data = await res.json(); } catch (e) { /* non JSON */ }
    if (!res.ok || !data || data.ok === false) {
      var msg = (data && data.error) || ('Erreur HTTP ' + res.status + '.');
      throw Object.assign(new Error(msg), { status: res.status });
    }
    return data;
  }
  function postJson(url, body) { return api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  function feedback(node, text, kind) { node.textContent = text || ''; node.className = 'av-feedback' + (kind ? ' ' + kind : ''); }
  function showAlert(msg) { $('av-alert').hidden = !msg; $('av-alert-text').textContent = msg || ''; }
  function uid() { return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function fmtDate(v) { if (!v) return '—'; var d = new Date(v); return isNaN(d) ? String(v) : d.toLocaleString('fr-FR', { timeZone: 'Europe/Paris' }); }
  function nameOf(list, id) { var f = list.find(function (x) { return String(x.id) === String(id); }); return f ? f.name : null; }

  function markDirty() {
    dirty = true; $('av-dirty').hidden = false;
    feedback($('av-save-feedback'), 'Modifications non enregistrées. L’aperçu et la simulation utilisent la dernière version enregistrée.');
  }
  function normalize(cfg) {
    var days = [];
    for (var d = 1; d <= 24; d++) {
      var f = (cfg.days || []).find(function (x) { return Number(x.day) === d; }) || {};
      days.push({ day: d, mode: f.mode === 'random' ? 'random' : 'common', rewards: (f.rewards || []).map(function (r) {
        return { id: r.id || uid(), label: r.label || '', weight: Number(r.weight) || 1, entries: (r.entries || []).map(function (e) { return Object.assign({}, e); }), roles: (r.roles || []).map(String), raffle: r.raffle ? { label: r.raffle.label || '', entries: (r.raffle.entries || []).map(function (e) { return Object.assign({}, e); }) } : null };
      }) });
    }
    return { revision: cfg.revision || 0, year: cfg.year || new Date().getFullYear(), enabled: !!cfg.enabled, guildId: cfg.guildId || '', channelId: cfg.channelId || '', title: cfg.title || '', message: cfg.message || '', days: days };
  }
  function dayIssue(day) {
    if (!day.rewards.length) return 'Aucune récompense : case non réclamable.';
    if (day.mode === 'common' && day.rewards.length !== 1) return 'Le mode commun exige exactement une récompense.';
    if (day.mode === 'random' && day.rewards.length < 2) return 'Le mode aléatoire exige au moins deux récompenses.';
    for (var i = 0; i < day.rewards.length; i++) {
      var r = day.rewards[i];
      if (!r.label.trim()) return 'Une récompense n’a pas de nom.';
      if (r.raffle) {
        if (!r.raffle.label.trim()) return 'Le lot à gagner de « ' + r.label + ' » n’a pas de nom.';
        if (!r.raffle.entries.length) return 'Le lot à gagner de « ' + r.label + ' » ne contient aucun objet.';
        for (var k = 0; k < r.raffle.entries.length; k++) {
          var pe = r.raffle.entries[k];
          if (!(pe.quantity >= 1)) return 'Quantité invalide dans le lot de « ' + r.label + ' ».';
          if ((pe.kind === 'item' || pe.kind === 'pack') && !pe.itemId) return 'Choisis un élément du catalogue dans le lot de « ' + r.label + ' ».';
          if (pe.kind === 'libre' && !(pe.name || '').trim()) return 'Objet libre sans nom dans le lot de « ' + r.label + ' ».';
        }
      }
      if (!r.entries.length && !r.roles.length && !r.raffle) return '« ' + r.label + ' » ne contient rien.';
      if (day.mode === 'random' && !(r.weight > 0)) return 'Chaque poids doit être supérieur à 0.';
      for (var j = 0; j < r.entries.length; j++) {
        var e = r.entries[j];
        if (!(e.quantity >= 1)) return 'Quantité invalide dans « ' + r.label + ' ».';
        if ((e.kind === 'item' || e.kind === 'pack') && !e.itemId) return 'Choisis un élément du catalogue dans « ' + r.label + ' ».';
        if (e.kind === 'libre' && !(e.name || '').trim()) return 'Objet libre sans nom dans « ' + r.label + ' ».';
      }
    }
    return null;
  }

  /* ---------- general ---------- */
  function renderGeneral() {
    $('av-enabled').checked = config.enabled;
    $('av-year').value = config.year;
    if (!config.guildId && catalog.guildId) config.guildId = catalog.guildId;
    $('av-guild').value = config.guildId || '';
    $('av-title').value = config.title;
    $('av-message').value = config.message;
    var sel = $('av-channel'); sel.textContent = '';
    sel.append(el('option', { value: '', text: '— Choisir un salon —' }));
    catalog.channels.forEach(function (c) { sel.append(el('option', { value: c.id, text: '#' + c.name })); });
    sel.append(el('option', { value: '__manual', text: 'Saisir un ID manuellement…' }));
    var known = catalog.channels.some(function (c) { return String(c.id) === String(config.channelId); });
    sel.value = known || !config.channelId ? String(config.channelId || '') : '__manual';
    $('av-channel-manual').hidden = sel.value !== '__manual';
    $('av-channel-manual').value = known ? '' : config.channelId;
    var notes = [];
    if (!catalog.channels.length) notes.push('Salons Discord indisponibles : saisis l’ID du salon.');
    if (!catalog.roles.length) notes.push('Rôles Discord indisponibles (bot hors ligne ou accès refusé) : les rôles temporaires peuvent être ajoutés par ID.');
    $('av-catalog-note').hidden = !notes.length; $('av-catalog-note').textContent = notes.join(' ');
  }
  function bindGeneral() {
    $('av-enabled').addEventListener('change', function (e) { config.enabled = e.target.checked; markDirty(); renderGrid(); });
    $('av-year').addEventListener('input', function (e) { config.year = Number(e.target.value); markDirty(); renderGrid(); });
    $('av-guild').addEventListener('input', function (e) { config.guildId = e.target.value.trim(); markDirty(); });
    $('av-title').addEventListener('input', function (e) { config.title = e.target.value; markDirty(); });
    $('av-message').addEventListener('input', function (e) { config.message = e.target.value; markDirty(); });
    $('av-channel').addEventListener('change', function (e) {
      var manual = e.target.value === '__manual';
      $('av-channel-manual').hidden = !manual;
      config.channelId = manual ? $('av-channel-manual').value.trim() : e.target.value;
      if (manual) $('av-channel-manual').focus();
      markDirty();
    });
    $('av-channel-manual').addEventListener('input', function (e) { config.channelId = e.target.value.trim(); markDirty(); });
  }

  /* ---------- grid ---------- */
  function dayStatus(d) {
    var sd = serverDate, past = false, today = false;
    if (sd && Number(sd.month) === 12 && Number(sd.year) === Number(config.year)) { past = d < sd.day; today = d === Number(sd.day); }
    else if (sd && Number(sd.year) > Number(config.year)) past = true;
    return { past: past, today: today };
  }
  function renderGrid() {
    var grid = $('av-grid'); grid.textContent = '';
    config.days.forEach(function (day) {
      var st = dayStatus(day.day), issue = dayIssue(day);
      var label = issue ? (day.rewards.length ? 'à revoir' : 'vide') : (day.mode === 'random' ? day.rewards.length + ' lots' : 'commun');
      var b = el('button', { type: 'button', role: 'tab', class: 'av-day' + (issue ? '' : ' ok') + (st.past ? ' past' : '') + (st.today ? ' today' : ''),
        'aria-selected': String(day.day === selected), tabindex: day.day === selected ? '0' : '-1', 'aria-controls': 'av-editor',
        'aria-label': day.day + ' décembre, ' + label + (st.today ? ', aujourd’hui' : '') + (st.past ? ', passé' : ''), 'data-day': day.day,
        onclick: function () { select(day.day); } }, [el('b', { text: String(day.day) }), el('small', { text: label })]);
      grid.append(b);
    });
  }
  $('av-grid').addEventListener('keydown', function (e) {
    var map = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 4, ArrowUp: -4, Home: -99, End: 99 };
    if (!(e.key in map)) return;
    e.preventDefault();
    var n = Math.min(24, Math.max(1, selected + map[e.key]));
    select(n); var btn = $('av-grid').querySelector('[data-day="' + n + '"]'); if (btn) btn.focus();
  });
  function select(d) { selected = d; renderGrid(); renderEditor(); loadPreview(); $('av-sim').hidden = true; }

  /* ---------- editor ---------- */
  function current() { return config.days[selected - 1]; }
  function renderEditor() {
    var day = current();
    $('av-day-title').textContent = selected + ' décembre ' + config.year;
    document.querySelectorAll('input[name=av-mode]').forEach(function (r) { r.checked = r.value === day.mode; });
    var issue = dayIssue(day);
    $('av-mode-help').textContent = (day.mode === 'common'
      ? 'Mode commun : chaque joueur reçoit la même récompense unique.'
      : 'Mode aléatoire : un tirage indépendant par joueur, pondéré par les poids.') + (issue ? ' — ' + issue : '');
    $('av-mode-help').style.color = issue ? 'var(--warning)' : '';
    var wrap = $('av-rewards'); wrap.textContent = '';
    if (!day.rewards.length) wrap.append(el('p', { class: 'av-empty', text: 'Aucune récompense pour ce jour. Le brouillon peut être enregistré, mais la case ne pourra pas être ouverte.' }));
    var total = day.rewards.reduce(function (s, r) { return s + (r.weight > 0 ? r.weight : 0); }, 0);
    day.rewards.forEach(function (r, i) { wrap.append(rewardCard(day, r, i, total)); });
    $('av-add-reward').disabled = day.mode === 'common' && day.rewards.length >= 1;
  }
  document.querySelectorAll('input[name=av-mode]').forEach(function (r) {
    r.addEventListener('change', function () { current().mode = r.value; markDirty(); renderEditor(); renderGrid(); });
  });
  $('av-add-reward').addEventListener('click', function () {
    var day = current();
    day.rewards.push({ id: uid(), label: 'Récompense ' + (day.rewards.length + 1), weight: 1, entries: [], roles: [], raffle: null });
    markDirty(); renderEditor(); renderGrid();
    var inputs = $('av-rewards').querySelectorAll('.av-reward-label'); if (inputs.length) inputs[inputs.length - 1].focus();
  });

  function rewardCard(day, r, idx, total) {
    var refresh = function () { markDirty(); renderGrid(); };
    var labelIn = el('input', { type: 'text', class: 'av-reward-label', maxlength: '100', value: r.label, oninput: function (e) { r.label = e.target.value; refresh(); } });
    var odds = el('span', { class: 'av-odds', text: day.mode === 'random' && total ? 'Chance : ' + (r.weight / total * 100).toFixed(1).replace('.', ',') + ' %' : '' });
    var weightIn = el('input', { type: 'number', min: '1', step: '1', value: r.weight, disabled: day.mode !== 'random',
      onchange: function (e) { r.weight = Math.max(0, Number(e.target.value) || 0); refresh(); renderEditor(); } });
    var head = el('div', { class: 'av-reward-head' }, [
      el('label', {}, [document.createTextNode('Nom de la récompense'), labelIn]),
      el('label', {}, [document.createTextNode('Poids'), weightIn, odds]),
      el('button', { type: 'button', class: 'av-btn av-x', 'aria-label': 'Supprimer la récompense ' + (r.label || idx + 1),
        onclick: function () { if (confirm('Supprimer « ' + (r.label || 'cette récompense') + ' » ?')) { day.rewards.splice(idx, 1); refresh(); renderEditor(); } }, text: 'Supprimer' })
    ]);

    var entries = el('div', { class: 'av-entries' });
    r.entries.forEach(function (e, j) { entries.append(entryRow(r, e, j)); });
    if (!r.entries.length) entries.append(el('p', { class: 'av-note', text: 'Aucun objet.' }));
    var addEntry = el('div', { class: 'av-row-actions' }, ['item', 'pack', 'libre'].map(function (k) {
      return el('button', { type: 'button', class: 'av-btn', text: '+ ' + KIND[k], onclick: function () {
        r.entries.push(k === 'libre' ? { kind: k, name: '', quantity: 1 } : { kind: k, itemId: '', quantity: 1 }); refresh(); renderEditor(); } });
    }));

    var roles = el('div', { class: 'av-roles' });
    r.roles.forEach(function (id, j) {
      var n = nameOf(catalog.roles, id);
      roles.append(el('span', { class: 'av-role' }, [document.createTextNode(n ? '@' + n : 'ID ' + id),
        el('button', { type: 'button', 'aria-label': 'Retirer le rôle ' + (n || id), text: 'Retirer', onclick: function () { r.roles.splice(j, 1); refresh(); renderEditor(); } })]));
    });
    var roleSel = el('select', { 'aria-label': 'Rôle temporaire à ajouter' }, [el('option', { value: '', text: catalog.roles.length ? '— Rôle Discord —' : 'Rôles indisponibles' })]
      .concat(catalog.roles.filter(function (x) { return r.roles.indexOf(String(x.id)) < 0; }).map(function (x) { return el('option', { value: x.id, text: '@' + x.name }); })));
    var roleId = el('input', { type: 'text', inputmode: 'numeric', placeholder: 'ou ID de rôle', 'aria-label': 'ID de rôle', maxlength: '25' });
    var roleAdd = el('div', { class: 'av-role-add' }, [roleSel, roleId, el('button', { type: 'button', class: 'av-btn', text: 'Ajouter le rôle', onclick: function () {
      var v = (roleSel.value || roleId.value).trim();
      if (!/^\d{5,25}$/.test(v)) { alert('Choisis un rôle ou saisis un ID numérique Discord.'); return; }
      if (r.roles.indexOf(v) < 0) r.roles.push(v); refresh(); renderEditor(); } })]);

    return el('article', { class: 'av-reward' }, [head,
      el('span', { class: 'av-sub', text: 'Objets du lot' }), entries, addEntry,
      el('span', { class: 'av-sub', text: 'Rôles temporaires — expirent à minuit (Paris)' }), roles, roleAdd, raffleBlock(r)]);
  }

  function raffleBlock(r) {
    var refresh = function () { markDirty(); renderGrid(); };
    var box = el('div', { class: 'av-raffle' + (r.raffle ? ' on' : '') });
    var toggle = el('label', { class: 'av-switch' }, [el('input', { type: 'checkbox', checked: !!r.raffle, onchange: function (e) {
      if (e.target.checked) r.raffle = { label: '', entries: [] };
      else if (r.raffle && (r.raffle.label || r.raffle.entries.length) && !confirm('Retirer le tirage au sort et son lot ?')) { e.target.checked = true; return; }
      else r.raffle = null;
      refresh(); renderEditor(); } }), el('span', { text: 'Ticket de tirage au sort' })]);
    box.append(toggle);
    if (!r.raffle) { box.append(el('p', { class: 'av-note', text: 'Optionnel : chaque ouverture réelle reçoit un ticket numéroté pour un lot tiré le lendemain à 9 h (Paris).' })); return box; }
    var rf = r.raffle;
    box.append(el('label', {}, [document.createTextNode('Nom du lot à gagner'), el('input', { type: 'text', maxlength: '100', placeholder: 'Ex. : Giganotosaure 150 lvl', value: rf.label, oninput: function (e) { rf.label = e.target.value; refresh(); } })]));
    var list = el('div', { class: 'av-entries' });
    rf.entries.forEach(function (e, j) { list.append(entryRow(rf, e, j)); });
    if (!rf.entries.length) list.append(el('p', { class: 'av-note', text: 'Aucun objet dans le lot : ajoute au moins un contenu d’inventaire.' }));
    box.append(el('span', { class: 'av-sub', text: 'Contenu du lot (inventaire uniquement)' }), list,
      el('div', { class: 'av-row-actions' }, ['item', 'pack', 'libre'].map(function (k) {
        return el('button', { type: 'button', class: 'av-btn', text: '+ ' + KIND[k], onclick: function () {
          rf.entries.push(k === 'libre' ? { kind: k, name: '', quantity: 1 } : { kind: k, itemId: '', quantity: 1 }); refresh(); renderEditor(); } });
      })),
      el('p', { class: 'av-note', text: 'Un ticket par ouverture réelle, numéroté à partir de 1 pour ce jour. Tirage automatique le lendemain à 09:00 (Paris), y compris du 24 au 25. Les gagnants précédents restent éligibles.' }));
    if (!r.entries.length && !r.roles.length) box.append(el('p', { class: 'av-note', text: 'Le ticket sera enregistré dans l’inventaire ; seul le gagnant recevra le lot après le tirage.' }));
    return box;
  }

  function entryRow(r, e, j) {
    var refresh = function () { markDirty(); renderGrid(); };
    var field;
    if (e.kind === 'libre') {
      field = el('input', { type: 'text', maxlength: '120', placeholder: 'Ex. : Selle Rex 450 BP', value: e.name || '', 'aria-label': 'Nom de l’objet libre',
        oninput: function (ev) { e.name = ev.target.value; refresh(); } });
    } else {
      var list = e.kind === 'pack' ? catalog.packs : catalog.items;
      field = el('select', { 'aria-label': KIND[e.kind], onchange: function (ev) { e.itemId = ev.target.value; refresh(); } },
        [el('option', { value: '', text: list.length ? '— Choisir —' : 'Catalogue vide' })].concat(list.map(function (x) { return el('option', { value: x.id, text: x.name }); })));
      if (e.itemId && !nameOf(list, e.itemId)) field.append(el('option', { value: e.itemId, text: 'Inconnu (' + e.itemId + ')' }));
      field.value = e.itemId || '';
    }
    return el('div', { class: 'av-entry' }, [
      el('span', { class: 'av-sub', text: KIND[e.kind] || e.kind }), field,
      el('input', { type: 'number', min: '1', max: '100000', step: '1', value: e.quantity, 'aria-label': 'Quantité', onchange: function (ev) { e.quantity = Math.max(1, Math.floor(Number(ev.target.value) || 1)); ev.target.value = e.quantity; refresh(); } }),
      el('button', { type: 'button', class: 'av-btn av-x', text: 'Retirer', 'aria-label': 'Retirer cet objet', onclick: function () { r.entries.splice(j, 1); refresh(); renderEditor(); } })
    ]);
  }

  /* ---------- simulate ---------- */
  $('av-simulate').addEventListener('click', async function () {
    var box = $('av-sim'), btn = this;
    btn.disabled = true; box.hidden = false; box.className = 'av-sim'; box.textContent = 'Tirage simulé en cours…';
    try {
      var data = await postJson('/avent/api/simulate', { day: selected });
      var rw = data.reward || {}; box.textContent = '';
      box.append(el('strong', { text: 'Simulation — rien n’a été crédité : ' + (rw.label || 'sans nom') }));
      (rw.credits || []).forEach(function (c) { box.append(el('div', { text: (nameOf(catalog.items, c.itemTypeId) || c.itemTypeId) + ' × ' + c.quantity })); });
      (rw.roles || []).forEach(function (id) { box.append(el('div', { text: 'Rôle ' + (nameOf(catalog.roles, id) || id) + ' jusqu’à minuit' })); });
      if (rw.raffle || rw.ticket) box.append(el('div', { text: 'Ticket 🎫 simulé pour « ' + ((rw.raffle || rw.ticket).label || (rw.ticket || {}).prizeLabel || 'lot') + ' » : aucun numéro attribué.' }));
      if (!(rw.credits || []).length && !(rw.roles || []).length) box.append(el('div', { text: 'Aucun crédit d’inventaire ni rôle (objets libres ou packs gérés à part).' }));
      if (dirty) box.append(el('p', { class: 'av-note', text: 'Basé sur la version enregistrée, pas sur tes modifications en cours.' }));
    } catch (err) { box.className = 'av-sim error'; box.textContent = 'Simulation impossible : ' + err.message; }
    finally { btn.disabled = false; }
  });

  /* ---------- preview ---------- */
  function loadPreview() {
    var img = $('av-preview'), msg = $('av-preview-msg');
    msg.hidden = false; msg.textContent = 'Génération de l’aperçu du ' + selected + ' décembre…'; img.hidden = true;
    img.onload = function () { img.hidden = false; msg.hidden = true; };
    img.onerror = function () { msg.textContent = 'Aperçu indisponible pour ce jour (erreur serveur).'; };
    img.src = '/avent/preview.png?day=' + selected + '&t=' + Date.now();
  }
  $('av-preview-refresh').addEventListener('click', loadPreview);

  /* ---------- publication ---------- */
  var STATUS = { queued: ['En file d’attente', 'st-wait'], sending: ['Envoi à vérifier', 'st-wait'], pending: ['En cours', 'st-wait'], processing: ['En cours', 'st-wait'], published: ['Publié', 'st-ok'], updated: ['Mis à jour', 'st-ok'], error: ['Erreur', 'st-err'], failed: ['Échec', 'st-err'] };
  function renderPublication() {
    var p = publication || {}, dl = $('av-pub'); dl.textContent = '';
    var s = STATUS[p.status] || [p.status || 'Jamais publié', 'st-none'];
    var rows = [['Statut', el('span', { class: 'av-status ' + s[1], text: s[0] })],
      ['Salon', document.createTextNode(p.channelId ? (nameOf(catalog.channels, p.channelId) ? '#' + nameOf(catalog.channels, p.channelId) : p.channelId) : '—')],
      ['Message', document.createTextNode(p.messageId || '—')], ['Mis à jour', document.createTextNode(fmtDate(p.updatedAt))]];
    if (p.error) rows.push(['Erreur', el('span', { class: 'st-err', text: p.error })]);
    rows.forEach(function (r) { dl.append(el('dt', { text: r[0] }), el('dd', {}, [r[1]])); });
  }
  $('av-publish').addEventListener('click', async function () {
    var fb = $('av-pub-feedback'), btn = this;
    if (dirty) return feedback(fb, 'Enregistre d’abord tes modifications : la publication utilise la configuration enregistrée.', 'error');
    btn.disabled = true; feedback(fb, 'Envoi de la demande…');
    try { await postJson('/avent/api/publish', {}); feedback(fb, 'Demande mise en file d’attente. Le bot Railway doit encore la traiter — suis le statut ci-dessus.', 'ok'); refreshState(true); }
    catch (err) { feedback(fb, 'Demande refusée : ' + err.message, 'error'); }
    finally { btn.disabled = false; }
  });

  /* ---------- claims ---------- */
  var CLAIM = { claimed: 'Reçu', delivered: 'Reçu', success: 'Reçu', pending: 'En attente', error: 'Erreur', failed: 'Échec' };
  function renderClaims() {
    var body = $('av-claims'), f = $('av-claims-day').value; body.textContent = '';
    var rows = claims.filter(function (c) { return !f || String(c.day) === f; });
    if (!rows.length) { body.append(el('tr', {}, [el('td', { colspan: '5', class: 'av-empty', text: claims.length ? 'Aucune ouverture pour ce jour.' : 'Aucune case ouverte pour l’instant. Les ouvertures réelles des joueurs apparaîtront ici.' })])); return; }
    rows.forEach(function (c) {
      var bad = /error|fail/.test(c.status) || !!c.role_error;
      body.append(el('tr', {}, [el('td', { text: fmtDate(c.created_at) }), el('td', { text: String(c.day) }), el('td', { text: String(c.user_id) }),
        el('td', {}, [document.createTextNode((c.reward && c.reward.label) || '—'), ticketCell(c)]),
        el('td', {}, [el('span', { class: 'av-status ' + (bad ? 'st-err' : /pend/.test(c.status) ? 'st-wait' : 'st-ok'), text: CLAIM[c.status] || c.status }), c.error ? el('small', { text: c.error }) : null,
          c.role_error ? el('small', { text: 'Rôle expiré, retrait à reprendre : ' + c.role_error }) : null])]));
    });
  }
  function ticketCell(c) {
    var t = c.reward && c.reward.ticket; if (!t) return null;
    var rf = raffles.find(function (x) { return String(x.id) === String(t.raffleId); });
    var txt = '🎫 n° ' + t.number + ' — ' + (t.prizeLabel || 'lot');
    if (rf && rf.winner_ticket != null) txt += Number(rf.winner_ticket) === Number(t.number) ? ' · gagnant' : ' · non gagnant';
    else txt += ' · tirage ' + fmtDate(t.drawAt);
    return el('span', { class: 'av-ticket', text: txt });
  }
  var RSTATUS = { open: ['Tickets ouverts', 'st-wait'], drawn: ['Tiré, livraison en attente', 'st-wait'], delivered: ['Livré', 'st-ok'], empty: ['Aucun ticket', 'st-none'] };
  var ANN = { pending: 'Annonce en attente', sending: 'Annonce à vérifier (envoi incertain)', published: 'Annonce publiée' };
  function renderRaffles() {
    var box = $('av-raffles'); if (!box) return; box.textContent = '';
    if (!raffles.length) { box.append(el('p', { class: 'av-empty', text: 'Aucun tirage pour l’instant. Les tirages apparaissent dès la première ouverture d’un cadeau avec ticket.' })); return; }
    raffles.slice().sort(function (a, b) { return b.day - a.day; }).forEach(function (rf) {
      var s = RSTATUS[rf.status] || [rf.status, 'st-none'];
      var won = rf.winner_ticket != null;
      var lines = [el('div', { class: 'av-raffle-top' }, [el('b', { text: rf.day + ' déc. ' + rf.year + ' — ' + ((rf.prize && rf.prize.label) || 'Lot') }), el('span', { class: 'av-status ' + s[1], text: s[0] })]),
        el('div', { class: 'av-note', text: rf.ticket_count + ' ticket(s) · tirage ' + (rf.status === 'open' ? 'prévu le ' : 'du ') + fmtDate(rf.draw_at) })];
      if (won) lines.push(el('div', { text: 'Ticket gagnant 🎫 n° ' + rf.winner_ticket + ' — ' + (rf.winner_name || rf.winner_user_id || 'joueur inconnu') }));
      if (rf.status === 'drawn') lines.push(el('div', { class: 'st-wait', text: 'Lot pas encore confirmé dans l’inventaire du gagnant.' }));
      if (won || rf.status === 'delivered') lines.push(el('div', { class: rf.announcement_status === 'published' ? 'st-ok' : 'st-wait', text: ANN[rf.announcement_status] || 'Annonce : ' + (rf.announcement_status || 'inconnue') }));
      if (rf.error) lines.push(el('small', { class: 'st-err', text: rf.error }));
      box.append(el('article', { class: 'av-raffle-card' }, lines));
    });
  }
  $('av-claims-day').addEventListener('change', renderClaims);
  for (var d = 1; d <= 24; d++) $('av-claims-day').append(el('option', { value: String(d), text: String(d) }));

  /* ---------- state / save ---------- */
  function applyMeta(data) {
    claims = data.claims || []; raffles = data.raffles || []; publication = data.publication || {}; serverDate = data.serverDate || null;
    $('av-server-date').textContent = serverDate ? 'Serveur : ' + serverDate.day + '/' + serverDate.month + '/' + serverDate.year : 'Date serveur inconnue';
    renderClaims(); renderPublication(); renderRaffles();
  }
  function setRevision() { $('av-revision').textContent = 'Révision ' + config.revision; }

  async function refreshState(metaOnly) {
    try {
      var data = await api('/avent/api/state');
      applyMeta(data);
      if (!metaOnly && !dirty) { config = normalize(data.config); setRevision(); renderAll(); }
      else if (data.config && data.config.revision !== config.revision && !saving) $('av-revision').textContent = 'Révision ' + config.revision + ' (serveur : ' + data.config.revision + ')';
    } catch (err) { if (metaOnly) feedback($('av-pub-feedback'), 'Actualisation du statut impossible : ' + err.message, 'error'); else throw err; }
  }
  function renderAll() { renderGeneral(); renderGrid(); renderEditor(); renderPublication(); }

  $('av-save').addEventListener('click', async function () {
    var fb = $('av-save-feedback'), btn = this;
    var issues = config.days.filter(function (d) { return d.rewards.length && dayIssue(d); });
    if (issues.length) { select(issues[0].day); return feedback(fb, 'Jour ' + issues[0].day + ' : ' + dayIssue(issues[0]), 'error'); }
    saving = true; btn.disabled = true; feedback(fb, 'Enregistrement…');
    try {
      var data = await postJson('/avent/api/config', { config: config });
      config = normalize(data.config); dirty = false; $('av-dirty').hidden = true; setRevision(); renderAll();
      var empty = config.days.filter(function (d) { return !d.rewards.length; }).length;
      feedback(fb, 'Enregistré (révision ' + config.revision + ').' + (empty ? ' ' + empty + ' jour(s) encore vide(s), non réclamables.' : ''), 'ok');
      loadPreview();
    } catch (err) {
      if (err.status === 409) feedback(fb, 'Conflit : un autre admin a enregistré entre-temps. Recharge pour récupérer sa version (tes modifications seront perdues).', 'error');
      else feedback(fb, 'Échec : ' + err.message, 'error');
    } finally { saving = false; btn.disabled = false; }
  });
  $('av-reload').addEventListener('click', function () {
    if (dirty && !confirm('Abandonner les modifications non enregistrées ?')) return;
    dirty = false; $('av-dirty').hidden = true; feedback($('av-save-feedback'), '');
    boot();
  });
  $('av-retry').addEventListener('click', boot);
  window.addEventListener('beforeunload', function (e) { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  async function boot() {
    $('av-loading').hidden = false; $('av-app').hidden = true; showAlert(null);
    try {
      var res = await Promise.all([api('/avent/api/state'), api('/avent/api/catalog').catch(function (err) { return { ok: false, error: err.message }; })]);
      var st = res[0], cat = res[1];
      catalog = { items: cat.items || [], packs: cat.packs || [], roles: cat.roles || [], channels: cat.channels || [], guildId: cat.guildId || '' };
      config = normalize(st.config || {}); applyMeta(st); setRevision();
      if (serverDate && Number(serverDate.month) === 12 && selected === 1) selected = Math.min(24, Number(serverDate.day)) || 1;
      $('av-loading').hidden = true; $('av-app').hidden = false;
      renderAll(); loadPreview();
      if (cat.ok === false) showAlert('Catalogue indisponible (' + cat.error + '). Les objets et packs ne peuvent pas être choisis ; saisis salon et rôles par ID.');
      clearInterval(pollTimer); pollTimer = setInterval(function () { if (!document.hidden) refreshState(true); }, 20000);
    } catch (err) {
      $('av-loading').hidden = true;
      showAlert('Impossible de charger le calendrier : ' + err.message);
    }
  }
  bindGeneral();
  boot();
})();
