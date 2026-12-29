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
	{ route: '#/kirchorte', label: _t('Locations'), cap: 'messdiener.manage', icon: 'map-marker' },
];

let selectedLocation = '';
async function locationSelect(api, onChange) {
	const locations = await api('/locations');
	if (!locations.some(l => String(l.id) === selectedLocation)) selectedLocation = '';
	return h('select', { 'aria-label': _t('Location'), onchange: e => { selectedLocation = e.target.value; onChange(); } },
		h('option', { value: '' }, _t('All locations')),
		...locations.map(l => h('option', { value: l.id, selected: String(l.id) === selectedLocation }, l.name)));
}

/** Hides the filter for the location where it has no effect. */
const usesLocation = () => !location.hash || /^#\/plan(\/(einladen|antworten|\d+))?$/.test(location.hash);

let periodsCache = null;
async function periods(api, fresh = false) {
	if (periodsCache === null || fresh) periodsCache = await api('/periods');
	return periodsCache;
}
let selectedPeriod = null;
/** All periods; keeps the chosen one, or takes the one of the address or the first. */
async function choosePeriod(api) {
	const list = await periods(api, true);
	const wanted = +location.hash.split('/')[2] || selectedPeriod;
	selectedPeriod = (list.find(p => p.id === wanted) || list[0] || {}).id || null;
	return list;
}

const KICKER = _t('Leiterrunde · Altar server plan');
const go = (hash) => () => { location.hash = hash; };
const btn = (label, onclick, kind = 'secondary', attrs = {}) => h('button', { type: 'button', class: 'lr-btn ' + kind, onclick, ...attrs }, label);
const backLink = (hash, label) => h('div', { style: 'margin-bottom:12px' }, h('a', { href: hash }, '← ' + label));
const today = () => { const n = new Date(); return [n.getFullYear(), n.getMonth() + 1, n.getDate()].map(x => String(x).padStart(2, '0')).join('-'); };
/** From this many rows on, a list gets a search field. */
const MANY = 8;

/**
 * Small window for a task that is not needed all the time.
 * actions: [[label, async () => false to stay open], ...], the first one is the main one.
 */
