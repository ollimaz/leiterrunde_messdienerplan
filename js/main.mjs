/* SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
const { mountApp, h, put, badge, toast, formatDate, lrPageHeader, lrFigures, field, formActions, emptyState, personMultiSelect, checkField, listView, persistForm, menuButton, leadCell } = window.LeiterrundeUI;
const { t: _t } = window.LeiterrundeUI.l10n('leiterrunde_messdienerplan');
const { lrLocale } = window.LeiterrundeUI;

const APP = 'leiterrunde_messdienerplan';

const NAV = [
	{ route: '#/plan', label: _t('Plan'), cap: 'messdiener.read', icon: 'calendar' },
	{ route: '#/mein', label: _t('My duties'), icon: 'account' },
	{ route: '#/messdiener', label: _t('Altar servers'), cap: 'messdiener.children', icon: 'people' },
	{ route: '#/verwaltung', label: _t('Administration'), cap: 'messdiener.manage', icon: 'clipboard' },
];

let selectedLocation = '';
async function locationSelect(api, onChange) {
	const locations = await api('/locations');
	if (!locations.some(l => String(l.id) === selectedLocation)) selectedLocation = '';
	return h('select', { 'aria-label': _t('Location'), onchange: e => { selectedLocation = e.target.value; onChange(); } },
		h('option', { value: '' }, _t('All locations')),
		...locations.map(l => h('option', { value: l.id, selected: String(l.id) === selectedLocation }, l.name)));
}

let periodsCache = null;
async function periods(api, fresh = false) {
	if (periodsCache === null || fresh) periodsCache = await api('/periods');
	return periodsCache;
}

let selectedPeriod = null;
function periodSelect(api, current, onChange) {
	current = current || selectedPeriod;
	const change = id => { selectedPeriod = id; onChange(id); };
	const sel = h('select', { onchange: (e) => change(+e.target.value) });
	periods(api).then(list => {
		put(sel, ...list.map(p => h('option', { value: p.id, selected: p.id === current ? '' : null },
			p.title + (p.status === 'closed' ? ' (' + _t('closed') + ')' : ''))));
		if (list.length) change(list.some(p => p.id === current) ? current : list[0].id);
	});
	return sel;
}

/**
 * Frame of the administration: the period is chosen once and stays the same
 * in all views. draw(body, periodId, reload) fills the view.
 */
async function managePage(v, ME, api, current, draw, { withPeriod = true, action = null } = {}) {
	if (!ME.caps['messdiener.manage']) { location.hash = '#/plan'; return; }
	const body = h('div', {});
	const tab = (hash, label) => h('button', { type: 'button', class: hash === current ? 'active' : '', 'aria-current': hash === current ? 'page' : 'false', onclick: () => { location.hash = hash; } }, label);
	const actions = action ? [action] : [];
	const show = () => { // its own box, so that a slow answer never lands in another period
		const box = h('div', {});
		put(body, box);
		return draw(box, selectedPeriod, reload);
	};
	const reload = () => managePage(v, ME, api, current, draw, { withPeriod, action });
	if (withPeriod) {
		const list = await periods(api, true);
		const wanted = +location.hash.split('/')[2] || selectedPeriod;
		selectedPeriod = (list.find(p => p.id === wanted) || list[0] || {}).id || null;
		if (list.length) actions.unshift(h('select', { 'aria-label': _t('Period'), style: 'width:auto', onchange: async (e) => {
			selectedPeriod = +e.target.value;
			if (+location.hash.split('/')[2]) { location.hash = current; return; }
			try { await show(); } catch (err) { toast(err.message); }
		} }, ...list.map(p => h('option', { value: p.id, selected: p.id === selectedPeriod ? '' : null }, p.title + (p.status === 'closed' ? ' (' + _t('closed') + ')' : '')))));
	}
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('Administration'), actions }),
		h('div', { class: 'lr-tabs' },
			tab('#/verwaltung', _t('Services and invitations')),
			tab('#/verwaltung/verfuegbarkeit', _t('Availability')),
			tab('#/verwaltung/statistik', _t('Statistics')),
			tab('#/verwaltung/orte', _t('Locations'))),
		body);
	if (withPeriod && !selectedPeriod) { put(body, emptyState(_t('No periods yet. Create one above.'))); return; }
	await show();
}

const newPeriodButton = () => h('button', { class: 'lr-btn secondary', onclick: () => { location.hash = '#/verwaltung/zeitraum-neu'; } }, _t('New period'));

function fillBadge(s) {
	const n = s.assigned.length;
	if (n >= s.required) return h('span', { class: 'lr-badge ok' }, n + '/' + s.required);
	if (n > 0) return h('span', { class: 'lr-badge warn' }, n + '/' + s.required);
	return h('span', { class: 'lr-badge fail' }, n + '/' + s.required);
}

/* e.g. "So 08.11." — weekday-first compact date for schedule contexts */
function fmtDay(d) {
	return d ? new Date(d + 'T00:00:00').toLocaleDateString(lrLocale(), { weekday: 'short', day: '2-digit', month: '2-digit' }) : '';
}

/* one service as a table row: date · title(+meta) · staffing */
function serviceRow(s, canManage) {
	return h('tr', {},
		h('td', { style: 'white-space:nowrap' }, fmtDay(s.service_date)),
		leadCell(s.title, [s.start_time, s.location_name].filter(Boolean).join(' · '), canManage ? '#/dienst/' + s.id : null),
		h('td', {}, fillBadge(s),
			s.assigned.length ? h('span', { class: 'lr-small lr-muted', style: 'margin-left:8px' }, s.assigned.map(a => a.person_name).join(', ')) : null));
}

function serviceListView(scope, canManage, empty) {
	return listView({
		scope,
		search: { placeholder: _t('Search services …'), text: s => [s.title, s.location_name].filter(Boolean).join(' ') },
		filters: [
			{ key: 'staff', label: _t('Staffing'), options: [
				{ value: '', label: _t('All services') },
				{ value: 'open', label: _t('Understaffed') },
				{ value: 'full', label: _t('Fully staffed') },
			], apply: (s, v) => v === 'open' ? s.assigned.length < s.required : v === 'full' ? s.assigned.length >= s.required : true },
		],
		sorts: [
			{ key: 'date', label: _t('Date'), value: s => (s.service_date || '') + (s.start_time || '') },
			{ key: 'title', label: _t('Service'), value: s => s.title || '' },
		],
		headers: [_t('Date'), _t('Service'), _t('Assigned')],
		row: (s) => serviceRow(s, canManage),
		empty,
	});
}

/** Cell with its own full line in the card view of small screens. */
const WIDE = 'grid-column:1/-1;white-space:normal';

/**
 * Everybody in one list. Those who cannot be chosen stay visible with the
 * reason; "Allow exceptions" makes them selectable, except where fixed is set.
 * rows: [{ person, on, reasons: [], fixed, info }], toggle(row) does the change.
 */
