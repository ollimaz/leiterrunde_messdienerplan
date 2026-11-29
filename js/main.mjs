/* SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
const { mountApp, h, put, badge, toast, formatDate, lrPageHeader, lrFigures, field, formActions, emptyState, personPicker, listView, persistForm, menuButton, BADGE_LABELS, itemCard } = window.LeiterrundeUI;
const { t: _t } = window.LeiterrundeUI.l10n('leiterrunde_messdienerplan');

const APP = 'leiterrunde_messdienerplan';

const NAV = [
	{ route: '#/plan', label: _t('Plan'), cap: 'messdiener.read', icon: 'calendar' },
	{ route: '#/mein', label: _t('My duties'), icon: 'account' },
	{ route: '#/verwaltung', label: _t('Administration'), cap: 'messdiener.manage', section: _t('Management'), icon: 'clipboard' },
	{ route: '#/matrix', label: _t('Availability'), cap: 'messdiener.manage', icon: 'people' },
	{ route: '#/statistik', label: _t('Statistics'), cap: 'messdiener.manage', icon: 'dashboard' },
	{ route: '#/orte', label: _t('Locations'), cap: 'messdiener.manage', icon: 'list' },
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

function fillBadge(s) {
	const n = s.assigned.length;
	if (n >= s.required) return h('span', { class: 'lr-badge ok' }, n + '/' + s.required);
	if (n > 0) return h('span', { class: 'lr-badge warn' }, n + '/' + s.required);
	return h('span', { class: 'lr-badge fail' }, n + '/' + s.required);
}

function serviceCard(s, canManage) {
	return itemCard({
		title: s.title,
		href: canManage ? '#/dienst/' + s.id : null,
		trailing: fillBadge(s),
		meta: [formatDate(s.service_date), s.start_time, s.location_name].filter(Boolean).join(' · '),
		sub: s.assigned.length ? h('div', {}, ...s.assigned.map(a =>
			h('span', { class: 'lr-badge ' + (a.source === 'manual' ? 'info' : 'missing'), style: 'margin:0 4px 4px 0' }, a.person_name))) : null,
	});
}

/* ---- Plan: services + assignments of a period ---- */
async function viewPlan(v, ME, { api }) {
	const canManage = ME.caps['messdiener.manage'];
	let current = null;
	const body = h('div', {});
	const render = async () => {
		if (!current) { put(body, emptyState(_t('No periods.'))); return; }
		const services = (await api('/services?period_id=' + current)).filter(s => !selectedLocation || String(s.location_id) === selectedLocation);
		const lv = planLv;
		lv.setRows(services);
		const full = services.filter(s => s.assigned.length >= s.required).length;
		put(body, lrFigures([
			{ label: _t('Services'), value: services.length },
			{ label: _t('Fully staffed'), value: full, state: 'ok' },
			{ label: _t('Understaffed'), value: services.length - full, state: services.length > full ? 'warn' : 'ok' },
		]), lv.el);
	};
	const planLv = listView({
		scope: 'plan',
		search: { placeholder: _t('Search services …'), text: s => [s.title, s.location_name].filter(Boolean).join(' ') },
		sorts: [
			{ key: 'date', label: _t('Date'), value: s => s.service_date || '' },
			{ key: 'title', label: _t('Service'), value: s => s.title || '' },
		],
		card: (s) => serviceCard(s, canManage),
		empty: _t('No services in this period.'),
	});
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

	const matrix = canManage ? await api('/availability?period_id=' + s.period_id) : null;
	const invitedPersons = (matrix?.persons || []).map(p => ({ ...p,
		picker_sublabel: matrix.cells[s.id]?.[p.id] === 'yes' ? _t('Yes') : matrix.cells[s.id]?.[p.id] === 'no' ? _t('No') : _t('No answer'),
	}));

	const removeAssign = async (a) => {
		if (!confirm(_t('Remove {name} from this service?', { name: a.person_name }))) return;
		try { await api('/services/' + s.id + '/assignments/' + a.id, { method: 'DELETE' }); reload(); }
		catch (e) { toast(e.message); }
	};

	let pSel = null;
	const pickerWrap = h('div', {});
	const allPeople = h('input', { type: 'checkbox' });
	const renderPicker = () => {
		pSel = null;
		const locationId = selectedLocation || String(s.location_id);
		const assigned = new Set(s.assigned.map(a => a.person_id));
		const candidates = invitedPersons.filter(p => !assigned.has(p.id) && (allPeople.checked || String(p.default_location_id) === locationId));
		put(pickerWrap, personPicker({ persons: candidates, onChange: pid => { pSel = pid; } }));
	};
	allPeople.addEventListener('change', renderPicker);
	if (canManage) renderPicker();
	const assignForm = canManage ? h('div', { class: 'lr-form lr-formgrid' },
		field(_t('Person'), pickerWrap, 6),
		field(_t('Show everyone'), allPeople, 6),
		formActions(h('button', { class: 'lr-btn', onclick: async () => {
			if (!pSel) { toast(_t('Please select a person')); return; }
			try { await api('/services/' + s.id + '/assignments', { method: 'POST', json: { person_id: +pSel } }); reload(); }
			catch (e) { toast(e.message); }
		} }, _t('Assign')))) : null;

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
	const assignedChips = s.assigned.length
		? h('div', { class: 'lr-chips' }, ...s.assigned.map(a => h('span', { class: 'lr-chip' }, a.person_name,
			a.source === 'manual' ? null : h('span', { class: 'lr-muted' }, ' · ' + _t('auto')),
			canManage ? h('button', { class: 'lr-chip-x', 'aria-label': _t('Remove'), title: _t('Remove'), onclick: () => removeAssign(a) }, '×') : null)))
		: emptyState(_t('Nobody assigned yet.'));

	put(body, canManage ? form : factsDl,
		h('h2', { class: 'lr-section' }, _t('Assigned')),
		assignForm,
		assignedChips);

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
		const yesN = services.filter(s => s.state === 'yes').length, noN = services.filter(s => s.state === 'no').length;
		return h('div', {},
			h('h3', {}, period.title + ' ', badge(open ? 'open' : 'inaktiv')),
			services.length ? lrFigures(open ? [
				{ label: _t('Yes'), value: yesN, state: 'ok' },
				{ label: _t('No'), value: noN },
				{ label: _t('No answer'), value: services.length - yesN - noN, state: services.length > yesN + noN ? 'warn' : 'ok' },
			] : [
				{ label: _t('Assigned'), value: services.filter(s => s.assigned).length, state: 'ok' },
				{ label: _t('Services'), value: services.length },
			]) : null,
			services.length ? h('div', { class: 'lr-cardsgrid' }, ...services.map(s => itemCard({
				title: s.title,
				trailing: open ? badge(s.state === 'yes' ? 'ok' : s.state === 'no' ? 'fail' : 'missing') : badge(s.assigned ? 'ok' : 'missing'),
				meta: [formatDate(s.service_date), s.start_time, s.location_name].filter(Boolean).join(' · '),
				actions: open ? [
					h('button', { class: 'lr-btn' + (s.state === 'yes' ? '' : ' quiet'), onclick: () => setState(s, 'yes') }, _t('Yes')),
					h('button', { class: 'lr-btn' + (s.state === 'no' ? '' : ' quiet'), onclick: () => setState(s, 'no') }, _t('No')),
				] : null,
			})))
				: emptyState(_t('No services in this period.')));
	});
	async function setState(s, state) {
		try { await api('/availability/mine', { method: 'PUT', json: { service_id: s.id, state: s.state === state ? null : state } }); viewMein(v, ME, { api }); }
		catch (e) { toast(e.message); }
	}
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('My duties'),
		lede: _t('Mark the dates you can serve. After the period closes, your assignments appear here.') }), ...blocks);
}