function openDialog(title, content, actions) {
	const error = h('p', { role: 'alert', style: 'color:var(--color-error-text);margin:12px 0 0' });
	const close = () => { box.close(); box.remove(); };
	const run = (label, fn, kind) => {
		const el = btn(label, async () => {
			el.disabled = true;
			put(error);
			try { if (await fn() !== false) close(); }
			catch (e) { put(error, e.message); } // a toast would lie behind the window
			el.disabled = false;
		}, kind);
		return el;
	};
	const box = h('dialog', { 'aria-label': title, style: 'margin:auto;width:min(560px,calc(100vw - 32px));max-height:calc(100vh - 64px);overflow:auto;box-sizing:border-box;padding:24px;border:0;border-radius:var(--border-radius-container,12px);background:var(--color-main-background);color:var(--color-main-text);box-shadow:0 8px 40px rgba(0,0,0,.35)' },
		h('h2', { style: 'margin:0 0 16px' }, title),
		h('div', { class: 'lr-form lr-formgrid' }, ...content), error,
		h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-top:20px' }, ...actions.map(([label, fn], i) => run(label, fn, i ? 'secondary' : '')), btn(_t('Cancel'), () => close(), 'quiet')));
	box.addEventListener('cancel', () => box.remove());
	(document.getElementById('leiterrunde-app') || document.body).append(box);
	box.showModal();
}
const wide = (...content) => h('div', { class: 'lr-f col-12' }, ...content);

function fillBadge(s) {
	const n = s.assigned.length;
	return h('span', { class: 'lr-badge ' + (n >= s.required ? 'ok' : n > 0 ? 'warn' : 'fail') }, n + '/' + s.required);
}

/* e.g. "So 08.11." — weekday-first compact date for schedule contexts */
function fmtDay(d) {
	return d ? new Date(d + 'T00:00:00').toLocaleDateString(lrLocale(), { weekday: 'short', day: '2-digit', month: '2-digit' }) : '';
}
const fmtShort = (date) => date.toLocaleDateString(lrLocale(), { day: '2-digit', month: '2-digit' });

/* one service as a table row: date · title(+meta) · staffing */
function serviceRow(s, canManage) {
	return h('tr', {},
		h('td', { style: 'white-space:nowrap' }, fmtDay(s.service_date)),
		leadCell(s.title, [s.start_time, s.location_name].filter(Boolean).join(' · '), canManage ? '#/dienst/' + s.id : null),
		h('td', { style: WIDE }, fillBadge(s),
			s.assigned.length ? h('span', { class: 'lr-small lr-muted', style: 'margin-left:8px' }, s.assigned.map(a => a.person_name).join(', ')) : null));
}
const isOpen = (s) => s.assigned.length < s.required;

let openOnly = false;
/** Services by date. Search and filter only appear when they help. */
function serviceList(services, canManage, action = null) {
	const box = h('div', {});
	const some = services.some(isOpen) && services.some(s => !isOpen(s));
	const lv = listView({
		search: services.length > MANY ? { placeholder: _t('Search services …'), text: s => [s.title, s.location_name].filter(Boolean).join(' ') } : null,
		headers: [_t('Date'), _t('Service'), _t('Assigned')],
		row: (s) => serviceRow(s, canManage),
		empty: _t('No services in this period.'),
	});
	const key = (s) => (s.service_date || '') + (s.start_time || '');
	const show = () => lv.setRows(services.filter(s => !openOnly || !some || isOpen(s)).sort((a, b) => key(a).localeCompare(key(b))));
	const only = h('input', { type: 'checkbox', checked: openOnly, onchange: () => { openOnly = only.checked; show(); } });
	show();
	put(box, some || action ? h('div', { style: 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px;margin-bottom:12px' },
		some ? checkField(_t('Only services that still need someone'), only) : h('span', {}), action) : null, lv.el);
	return box;
}

/** Cell with its own full line in the card view of small screens. */
const WIDE = 'grid-column:1/-1;white-space:normal';
const placeNames = (locs) => (p) => locs.filter(l => (p.location_ids || []).includes(l.id)).map(l => l.name).join(', ');
const byName = (p) => p.last_name + ', ' + p.first_name;
const reasonBadge = (x) => h('span', { class: 'lr-badge missing', style: 'margin-right:6px' }, x);

/**
 * People to choose from, with one button each. Those who do not fit are folded
 * away and shown with the reason on request or when searched for; choosing them
 * needs a confirmation, and is not possible where fixed is set.
 * rows: [{ person, reasons: [], fixed, info, first }], act(row) does the change and
 * returns true when the person is no longer to be offered.
 */
function choiceList({ rows, places, verb, act, empty }) {
	let query = '', more = false;
	const list = h('div', {});
	const sorted = [...rows].sort((a, b) => (b.first ? 1 : 0) - (a.first ? 1 : 0) || byName(a.person).localeCompare(byName(b.person), lrLocale()));
	const line = (r) => {
		const off = r.reasons.length > 0;
		const el = r.fixed ? null : btn(verb, async () => {
			if (off && !confirm(_t('{name}: {reason}. Choose anyway?', { name: r.person.first_name + ' ' + r.person.last_name, reason: r.reasons.join(', ') }))) return;
			el.disabled = true;
			if (await act(r)) { sorted.splice(sorted.indexOf(r), 1); draw(); } else el.disabled = false;
		}, 'secondary lr-btn-sm', { 'aria-label': verb + ': ' + byName(r.person) });
		return h('tr', { style: off ? 'color:var(--color-text-maxcontrast)' : null },
			leadCell(byName(r.person), places(r.person) || null),
			h('td', { style: WIDE }, r.info, ...r.reasons.map(reasonBadge)),
			h('td', { style: WIDE }, h('div', { class: 'lr-actions' }, el)));
	};
	const table = (items) => h('table', { class: 'lr-table' }, h('tbody', {}, ...items.map(line)));
	const draw = () => {
		const found = sorted.filter(r => !query || byName(r.person).toLowerCase().includes(query));
		const fit = found.filter(r => !r.reasons.length), off = found.filter(r => r.reasons.length);
		const open = more || !!query;
		put(list, fit.length ? table(fit) : emptyState(query && !off.length ? _t('No altar servers found.') : empty),
			off.length && !query ? btn(more ? _t('Hide those who do not fit') : _t('Show those who do not fit ({n})', { n: off.length }), () => { more = !more; draw(); }, 'quiet', { style: 'margin:8px 0', 'aria-expanded': String(more) }) : null,
			off.length && open ? table(off) : null);
	};
	draw();
	return h('div', {}, rows.length > MANY ? h('div', { class: 'lr-search' }, h('input', { type: 'search', placeholder: _t('Search altar servers …'), 'aria-label': _t('Search altar servers …'),
		oninput: (e) => { query = e.target.value.trim().toLowerCase(); draw(); } })) : null, list);
}

/* ---- Plan: for those who manage it, the way of a period in three steps ---- */
let planRun = 0;
async function viewPlan(v, ME, { api, coreApi }) {
	const canManage = !!ME.caps['messdiener.manage'];
	const part = location.hash.split('/')[2] || '';
	const step = canManage && ['einladen', 'antworten'].includes(part) ? part : 'dienste';
	const run = ++planRun, address = location.hash;
	const reload = () => viewPlan(v, ME, { api, coreApi });
	const list = await choosePeriod(api);
	const current = selectedPeriod;
	if (!current) {
		put(v, lrPageHeader({ kicker: KICKER, title: _t('Plan') }), emptyState(canManage ? _t('A period is for example a quarter or the time around Christmas. Create the first one to start.') : _t('No periods.')),
			canManage ? btn(_t('New period'), go('#/plan/zeitraum-neu'), '') : null);
		return;
	}
	const [allServices, period, invites = [], everyone = [], locs = [], matrix = null, links = []] = await Promise.all([
		api('/services?period_id=' + current),
		...(canManage ? [api('/periods/' + current), api('/periods/' + current + '/invites'), api('/servers/options'), api('/locations'),
			api('/availability?period_id=' + current), api('/periods/' + current + '/links')] : []),
	]);
	if (run !== planRun || location.hash !== address) return; // a slow answer never lands in another view
	const atPlace = (s) => !selectedLocation || String(s.location_id) === selectedLocation;
	const services = allServices.filter(atPlace);
	const periodChoice = list.length > 1 ? h('select', { 'aria-label': _t('Period'), style: 'width:auto', onchange: (e) => {
		selectedPeriod = +e.target.value;
		if (+part) { location.hash = '#/plan'; return undefined; }
		return reload();
	} }, ...list.map(p => h('option', { value: p.id, selected: p.id === current ? '' : null }, p.title + (p.status === 'closed' ? ' (' + _t('closed') + ')' : '')))) : null;
	const placeName = locs.find(l => String(l.id) === selectedLocation)?.name;
	const placeNote = selectedLocation ? h('p', { class: 'lr-muted' }, _t('Only {name}', { name: placeName || services[0]?.location_name || _t('one location') }), ' ',
		btn(_t('Show all locations'), () => {
			selectedLocation = '';
			const side = document.getElementById('lr-location-filter');
			if (side) side.value = '';
			reload();
		}, 'quiet lr-btn-sm')) : null;
	const lede = list.length > 1 ? null : list[0].title;

	if (!canManage) {
		put(v, lrPageHeader({ kicker: KICKER, title: _t('Plan'), lede, actions: [periodChoice].filter(Boolean) }), placeNote, serviceList(services, false));
		return;
	}

	const open = period.status === 'open';
	matrix.persons.sort((a, b) => a.name.localeCompare(b.name, lrLocale()));
	const placesOf = new Map([...matrix.persons, ...everyone].map(p => [p.id, p.location_ids || []]));
	const cell = (s, pid) => (matrix.cells[s.id] || {})[pid];
	/* children only answer the services of their own churches */
	const servicesOf = (pid) => { const places = pid < 0 ? placesOf.get(pid) || [] : []; return places.length ? allServices.filter(s => places.includes(s.location_id)) : allServices; };
	const answeredOf = (pid) => servicesOf(pid).filter(s => cell(s, pid)).length;
	const isDone = (pid) => answeredOf(pid) >= servicesOf(pid).length;
	const linkOf = (pid) => links.find(l => l.person_id === pid);
	const linkReady = () => open && period.answer_until && period.answer_until >= today();
	/* who can still get a mail: a first one, or a reminder */
	const groups = () => {
		const usable = links.filter(l => l.has_email && l.status !== 'blocked' && !isDone(l.person_id));
		return { fresh: usable.filter(l => !l.sent_at), silent: usable.filter(l => l.sent_at), without: links.filter(l => !l.has_email && l.status !== 'blocked').length };
	};

	const sendLinks = async (targets) => {
		let sent = 0;
		for (let i = 0; i < targets.length; i += 10) sent += (await api('/periods/' + period.id + '/links/send', { method: 'POST', json: { invite_ids: targets.slice(i, i + 10).map(l => l.invite_id) } })).sent.length;
		toast(_t('{n} emails sent', { n: sent }) + (sent < targets.length ? ' — ' + _t('{n} could not be sent', { n: targets.length - sent }) : ''), sent < targets.length);
	};
	/** Deadline and emails belong together: without a deadline no link works. */
	const linkDialog = (only = null) => {
		const { fresh, silent, without } = groups();
		const until = h('input', { type: 'date', min: today(), value: period.answer_until || '' });
		const choices = only ? [[_t('Only {name}', { name: only.name }), [only.link]]]
			: [[_t('Everybody without a link so far ({n})', { n: fresh.length }), fresh], [_t('Remind those whose answers are missing ({n})', { n: silent.length }), silent]].filter(([, who]) => who.length);
		const who = h('select', {}, ...choices.map(([label], i) => h('option', { value: i }, label)));
		const saveUntil = async () => {
			if (!until.value || until.value < today()) throw new Error(_t('Choose the deadline for the answers first.'));
			if (until.value !== period.answer_until) period.answer_until = (await api('/periods/' + period.id, { method: 'PUT', json: { answer_until: until.value } })).answer_until;
		};
		openDialog(_t('Answers by personal link'), [
			wide(h('p', { class: 'lr-muted', style: 'margin:0' }, _t('Children without an account get their own link by email and answer with Yes or No, without a password.'))),
			field(_t('Answers possible until'), until, 12),
			choices.length ? field(_t('Send email to'), who, 12) : wide(h('p', { style: 'margin:0' }, _t('Nobody needs an email at the moment.'))),
			without && !only ? wide(h('p', { class: 'lr-muted lr-small', style: 'margin:0' }, _t('Without an email address: {n}. Copy their link under “Invite”, or enter their answers under “Answers”.', { n: without }))) : null,
		].filter(Boolean), [
			choices.length ? [_t('Send emails'), async () => { await saveUntil(); await sendLinks(choices[+who.value || 0][1]); reload(); }] : null,
			[_t('Only save the deadline'), async () => { await saveUntil(); toast(_t('Saved'), false); reload(); }],
		].filter(Boolean));
	};

	const change = async (fn) => { try { await fn(); await reload(); } catch (e) { toast(e.message); } };
	const gapsText = (r) => { const gaps = Object.keys(r.unfilled || {}).length; return gaps ? ' — ' + _t('{n} services understaffed', { n: gaps }) : ''; };
	const closePoll = () => {
		if (!confirm(_t('Close the poll and assign the services now? After that nobody can answer any more. You can reopen it.'))) return undefined;
		return change(async () => {
			const r = await api('/periods/' + period.id + '/close', { method: 'POST', json: {} });
			toast(_t('Period closed, {n} assignments made', { n: r.assignment.assigned }) + gapsText(r.assignment), false);
			location.hash = '#/plan';
		});
	};
	const reopen = () => change(async () => { await api('/periods/' + period.id + '/reopen', { method: 'POST', json: {} }); toast(_t('Period reopened'), false); });
	const reassign = () => change(async () => {
		const r = await api('/periods/' + period.id + '/assign', { method: 'POST', json: {} });
		toast(_t('{n} assignments made', { n: r.assigned }) + gapsText(r), false);
	});
	const delPeriod = () => {
		if (!confirm(_t('Delete period "{title}" incl. services and answers?', { title: period.title }))) return undefined;
		return change(async () => { await api('/periods/' + period.id, { method: 'DELETE' }); selectedPeriod = null; if (location.hash !== '#/plan') location.hash = '#/plan'; });
	};
	const newService = go('#/plan/dienst-neu/' + period.id);

	/** One sentence on where the period stands, and the one thing to do next. */
	const nextStep = () => {
		const done = invites.filter(i => isDone(i.person_id)).length;
		const { fresh, silent } = groups();
		const over = period.answer_until && period.answer_until < today();
		if (!allServices.length) return [_t('Start with the services of this period.'), btn(_t('New service'), newService, '')];
		if (!open) {
			const gaps = allServices.filter(isOpen).length;
			return [gaps ? _t('The poll is closed. Services that still need someone: {n}.', { n: gaps }) : _t('The poll is closed and all services are staffed.')];
		}
		if (!invites.length) return [_t('The services are ready. Now invite the altar servers.'), step === 'einladen' ? null : btn(_t('Invite'), go('#/plan/einladen'), '')];
		const without = fresh.filter(l => l.status === 'none').length; // a copied link counts as passed on
		if (without && !over) return [_t('Invited children who have not received their link yet: {n}.', { n: without }), btn(_t('Send links …'), () => linkDialog(), '')];
		const ready = over || done >= invites.length;
		return [_t('{done} of {total} have answered everything.', { done, total: invites.length })
			+ (over ? ' ' + _t('The deadline is over.') : period.answer_until ? ' ' + _t('Answers are possible until {date}.', { date: formatDate(period.answer_until) }) : ''),
		(fresh.length || silent.length) && !over ? btn(_t('Remind …'), () => linkDialog()) : null,
		btn(_t('Close poll and assign'), closePoll, ready ? '' : 'secondary')];
	};
	const top = h('div', {});
	const renderTop = () => {
		const done = invites.filter(i => isDone(i.person_id)).length;
		const [text, ...buttons] = nextStep();
		const tab = (key, hash, label) => h('button', { type: 'button', class: step === key ? 'active' : '', 'aria-current': step === key ? 'page' : 'false', onclick: go(hash) }, label);
		put(top,
			h('div', { role: 'status', style: 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;margin-bottom:20px;border-radius:var(--border-radius-element);background:var(--color-background-hover)' },
				h('span', {}, text), h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px' }, ...buttons)),
			h('div', { class: 'lr-tabs' },
				tab('dienste', '#/plan', _t('1. Services') + ' (' + allServices.length + ')'),
				tab('einladen', '#/plan/einladen', _t('2. Invite') + ' (' + invites.length + ')'),
				tab('antworten', '#/plan/antworten', _t('3. Answers') + ' (' + done + '/' + invites.length + ')')),
			placeNote);
	};
	renderTop();
	const body = h('div', {});
	put(v, lrPageHeader({ kicker: KICKER, title: _t('Plan'), lede, actions: [periodChoice, menuButton(_t('More'), [
		{ label: _t('New period'), onclick: go('#/plan/zeitraum-neu') },
		open && links.length ? { label: _t('Links and deadline …'), onclick: () => linkDialog() } : null,
		open ? { label: _t('Close poll and assign'), onclick: closePoll } : { label: _t('Reopen poll'), onclick: reopen },
		open ? null : { label: _t('Re-run assignment'), onclick: reassign },
		{ label: _t('Statistics'), onclick: go('#/plan/statistik') },
		{ label: _t('Delete period'), danger: true, onclick: delPeriod },
	].filter(Boolean))].filter(Boolean) }), top, body);

	if (step === 'dienste') put(body, serviceList(services, true, allServices.length ? btn(_t('New service'), newService) : null));
	else if (step === 'antworten') answerMatrix(body, api, matrix, atPlace, renderTop);
	else inviteStep();

	/* ---- step 2: who is invited, and on request the list to choose from ---- */
	function inviteStep(choosing = !invites.length) {
		const known = new Set(everyone.map(p => p.id));
		const isInvited = (id) => invites.some(i => i.person_id === id);
		const linkPath = (l) => '/periods/' + period.id + '/invites/' + l.invite_id + '/link';
		const copyLink = async (l, name, renew) => {
			if (!linkReady()) { toast(_t('Choose the deadline for the answers first.')); linkDialog({ name, link: l }); return; }
			if (renew && !confirm(_t('Create a new link? The old one stops working.'))) return;
			try {
				const { url } = await api(linkPath(l), { method: 'POST', json: { renew } });
				Object.assign(l, { status: 'active' }, renew ? { sent_at: null } : {});
				try { await navigator.clipboard.writeText(url); toast(_t('Link copied'), false); }
				catch { window.prompt(_t('Copy the link'), url); } // the clipboard needs HTTPS and permission
				renderTop(); inviteStep();
			} catch (e) { toast(e.message); }
		};
		const remove = async (inv) => {
			if (!confirm(_t('Remove {name} from this period?', { name: inv.person_name }))) return;
			try {
				await api('/periods/' + period.id + '/invites/' + inv.id, { method: 'DELETE' });
				invites.splice(invites.indexOf(inv), 1);
				const at = links.findIndex(l => l.invite_id === inv.id);
				if (at >= 0) links.splice(at, 1);
				renderTop(); inviteStep();
			} catch (e) { toast(e.message); }
		};
		const invite = async (id) => {
			try {
				invites.push(await api('/periods/' + period.id + '/invites', { method: 'POST', json: { person_id: id } }));
				if (id < 0) links.splice(0, links.length, ...await api('/periods/' + period.id + '/links'));
				renderTop();
				return true;
			} catch (e) { toast(e.message); return false; }
		};

		if (choosing) {
			const wanted = new Set(services.map(s => s.location_id));
			if (selectedLocation) wanted.add(+selectedLocation);
			const rows = everyone.filter(p => !isInvited(p.id)).map(person => ({ person, reasons:
				wanted.size && person.location_ids.length && !person.location_ids.some(l => wanted.has(l)) ? [_t('Wrong church')] : [] }));
			const inviteAll = async (e) => {
				const all = e.target;
				all.disabled = true;
				try {
					const r = await api('/periods/' + period.id + '/invites/bulk', { method: 'POST', json: { all: true, location_id: +selectedLocation || null } });
					toast(r.invited ? _t('{n} messdiener invited', { n: r.invited }) : _t('No new messdiener to invite'), false);
					reload();
				} catch (err) { toast(err.message); all.disabled = false; }
			};
			const controls = h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px' });
			const renderControls = () => {
				const n = rows.filter(r => !r.reasons.length && !isInvited(r.person.id)).length;
				put(controls, n ? btn(selectedLocation ? _t('Invite all of {name} ({n})', { name: placeName, n }) : _t('Invite all who fit ({n})', { n }), inviteAll, '') : null,
					invites.length ? btn(_t('Done'), () => inviteStep(false)) : null);
			};
			renderControls();
			/* people without a Kirchort are not altar servers, but can help out */
			const helper = h('div', {});
			const addHelper = btn(_t('Invite someone who is not in this list'), async () => {
				const people = await coreApi('/persons/options').catch(() => []);
				put(helper, h('div', { class: 'lr-form lr-formgrid' }, field(_t('Invite someone else'), personMultiSelect({
					persons: people.filter(p => !known.has(p.id)),
					isSelected: (it) => isInvited(it.id),
					onAdd: async (p) => { if (p && !isInvited(p.id) && await invite(p.id)) toast(_t('Invited'), false); },
				}), 6)));
			}, 'quiet');
			put(helper, addHelper);
			put(body, controls,
				choiceList({ rows, places: placeNames(locs), verb: _t('Invite'), act: async (r) => { const ok = await invite(r.person.id); renderControls(); return ok; }, empty: everyone.length ? _t('Everybody who fits is invited.') : _t('No altar servers yet.') }),
				h('div', { style: 'margin-top:16px' }, helper));
			return;
		}

		const lv = listView({
			search: invites.length > MANY ? { placeholder: _t('Search altar servers …'), text: i => i.person_name } : null,
			headers: [_t('Person'), _t('Answers'), _t('Link'), ''], empty: _t('Nobody invited yet.'),
			row: (inv) => {
				const pid = inv.person_id, l = linkOf(pid), total = servicesOf(pid).length, n = answeredOf(pid);
				const menu = menuButton('', [
					l && open && l.status !== 'blocked' ? { label: _t('Copy link'), onclick: () => copyLink(l, inv.person_name, false) } : null,
					l && open && l.status !== 'blocked' && l.has_email ? { label: _t('Send link by email …'), onclick: () => linkDialog({ name: inv.person_name, link: l }) } : null,
					l && open && l.status !== 'none' ? { label: _t('New link'), onclick: () => copyLink(l, inv.person_name, true) } : null,
					l && open && l.status !== 'blocked' ? { label: _t('Block link'), onclick: async () => {
						try { await api(linkPath(l), { method: 'DELETE' }); Object.assign(l, { status: 'blocked', sent_at: null }); renderTop(); inviteStep(); } catch (e) { toast(e.message); }
					} } : null,
					{ label: _t('Remove invitation'), danger: true, onclick: () => remove(inv) },
				].filter(Boolean));
				menu.querySelector?.('button')?.setAttribute('aria-label', _t('Actions') + ': ' + inv.person_name);
				return h('tr', {},
					leadCell(inv.person_name, placeNames(locs)({ location_ids: placesOf.get(pid) }) || null),
					h('td', {}, !total ? '–' : h('span', { class: 'lr-badge ' + (n >= total ? 'ok' : n ? 'warn' : 'missing') }, n >= total ? _t('Answered') : n ? _t('{n} of {total}', { n, total }) : _t('No answer'))),
					h('td', { class: 'lr-muted', style: WIDE }, !l ? '–' : l.status === 'blocked' ? _t('Link blocked') : l.sent_at ? _t('Link sent on {date}', { date: fmtShort(new Date(l.sent_at * 1000)) })
						: l.has_email ? _t('Not sent yet') : _t('No email address')),
					h('td', { style: WIDE }, h('div', { class: 'lr-actions' }, menu)));
			},
		});
		lv.setRows([...invites].sort((a, b) => a.person_name.localeCompare(b.person_name, lrLocale())));
		put(body, h('div', { style: 'margin-bottom:16px' }, btn(_t('Invite more'), () => inviteStep(true))), lv.el);
	}
}

/* ---- Service detail (managers): who serves, and who could ---- */
async function viewDienst(v, ME, { api, coreApi }) {
	const id = location.hash.split('/')[2];
	const s = await api('/services/' + id);
	const canManage = ME.caps['messdiener.manage'];
	const reload = () => viewDienst(v, ME, { api, coreApi });
	const [matrix, everyone, places] = canManage ? await Promise.all([
		api('/availability?period_id=' + s.period_id), api('/servers/options'), api('/locations')]) : [];

	let assignForm = null;
	if (canManage) {
		const answers = matrix.cells[s.id] || {}, assignedIds = new Set(s.assigned.map(a => a.person_id));
		const invitedIds = new Set(matrix.persons.map(p => p.id));
		const sameDay = new Set(matrix.services.filter(o => o.id !== s.id && o.service_date === s.service_date).flatMap(o => matrix.assigned?.[o.id] || []));
		const rows = [...matrix.persons, ...everyone.filter(p => !invitedIds.has(p.id))].filter(p => !assignedIds.has(p.id)).map(person => {
			const isInvited = invitedIds.has(person.id);
			return { person, fixed: !isInvited, first: answers[person.id] === 'yes', reasons: [
				isInvited ? null : _t('Not invited'),
				person.location_ids.length && !person.location_ids.includes(s.location_id) ? _t('Wrong church') : null,
				answers[person.id] === 'no' ? _t('No time') : null,
				sameDay.has(person.id) ? _t('Already on duty that day') : null,
			].filter(Boolean),
			info: answers[person.id] === 'yes' ? h('span', { class: 'lr-badge ok', style: 'margin-right:6px' }, _t('Has time')) : isInvited && !answers[person.id] ? _t('No answer') + ' ' : null };
		});
		assignForm = choiceList({ rows, places: placeNames(places), verb: _t('Assign'), empty: matrix.persons.length ? _t('Nobody else fits.') : _t('Nobody invited yet.'),
			act: async (r) => {
				try { await api('/services/' + s.id + '/assignments', { method: 'POST', json: { person_id: r.person.id } }); await reload(); return true; }
				catch (e) { toast(e.message); return false; }
			} });
	}
	const removeAssign = async (a) => {
		if (!confirm(_t('Remove {name} from this service?', { name: a.person_name }))) return;
		try { await api('/services/' + s.id + '/assignments/' + a.id, { method: 'DELETE' }); reload(); }
		catch (e) { toast(e.message); }
	};
	const remove = async (question, path) => {
		if (!confirm(question)) return;
		try { await api(path, { method: 'DELETE' }); location.hash = '#/plan'; }
		catch (e) { toast(e.message); }
	};
	const edit = () => {
		const input = (key, type = 'text', attrs = {}) => h('input', { type, value: s[key] ?? '', ...attrs });
		const title = input('title'), date = input('service_date', 'date'), time = input('start_time', 'time'), required = input('required', 'number', { min: 0, max: 50 });
		const notes = h('textarea', { rows: 2 }, s.notes || '');
		const place = h('select', {}, ...places.filter(l => l.active || l.id === s.location_id).map(l => h('option', { value: l.id, selected: l.id === s.location_id ? '' : null }, l.name)));
		openDialog(_t('Edit service'), [
			field(_t('Title'), title, 12), field(_t('Location'), place, 12),
			field(_t('Date'), date, 6), field(_t('Time'), time, 6), field(_t('Required servers'), required, 6), field(_t('Notes'), notes, 12),
		], [[_t('Save'), async () => {
			await api('/services/' + s.id, { method: 'PUT', json: {
				title: title.value, service_date: date.value, start_time: time.value || null, required: +required.value || 0,
				location_id: +place.value, notes: notes.value || null } });
			toast(_t('Saved'), false); reload();
		}]]);
	};

	const missing = s.required - s.assigned.length;
	put(v, lrPageHeader({ kicker: KICKER, title: s.title,
		lede: [formatDate(s.service_date), s.start_time, s.location_name].filter(Boolean).join(' · '),
		actions: canManage ? [btn(_t('Edit'), edit), menuButton(_t('More'), [
			s.series_id ? { label: _t('Delete series'), danger: true, onclick: () => remove(_t('Delete all services of this series?'), '/services/series/' + s.series_id) } : null,
			{ label: _t('Delete'), danger: true, onclick: () => remove(_t('Delete service "{title}"?', { title: s.title }), '/services/' + s.id) },
		].filter(Boolean))] : [] }),
		backLink('#/plan', _t('Back to plan')),
		s.notes ? h('p', { style: 'white-space:pre-line' }, s.notes) : null,
		h('h2', { class: 'lr-section' }, _t('Assigned'), ' ', fillBadge(s)),
		s.assigned.length ? h('table', { class: 'lr-table' }, h('tbody', {}, ...s.assigned.map(a => h('tr', {},
			leadCell(a.person_name, a.source === 'manual' ? null : _t('auto'), null),
			h('td', {}, h('div', { class: 'lr-actions' }, canManage ? btn(_t('Remove'), () => removeAssign(a), 'secondary lr-btn-sm') : null))))))
			: emptyState(_t('Nobody assigned yet.')),
		assignForm ? h('h2', { class: 'lr-section' }, missing > 0 ? _t('Assign (still needed: {n})', { n: missing }) : _t('Assign more')) : null,
		assignForm);
}

/* ---- My duties: self-service availability ---- */
async function viewMein(v, ME, { api }) {
	const data = await api('/availability/mine');
	if (!data.periods.length) {
		put(v, lrPageHeader({ kicker: KICKER, title: _t('My duties') }), emptyState(_t('You are not invited to any period.')));
		return;
	}
	const blocks = data.periods.map(({ period, services }) => {
		const open = period.status === 'open';
		const cellEls = {};
		const hint = h('span', { class: 'lr-muted' });
		const updateHint = () => {
			const n = services.filter(s => !s.state).length;
			put(hint, !services.length ? null : !open ? _t('Your duties: {n}', { n: services.filter(s => s.assigned).length }) : n ? _t('Still without your answer: {n}', { n }) : _t('You have answered everything. Thank you!'));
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
				updateHint();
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
		updateHint();
		return h('div', {},
			h('div', { class: 'lr-periodhead' }, h('h3', { style: 'margin:0' }, period.title, ' ', badge(open ? 'open' : 'inaktiv')), bulk),
			h('p', { style: 'margin:0 0 12px' }, hint),
			table || emptyState(_t('No services in this period.')));
	});
	put(v, lrPageHeader({ kicker: KICKER, title: _t('My duties'),
		lede: _t('Mark the dates you can serve. After the period closes, your assignments appear here.') }), ...blocks);
}

/* ---- Step 3 of the plan: persons × services grid ---- */
function answerMatrix(body, api, m, atPlace, onChange) {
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
	const open = m.period.status === 'open';
	if (!m.persons.length) { put(body, emptyState(_t('Nobody invited yet.'))); return; }
	if (!m.services.some(atPlace)) { put(body, emptyState(_t('No services in this period.'))); return; }

	const services = m.services.filter(atPlace).sort((a, b) =>
		String(a.service_date).localeCompare(String(b.service_date))
		|| String(a.start_time || '').localeCompare(String(b.start_time || '')));
	const cells = m.cells;
	const assigned = m.assigned || {};
	const stateOf = (s, p) => (cells[s.id] || {})[p.id];
	const assignedTo = (s, p) => (assigned[s.id] || []).includes(p.id);
	const hasAssigned = Object.keys(assigned).length > 0;
	snap = { m, services, cells, assigned, open, hasAssigned };

	/* children only answer the services of their own churches */
	const own = (p) => p.id < 0 && p.location_ids?.length ? services.filter(s => p.location_ids.includes(s.location_id)) : services;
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
			? _t('Answered {done}/{total}', { done: own(p).filter(s => stateOf(s, p)).length, total: own(p).length })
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
			onChange();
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

	const legend = (cls, mark, label) => h('span', {}, h('span', { class: cls }, mark), ' ', label);
	put(body,
		h('div', { class: 'lr-periodhead', style: 'margin:0 0 16px' },
			h('div', { class: 'lr-muted' }, open ? _t('Click a cell to cycle: yes → no → no answer') : _t('Poll is closed – answers are read-only.')),
			h('button', { class: 'lr-btn secondary lr-no-print', onclick: printMatrix }, _t('Print / PDF'))),
		h('div', { class: 'lr-tablewrap lr-matrixwrap' }, table),
		h('div', { class: 'lr-matrix-legend' },
			legend('lr-mcell is-yes', '✓', _t('can serve')),
			legend('lr-mcell is-no', '✗', _t('cannot serve')),
			legend('lr-mcell is-none', '–', _t('No answer')),
			hasAssigned ? legend('lr-mcell is-yes is-assigned', '★', _t('assigned')) : null));
}

/* ---- Statistics ---- */
async function viewStatistik(v, ME, { api }) {
	if (!ME.caps['messdiener.manage']) { location.hash = '#/plan'; return; }
	const list = await choosePeriod(api);
	if (!selectedPeriod) { location.hash = '#/plan'; return; }
	const body = h('div', {});
	put(v, lrPageHeader({ kicker: KICKER, title: _t('Statistics'), lede: list.find(p => p.id === selectedPeriod).title }), backLink('#/plan', _t('Back to plan')), body);
	const st = await api('/stats?period_id=' + selectedPeriod);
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
}

/* ---- Altar servers: our own list, one tab per Kirchort ---- */
let serverQuery = '', serverStatus = 'active';
async function viewMessdiener(v, ME, { api }) {
	if (!ME.caps['messdiener.children']) { location.hash = '#/plan'; return; }
	const [servers, locs] = await Promise.all([api('/servers'), api('/locations')]);
	const name = (s) => s.first_name + ' ' + s.last_name;
	const editRoute = (s) => '#/messdiener/bearbeiten/' + s.id;
	const locNames = (s) => locs.filter(l => s.location_ids.includes(l.id)).map(l => l.name).join(', ');
	const row = (s) => h('tr', {},
		leadCell(s.last_name + ', ' + s.first_name, [s.active ? null : _t('Inactive'), s.notes].filter(Boolean).join(' · ') || null, editRoute(s)),
		h('td', {}, s.birthdate ? formatDate(s.birthdate) : '–'),
		h('td', { style: WIDE }, locNames(s)),
		h('td', { style: WIDE }, s.guardian_name ? h('div', {}, s.guardian_name) : null,
			h('div', { style: 'display:flex;flex-wrap:wrap;gap:0 12px' }, s.phone ? h('a', { href: 'tel:' + s.phone.replace(/[^+\d]/g, '') }, s.phone) : null,
				s.email ? h('a', { href: 'mailto:' + s.email }, s.email) : null),
			s.guardian_name || s.phone || s.email ? null : '–'));
	const tabs = h('div', { class: 'lr-tabs' }), list = h('div', {});
	let shown = [];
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
		put(tabs, ...(locs.length > 1 ? [tab('', _t('All')), ...locs.filter(l => l.active || at(l.id).length).map(l => tab(String(l.id), l.name))] : []));
		shown = at(selectedLocation);
		put(list, shown.length ? h('table', { class: 'lr-table' },
			h('thead', {}, h('tr', {}, h('th', {}, _t('Name')), h('th', {}, _t('Date of birth')), h('th', {}, _t('Location')), h('th', {}, _t('Parents and contact')))),
			h('tbody', {}, ...shown.map(row)))
			: emptyState(servers.length ? _t('No altar servers found.') : _t('No altar servers yet.')));
	};
	const search = h('input', { type: 'search', placeholder: _t('Search altar servers …'), 'aria-label': _t('Search altar servers …'), value: serverQuery, oninput: (e) => { serverQuery = e.target.value; render(); } });
	const status = h('select', { 'aria-label': _t('Status'), onchange: (e) => { serverStatus = e.target.value; render(); } },
		...[['active', _t('Active')], ['inactive', _t('Inactive')], ['', _t('All')]].map(([val, label]) => h('option', { value: val, selected: val === serverStatus }, label)));
	if (!servers.some(s => !s.active)) serverStatus = 'active';
	put(v, lrPageHeader({ kicker: KICKER, title: _t('Altar servers'),
		actions: [btn(_t('New altar server'), go('#/messdiener/neu'), ''), menuButton(_t('More'), [
			{ label: _t('Import list'), onclick: go('#/messdiener/import') },
			{ label: _t('Courses and stamps'), onclick: go('#/messdiener/kurse') },
			{ label: _t('Print cards of this list'), onclick: () => {
				if (!shown.length) { toast(_t('No altar servers found.')); return; }
				printCards(shown, locs, () => api('/courses'));
			} },
		])] }),
		locs.length > 1 ? tabs : null,
		servers.length > MANY || servers.some(s => !s.active) ? h('div', { class: 'lr-search' }, search, servers.some(s => !s.active) ? status : null) : null,
		list,
		servers.length ? null : h('p', {}, _t('Enter the children one by one, or import your Excel list.'), ' ', h('a', { href: '#/messdiener/import' }, _t('Import list'))));
	render();
}

async function serverForm(v, ME, api, server) {
	const back = go('#/messdiener');
	const change = async (fn, then) => { try { await fn(); then(); } catch (e) { toast(e.message); } };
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
	put(v, lrPageHeader({ kicker: KICKER, title: server ? s.first_name + ' ' + s.last_name : _t('New altar server'),
		lede: server && !s.active ? _t('Inactive') : null,
		actions: server ? [btn(_t('Card and courses'), go('#/messdiener/ausweis/' + s.id)), menuButton(_t('More'), [
			{ label: s.active ? _t('Deactivate') : _t('Activate'), onclick: () => change(() => api('/servers/' + s.id, { method: 'PUT', json: { active: !s.active } }), () => viewMessdienerBearbeiten(v, ME, { api })) },
			{ label: _t('Delete'), danger: true, onclick: () => {
				if (!confirm(_t('Delete {name} with all answers and duties? To keep past plans complete, deactivate instead.', { name: s.first_name + ' ' + s.last_name }))) return;
				change(() => api('/servers/' + s.id, { method: 'DELETE' }), back);
			} },
		])] : [] }),
		backLink('#/messdiener', _t('Back to the list')),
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

/* ---- Courses and the card with their stamps ---- */
const STAMP_COLORS = { red: '#b3261e', blue: '#1f5fa8', green: '#2e7d32', purple: '#6a3fa0', orange: '#b85c00' };
/* symbols in a 24 × 24 box, see Course::SYMBOLS */
const STAMP_SYMBOLS = {
	star: 'M12 2l3 6.6 7 .8-5.2 4.8 1.4 7L12 17.7 5.8 21.2l1.4-7L2 9.4l7-.8z',
	cross: 'M10 2h4v6h6v4h-6v10h-4V12H4V8h6z',
	candle: 'M12 1c2 2.5 3 4 3 5.5a3 3 0 0 1-6 0C9 5 10 3.5 12 1zM9 11h6v11H9z',
	bell: 'M12 2a2 2 0 0 1 2 2c3 1 4 3.5 4 6.5V16l2 2v1H4v-1l2-2v-5.5C6 7.5 7 5 10 4a2 2 0 0 1 2-2zM10 20h4a2 2 0 0 1-4 0z',
	book: 'M2 5c3.5-1 7-.5 9 1.5V20c-2-2-5.5-2.5-9-1.5zM22 5c-3.5-1-7-.5-9 1.5V20c2-2 5.5-2.5 9-1.5z',
	heart: 'M12 21C5 15 2 12 2 8a5 5 0 0 1 10-1.5A5 5 0 0 1 22 8c0 4-3 7-10 13z',
};
const symbolLabels = () => ({ star: _t('Star'), cross: _t('Cross'), candle: _t('Candle'), bell: _t('Bell'), book: _t('Book'), heart: _t('Heart') });
const colorLabels = () => ({ red: _t('Red'), blue: _t('Blue'), green: _t('Green'), purple: _t('Purple'), orange: _t('Orange') });
/* Sizes in mm: one card is as big as a bank card (85.6 × 54). Front and back lie next to each other, to be folded in the middle. */
const CARD_CSS = '.md-card{display:flex;width:171.2mm;height:54mm;box-sizing:border-box;border:.2mm dashed #999;background:#fff;color:#181818;font:3.4mm/1.3 "Segoe UI",Roboto,Helvetica,Arial,sans-serif;print-color-adjust:exact;-webkit-print-color-adjust:exact;break-inside:avoid;overflow:hidden}'
	+ '.md-card>div{width:50%;box-sizing:border-box;overflow:hidden}'
	+ '.md-front{display:flex;flex-direction:column;border-right:.2mm dashed #bbb}'
	+ '.md-head{display:flex;align-items:center;gap:2.5mm;background:#b3261e;color:#fff;padding:3mm 5mm;font-size:4.6mm;font-weight:700}'
	+ '.md-head svg{width:6mm;height:6mm;fill:#fff;flex:none}'
	+ '.md-body{flex:1;display:flex;flex-direction:column;justify-content:center;padding:2mm 5mm 3mm}'
	+ '.md-name{font-size:6.4mm;line-height:1.15;font-weight:700;overflow-wrap:anywhere}.md-name.long{font-size:4.8mm}'
	+ '.md-place{margin-top:2mm;color:#444}'
	+ '.md-back{display:flex;flex-direction:column;padding:2.5mm 3mm}'
	+ '.md-title{font-weight:700;margin-bottom:1mm}'
	+ '.md-stamps{flex:1;min-height:0;display:grid;gap:1mm;grid-auto-rows:1fr}'
	+ '.md-stamp{display:flex;flex-direction:column;align-items:center;min-height:0;text-align:center;font-size:2.2mm;line-height:1.1}'
	+ '.md-stamp svg{flex:1;min-height:0;max-width:100%}'
	+ '.md-stamp span{height:2.2em;overflow:hidden;overflow-wrap:anywhere}.md-stamp.open span{color:#777}'
	+ '@media screen and (max-width:800px){.md-card{flex-direction:column;width:85.6mm;max-width:100%;height:auto}.md-card>div{width:100%;height:54mm}}';

function docEl(d, tag, cls, ...children) {
	const el = d.createElement(tag);
	if (cls) el.className = cls;
	el.append(...children);
	return el;
}
function svgEl(d, tag, attrs, ...children) {
	const el = d.createElementNS('http://www.w3.org/2000/svg', tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
	el.append(...children);
	return el;
}
const cardDate = (date) => new Date(date + 'T00:00:00').toLocaleDateString(lrLocale(), { month: '2-digit', year: 'numeric' });

/** The stamp of a course; without a date an empty circle, for the next course. */
function stampSvg(d, course, date) {
	const color = date ? STAMP_COLORS[course.color] : '#aaa';
	const ring = (radius, width, more = {}) => svgEl(d, 'circle', { cx: 50, cy: 50, r: radius, fill: 'none', stroke: color, 'stroke-width': width, ...more });
	const root = svgEl(d, 'svg', { viewBox: '0 0 100 100', 'aria-hidden': 'true' });
	if (!date) { root.append(ring(44, 2, { 'stroke-dasharray': '5 4' })); return root; }
	const text = svgEl(d, 'text', { x: 50, y: 75, 'text-anchor': 'middle', 'font-size': 13, 'font-weight': 700, fill: color }, cardDate(date));
	root.append(svgEl(d, 'g', { transform: 'rotate(' + ((course.id * 7) % 25 - 12) + ' 50 50)' },
		ring(45, 4), ring(39, 1.5),
		svgEl(d, 'path', { d: STAMP_SYMBOLS[course.symbol], fill: color, transform: 'translate(31 19) scale(1.6)' }), text));
	return root;
}

/** Card of one child: only name and Kirchort, because a card can get lost. */
function cardEl(d, server, locs, { courses, stamps }) {
	const mine = new Map(stamps.filter(x => x.server_id === server.id).map(x => [x.course_id, x.date]));
	const onCard = courses.filter(c => mine.has(c.id) || c.active);
	const name = server.first_name + ' ' + server.last_name;
	const grid = docEl(d, 'div', 'md-stamps', ...onCard.map(c =>
		docEl(d, 'div', 'md-stamp' + (mine.has(c.id) ? '' : ' open'), stampSvg(d, c, mine.get(c.id)), docEl(d, 'span', '', c.name))));
	grid.style.gridTemplateColumns = 'repeat(' + Math.max(4, Math.ceil(Math.sqrt(onCard.length * 2))) + ',minmax(0,1fr))';
	return docEl(d, 'div', 'md-card',
		docEl(d, 'div', 'md-front',
			docEl(d, 'div', 'md-head', svgEl(d, 'svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, svgEl(d, 'path', { d: STAMP_SYMBOLS.cross })), _t('Altar server card')),
			docEl(d, 'div', 'md-body', docEl(d, 'div', 'md-name' + (name.length > 26 ? ' long' : ''), name), docEl(d, 'div', 'md-place', placeNames(locs)(server)))),
		docEl(d, 'div', 'md-back', docEl(d, 'div', 'md-title', _t('My courses')), grid));
}

/** Prints the cards, five on an A4 page. load is only called once the window is open, or browsers block it. */
async function printCards(servers, locs, load) {
	const w = window.open('', '_blank');
	if (!w) { toast(_t('Popup blocked – please allow popups')); return; }
	try {
		const data = await load();
		const d = w.document;
		d.title = _t('Altar server cards');
		d.head.append(docEl(d, 'style', '', '@page{size:A4 portrait;margin:10mm}body{margin:0}.md-page{break-after:page}.md-page:last-child{break-after:auto}' + CARD_CSS));
		for (let i = 0; i < servers.length; i += 5) {
			d.body.append(docEl(d, 'div', 'md-page', ...servers.slice(i, i + 5).map(s => cardEl(d, s, locs, data))));
		}
		setTimeout(() => { w.focus(); w.print(); }, 60);
	} catch (e) { w.close(); toast(e.message); }
}

async function viewAusweis(v, ME, { api }) {
	if (!ME.caps['messdiener.children']) { location.hash = '#/plan'; return; }
	const [server, data, locs] = await Promise.all([api('/servers/' + location.hash.split('/')[3]), api('/courses'), api('/locations')]);
	const preview = h('div', { class: 'lr-tablewrap', style: 'overflow-x:auto;border:0;border-radius:0;margin-bottom:8px' });
	const draw = () => put(preview, cardEl(document, server, locs, data));
	const dateOf = (c) => data.stamps.find(x => x.server_id === server.id && x.course_id === c.id)?.date;
	const save = async (c, date) => {
		await api('/courses/' + c.id + '/stamp', { method: 'PUT', json: { server_id: server.id, date } });
		data.stamps = data.stamps.filter(x => x.server_id !== server.id || x.course_id !== c.id);
		if (date) data.stamps.push({ server_id: server.id, course_id: c.id, date });
		draw();
	};
	const row = (c) => {
		const box = h('input', { type: 'checkbox', checked: !!dateOf(c) });
		const date = h('input', { type: 'date', value: dateOf(c) || today(), max: today(), 'aria-label': _t('Date') + ': ' + c.name });
		const change = async () => {
			try { await save(c, box.checked ? date.value || today() : null); }
			catch (e) { toast(e.message); box.checked = !!dateOf(c); date.value = dateOf(c) || today(); }
		};
		box.addEventListener('change', change);
		date.addEventListener('change', () => { if (box.checked) change(); });
		return h('tr', {}, h('td', {}, checkField(c.name, box)), h('td', {}, date));
	};
	const list = data.courses.filter(c => c.active || dateOf(c));
	put(v, lrPageHeader({ kicker: _t('Altar server card'), title: server.first_name + ' ' + server.last_name,
		actions: [h('button', { class: 'lr-btn', onclick: () => printCards([server], locs, async () => data) }, _t('Print / PDF'))] }),
		backLink('#/messdiener/bearbeiten/' + server.id, _t('Back to {name}', { name: server.first_name })),
		h('style', {}, CARD_CSS), preview,
		h('p', { class: 'lr-muted lr-small' }, _t('Cut out, fold in the middle and laminate. Print at 100 % for the size of a bank card.')),
		h('h2', { class: 'lr-section' }, _t('Courses')),
		list.length ? h('table', { class: 'lr-table' },
			h('thead', {}, h('tr', {}, h('th', {}, _t('Course')), h('th', {}, _t('Date')))), h('tbody', {}, ...list.map(row)))
			: h('p', {}, _t('No courses yet.'), ' ', h('a', { href: '#/messdiener/kurse' }, _t('New course'))));
	draw();
}

/** Name and stamp of a course, with a preview. */
function courseDialog(title, c, save) {
	const name = h('input', { value: c.name || '', maxlength: 60 });
	const select = (labels, value) => h('select', {}, ...Object.entries(labels).map(([k, label]) => h('option', { value: k, selected: k === value }, label)));
	const symbol = select(symbolLabels(), c.symbol), color = select(colorLabels(), c.color);
	const preview = h('div', { style: 'width:84px;height:84px' });
	const values = () => ({ name: name.value.trim(), symbol: symbol.value || 'star', color: color.value || 'red' });
	const draw = () => put(preview, stampSvg(document, { id: 2, ...values() }, today()));
	for (const el of [symbol, color]) el.addEventListener('change', draw);
	draw();
	openDialog(title, [field(_t('Name'), name, 12), field(_t('Symbol'), symbol, 4), field(_t('Color'), color, 4), field(_t('Stamp'), preview, 4)], [[_t('Save'), async () => {
		if (!values().name) throw new Error(_t('Name ist erforderlich'));
		await save(values());
	}]]);
}

async function viewKurse(v, ME, { api }) {
	if (!ME.caps['messdiener.children']) { location.hash = '#/plan'; return; }
	const { courses, stamps } = await api('/courses');
	const create = () => courseDialog(_t('New course'), {}, async (json) => {
		const c = await api('/courses', { method: 'POST', json });
		location.hash = '#/messdiener/kurs/' + c.id;
	});
	put(v, lrPageHeader({ kicker: KICKER, title: _t('Courses'), lede: _t('Whoever has taken a course gets its stamp on the card.'),
		actions: [btn(_t('New course'), create, '')] }),
		backLink('#/messdiener', _t('Back to the list')),
		courses.length ? h('table', { class: 'lr-table' },
			h('thead', {}, h('tr', {}, h('th', {}, _t('Course')), h('th', { class: 'num' }, _t('Participants')), h('th', {}, _t('Status')))),
			h('tbody', {}, ...courses.map(c => h('tr', {},
				leadCell(c.name, null, '#/messdiener/kurs/' + c.id),
				h('td', { class: 'num' }, stamps.filter(x => x.course_id === c.id).length),
				h('td', {}, badge(c.active ? 'aktiv' : 'inaktiv')))))) : emptyState(_t('No courses yet.')));
}

async function viewKurs(v, ME, { api }) {
	if (!ME.caps['messdiener.children']) { location.hash = '#/plan'; return; }
	const id = +location.hash.split('/')[3];
	const [{ courses, stamps }, servers, locs] = await Promise.all([api('/courses'), api('/servers'), api('/locations')]);
	const c = courses.find(x => x.id === id);
	if (!c) { location.hash = '#/messdiener/kurse'; return; }
	const edit = () => courseDialog(_t('Edit course'), c, async (json) => { await api('/courses/' + id, { method: 'PUT', json }); toast(_t('Saved'), false); reload(); });
	const change = async (fn, then) => { try { await fn(); then(); } catch (e) { toast(e.message); } };
	const reload = () => viewKurs(v, ME, { api });
	const dates = new Map(stamps.filter(x => x.course_id === id).map(x => [x.server_id, x.date]));
	const date = h('input', { type: 'date', value: today(), max: today() });
	const rows = servers.filter(s => dates.has(s.id) || (s.active && (!selectedLocation || s.location_ids.includes(+selectedLocation))));
	const lv = listView({
		search: rows.length > MANY ? { placeholder: _t('Search altar servers …'), text: s => s.first_name + ' ' + s.last_name } : null,
		headers: [_t('Name'), _t('Location'), _t('Date')], empty: _t('No altar servers found.'),
		row: (s) => {
			const cell = h('td', {}, dates.has(s.id) ? formatDate(dates.get(s.id)) : '–');
			const box = h('input', { type: 'checkbox', checked: dates.has(s.id), onchange: async () => {
				const value = box.checked ? date.value || today() : null;
				try {
					await api('/courses/' + id + '/stamp', { method: 'PUT', json: { server_id: s.id, date: value } });
					if (value) dates.set(s.id, value); else dates.delete(s.id);
					put(cell, value ? formatDate(value) : '–');
				} catch (e) { toast(e.message); box.checked = dates.has(s.id); }
			} });
			return h('tr', {}, h('td', {}, checkField(s.last_name + ', ' + s.first_name, box)), h('td', { style: WIDE }, placeNames(locs)(s)), cell);
		},
	});
	lv.setRows(rows);
	put(v, lrPageHeader({ kicker: _t('Course'), title: c.name, lede: c.active ? null : _t('Inactive'), actions: [btn(_t('Edit'), edit), menuButton(_t('More'), [
		{ label: c.active ? _t('Deactivate') : _t('Activate'), onclick: () => change(() => api('/courses/' + id, { method: 'PUT', json: { active: !c.active } }), reload) },
		{ label: _t('Delete'), danger: true, onclick: () => {
			if (!confirm(_t('Delete course "{name}" and its stamps on all cards?', { name: c.name }))) return;
			change(() => api('/courses/' + id, { method: 'DELETE' }), () => { location.hash = '#/messdiener/kurse'; });
		} }])] }),
		backLink('#/messdiener/kurse', _t('All courses')),
		h('div', { class: 'lr-form lr-formgrid' }, field(_t('Date of the course'), date, 3, _t('Choose the date first, then tick who took part.'))),
		lv.el);
}

/* ---- Import of an Excel list: read in the browser, nothing is saved before the preview is confirmed ---- */
const IMPORT_COLUMNS = {
	last_name: ['name', 'nachname', 'familienname'], first_name: ['vorname', 'rufname'],
	birthdate: ['geburtsdatum', 'geburtstag', 'gebdatum'], email: ['mailadresse', 'email', 'emailadresse', 'mail'],
	phone: ['telefon', 'telefonnummer', 'handy', 'handynummer', 'mobil'], guardian_name: ['eltern', 'erziehungsberechtigte'],
	notes: ['notiz', 'notizen', 'bemerkung', 'bemerkungen'], leader: ['leitung', 'leiter', 'leiterin'],
};
const YES = /^(x|ja|j|yes|y|1|true|wahr|ok|teilgenommen|[✓✔✅☑])$/i;
const NO = /^(|nein|n|no|0|false|falsch|[-–—])$/i;
/** Same limits as the server. Checked part by part, so that no input can make it slow. */
function isEmail(text) {
	const at = text.lastIndexOf('@'), local = text.slice(0, at), labels = text.slice(at + 1).split('.');
	return at > 0 && at <= 64 && text.length <= 254
		&& local.split('.').every(x => /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+$/i.test(x))
		&& labels.length > 1 && labels.every(x => x.length <= 63 && /^[a-z0-9-]+$/i.test(x) && !x.startsWith('-') && !x.endsWith('-'))
		&& /[a-z]/i.test(labels.at(-1));
}
const headerKey = (s) => s.toLowerCase().replace(/[^a-zäöüß]/g, '');

/** Text or Excel day number as YYYY-MM-DD, or null. */
function importDate(value) {
	const text = String(value).trim();
	const iso = (y, m, d) => {
		const date = new Date(Date.UTC(y, m - 1, d));
		return date.getUTCMonth() === m - 1 && date.getUTCDate() === d && y > 1899 ? date.toISOString().slice(0, 10) : null;
	};
	if (/^\d{5}(\.\d+)?$/.test(text)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(+text) * 864e5).toISOString().slice(0, 10);
	let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
	if (m) return iso(+m[1], +m[2], +m[3]);
	m = /^(\d{1,2})[./]\s*(\d{1,2})[./]\s*(\d{4}|\d{2})$/.exec(text);
	if (!m) return null;
	const year = m[3].length === 4 ? +m[3] : +m[3] + (2000 + +m[3] > new Date().getFullYear() ? 1900 : 2000);
	return iso(year, +m[2], +m[1]);
}

/** Rows of a CSV file or of cells copied from Excel. */
function parseDelimited(text) {
	text = text.replace(/^\uFEFF/, '');
	const first = text.split('\n', 1)[0];
	const sep = ['\t', ';', ','].find(c => first.includes(c)) || '\t';
	const rows = [[]];
	let cell = '', quoted = false;
	const endCell = () => { rows.at(-1).push(cell.trim()); cell = ''; };
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quoted) {
			if (c !== '"') cell += c;
			else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
		} else if (c === '"' && cell === '') quoted = true;
		else if (c === sep) endCell();
		else if (c === '\n') { endCell(); rows.push([]); } else if (c !== '\r') cell += c;
	}
	endCell();
	return rows;
}

/** Sheets of an .xlsx file as [{ name, rows }]. An .xlsx file is a ZIP archive of XML files. */
async function readXlsx(buffer) {
	const view = new DataView(buffer), bytes = new Uint8Array(buffer), files = new Map();
	let end = buffer.byteLength - 22;
	while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
	if (end < 0) throw new Error('no ZIP archive');
	for (let i = 0, at = view.getUint32(end + 16, true); i < view.getUint16(end + 10, true); i++) {
		const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + view.getUint16(at + 28, true)));
		files.set(name, { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), at: view.getUint32(at + 42, true) });
		at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
	}
	const xml = async (name) => {
		const f = files.get(name);
		if (!f) return null;
		const start = f.at + 30 + view.getUint16(f.at + 26, true) + view.getUint16(f.at + 28, true);
		let stream = new Blob([bytes.subarray(start, start + f.size)]).stream();
		if (f.method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
		return new DOMParser().parseFromString(await new Response(stream).text(), 'application/xml');
	};
	const all = (node, tag) => node ? [...node.getElementsByTagNameNS('*', tag)] : [];
	const textOf = (node) => all(node, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
	const [book, rels, strings] = await Promise.all([xml('xl/workbook.xml'), xml('xl/_rels/workbook.xml.rels'), xml('xl/sharedStrings.xml')]);
	const shared = all(strings, 'si').map(textOf);
	const offset = ['1', 'true'].includes(all(book, 'workbookPr')[0]?.getAttribute('date1904')) ? 1462 : 0;
	const targets = new Map(all(rels, 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
	const read = (c) => {
		const type = c.getAttribute('t'), value = all(c, 'v')[0]?.textContent ?? '';
		if (type === 's') return shared[+value] ?? '';
		if (type === 'inlineStr') return textOf(c);
		return type === null || type === 'n' ? (offset && /^\d{5}/.test(value) ? String(+value + offset) : value) : value;
	};
	const sheets = [];
	for (const s of all(book, 'sheet')) {
		const target = targets.get([...s.attributes].find(a => a.localName === 'id' && a.prefix)?.value) || '';
		const doc = await xml(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
		sheets.push({ name: s.getAttribute('name'), rows: all(doc, 'row').map(r => {
			const cells = [];
			for (const c of all(r, 'c')) {
				const letters = /^[A-Z]+/.exec(c.getAttribute('r') || '')?.[0];
				cells[letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : cells.length] = read(c).trim();
			}
			return Array.from(cells, x => x ?? '');
		}) });
	}
	return sheets;
}

async function readImportFile(file) {
	const buffer = await file.arrayBuffer();
	if (new Uint8Array(buffer)[0] === 0x50 && new Uint8Array(buffer)[1] === 0x4b) return readXlsx(buffer);
	if (!/\.(csv|txt|tsv)$/i.test(file.name)) throw new Error('unknown type');
	let text;
	try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
	catch { text = new TextDecoder('windows-1252').decode(buffer); } // Excel's usual CSV
	return [{ name: file.name, rows: parseDelimited(text) }];
}

/**
 * Finds the columns and children in the rows of a sheet; null without the columns Name and Vorname.
 * Other columns with a content can be courses ("An Weihrauchschulung teilgenommen").
 */
function readImportRows(rows, servers) {
	const columnOf = (cells) => {
		const keys = cells.map(headerKey);
		return Object.fromEntries(Object.entries(IMPORT_COLUMNS).map(([k, names]) => [k, keys.findIndex(x => names.includes(x))]));
	};
	const head = rows.findIndex((r, i) => i < 30 && (c => c.last_name >= 0 && c.first_name >= 0)(columnOf(r)));
	if (head < 0) return null;
	const col = columnOf(rows[head]);
	const body = rows.slice(head + 1);
	const used = Object.values(col);
	const courses = rows[head].map((title, i) => ({ title: title.replace(/\s+/g, ' ').trim(), i }))
		.filter(c => c.title && !used.includes(c.i) && body.some(r => r[c.i]))
		.map(c => ({ ...c, name: c.title.replace(/^(an|am)\s+/i, '').replace(/\s*\b(teilgenommen|teilnahme)\b.*$/i, '').trim() || c.title,
			likely: /teilgenommen|teilnahme|schulung|kurs/i.test(c.title) }));
	const same = (a, b) => a.first_name.toLowerCase() === b.first_name.toLowerCase() && a.last_name.toLowerCase() === b.last_name.toLowerCase();
	const children = [];
	for (const r of body) {
		const text = (k) => (col[k] >= 0 && r[col[k]]) || '';
		if (!text('first_name') && !text('last_name')) continue;
		const c = { first_name: text('first_name'), last_name: text('last_name'), birthdate: null, email: null,
			phone: text('phone') || null, guardian_name: text('guardian_name') || null, notes: text('notes') || null,
			hints: [], on: true, blocked: false, location: '' };
		if (!c.first_name || !c.last_name) { c.hints.push(_t('Name incomplete')); c.blocked = true; }
		if (text('birthdate')) {
			const date = importDate(text('birthdate'));
			if (date && date <= today()) c.birthdate = date; else c.hints.push(_t('Date of birth not readable: {value}', { value: text('birthdate') }));
		}
		if (text('email')) {
			const mails = text('email').split(/[\s,;]+/).filter(Boolean);
			c.email = mails.find(isEmail) || null;
			if (!c.email || mails.length > 1) c.hints.push(_t('Check email: {value}', { value: text('email') }));
		}
		c.stamps = Object.fromEntries(courses.map(({ i }) => {
			const value = r[i] || '', date = importDate(value);
			const valid = date && date >= '1950-01-01' && date <= today() ? date : null;
			return [i, { on: !!valid || YES.test(value), date: valid, unclear: valid || YES.test(value) || NO.test(value) ? '' : value }];
		}));
		const twins = servers.filter(s => same(s, c));
		const known = twins.find(s => s.birthdate === c.birthdate) || twins.find(s => !s.birthdate || !c.birthdate);
		if (known) { c.id = known.id; c.hints.push(_t('Already in the list, only gets stamps')); }
		if (children.some(o => same(o, c) && (o.birthdate === c.birthdate || (known && o.id === known.id)))) { c.hints.push(_t('Twice in the file')); c.blocked = true; }
		if (YES.test(text('leader')) || /^leit(ung|er|erin)$/i.test(text('leader'))) { c.hints.push(_t('Leader')); c.on = false; }
		if (c.blocked) c.on = false;
		children.push(c);
	}
	return { courses, children };
}

async function viewImport(v, ME, { api }) {
	if (!ME.caps['messdiener.children']) { location.hash = '#/plan'; return; }
	const [servers, allLocs, { courses }] = await Promise.all([api('/servers'), api('/locations'), api('/courses')]);
	const locs = allLocs.filter(l => l.active);
	const preview = h('div', {});
	const locOptions = (value) => [h('option', { value: '' }, _t('Please choose')), ...locs.map(l => h('option', { value: l.id, selected: String(l.id) === value }, l.name))];

	const showSheet = (rows) => {
		const data = readImportRows(rows, servers);
		if (!data) { put(preview, emptyState(_t('The columns “Name” and “Vorname” were not found.'))); return; }
		const { children } = data;
		if (!children.length) { put(preview, emptyState(_t('No altar servers found.'))); return; }
		const preset = locs.length === 1 ? String(locs[0].id) : locs.some(l => String(l.id) === selectedLocation) ? selectedLocation : '';
		for (const c of children) c.location = preset;
		// use: '' = leave out, 'new', or the id of a course
		const cols = data.courses.map(c => ({ ...c, date: '', use: c.likely ? String(courses.find(x => x.name.toLowerCase() === c.name.toLowerCase())?.id ?? 'new') : '' }));
		const table = h('div', {}), button = h('button', { class: 'lr-btn' });
		const chosen = () => children.filter(c => c.on);
		const count = () => put(button, _t('Import {n} altar servers', { n: chosen().length }));
		const draw = () => {
			const shown = cols.filter(c => c.use);
			put(table, h('table', { class: 'lr-table' },
				h('thead', {}, h('tr', {}, ...[_t('Name'), _t('Date of birth'), _t('Email'), _t('Location'), ...shown.map(c => c.name), _t('Note')].map(x => h('th', {}, x)))),
				h('tbody', {}, ...children.map(c => h('tr', { style: c.on ? null : 'color:var(--color-text-maxcontrast)' },
					h('td', {}, checkField(c.last_name + ', ' + c.first_name, h('input', { type: 'checkbox', checked: c.on, disabled: c.blocked, onchange: (e) => { c.on = e.target.checked; count(); } }))),
					h('td', {}, c.birthdate ? formatDate(c.birthdate) : '–'),
					h('td', { style: 'white-space:normal;min-width:170px;overflow-wrap:anywhere' }, c.email || '–'),
					h('td', {}, c.id ? placeNames(allLocs)(servers.find(s => s.id === c.id))
						: h('select', { 'aria-label': _t('Location') + ': ' + c.first_name + ' ' + c.last_name, onchange: (e) => { c.location = e.target.value; } }, ...locOptions(c.location))),
					...shown.map(({ i, name }) => h('td', { style: 'white-space:normal' }, checkField(c.stamps[i].date ? formatDate(c.stamps[i].date) : c.stamps[i].unclear,
						h('input', { type: 'checkbox', checked: c.stamps[i].on, 'aria-label': name + ': ' + c.first_name + ' ' + c.last_name, onchange: (e) => { c.stamps[i].on = e.target.checked; } })))),
					h('td', { style: WIDE }, ...c.hints.map(x => h('span', { class: 'lr-badge missing', style: 'margin:0 6px 4px 0;white-space:normal' }, x))))))));
			count();
		};
		button.addEventListener('click', async () => {
			const list = chosen(), used = cols.filter(c => c.use);
			if (!list.length) { toast(_t('Nobody is ticked.')); return; }
			const lost = list.find(c => !c.id && !c.location);
			if (lost) { toast(_t('Choose the location of {name}.', { name: lost.first_name + ' ' + lost.last_name })); return; }
			const undated = used.find(c => !c.date && list.some(x => x.stamps[c.i].on && !x.stamps[c.i].date));
			if (undated) { toast(_t('Choose the date of the course “{name}”.', { name: undated.name })); return; }
			button.disabled = true;
			try {
				const r = await api('/servers/import', { method: 'POST', json: {
					courses: used.map(c => c.use === 'new' ? { name: c.name } : { id: +c.use }),
					children: list.map(c => ({
						...(c.id ? { id: c.id } : { first_name: c.first_name, last_name: c.last_name, birthdate: c.birthdate, email: c.email, phone: c.phone,
							guardian_name: c.guardian_name, notes: c.notes, location_ids: [+c.location] }),
						stamps: used.map((x, n) => [n, c.stamps[x.i]]).filter(([, s]) => s.on).map(([n, s]) => [n, s.date || used[n].date]),
					})),
				} });
				toast(_t('{n} altar servers and {m} stamps imported', { n: r.created, m: r.stamps }), false);
				location.hash = '#/messdiener';
			} catch (e) { toast(e.message); button.disabled = false; }
		});
		const all = h('select', { onchange: (e) => { for (const c of children) c.location = e.target.value; draw(); } }, ...locOptions(preset));
		put(preview,
			h('h2', { class: 'lr-section' }, _t('2. Check')),
			h('div', { class: 'lr-form lr-formgrid' },
				field(_t('Location for all'), all, 4, _t('You can change it for each child in the table.')),
				...cols.flatMap(c => {
					const date = field(_t('Date of the course'), h('input', { type: 'date', max: today(), 'aria-label': _t('Date of the course') + ': ' + c.name, onchange: (e) => { c.date = e.target.value; } }), 4);
					const place = h('div', { class: 'col-4' });
					const showDate = () => put(place, c.use ? date : null);
					showDate();
					return [
					field(_t('Column “{name}”', { name: c.title }), h('select', { onchange: (e) => { c.use = e.target.value; showDate(); draw(); } },
						h('option', { value: '', selected: !c.use }, _t('Leave out')),
						h('option', { value: 'new', selected: c.use === 'new' }, _t('New course “{name}”', { name: c.name })),
						...courses.map(x => h('option', { value: x.id, selected: String(x.id) === c.use }, _t('Course') + ': ' + x.name))), 4),
					place, h('div', { class: 'col-4' }),
				]; })),
			table, h('div', { style: 'margin-top:16px' }, button));
		draw();
	};
	const showSheets = (sheets) => {
		const filled = sheets.filter(s => s.rows.some(r => r.some(Boolean)));
		put(sheetBox, filled.length > 1 ? field(_t('Sheet'), h('select', { onchange: (e) => showSheet(filled[+e.target.value].rows) },
			...filled.map((s, i) => h('option', { value: i }, s.name))), 4) : null);
		showSheet(filled[0]?.rows || []);
	};
	const sheetBox = h('div', {});
	const file = h('input', { type: 'file', accept: '.xlsx,.csv,.tsv,.txt', onchange: async () => {
		if (!file.files[0]) return;
		put(sheetBox); put(preview);
		if (file.files[0].size > 5e6) { toast(_t('The file is too big.')); return; }
		try { showSheets(await readImportFile(file.files[0])); }
		catch { toast(_t('The file could not be read. Please save it in Excel as .xlsx without a password.')); }
	} });
	const paste = h('textarea', { rows: 3, placeholder: 'Name\tVorname\t…', oninput: () => { if (paste.value.trim()) showSheets([{ name: '', rows: parseDelimited(paste.value) }]); } });
	put(v, lrPageHeader({ kicker: KICKER, title: _t('Import altar servers'),
		lede: _t('Nothing is saved until you have checked the preview. The file itself is not uploaded.') }),
		backLink('#/messdiener', _t('Back to the list')),
		locs.length ? h('div', {},
			h('h2', { class: 'lr-section' }, _t('1. Choose the list')),
			h('div', { class: 'lr-form lr-formgrid' },
				field(_t('Excel or CSV file'), file, 6, _t('The first row needs the headings, at least Name and Vorname.')),
				field(_t('Or paste the cells from Excel'), paste, 6)),
			sheetBox, preview) : emptyState(_t('Create a location first.')));
}

/* ---- Locations (Kirchorte) ---- */
async function viewOrte(v, ME, { api }) {
	if (!ME.caps['messdiener.manage']) { location.hash = '#/plan'; return; }
	const reload = () => viewOrte(v, ME, { api });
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
	put(v, lrPageHeader({ kicker: KICKER, title: _t('Locations'), lede: _t('Churches and chapels where you serve. They apply to all periods.'), actions: [btn(_t('New location'), go('#/kirchorte/neu'), '')] }),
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
}

async function viewOrtNeu(v, ME, { api }) {
	if (!ME.caps['messdiener.manage']) { location.hash = '#/plan'; return; }
	const nameI = h('input', { maxlength: 255 }), addrI = h('input', { maxlength: 500 });
	put(v, lrPageHeader({ kicker: KICKER, title: _t('New location') }),
		h('div', { class: 'lr-form lr-formgrid' }, field(_t('Name'), nameI, 4), field(_t('Address'), addrI, 6),
			formActions(
				h('button', { class: 'lr-btn', onclick: async () => {
					if (!nameI.value.trim()) { toast(_t('Name ist erforderlich')); return; }
					try { await api('/locations', { method: 'POST', json: { name: nameI.value.trim(), address: addrI.value.trim() || null } }); toast(_t('Created'), false); location.hash = '#/kirchorte'; }
					catch (e) { toast(e.message); }
				} }, _t('Create')),
				h('button', { class: 'lr-btn secondary', onclick: () => location.hash = '#/kirchorte' }, _t('Cancel')))));
}

async function viewDienstNeu(v, ME, { api }) {
	if (!ME.caps['messdiener.manage']) { location.hash = '#/plan'; return; }
	const pid = +location.hash.split('/')[3] || selectedPeriod;
	const [locs, list] = await Promise.all([api('/locations'), periods(api, true)]);
	const period = list.find(p => p.id === pid) || list[0];
	if (!period) { location.hash = '#/plan'; return; }
	const tI = h('input', {}), dI = h('input', { type: 'date' }), timeI = h('input', { type: 'time' }),
		reqI = h('input', { type: 'number', value: 2, min: 0, max: 50 }), notesI = h('input', {}),
		repeatSel = h('select', {}, ...[['none', _t('No repeat')], ['weekly', _t('Weekly')], ['biweekly', _t('Every 2 weeks')], ['monthly', _t('Monthly')]].map(([v2, l]) => h('option', { value: v2 }, l))),
		untilI = h('input', { type: 'date' });
	const untilF = field(_t('Repeat until'), untilI, 3);
	const showUntil = () => { untilF.style.display = repeatSel.value === 'none' ? 'none' : ''; };
	repeatSel.addEventListener('change', showUntil);
	const locSel = h('select', {}, ...locs.filter(l => l.active).map(l => h('option', { value: l.id, selected: String(l.id) === selectedLocation }, l.name)));
	const form = h('div', { class: 'lr-form lr-formgrid' },
		field(_t('Title'), tI, 4), field(_t('Location'), locSel, 4), field(_t('Date'), dI, 2), field(_t('Time'), timeI, 2),
		field(_t('Required servers'), reqI, 2), field(_t('Repeat'), repeatSel, 3), untilF, field(_t('Notes'), notesI, 4),
		formActions(
			h('button', { class: 'lr-btn', onclick: async () => {
				if (!tI.value.trim() || !dI.value || !locSel.value) { toast(_t('Please fill title, date and location')); return; }
				try {
					await api('/services', { method: 'POST', json: {
						title: tI.value, period_id: period.id, location_id: +locSel.value, service_date: dI.value,
						start_time: timeI.value || null, required: +reqI.value || 0, notes: notesI.value || null,
						repeat: repeatSel.value, repeat_until: untilI.value || null } });
					serviceDraft.clear(); toast(_t('Created'), false); location.hash = '#/plan/' + period.id;
				} catch (e) { toast(e.message); }
			} }, _t('Create')),
			h('button', { class: 'lr-btn secondary', onclick: () => location.hash = '#/plan/' + period.id }, _t('Cancel'))));
	const serviceDraft = persistForm(form, APP + '.service-new');
	showUntil(); // after a draft has been restored
	put(v, lrPageHeader({ kicker: KICKER, title: _t('New service'), lede: period.title }), form);
}

async function viewZeitraumNeu(v, ME, { api }) {
	if (!ME.caps['messdiener.manage']) { location.hash = '#/plan'; return; }
	const titleI = h('input', {});
	put(v, lrPageHeader({ kicker: KICKER, title: _t('New period') }),
		h('div', { class: 'lr-form lr-formgrid' }, field(_t('Title'), titleI, 6, _t('For example “First quarter 2027”')),
			formActions(
				h('button', { class: 'lr-btn', onclick: async () => {
					if (!titleI.value.trim()) { toast(_t('Titel ist erforderlich')); return; }
					try { const p = await api('/periods', { method: 'POST', json: { title: titleI.value } }); periodsCache = null; toast(_t('Created'), false); location.hash = '#/plan/' + p.id; }
					catch (e) { toast(e.message); }
				} }, _t('Create period')),
				h('button', { class: 'lr-btn secondary', onclick: () => location.hash = '#/plan' }, _t('Cancel')))));
}

/** Old addresses, still used in bookmarks. */
const MOVED = Object.fromEntries(Object.entries({
	'#/matrix': '#/plan/antworten',
	'#/statistik': '#/plan/statistik',
	'#/orte': '#/kirchorte',
	'#/ort-neu': '#/kirchorte/neu',
	'#/zeitraum-neu': '#/plan/zeitraum-neu',
	'#/verwaltung/verfuegbarkeit': '#/plan/antworten',
	'#/verwaltung/statistik': '#/plan/statistik',
	'#/verwaltung/orte': '#/kirchorte',
	'#/verwaltung/ort-neu': '#/kirchorte/neu',
	'#/verwaltung/zeitraum-neu': '#/plan/zeitraum-neu',
	'#/verwaltung/dienst-neu': '#/plan/dienst-neu',
	'#/verwaltung': '#/plan',
}).map(([from, to]) => [from, async () => {
	selectedPeriod = +location.hash.split('/').at(-1) || selectedPeriod; // "#/verwaltung/3" was period 3
	location.replace(to);
}]));

mountApp({
	appId: APP,
	title: _t('Altar server plan'),
	nav: NAV,
	navigationHeader: async (ME, { api, refresh }) => usesLocation() && (ME.caps['messdiener.read'] || ME.caps['messdiener.manage']) && (await api('/locations')).length > 1
		? h('div', {}, h('label', { for: 'lr-location-filter', class: 'lr-flabel' }, _t('Location')),
			Object.assign(await locationSelect(api, refresh), { id: 'lr-location-filter' })) : null,
	routes: {
		'#/plan': viewPlan,
		'#/dienst': viewDienst,
		'#/mein': viewMein,
		'#/plan/einladen': viewPlan,
		'#/plan/antworten': viewPlan,
		'#/plan/statistik': viewStatistik,
		'#/plan/dienst-neu': viewDienstNeu,
		'#/plan/zeitraum-neu': viewZeitraumNeu,
		'#/messdiener': viewMessdiener,
		'#/messdiener/ausweis': viewAusweis,
		'#/messdiener/kurse': viewKurse,
		'#/messdiener/kurs': viewKurs,
		'#/messdiener/import': viewImport,
		'#/messdiener/neu': viewMessdienerNeu,
		'#/messdiener/bearbeiten': viewMessdienerBearbeiten,
		'#/kirchorte': viewOrte,
		'#/kirchorte/neu': viewOrtNeu,
		...MOVED,
	},
	defaultRoute: '#/plan',
});