function choiceList({ headers, rows, places, toggle, empty }) {
	const exceptions = h('input', { type: 'checkbox' });
	const rank = (r) => r.on ? 0 : r.reasons.length ? 2 : 1;
	const byName = (r) => r.person.last_name + ', ' + r.person.first_name;
	const lv = listView({
		search: { placeholder: _t('Search altar servers …'), text: byName },
		headers, empty,
		row: (r) => {
			const off = !r.on && r.reasons.length > 0;
			const box = h('input', { type: 'checkbox', checked: r.on, disabled: off && (r.fixed || !exceptions.checked), 'aria-label': byName(r),
				onchange: async () => { box.disabled = true; await toggle(r); show(); } });
			return h('tr', { style: off ? 'color:var(--color-text-maxcontrast)' : null },
				h('td', {}, h('label', { style: 'display:flex;align-items:center;gap:12px;margin:0;padding:0;font-size:inherit;color:inherit' }, box, h('strong', {}, byName(r)))),
				h('td', { style: WIDE }, places(r.person) || '–'),
				h('td', { style: WIDE }, r.info, ...r.reasons.map(x => h('span', { class: 'lr-badge missing', style: 'margin-right:6px' }, x))));
		},
	});
	const show = () => lv.setRows([...rows].sort((a, b) => rank(a) - rank(b) || byName(a).localeCompare(byName(b), lrLocale())));
	exceptions.addEventListener('change', show);
	show();
	return h('div', {}, checkField(_t('Allow exceptions'), exceptions), lv.el);
}
const placeNames = (locs) => (p) => locs.filter(l => (p.location_ids || []).includes(l.id)).map(l => l.name).join(', ');

/* ---- Plan: services + assignments of a period ---- */
async function viewPlan(v, ME, { api }) {
	const canManage = ME.caps['messdiener.manage'];
	let current = null;
	const body = h('div', {});
	const planLv = serviceListView('plan', canManage, _t('No services in this period.'));
	const render = async () => {
		if (!current) { put(body, emptyState(_t('No periods.'))); return; }
		const services = (await api('/services?period_id=' + current)).filter(s => !selectedLocation || String(s.location_id) === selectedLocation);
		planLv.setRows(services);
		const full = services.filter(s => s.assigned.length >= s.required).length;
		put(body, lrFigures([
			{ label: _t('Services'), value: services.length },
			{ label: _t('Fully staffed'), value: full, state: 'ok' },
			{ label: _t('Understaffed'), value: services.length - full, state: services.length > full ? 'warn' : 'ok' },
		]), planLv.el);
	};
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('Plan'),
		actions: [periodSelect(api, null, (id) => { current = id; render(); })] }), body);
	await render();
}

/* ---- Service detail (managers): edit + manual assignments ---- */
async function viewDienst(v, ME, { api, coreApi }) {
	const id = location.hash.split('/')[2];
	const s = await api('/services/' + id);
	const canManage = ME.caps['messdiener.manage'];
	const body = h('div', {});
	const reload = () => viewDienst(v, ME, { api, coreApi });

	const [matrix, everyone, places] = canManage ? await Promise.all([
		api('/availability?period_id=' + s.period_id), api('/servers/options'), api('/locations')]) : [];
	const removeAssign = async (a) => {
		if (!confirm(_t('Remove {name} from this service?', { name: a.person_name }))) return;
		try { await api('/services/' + s.id + '/assignments/' + a.id, { method: 'DELETE' }); reload(); }
		catch (e) { toast(e.message); }
	};

	let assignForm = null;
	if (canManage) {
		const answers = matrix.cells[s.id] || {}, assignedIds = new Set(s.assigned.map(a => a.person_id));
		const invitedIds = new Set(matrix.persons.map(p => p.id));
		const sameDay = new Set(matrix.services.filter(o => o.id !== s.id && o.service_date === s.service_date).flatMap(o => matrix.assigned?.[o.id] || []));
		const rows = [...matrix.persons, ...everyone.filter(p => !invitedIds.has(p.id))].filter(p => !assignedIds.has(p.id)).map(person => {
			const isInvited = invitedIds.has(person.id);
			return { person, on: false, fixed: !isInvited, reasons: [
				isInvited ? null : _t('Not invited'),
				person.location_ids.length && !person.location_ids.includes(s.location_id) ? _t('Wrong church') : null,
				answers[person.id] === 'no' ? _t('No time') : null,
				sameDay.has(person.id) ? _t('Already on duty that day') : null,
			].filter(Boolean),
			info: answers[person.id] === 'yes' ? h('span', { class: 'lr-badge ok', style: 'margin-right:6px' }, _t('Yes')) : isInvited && !answers[person.id] ? _t('No answer') + ' ' : null };
		});
		assignForm = choiceList({ rows, places: placeNames(places), empty: _t('Nobody invited yet.'),
			headers: [_t('Person'), _t('Location'), _t('Answer')],
			toggle: async (r) => {
				try { await api('/services/' + s.id + '/assignments', { method: 'POST', json: { person_id: r.person.id } }); await reload(); }
				catch (e) { toast(e.message); }
			} });
	}

	const del = async () => {
		if (!confirm(_t('Delete service "{title}"?', { title: s.title }))) return;
		try { await api('/services/' + s.id, { method: 'DELETE' }); location.hash = '#/plan'; }
		catch (e) { toast(e.message); }
	};
	const delSeries = s.series_id && canManage ? async () => {
		if (!confirm(_t('Delete all services of this series?'))) return;
		try { await api('/services/series/' + s.series_id, { method: 'DELETE' }); location.hash = '#/plan'; }
		catch (e) { toast(e.message); }
	} : null;

	const inputs = {};
	let form = null;
	if (canManage) {
		form = h('div', { class: 'lr-form lr-formgrid' });
		const wrap = (k, l, span, type) => {
			inputs[k] = h('input', { value: s[k] ?? '', type: type || 'text' });
			return h('div', { class: 'lr-f col-' + span }, h('label', { class: 'lr-flabel' }, l), inputs[k]);
		};
		form.append(wrap('title', _t('Title'), 6), wrap('service_date', _t('Date'), 3, 'date'),
			wrap('start_time', _t('Time'), 3, 'time'), wrap('required', _t('Required servers'), 3, 'number'));
		const notes = h('textarea', { rows: 2 }, s.notes || '');
		form.append(field(_t('Notes'), notes, 12));
		const locSel = h('select', {});
		api('/locations').then(locs => put(locSel, ...locs.filter(l => l.active || l.id === s.location_id).map(l =>
			h('option', { value: l.id, selected: l.id === s.location_id ? '' : null }, l.name))));
		form.append(field(_t('Location'), locSel, 6));
		form.append(formActions(h('button', { class: 'lr-btn', onclick: async () => {
			try {
				await api('/services/' + s.id, { method: 'PUT', json: {
					title: inputs.title.value, service_date: inputs.service_date.value,
					start_time: inputs.start_time.value || null, required: +inputs.required.value || 0,
					location_id: +locSel.value, notes: notes.value || null } });
				toast(_t('Saved'), false); reload();
			} catch (e) { toast(e.message); }
		} }, _t('Save'))));
	}

	const factsDl = h('dl', { class: 'lr-facts' }, ...[
		[_t('Date'), formatDate(s.service_date)], [_t('Time'), s.start_time],
		[_t('Location'), s.location_name], [_t('Required servers'), s.required], [_t('Notes'), s.notes],
	].filter(r => r[1] !== null && r[1] !== undefined && r[1] !== '').flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, String(v))]));
	const assignedList = s.assigned.length
		? h('table', { class: 'lr-table' }, h('tbody', {}, ...s.assigned.map(a => h('tr', {},
			leadCell(a.person_name, a.source === 'manual' ? null : _t('auto'), null),
			h('td', { class: 'lr-actions' }, canManage ? h('button', {
				class: 'lr-btn secondary lr-btn-sm', onclick: () => removeAssign(a) }, _t('Remove')) : null)))))
		: emptyState(_t('Nobody assigned yet.'));

	put(body, canManage ? form : factsDl,
		h('h2', { class: 'lr-section' }, _t('Assigned')),
		assignedList,
		assignForm ? h('h2', { class: 'lr-section' }, _t('Assign')) : null,
		assignForm);

	const cells = matrix?.cells?.[s.id] || {};
	const invited = matrix?.persons || [];
	const yesN = invited.filter(p => cells[p.id] === 'yes').length;
	const noN = invited.filter(p => cells[p.id] === 'no').length;
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: s.title,
		lede: [formatDate(s.service_date), s.start_time, s.location_name].filter(Boolean).join(' · '),
		actions: canManage ? [menuButton(_t('Actions'), [
			delSeries ? { label: _t('Delete series'), danger: true, onclick: delSeries } : null,
			{ label: _t('Delete'), danger: true, onclick: del },
		].filter(Boolean))] : [] }),
		h('div', { style: 'margin-bottom:12px' }, h('a', { href: '#/plan' }, '← ' + _t('Back to plan'))),
		canManage && matrix ? lrFigures([
			{ label: _t('Assigned'), value: s.assigned.length + '/' + s.required, state: s.assigned.length >= s.required ? 'ok' : 'fail' },
			{ label: _t('Yes'), value: yesN },
			{ label: _t('No'), value: noN },
			{ label: _t('No answer'), value: invited.length - yesN - noN, state: invited.length > yesN + noN ? 'warn' : 'ok' },
		]) : null,
		body);
}