/* ---- Administration: periods, services (with recurrence), invites ---- */
async function viewVerwaltung(v, ME, { api, coreApi }) {
	let current = +location.hash.split('/')[2] || null;
	const body = h('div', {});
	const render = async () => {
		const list = await periods(api, true);
		if (!current && list.length) current = list[0].id;
		if (!current) {
			put(body, emptyState(_t('No periods yet. Create one above.')));
			return;
		}
		const [period, services, invites, persons] = await Promise.all([
			api('/periods/' + current),
			api('/services?period_id=' + current),
			api('/periods/' + current + '/invites'),
			coreApi('/persons/options').catch(() => []),
		]);
		const invitedIds = new Set(invites.map(i => i.person_id));

		const delPeriod = async () => {
			if (!confirm(_t('Delete period "{title}" incl. services and answers?', { title: period.title }))) return;
			try { await api('/periods/' + period.id, { method: 'DELETE' }); periodsCache = null; current = null; render(); }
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
				periodsCache = null; render();
			} catch (e) { toast(e.message); }
		};
		const reassign = async () => {
			try {
				const r = await api('/periods/' + period.id + '/assign', { method: 'POST', json: {} });
				const gaps = Object.keys(r.unfilled || {}).length;
				toast(_t('{n} assignments made', { n: r.assigned }) + (gaps ? ' — ' + _t('{n} services understaffed', { n: gaps }) : ''), false);
				render();
			} catch (e) { toast(e.message); }
		};

		/* invites */
		let pSel = null;
		const addInvite = h('button', { class: 'lr-btn', onclick: async () => {
			if (!pSel) { toast(_t('Please select a person')); return; }
			try { await api('/periods/' + period.id + '/invites', { method: 'POST', json: { person_id: +pSel } }); render(); }
			catch (e) { toast(e.message); }
		} }, _t('Invite'));
		const removeInvite = async (inv) => {
			if (!confirm(_t('Remove {name} from this period?', { name: inv.person_name }))) return;
			try { await api('/periods/' + period.id + '/invites/' + inv.id, { method: 'DELETE' }); render(); }
			catch (e) { toast(e.message); }
		};

		put(body,
			lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: period.title,
				lede: period.status === 'open' ? _t('Poll is open – invited people can answer.') : _t('Poll closed – assignment done.'),
				actions: [
					h('button', { class: 'lr-btn', onclick: toggle }, period.status === 'open' ? _t('Close & assign') : _t('Reopen')),
					menuButton(_t('Actions'), [
						period.status === 'closed' ? { label: _t('Re-run assignment'), onclick: reassign } : null,
						{ label: _t('Delete'), danger: true, onclick: delPeriod },
					].filter(Boolean)),
				] }),
			h('h2', { class: 'lr-section' }, _t('Services'), ' ',
				h('button', { class: 'lr-btn secondary lr-btn-sm', onclick: () => location.hash = '#/dienst-neu/' + period.id }, _t('New service'))),
			(() => {
				const lv = listView({
					scope: 'verwaltung-services',
					search: { placeholder: _t('Search services …'), text: s => [s.title, s.location_name].filter(Boolean).join(' ') },
					sorts: [{ key: 'date', label: _t('Date'), value: s => s.service_date || '' }],
					card: (s) => serviceCard(s, true),
					empty: _t('No services yet.'),
				});
				lv.setRows(services);
				return lv.el;
			})(),
			h('h2', { class: 'lr-section' }, _t('Invited people')),
			h('div', { class: 'lr-form lr-formgrid' },
				field(_t('Person'), personPicker({ persons, onChange: (id) => { pSel = id; } }), 6), formActions(addInvite)),
			invites.length ? h('div', { class: 'lr-chips' }, ...invites.map(i => h('span', { class: 'lr-chip' }, i.person_name,
				h('button', { class: 'lr-chip-x', 'aria-label': _t('Remove'), title: _t('Remove'), onclick: () => removeInvite(i) }, '×'))))
				: emptyState(_t('Nobody invited yet.')));
	};

	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('Administration'),
		actions: [h('button', { class: 'lr-btn secondary', onclick: () => location.hash = '#/zeitraum-neu' }, _t('New period'))] }),
		h('div', { class: 'lr-form lr-formgrid' },
			field(_t('Period'), periodSelect(api, null, (id) => { current = id; render(); }), 4)),
		body);
	await render();
}