/* ---- My duties: self-service availability ---- */
async function viewMein(v, ME, { api }) {
	const data = await api('/availability/mine');
	if (!data.periods.length) {
		put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('My duties') }), emptyState(_t('You are not invited to any period.')));
		return;
	}
	const blocks = data.periods.map(({ period, services }) => {
		const open = period.status === 'open';
		const figuresEl = h('div', {});
		const cellEls = {};
		const updateFigures = () => {
			const yesN = services.filter(s => s.state === 'yes').length, noN = services.filter(s => s.state === 'no').length;
			put(figuresEl, services.length ? lrFigures(open ? [
				{ label: _t('Yes'), value: yesN, state: 'ok' },
				{ label: _t('No'), value: noN },
				{ label: _t('No answer'), value: services.length - yesN - noN, state: services.length > yesN + noN ? 'warn' : 'ok' },
			] : [
				{ label: _t('Assigned'), value: services.filter(s => s.assigned).length, state: 'ok' },
				{ label: _t('Services'), value: services.length },
			]) : null);
		};
		const seg = (s) => {
			const mk = (st, label) => h('button', {
				type: 'button',
				class: 'lr-seg-btn' + (s.state === st ? ' on-' + st : ''),
				'aria-pressed': s.state === st ? 'true' : 'false',
				onclick: () => setState(s, s.state === st ? null : st),
			}, label);
			return h('div', { class: 'lr-seg', role: 'group', 'aria-label': _t('Your answer') },
				mk('yes', _t('Yes')), mk('no', _t('No')));
		};
		async function setState(s, state) {
			try {
				await api('/availability/mine', { method: 'PUT', json: { service_id: s.id, state } });
				s.state = state;
				put(cellEls[s.id], seg(s));
				updateFigures();
			} catch (e) { toast(e.message); }
		}
		const bulkBtn = (label, quiet, fn) => h('button', {
			class: 'lr-btn ' + (quiet ? 'quiet ' : 'secondary ') + 'lr-btn-sm',
			onclick: async (e) => { e.target.disabled = true; for (const s of services) await fn(s); e.target.disabled = false; },
		}, label);
		const bulk = open && services.length > 1 ? h('div', { style: 'display:flex;gap:8px' },
			bulkBtn(_t('Yes to all'), false, (s) => s.state !== 'yes' ? setState(s, 'yes') : null),
			bulkBtn(_t('Clear all'), true, (s) => s.state !== null ? setState(s, null) : null)) : null;
		const table = services.length ? h('table', { class: 'lr-table' },
			h('thead', {}, h('tr', {},
				h('th', {}, _t('Service')),
				h('th', { 'data-card-label': open ? _t('Your answer') : _t('Assigned') }, open ? _t('Your answer') : _t('Assigned')))),
			h('tbody', {}, ...services.map(s => h('tr', {},
				leadCell(s.title, [fmtDay(s.service_date), s.start_time, s.location_name].filter(Boolean).join(' · ')),
				cellEls[s.id] = h('td', {}, open ? seg(s) : badge(s.assigned ? 'ok' : 'missing')))))) : null;
		updateFigures();
		return h('div', {},
			h('div', { class: 'lr-periodhead' }, h('h3', { style: 'margin:0' }, period.title, ' ', badge(open ? 'open' : 'inaktiv')), bulk),
			figuresEl,
			table || emptyState(_t('No services in this period.')));
	});
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('My duties'),
		lede: _t('Mark the dates you can serve. After the period closes, your assignments appear here.') }), ...blocks);
}

/* ---- Administration: periods, services (with recurrence), invites ---- */
async function viewVerwaltung(v, ME, { api, coreApi }) {
	await managePage(v, ME, api, '#/verwaltung', async (body, current, reload) => {
		const [period, services, invites, people, everyone, locs, matrix] = await Promise.all([
			api('/periods/' + current),
			api('/services?period_id=' + current),
			api('/periods/' + current + '/invites'),
			coreApi('/persons/options').catch(() => []),
			api('/servers/options'),
			api('/locations'),
			api('/availability?period_id=' + current).catch(() => null),
		]);
		const locName = (id) => locs.find(l => l.id === id)?.name;
		const invitedIds = new Set(invites.map(i => i.person_id));
		const answeredOf = (pid) => services.filter(s => (matrix?.cells?.[s.id] || {})[pid]).length;

		const delPeriod = async () => {
			if (!confirm(_t('Delete period "{title}" incl. services and answers?', { title: period.title }))) return;
			try { await api('/periods/' + period.id, { method: 'DELETE' }); selectedPeriod = null; if (location.hash === '#/verwaltung') reload(); else location.hash = '#/verwaltung'; }
			catch (e) { toast(e.message); }
		};
		const toggle = async () => {
			try {
				if (period.status === 'open') {
					const r = await api('/periods/' + period.id + '/close', { method: 'POST', json: {} });
					toast(_t('Period closed, {n} assignments made', { n: r.assignment.assigned }), false);
				} else {
					await api('/periods/' + period.id + '/reopen', { method: 'POST', json: {} });
					toast(_t('Period reopened'), false);
				}
				reload();
			} catch (e) { toast(e.message); }
		};
		const reassign = async () => {
			try {
				const r = await api('/periods/' + period.id + '/assign', { method: 'POST', json: {} });
				const gaps = Object.keys(r.unfilled || {}).length;
				toast(_t('{n} assignments made', { n: r.assigned }) + (gaps ? ' — ' + _t('{n} services understaffed', { n: gaps }) : ''), false);
				reload();
			} catch (e) { toast(e.message); }
		};

		/* invites: everybody is listed; who does not fit the churches of this
		   period or has no time stays visible with the reason */
		const wanted = new Set(selectedLocation ? [+selectedLocation] : services.map(s => s.location_id));
		const rowOf = (person) => {
			const places = person.location_ids || [];
			const own = services.filter(s => (!wanted.size || wanted.has(s.location_id)) && (!places.length || places.includes(s.location_id)));
			const no = own.length && own.every(s => (matrix?.cells?.[s.id] || {})[person.id] === 'no');
			const on = invitedIds.has(person.id);
			return { person, on, reasons: [
				wanted.size && places.length && !places.some(l => wanted.has(l)) ? _t('Wrong church') : null,
				no ? _t('No time') : null,
			].filter(Boolean),
			info: on ? h('span', { style: 'margin-right:6px' }, h('span', { class: 'lr-badge ok' }, _t('Invited')), ' ',
				services.length ? _t('Answered {done}/{total}', { done: answeredOf(person.id), total: services.length }) : null) : null };
		};
		const removeInvite = async (inv) => {
			if (!confirm(_t('Remove {name} from this period?', { name: inv.person_name }))) return;
			await api('/periods/' + period.id + '/invites/' + inv.id, { method: 'DELETE' });
			invites.splice(invites.indexOf(inv), 1);
			invitedIds.delete(inv.person_id);
		};
		const addInvite = async (id) => {
			invites.push(await api('/periods/' + period.id + '/invites', { method: 'POST', json: { person_id: id } }));
			invitedIds.add(id);
		};
		const known = new Set(everyone.map(p => p.id));
		const invitedOthers = (matrix?.persons || []).filter(p => !known.has(p.id));
		const inviteList = choiceList({ rows: [...everyone, ...invitedOthers].map(rowOf), places: placeNames(locs), empty: _t('No altar servers yet.'),
			headers: [_t('Person'), _t('Location'), _t('Status')],
			toggle: async (r) => {
				try {
					if (r.on) await removeInvite(invites.find(i => i.person_id === r.person.id));
					else await addInvite(r.person.id);
					Object.assign(r, rowOf(r.person)); // no reload, so that search and scrolling stay
					renderFigures();
				} catch (e) { toast(e.message); }
			} });
		/* people without a Kirchort are not altar servers, but can help out */
		const picker = personMultiSelect({
			persons: people.filter(p => !known.has(p.id)),
			isSelected: (it) => invitedIds.has(it.id),
			onAdd: async (p) => {
				if (!p || invitedIds.has(p.id)) return;
				try { await addInvite(p.id); await reload(); }
				catch (e) { toast(e.message); }
			},
		});
		const inviteAll = async (e) => {
			e.target.disabled = true;
			try {
				const r = await api('/periods/' + period.id + '/invites/bulk', { method: 'POST', json: { all: true, location_id: +selectedLocation || null } });
				toast(r.invited ? _t('{n} messdiener invited', { n: r.invited }) : _t('No new messdiener to invite'), false);
				reload();
			} catch (err) { toast(err.message); e.target.disabled = false; }
		};
		const figuresEl = h('div', {});
		const renderFigures = () => {
			const fullyAnswered = services.length ? invites.filter(i => answeredOf(i.person_id) === services.length).length : 0;
			put(figuresEl, lrFigures([
				{ label: _t('Services'), value: services.length },
				{ label: _t('Invited'), value: invites.length },
				{ label: _t('Fully answered'), value: fullyAnswered + '/' + invites.length, state: fullyAnswered >= invites.length ? 'ok' : 'warn' },
			]));
		};
		renderFigures();

		put(body,
			h('div', { class: 'lr-periodhead', style: 'margin:0 0 16px' },
				h('div', {}, period.status === 'open' ? badge('open') : null, ' ',
					period.status === 'open' ? _t('Poll is open – invited people can answer.') : _t('Poll closed – assignment done.')),
				h('div', { class: 'lr-actions', style: 'display:flex;gap:8px' },
					h('button', { class: 'lr-btn', onclick: toggle }, period.status === 'open' ? _t('Close & assign') : _t('Reopen')),
					menuButton(_t('Actions'), [
						period.status === 'closed' ? { label: _t('Re-run assignment'), onclick: reassign } : null,
						{ label: _t('Delete period'), danger: true, onclick: delPeriod },
					].filter(Boolean)))),
			figuresEl,
			h('h2', { class: 'lr-section' }, _t('Services'), ' ',
				h('button', { class: 'lr-btn secondary lr-btn-sm', onclick: () => location.hash = '#/verwaltung/dienst-neu/' + period.id }, _t('New service'))),
			(() => {
				const lv = serviceListView('verwaltung-services', true, _t('No services yet.'));
				lv.setRows(services);
				return lv.el;
			})(),
			h('h2', { class: 'lr-section' }, _t('Invited people'), ' ',
				h('button', { class: 'lr-btn secondary lr-btn-sm', title: _t('All active altar servers, and people with a default Kirchort on their person record'), onclick: inviteAll },
					selectedLocation ? _t('Invite all messdiener of {name}', { name: locName(+selectedLocation) }) : _t('Invite all messdiener'))),
			inviteList,
			h('div', { class: 'lr-form lr-formgrid', style: 'margin-top:20px' }, field(_t('Invite someone else'), picker, 6)));
	}, { action: newPeriodButton() });
}