/* ---- Availability matrix (managers) ---- */
async function viewMatrix(v, ME, { api }) {
	let current = null;
	const body = h('div', {});
	const render = async () => {
		if (!current) { put(body, emptyState(_t('No periods.'))); return; }
		const m = await api('/availability?period_id=' + current);
		const open = m.period.status === 'open';
		const setCell = async (s, p, state) => {
			try { await api('/availability', { method: 'PUT', json: { service_id: s.id, person_id: p.id, state } }); render(); }
			catch (e) { toast(e.message); }
		};
		const stateOf = (s, p) => (m.cells[s.id] || {})[p.id];
		const answeredCells = m.services.reduce((n, s) => n + m.persons.filter(p => stateOf(s, p)).length, 0);
		const lv = listView({
			scope: 'matrix',
			search: { placeholder: _t('Search people …'), text: p => p.name },
			card: (p) => {
				const answered = m.services.filter(s => stateOf(s, p)).length;
				return itemCard({
					title: p.name,
					trailing: h('span', { class: 'lr-badge ' + (answered === m.services.length ? 'ok' : 'warn') }, answered + '/' + m.services.length),
					sub: h('div', { class: 'lr-checklist' }, ...m.services.map(s => {
						const st = stateOf(s, p);
						return h('div', { class: 'lr-checkline' },
							h('span', {}, [formatDate(s.service_date), s.start_time, s.title].filter(Boolean).join(' · ')
								+ (s.location_name ? ' (' + s.location_name + ')' : '')),
							h('span', { class: 'lr-checkline-r' },
								st === 'yes' ? h('span', { class: 'lr-badge ok' }, _t('Yes'))
									: st === 'no' ? h('span', { class: 'lr-badge fail' }, _t('No'))
									: h('span', { class: 'lr-muted' }, '–'),
								open ? h('button', { class: 'lr-btn quiet', title: _t('Yes'), onclick: () => setCell(s, p, st === 'yes' ? null : 'yes') }, '✓') : null,
								open ? h('button', { class: 'lr-btn quiet', title: _t('No'), onclick: () => setCell(s, p, st === 'no' ? null : 'no') }, '✗') : null));
					})),
				});
			},
			empty: _t('No people found.'),
		});
		lv.setRows(m.persons);
		put(body,
			open ? null : h('p', { class: 'lr-muted' }, _t('Poll is closed – answers are read-only.')),
			!m.persons.length ? emptyState(_t('Nobody invited yet.'))
				: !m.services.length ? emptyState(_t('No services in this period.'))
				: h('div', {}, lrFigures([
					{ label: _t('People'), value: m.persons.length },
					{ label: _t('Fully answered'), value: m.persons.filter(p => m.services.every(s => stateOf(s, p))).length, state: 'ok' },
					{ label: _t('Missing answers'), value: m.persons.length * m.services.length - answeredCells, state: m.persons.length * m.services.length > answeredCells ? 'warn' : 'ok' },
				]), lv.el));
	};
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('Availability'),
		actions: [periodSelect(api, null, (id) => { current = id; render(); })] }), body);
	await render();
}