/* ---- Availability matrix (managers): persons × services grid ---- */
async function viewMatrix(v, ME, { api }) {
	let snap = null;
	const printMatrix = () => {
		if (!snap) return;
		const { m, services, cells, assigned, open, hasAssigned } = snap;
		const stateOf = (s, p) => (cells[s.id] || {})[p.id];
		const assignedTo = (s, p) => (assigned[s.id] || []).includes(p.id);
		const w = window.open('', '_blank');
		if (!w) { toast(_t('Popup blocked – please allow popups')); return; }
		const d = w.document;
		d.title = _t('Altar server plan') + ' – ' + m.period.title;
		const st = d.createElement('style');
		st.textContent = '@page{size:landscape;margin:10mm}'
			+ 'body{font-family:-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;margin:0;color:#181818}'
			+ 'h1{font-size:17px;margin:0 0 2px}.meta{font-size:11px;color:#555;margin:0 0 10px}'
			+ 'table{border-collapse:collapse;width:100%;font-size:10px}'
			+ 'th,td{border:1px solid #c9c9c9;padding:3px 5px;text-align:center}'
			+ 'th{background:#eee;font-size:9px}.sub{font-weight:400;font-size:8px;color:#555}'
			+ 'tr>:first-child{text-align:left;font-weight:600}'
			+ '.yes{background:#c4e6cd}.no{background:#f3c3be}.none{color:#999}'
			+ '.as{background:#d7e5f7!important;border:2px solid #24477e;font-weight:700}'
			+ '.foot td{font-weight:600;background:#f5f5f5}.legend{margin-top:8px;font-size:9px;color:#555}';
		d.head.append(st);
		const h1 = d.createElement('h1'); h1.textContent = d.title;
		const meta = d.createElement('p'); meta.className = 'meta';
		meta.textContent = _t('Availability') + ' · ' + _t('Printed on') + ' ' + new Date().toLocaleDateString(lrLocale());
		const tbl = d.createElement('table');
		const thr = d.createElement('tr');
		const ph = d.createElement('th'); ph.textContent = _t('Person'); thr.append(ph);
		for (const s of services) {
			const th = d.createElement('th');
			const dt = d.createElement('div'); dt.textContent = fmtDay(s.service_date);
			const tt = d.createElement('div'); tt.className = 'sub'; tt.textContent = s.title;
			th.append(dt, tt); thr.append(th);
		}
		const thead = d.createElement('thead'); thead.append(thr); tbl.append(thead);
		const tb = d.createElement('tbody');
		for (const p of m.persons) {
			const tr = d.createElement('tr');
			const nm = d.createElement('td'); nm.textContent = p.name; tr.append(nm);
			for (const s of services) {
				const td = d.createElement('td');
				const st2 = stateOf(s, p);
				const as = assignedTo(s, p);
				td.className = (st2 || 'none') + (as ? ' as' : '');
				td.textContent = (st2 === 'yes' ? '✓' : st2 === 'no' ? '✗' : '–') + (as ? ' ★' : '');
				tr.append(td);
			}
			tb.append(tr);
		}
		tbl.append(tb);
		const fr = d.createElement('tr'); fr.className = 'foot';
		const fl = d.createElement('td'); fl.textContent = open ? _t('Yes / required') : _t('Assigned / required'); fr.append(fl);
		for (const s of services) {
			const td = d.createElement('td');
			const n = open ? m.persons.filter(p => stateOf(s, p) === 'yes').length : (assigned[s.id] || []).length;
			td.textContent = n + '/' + s.required; fr.append(td);
		}
		const tf = d.createElement('tfoot'); tf.append(fr); tbl.append(tf);
		const leg = d.createElement('p'); leg.className = 'legend';
		leg.textContent = '✓ ' + _t('can serve') + ' · ✗ ' + _t('cannot serve') + ' · – ' + _t('No answer')
			+ (hasAssigned ? ' · ★ ' + _t('assigned') : '');
		d.body.append(h1, meta, tbl, leg);
		setTimeout(() => { w.focus(); w.print(); }, 60);
	};
	await managePage(v, ME, api, '#/verwaltung/verfuegbarkeit', async (body, current) => {
		snap = null;
		const m = await api('/availability?period_id=' + current);
		const open = m.period.status === 'open';
		if (!m.persons.length) { put(body, emptyState(_t('Nobody invited yet.'))); return; }
		if (!m.services.length) { put(body, emptyState(_t('No services in this period.'))); return; }

		const services = [...m.services].sort((a, b) =>
			String(a.service_date).localeCompare(String(b.service_date))
			|| String(a.start_time || '').localeCompare(String(b.start_time || '')));
		const cells = m.cells || {};
		const assigned = m.assigned || {};
		const stateOf = (s, p) => (cells[s.id] || {})[p.id];
		const assignedTo = (s, p) => (assigned[s.id] || []).includes(p.id);
		const hasAssigned = Object.keys(assigned).length > 0;
		snap = { m, services, cells, assigned, open, hasAssigned };

		const cellEls = {}, footEls = {}, subEls = {};
		const cellMark = (s, p) => {
			const st = stateOf(s, p), as = assignedTo(s, p);
			const cls = 'lr-mcell is-' + (st || 'none') + (as ? ' is-assigned' : '');
			const label = p.name + ' – ' + fmtDay(s.service_date) + ' ' + s.title;
			const content = [st === 'yes' ? '✓' : st === 'no' ? '✗' : '–',
				as ? h('span', { class: 'lr-mcell-star', title: _t('Assigned') }, '★') : null];
			if (open) {
				return h('button', { type: 'button', class: cls, title: label,
					'aria-label': label + ': ' + (st === 'yes' ? _t('Yes') : st === 'no' ? _t('No') : _t('No answer')),
					onclick: () => cycle(s, p) }, ...content);
			}
			return h('span', { class: cls, title: label }, ...content);
		};
		const footMark = (s) => {
			const n = open
				? m.persons.filter(p => stateOf(s, p) === 'yes').length
				: (assigned[s.id] || []).length;
			const state = n >= s.required ? 'ok' : n > 0 ? 'warn' : 'fail';
			return h('span', { class: 'lr-badge ' + state }, n + '/' + s.required);
		};
		const rowSub = (p) => h('div', { class: 'lr-small lr-muted' },
			open
				? _t('Answered {done}/{total}', { done: services.filter(s => stateOf(s, p)).length, total: services.length })
				: _t('{n} duties', { n: services.filter(s => assignedTo(s, p)).length }));
		const refresh = (s, p) => {
			put(cellEls[s.id][p.id], cellMark(s, p));
			put(footEls[s.id], footMark(s));
			put(subEls[p.id], rowSub(p));
		};
		const cycle = async (s, p) => {
			const prev = stateOf(s, p);
			const next = prev === 'yes' ? 'no' : prev === 'no' ? null : 'yes';
			cells[s.id] = { ...(cells[s.id] || {}), [p.id]: next };
			refresh(s, p);
			try {
				await api('/availability', { method: 'PUT', json: { service_id: s.id, person_id: p.id, state: next } });
			} catch (e) {
				cells[s.id][p.id] = prev;
				refresh(s, p);
				toast(e.message);
			}
		};

		const table = h('table', { class: 'lr-table lr-matrix lr-keep-table' },
			h('thead', {}, h('tr', {},
				h('th', {}, _t('Person')),
				...services.map(s => h('th', { 'data-card-label': fmtDay(s.service_date) + ' ' + s.title },
					h('div', {}, fmtDay(s.service_date)),
					h('div', { class: 'lr-matrix-sub' }, s.title + (s.location_name ? ' · ' + s.location_name : '')))))),
			h('tbody', {}, ...m.persons.map(p => {
				subEls[p.id] = h('div', {});
				return h('tr', {},
					h('td', {}, h('strong', {}, p.name), subEls[p.id]),
					...services.map(s => {
						const wrap = h('div', { class: 'lr-actions' });
						(cellEls[s.id] = cellEls[s.id] || {})[p.id] = wrap;
						return h('td', {}, wrap);
					}));
			})),
			h('tfoot', {}, h('tr', {},
				h('td', {}, open ? _t('Yes / required') : _t('Assigned / required')),
				...services.map(s => footEls[s.id] = h('td', {})))));
		for (const s of services) {
			for (const p of m.persons) put(cellEls[s.id][p.id], cellMark(s, p));
			put(footEls[s.id], footMark(s));
		}
		for (const p of m.persons) put(subEls[p.id], rowSub(p));

		const answeredCells = services.reduce((n, s) => n + m.persons.filter(p => stateOf(s, p)).length, 0);
		const legend = (cls, mark, label) => h('span', {}, h('span', { class: cls }, mark), ' ', label);
		put(body,
			h('div', { class: 'lr-periodhead', style: 'margin:0 0 16px' },
				h('div', { class: 'lr-muted' }, open ? _t('Click a cell to cycle: yes → no → no answer') : _t('Poll is closed – answers are read-only.')),
				h('button', { class: 'lr-btn secondary lr-no-print', onclick: printMatrix }, _t('Print / PDF'))),
			lrFigures([
				{ label: _t('People'), value: m.persons.length },
				{ label: _t('Fully answered'), value: m.persons.filter(p => services.every(s => stateOf(s, p))).length, state: 'ok' },
				{ label: _t('Missing answers'), value: m.persons.length * services.length - answeredCells, state: m.persons.length * services.length > answeredCells ? 'warn' : 'ok' },
			]),
			h('div', { class: 'lr-tablewrap lr-matrixwrap' }, table),
			h('div', { class: 'lr-matrix-legend' },
				legend('lr-mcell is-yes', '✓', _t('can serve')),
				legend('lr-mcell is-no', '✗', _t('cannot serve')),
				legend('lr-mcell is-none', '–', _t('No answer')),
				hasAssigned ? legend('lr-mcell is-yes is-assigned', '★', _t('assigned')) : null));
	});
}

/* ---- Statistics ---- */
async function viewStatistik(v, ME, { api }) {
	await managePage(v, ME, api, '#/verwaltung/statistik', async (body, current) => {
		const st = await api('/stats?period_id=' + current);
		const locRows = Object.entries(st.by_location).map(([name, d]) => h('tr', {},
			h('td', {}, name), h('td', { class: 'num' }, d.services), h('td', { class: 'num' }, d.filled + '/' + d.slots)));
		put(body,
			window.LeiterrundeUI.lrFigures([
				{ label: _t('Services'), value: st.services },
				{ label: _t('Slots filled'), value: st.filled + '/' + st.slots, state: st.filled >= st.slots ? 'ok' : 'warn' },
				{ label: _t('Invited'), value: st.invited },
				{ label: _t('Responded'), value: st.responded + '/' + st.invited, state: st.responded >= st.invited ? 'ok' : 'warn' },
			]),
			h('h3', {}, _t('Per person')),
			st.per_person.length ? h('table', { class: 'lr-table' },
				h('thead', {}, h('tr', {}, h('th', {}, _t('Person')), h('th', { class: 'num' }, _t('Assignments')), h('th', { class: 'num' }, _t('Available')), h('th', { class: 'num' }, _t('Blocked')))),
				h('tbody', {}, ...st.per_person.map(p => h('tr', {},
					h('td', {}, p.name), h('td', { class: 'num' }, p.assigned), h('td', { class: 'num' }, p.yes), h('td', { class: 'num' }, p.no)))))
				: emptyState(_t('Nobody invited yet.')),
			h('h3', {}, _t('Per location')),
			locRows.length ? h('table', { class: 'lr-table' },
				h('thead', {}, h('tr', {}, h('th', {}, _t('Location')), h('th', { class: 'num' }, _t('Services')), h('th', { class: 'num' }, _t('Filled')))),
				h('tbody', {}, ...locRows)) : null,
			h('h3', {}, _t('Per service')),
			st.per_service.length ? h('table', { class: 'lr-table' },
				h('thead', {}, h('tr', {}, h('th', {}, _t('Date')), h('th', {}, _t('Service')), h('th', {}, _t('Location')), h('th', { class: 'num' }, _t('Yes')), h('th', { class: 'num' }, _t('Assigned')))),
				h('tbody', {}, ...st.per_service.map(s => h('tr', {},
					h('td', {}, formatDate(s.date)), h('td', {}, s.title), h('td', {}, s.location || ''),
					h('td', { class: 'num' }, s.yes), h('td', { class: 'num' }, s.assigned + '/' + s.required)))))
				: emptyState(_t('No services.')));
	});
}