/* ---- Statistics ---- */
async function viewStatistik(v, ME, { api }) {
	let current = null;
	const body = h('div', {});
	const render = async () => {
		if (!current) { put(body, emptyState(_t('No periods.'))); return; }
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
	};
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('Statistics'),
		actions: [periodSelect(api, null, (id) => { current = id; render(); })] }), body);
	await render();
}

/* ---- Locations (Kirchorte) ---- */
async function viewOrte(v, ME, { api }) {
	const reload = () => viewOrte(v, ME, { api });
	const locs = await api('/locations');
	const del = async (l) => {
		if (!confirm(_t('Delete location "{name}"? Services at it keep their reference.', { name: l.name }))) return;
		try { await api('/locations/' + l.id, { method: 'DELETE' }); reload(); }
		catch (e) { toast(e.message); }
	};
	const toggle = async (l) => {
		try { await api('/locations/' + l.id, { method: 'PUT', json: { active: !l.active } }); reload(); }
		catch (e) { toast(e.message); }
	};
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('Locations'),
		actions: ME.caps['messdiener.manage'] ? [h('button', { class: 'lr-btn secondary', onclick: () => location.hash = '#/ort-neu' }, _t('New location'))] : [] }),
		locs.length ? h('div', { class: 'lr-cardsgrid' }, ...locs.map(l => itemCard({
			title: l.name,
			trailing: badge(l.active ? 'aktiv' : 'inaktiv'),
			meta: l.address,
			actions: [menuButton(_t('Actions'), [
				{ label: l.active ? _t('Deactivate') : _t('Activate'), onclick: () => toggle(l) },
				{ label: _t('Delete'), danger: true, onclick: () => del(l) },
			])],
		})))
			: emptyState(_t('No locations yet.')));
}

async function viewOrtNeu(v, ME, { api }) {
	if (!ME.caps['messdiener.manage']) { location.hash = '#/orte'; return; }
	const nameI = h('input', {}), addrI = h('input', {});
	put(v, lrPageHeader({ kicker: _t('Leiterrunde · Altar server plan'), title: _t('New location') }),
		h('div', { class: 'lr-form lr-formgrid' }, field(_t('Name'), nameI, 4), field(_t('Address'), addrI, 6),
			formActions(
				h('button', { class: 'lr-btn', onclick: async () => {
					if (!nameI.value.trim()) { toast(_t('Name ist erforderlich')); return; }
					try { await api('/locations', { method: 'POST', json: { name: nameI.value, address: addrI.value || null } }); toast(_t('Created'), false); location.hash = '#/orte'; }
					catch (e) { toast(e.message); }
				} }, _t('Create')),
				h('button', { class: 'lr-btn secondary', onclick: () => location.hash = '#/orte' }, _t('Cancel')))));
}

async function viewDienstNeu(v, ME, { api }) {
	if (!ME.caps['messdiener.manage']) { location.hash = '#/verwaltung'; return; }
	const pid = +location.hash.split('/')[2] || null;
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
		'#/dienst-neu': viewDienstNeu,
		'#/zeitraum-neu': viewZeitraumNeu,
		'#/matrix': viewMatrix,
		'#/statistik': viewStatistik,
		'#/orte': viewOrte,
		'#/ort-neu': viewOrtNeu,
	},
	defaultRoute: '#/plan',
});