/* ---- Altar servers: our own list, one tab per Kirchort ---- */
let serverQuery = '', serverStatus = 'active';
async function viewMessdiener(v, ME, { api }) {
	if (!ME.caps['messdiener.children']) { location.hash = '#/plan'; return; }
	const reload = () => viewMessdiener(v, ME, { api });
	const [servers, locs] = await Promise.all([api('/servers'), api('/locations')]);
	const change = async (fn) => { try { await fn(); await reload(); } catch (e) { toast(e.message); } };
	const name = (s) => s.first_name + ' ' + s.last_name;
	const setActive = (s) => change(() => api('/servers/' + s.id, { method: 'PUT', json: { active: !s.active } }));
	const del = (s) => {
		if (!confirm(_t('Delete {name} with all answers and duties? To keep past plans complete, deactivate instead.', { name: name(s) }))) return;
		return change(() => api('/servers/' + s.id, { method: 'DELETE' }));
	};
	const editRoute = (s) => '#/messdiener/bearbeiten/' + s.id;
	const locNames = (s) => locs.filter(l => s.location_ids.includes(l.id)).map(l => l.name).join(', ');
	const row = (s) => h('tr', {},
		leadCell(s.last_name + ', ' + s.first_name, s.notes, editRoute(s)),
		h('td', {}, s.birthdate ? formatDate(s.birthdate) : '–'),
		h('td', { style: WIDE }, locNames(s)),
		h('td', {}, s.guardian_name || '–'),
		h('td', {}, s.phone ? h('div', {}, h('a', { href: 'tel:' + s.phone.replace(/[^+\d]/g, '') }, s.phone)) : null,
			s.email ? h('div', {}, h('a', { href: 'mailto:' + s.email }, s.email)) : null,
			s.phone || s.email ? null : '–'),
		h('td', { class: 'lr-actions' }, s.active ? null : badge('inaktiv'), menuButton(_t('Actions'), [
			{ label: _t('Edit'), onclick: () => { location.hash = editRoute(s); } },
			{ label: s.active ? _t('Deactivate') : _t('Activate'), onclick: () => setActive(s) },
			{ label: _t('Delete'), danger: true, onclick: () => del(s) },
		])));
	const tabs = h('div', { class: 'lr-tabs' }), list = h('div', {});
	const render = () => {
		const q = serverQuery.trim().toLowerCase();
		const found = servers.filter(s => (!serverStatus || s.active === (serverStatus === 'active'))
			&& (!q || [name(s), s.guardian_name].join(' ').toLowerCase().includes(q)));
		const at = (id) => found.filter(s => !id || s.location_ids.includes(+id));
		const pick = (id) => { // the tabs and the choice in the sidebar are the same filter
			selectedLocation = id;
			const side = document.getElementById('lr-location-filter');
			if (side) side.value = id;
			render();
		};
		const tab = (id, label) => h('button', { type: 'button', class: selectedLocation === id ? 'active' : '', 'aria-current': selectedLocation === id ? 'page' : 'false', onclick: () => pick(id) },
			label + ' (' + at(id).length + ')');
		put(tabs, tab('', _t('All')), ...locs.filter(l => l.active || at(l.id).length).map(l => tab(String(l.id), l.name)));
		const shown = at(selectedLocation);
		put(list, shown.length ? h('table', { class: 'lr-table' },
			h('thead', {}, h('tr', {}, h('th', {}, _t('Name')), h('th', {}, _t('Date of birth')), h('th', {}, _t('Location')), h('th', {}, _t('Parents')), h('th', {}, _t('Contact')), h('th', {}))),
			h('tbody', {}, ...shown.map(row)))
			: emptyState(servers.length ? _t('No altar servers found.') : _t('No altar servers yet.')));
	};
	const search = h('input', { type: 'search', placeholder: _t('Search altar servers …'), 'aria-label': _t('Search altar servers …'), value: serverQuery, oninput: (e) => { serverQuery = e.target.value; render(); } });
	const status = h('select', { 'aria-label': _t('Status'), onchange: (e) => { serverStatus = e.target.value; render(); } },
		...[['active', _t('Active')], ['inactive', _t('Inactive')], ['', _t('All')]].map(([val, label]) => h('option', { value: val, selected: val === serverStatus }, label)));
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('Altar servers'),
		lede: _t('Children without a Nextcloud account. Leaders who also serve stay in the people list.'),
		actions: [h('button', { class: 'lr-btn', onclick: () => { location.hash = '#/messdiener/neu'; } }, _t('New altar server'))] }),
		tabs, h('div', { class: 'lr-search' }, search, status), list);
	render();
}

async function serverForm(v, ME, api, server) {
	const back = () => { location.hash = '#/messdiener'; };
	const s = server || {};
	const locs = (await api('/locations')).filter(l => l.active || s.location_ids?.includes(l.id));
	const input = (key, attrs = {}) => h('input', { value: s[key] ?? '', ...attrs });
	const f = {
		first_name: input('first_name', { maxlength: 100 }), last_name: input('last_name', { maxlength: 100 }),
		birthdate: input('birthdate', { type: 'date' }), guardian_name: input('guardian_name', { maxlength: 200 }),
		phone: input('phone', { type: 'tel', maxlength: 100 }), email: input('email', { type: 'email', maxlength: 255 }),
		notes: input('notes', { maxlength: 2000 }),
	};
	const boxes = locs.map(l => [l.id, l.name, h('input', { type: 'checkbox', checked: s.location_ids ? s.location_ids.includes(l.id) : String(l.id) === selectedLocation || locs.length === 1 })]);
	const save = async (again) => {
		const json = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value.trim() || null]));
		json.location_ids = boxes.filter(([, , box]) => box.checked).map(([id]) => id);
		if (!json.first_name || !json.last_name) { toast(_t('First and last name are required')); return; }
		if (!json.location_ids.length) { toast(_t('Choose at least one location')); return; }
		try {
			await api(server ? '/servers/' + s.id : '/servers', { method: server ? 'PUT' : 'POST', json });
			toast(_t('Saved'), false);
			if (!again) { back(); return; }
			for (const k of ['first_name', 'birthdate', 'notes']) f[k].value = ''; // siblings share the rest
			f.first_name.focus();
		} catch (e) { toast(e.message); }
	};
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: server ? s.first_name + ' ' + s.last_name : _t('New altar server') }),
		locs.length ? h('div', { class: 'lr-form lr-formgrid' },
			field(_t('First name'), f.first_name, 4), field(_t('Last name'), f.last_name, 4), field(_t('Date of birth'), f.birthdate, 4),
			field(_t('Locations'), h('div', {}, ...boxes.map(([, label, box]) => checkField(label, box))), 12),
			field(_t('Parents'), f.guardian_name, 4), field(_t('Phone'), f.phone, 4), field(_t('Email'), f.email, 4),
			field(_t('Notes'), f.notes, 12),
			formActions(
				h('button', { class: 'lr-btn', onclick: () => save(false) }, _t('Save')),
				server ? null : h('button', { class: 'lr-btn secondary', onclick: () => save(true) }, _t('Save and add sibling')),
				h('button', { class: 'lr-btn secondary', onclick: back }, _t('Cancel'))))
			: emptyState(_t('Create a location first.')));
}
async function viewMessdienerNeu(v, ME, { api }) {
	if (!ME.caps['messdiener.children']) { location.hash = '#/plan'; return; }
	await serverForm(v, ME, api, null);
}
async function viewMessdienerBearbeiten(v, ME, { api }) {
	if (!ME.caps['messdiener.children']) { location.hash = '#/plan'; return; }
	await serverForm(v, ME, api, await api('/servers/' + location.hash.split('/')[3]));
}

/* ---- Locations (Kirchorte) ---- */
async function viewOrte(v, ME, { api }) {
	await managePage(v, ME, api, '#/verwaltung/orte', async (body, _period, reload) => {
		const locs = await api('/locations');
		const del = async (l) => {
			if (!confirm(_t('Delete location "{name}"?', { name: l.name }))) return;
			try { await api('/locations/' + l.id, { method: 'DELETE' }); reload(); }
			catch (e) { toast(e.message); }
		};
		const toggle = async (l) => {
			try { await api('/locations/' + l.id, { method: 'PUT', json: { active: !l.active } }); reload(); }
			catch (e) { toast(e.message); }
		};
		put(body,
			h('p', { class: 'lr-muted' }, _t('Apply to all periods.')),
			locs.length ? h('table', { class: 'lr-table' },
				h('thead', {}, h('tr', {}, h('th', {}, _t('Location')), h('th', {}, _t('Status')), h('th', {}))),
				h('tbody', {}, ...locs.map(l => h('tr', {},
					leadCell(l.name, l.address),
					h('td', {}, badge(l.active ? 'aktiv' : 'inaktiv')),
					h('td', { class: 'lr-actions' }, menuButton(_t('Actions'), [
						{ label: l.active ? _t('Deactivate') : _t('Activate'), onclick: () => toggle(l) },
						{ label: _t('Delete'), danger: true, onclick: () => del(l) },
					]))))))
				: emptyState(_t('No locations yet.')));
	}, { withPeriod: false, action: h('button', { class: 'lr-btn secondary', onclick: () => { location.hash = '#/verwaltung/ort-neu'; } }, _t('New location')) });
}

async function viewOrtNeu(v, ME, { api }) {
	if (!ME.caps['messdiener.manage']) { location.hash = '#/plan'; return; }
	const nameI = h('input', { maxlength: 255 }), addrI = h('input', { maxlength: 500 });
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('New location') }),
		h('div', { class: 'lr-form lr-formgrid' }, field(_t('Name'), nameI, 4), field(_t('Address'), addrI, 6),
			formActions(
				h('button', { class: 'lr-btn', onclick: async () => {
					if (!nameI.value.trim()) { toast(_t('Name ist erforderlich')); return; }
					try { await api('/locations', { method: 'POST', json: { name: nameI.value.trim(), address: addrI.value.trim() || null } }); toast(_t('Created'), false); location.hash = '#/verwaltung/orte'; }
					catch (e) { toast(e.message); }
				} }, _t('Create')),
				h('button', { class: 'lr-btn secondary', onclick: () => location.hash = '#/verwaltung/orte' }, _t('Cancel')))));
}

async function viewDienstNeu(v, ME, { api }) {
	if (!ME.caps['messdiener.manage']) { location.hash = '#/verwaltung'; return; }
	const pid = +location.hash.split('/')[3] || null;
	const [locs, list] = await Promise.all([api('/locations'), periods(api, true)]);
	const period = list.find(p => p.id === pid) || list[0];
	if (!period) { location.hash = '#/verwaltung'; return; }
	const tI = h('input', {}), dI = h('input', { type: 'date' }), timeI = h('input', { type: 'time' }),
		reqI = h('input', { type: 'number', value: 2, min: 0, max: 50 }), notesI = h('input', {}),
		repeatSel = h('select', {}, ...[['none', _t('No repeat')], ['weekly', _t('Weekly')], ['biweekly', _t('Every 2 weeks')], ['monthly', _t('Monthly')]].map(([v2, l]) => h('option', { value: v2 }, l))),
		untilI = h('input', { type: 'date' });
	const locSel = h('select', {}, ...locs.filter(l => l.active).map(l => h('option', { value: l.id }, l.name)));
	const form = h('div', { class: 'lr-form lr-formgrid' },
		field(_t('Title'), tI, 4), field(_t('Location'), locSel, 4), field(_t('Date'), dI, 2), field(_t('Time'), timeI, 2),
		field(_t('Required servers'), reqI, 2), field(_t('Repeat'), repeatSel, 3), field(_t('Repeat until'), untilI, 3), field(_t('Notes'), notesI, 4),
		formActions(
			h('button', { class: 'lr-btn', onclick: async () => {
				if (!tI.value.trim() || !dI.value || !locSel.value) { toast(_t('Please fill title, date and location')); return; }
				try {
					await api('/services', { method: 'POST', json: {
						title: tI.value, period_id: period.id, location_id: +locSel.value, service_date: dI.value,
						start_time: timeI.value || null, required: +reqI.value || 0, notes: notesI.value || null,
						repeat: repeatSel.value, repeat_until: untilI.value || null } });
					serviceDraft.clear(); toast(_t('Created'), false); location.hash = '#/verwaltung/' + period.id;
				} catch (e) { toast(e.message); }
			} }, _t('Create')),
			h('button', { class: 'lr-btn secondary', onclick: () => location.hash = '#/verwaltung/' + period.id }, _t('Cancel'))));
	const serviceDraft = persistForm(form, APP + '.service-new');
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('New service'), lede: period.title }), form);
}

async function viewZeitraumNeu(v, ME, { api }) {
	if (!ME.caps['messdiener.manage']) { location.hash = '#/verwaltung'; return; }
	const titleI = h('input', {});
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('New period') }),
		h('div', { class: 'lr-form lr-formgrid' }, field(_t('Title'), titleI, 6),
			formActions(
				h('button', { class: 'lr-btn', onclick: async () => {
					if (!titleI.value.trim()) { toast(_t('Titel ist erforderlich')); return; }
					try { const p = await api('/periods', { method: 'POST', json: { title: titleI.value } }); periodsCache = null; toast(_t('Created'), false); location.hash = '#/verwaltung/' + p.id; }
					catch (e) { toast(e.message); }
				} }, _t('Create period')),
				h('button', { class: 'lr-btn secondary', onclick: () => location.hash = '#/verwaltung' }, _t('Cancel')))));
}

/** Old addresses, still used in bookmarks. */
const MOVED = Object.fromEntries(Object.entries({
	'#/matrix': '#/verwaltung/verfuegbarkeit',
	'#/statistik': '#/verwaltung/statistik',
	'#/orte': '#/verwaltung/orte',
	'#/ort-neu': '#/verwaltung/ort-neu',
	'#/zeitraum-neu': '#/verwaltung/zeitraum-neu',
}).map(([from, to]) => [from, async () => { location.replace(to); }]));

mountApp({
	appId: APP,
	title: _t('Altar server plan'),
	nav: NAV,
	navigationHeader: async (ME, { api, refresh }) => ME.caps['messdiener.read'] || ME.caps['messdiener.manage']
		? h('div', {}, h('label', { for: 'lr-location-filter', class: 'lr-flabel' }, _t('Location')),
			Object.assign(await locationSelect(api, refresh), { id: 'lr-location-filter' })) : null,
	routes: {
		'#/plan': viewPlan,
		'#/dienst': viewDienst,
		'#/mein': viewMein,
		'#/verwaltung': viewVerwaltung,
		'#/verwaltung/dienst-neu': viewDienstNeu,
		'#/verwaltung/zeitraum-neu': viewZeitraumNeu,
		'#/verwaltung/verfuegbarkeit': viewMatrix,
		'#/verwaltung/statistik': viewStatistik,
		'#/messdiener': viewMessdiener,
		'#/messdiener/neu': viewMessdienerNeu,
		'#/messdiener/bearbeiten': viewMessdienerBearbeiten,
		'#/verwaltung/orte': viewOrte,
		'#/verwaltung/ort-neu': viewOrtNeu,
		...MOVED,
	},
	defaultRoute: '#/plan',
});
