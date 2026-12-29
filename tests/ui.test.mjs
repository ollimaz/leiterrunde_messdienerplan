/* SPDX-FileCopyrightText: 2026 Leiterrunde
 * SPDX-License-Identifier: AGPL-3.0-or-later
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('../js/main.mjs', import.meta.url), 'utf8');
function setup() {
	let config;
	const pickers = [];
	const toasts = [];
	const location = { hash: '#/dienst/1', replace(to) { this.hash = to; } };
	const h = (tag, attrs = {}, ...children) => ({ tag, attrs, children: children.flat().filter(Boolean),
		append(...items) { this.children.push(...items); },
		replaceChildren(...items) { this.children = items.filter(Boolean); },
		addEventListener(name, fn) { this.attrs['on' + name] = fn; },
	});
	// minimal functional mirror of lr-common's listView: toolbar state plus
	// search/filter/sort applied over setRows(), table or card grid output
	const listView = ({ search = null, filters = [], sorts = [], headers = [], row = null, empty = null, card = null }) => {
		let rows = [];
		const tbody = h('tbody');
		const grid = card ? h('div', { class: 'lr-cardsgrid' }) : null;
		const searchEl = search ? Object.assign(h('input', { type: 'search' }), { value: '' }) : null;
		const filterEls = filters.map(f => [f, Object.assign(h('select'), { value: f.options[0].value })]);
		const sortEl = sorts.length ? Object.assign(h('select'), { value: sorts[0].key + ':1' }) : null;
		const apply = () => {
			let out = [...rows];
			const q = (searchEl?.value || '').trim().toLowerCase();
			if (q && search) out = out.filter(r => search.text(r).toLowerCase().includes(q));
			for (const [f, sel] of filterEls) if (f.apply && sel.value !== '') out = out.filter(r => f.apply(r, sel.value));
			if (sortEl) {
				const [k, dir] = sortEl.value.split(':');
				const s = sorts.find(x => x.key === k);
				if (s) out.sort((a, b) => (+dir) * String(s.value(a) ?? '').localeCompare(String(s.value(b) ?? '')));
			}
			if (grid) grid.children = out.map(r => card(r));
			else tbody.children = out.map(r => row(r));
		};
		const list = grid || h('table', { class: 'lr-table' },
			h('thead', {}, h('tr', {}, ...headers.map(hh => h('th', {}, hh)))), tbody);
		return { el: h('div', {}, list), setRows(r) { rows = r || []; apply(); }, apply };
	};
	const UI = { h, mountApp: c => { config = c; }, put: (node, ...items) => node.replaceChildren(...items),
		l10n: () => ({ t: (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m) : s) }),
		badge: s => s, toast(msg, isError = true) { toasts.push([msg, isError]); }, formatDate: s => s, formatMoney: s => s, lrLocale: () => 'de-DE',
		lrPageHeader: x => h('header', x), field: (label, input) => h('field', { label }, input), checkField: (label, input) => h('check', { label }, input),
		formActions: (...items) => h('actions', {}, ...items), emptyState: s => s,
		personPicker: opts => { pickers.push(opts); return h('picker'); },
		personMultiSelect: opts => { pickers.push(opts); return h('picker'); },
		menuButton: (label, items) => h('menu', { label }, ...items.filter(Boolean).map(i => h('mi', { onclick: i.onclick }, i.label))),
		lrFigures: (figs) => h('figures', {}, ...figs.map(f => h('fig', {}, f.label))),
		listView, itemCard: (o) => h('card', {}, o.title),
		leadCell: (title, meta, href) => h('td', {}, title),
		persistForm: () => ({ clear() {} }),
		icon: () => h('ico'),
	};
	const asked = [];
	const body = h('body');
	const dialogs = () => body.children;
	const inPage = (tag, attrs, ...children) => Object.assign(h(tag, attrs, ...children), tag === 'dialog' ? { showModal() {}, close() {}, remove() { body.children.splice(body.children.indexOf(this), 1); } } : {},
		tag === 'input' || tag === 'select' || tag === 'textarea' ? { value: attrs?.value ?? '', checked: !!attrs?.checked, style: {} } : { style: {} });
	UI.h = inPage;
	UI.field = (label, input) => inPage('field', { label }, input);
	vm.runInNewContext(source, { window: { LeiterrundeUI: UI }, document: { getElementById: () => null, body }, location, confirm: (text) => { asked.push(text); return true; } });
	const service = { id: 1, period_id: 2, title: 'Mass', service_date: '2026-11-10', location_id: 4, required: 2, assigned: [] };
	const persons = [
		{ id: 1, first_name: 'A', last_name: 'One', name: 'One, A', location_ids: [4] },
		{ id: 2, first_name: 'B', last_name: 'Two', name: 'Two, B', location_ids: [4] },
		{ id: 3, first_name: 'C', last_name: 'Three', name: 'Three, C', location_ids: [5] },
	];
	const api = async path => {
		if (path === '/locations') return [{ id: 4, name: 'Church A', active: true }, { id: 5, name: 'Church B', active: true }];
		if (path.startsWith('/availability?')) return { period: { id: 2, status: 'open' }, persons, services: [service], cells: { 1: { 1: 'yes', 2: 'no' } } };
		if (path === '/periods/2/links') return [];
		if (path === '/servers/options') return [...persons.slice(0, 1), { id: -9, first_name: 'D', last_name: 'Four', location_ids: [4], server: true }];
		if (path === '/periods/2') return { id: 2, title: 'November', status: 'open' };
		if (path === '/periods/2/invites') return persons.map(p => ({ id: p.id + 10, person_id: p.id, person_name: p.last_name }));
		if (path === '/services/1') return service;
		if (path.startsWith('/services?')) return [service, { ...service, id: 2, location_id: 5 }];
		if (path === '/periods') return [{ id: 2, title: 'November' }];
		throw new Error(path);
	};
	return { config, h, api, pickers, service, toasts, location, asked, dialogs };
}
function find(node, predicate) {
	if (!node || typeof node !== 'object') return null;
	if (predicate(node)) return node;
	for (const child of node.children || []) { const result = find(child, predicate); if (result) return result; }
	return null;
}
const me = { caps: { 'messdiener.manage': true, 'messdiener.read': true } };

test('Kirchort selector is provided through the sidebar, not the page header', async () => {
	const { config, api, h, location } = setup();
	location.hash = '#/plan';
	let refreshed = false;
	const sidebar = await config.navigationHeader(me, { api, refresh: () => { refreshed = true; } });
	const select = find(sidebar, n => n.tag === 'select');
	assert.equal(select.id, 'lr-location-filter');
	select.attrs.onchange({ target: { value: '5' } });
	assert.equal(refreshed, true);
	const view = h('div');
	location.hash = '#/plan';
	await config.routes['#/plan'](view, me, { api });
	const body = find(view, n => n.tag === 'tbody');
	assert.equal(body.children.length, 1);
	// one period only: nothing to choose, just the menu
	assert.equal(view.children[0].attrs.actions.length, 1);
	// no filter where it has no effect, or with only one Kirchort
	location.hash = '#/messdiener';
	assert.ok(!await config.navigationHeader(me, { api }));
	location.hash = '#/plan';
	assert.ok(!await config.navigationHeader(me, { api: async () => [{ id: 4, name: 'Church A' }] }));
});

const texts = n => typeof n === 'string' ? [n] : (n?.children || []).flatMap(texts);
const all = (n, ok, out = []) => { if (n?.tag) { if (ok(n)) out.push(n); n.children.forEach(c => all(c, ok, out)); } return out; };
const button = (node, label) => find(node, n => ['button', 'mi'].includes(n.tag) && (label instanceof RegExp ? label.test(n.children[0]) : n.children.includes(label)));
/** Offered people: [name, texts next to it, can be chosen] */
const choices = view => all(view, n => n.tag === 'tr' && n.children.length === 3)
	.map(tr => [texts(tr.children[0])[0], texts(tr.children[1]).join('').trim(), !!find(tr, n => n.tag === 'button')]);

test('a service offers those who fit, the others on request with the reason', async () => {
	const { config, api, h, asked } = setup();
	const view = h('div'), sent = [];
	await config.routes['#/dienst'](view, me, { api: async (p, o) => { if (o) { sent.push([p, o.json.person_id]); return {}; } return api(p); } });
	assert.deepEqual(choices(view), [['One, A', 'Has time', true]]);
	button(view, /^Show those who do not fit/).attrs.onclick();
	assert.deepEqual(choices(view), [
		['One, A', 'Has time', true],
		['Four, D', 'Not invited', false],
		['Three, C', 'No answer Wrong church', true],
		['Two, B', 'No time', true],
	]);
	// the exception has to be confirmed
	await find(all(view, n => n.tag === 'tr').at(-1), n => n.tag === 'button').attrs.onclick();
	assert.match(asked[0], /B Two: No time/);
	assert.deepEqual(sent, [['/services/1/assignments', 2]]);
});

test('people are invited one by one, then the list shows who is invited', async () => {
	const { config, api, h, location } = setup();
	location.hash = '#/plan/einladen';
	const calls = [], view = h('div');
	await config.routes['#/plan/einladen'](view, me, { coreApi: async () => [], api: async (path, opts) => {
		if (!opts) return api(path);
		calls.push([path, opts.method]);
		return { id: 99, person_id: -9, person_name: 'Four, D' };
	} });
	const names = () => all(view, n => n.tag === 'tbody').at(-1).children.map(tr => [texts(tr.children[0])[0], texts(tr.children[1]).join('')]);
	assert.deepEqual(names(), [['One', '{n} of {total}'], ['Three', 'No answer'], ['Two', '{n} of {total}']].map(([a, b]) => [a, b.replace('{n}', '1').replace('{total}', '2')]));
	button(view, 'Invite more').attrs.onclick();
	assert.deepEqual(choices(view), [['Four, D', '', true]]);
	await find(all(view, n => n.tag === 'tr').at(-1), n => n.tag === 'button').attrs.onclick();
	assert.deepEqual(calls, [['/periods/2/invites', 'POST']]);
	assert.equal(all(view, n => n.tag === 'tr' && n.children.length === 3).length, 0);
	button(view, 'Done').attrs.onclick();
	assert.equal(names().length, 4);
});

test('the plan names the next step', async () => {
	const { config, api, h, location } = setup();
	location.hash = '#/plan';
	const next = async (answers) => {
		const view = h('div');
		await config.routes['#/plan'](view, me, { api: async p => p in answers ? answers[p] : api(p) });
		const box = find(view, n => n.attrs?.role === 'status');
		return [texts(box)[0], ...all(box, n => n.tag === 'button').map(b => b.children[0])];
	};
	assert.deepEqual(await next({ '/services?period_id=2': [] }), ['Start with the services of this period.', 'New service']);
	assert.deepEqual(await next({ '/periods/2/invites': [] }), ['The services are ready. Now invite the altar servers.', 'Invite']);
	assert.deepEqual((await next({})).slice(1), ['Close poll and assign']);
	assert.deepEqual(await next({ '/periods/2': { id: 2, title: 'November', status: 'closed' } }), ['The poll is closed. Services that still need someone: 2.']);
});

test('without the manage right the plan is only a list', async () => {
	const { config, api, h, location } = setup();
	location.hash = '#/plan/einladen';
	const asked = [], view = h('div');
	await config.routes['#/plan/einladen'](view, { caps: { 'messdiener.read': true } }, { api: async p => { asked.push(p); return api(p); } });
	assert.deepEqual(asked, ['/periods', '/services?period_id=2']);
	assert.equal(all(view, n => ['button', 'a'].includes(n.tag)).length, 0);
});

test('availability matrix keeps a horizontal table layout', async () => {
	const { config, api, h, location } = setup();
	const view = h('div');
	location.hash = '#/plan/antworten';
	await config.routes['#/plan/antworten'](view, me, { api });
	const table = find(view, n => n.tag === 'table');
	assert.match(table.attrs.class, /lr-matrix/);
	const head = find(view, n => n.tag === 'thead');
	assert.equal(head.children[0].children.length, 2);
	const body = find(view, n => n.tag === 'tbody');
	assert.equal(body.children.length, 3);
	assert.equal(body.children[0].children.length, 2);
	// display:flex on a td removes it from table layout — every consecutive
	// flex cell collapses into one anonymous cell, so td must stay a real cell
	const cell = body.children[0].children[1];
	assert.notEqual(cell.attrs.class, 'lr-actions');
	assert.ok(find(cell, n => n.attrs?.class === 'lr-actions'));
});

test('already assigned people are not offered again', async () => {
	const { config, api, h, service } = setup();
	service.assigned.push({ id: 9, person_id: 1, person_name: 'A', source: 'manual' });
	const view = h('div');
	await config.routes['#/dienst'](view, me, { api });
	assert.ok(!choices(view).some(c => c[0] === 'One, A'));
});

test('managers see the Kirchorte with their status and can open the form', async () => {
	const { config, api, h, location } = setup();
	const nav = config.nav.find(n => n.route === '#/kirchorte');
	assert.equal(nav.cap, 'messdiener.manage');
	const view = h('div');
	await config.routes['#/kirchorte'](view, me, { api });
	assert.equal(find(view, n => n.tag === 'tbody').children.length, 2);
	view.children[0].attrs.actions[0].attrs.onclick();
	assert.equal(location.hash, '#/kirchorte/neu');
});

test('Kirchorte pages are closed without the manage right', async () => {
	const { config, h, location } = setup();
	const reader = { caps: { 'messdiener.read': true } };
	const api = async () => { throw new Error('must not be called'); };
	for (const route of ['#/kirchorte', '#/kirchorte/neu', '#/plan/statistik']) {
		location.hash = route;
		const view = h('div');
		await config.routes[route](view, reader, { api });
		assert.equal(location.hash, '#/plan');
		assert.equal(view.children.length, 0);
	}
});

test('a new Kirchort is validated and errors are shown', async () => {
	const { config, h, location, toasts } = setup();
	const calls = [];
	let fail = true;
	const api = async (path, opts) => { calls.push([path, opts.method, { ...opts.json }]); if (fail) throw new Error('Server says no'); };
	location.hash = '#/kirchorte/neu';
	const view = h('div');
	await config.routes['#/kirchorte/neu'](view, me, { api });
	const input = find(view, n => n.tag === 'input');
	const address = find(view, n => n.tag === 'input' && n !== input);
	const create = button(view, 'Create');
	input.value = '  '; address.value = '';
	await create.attrs.onclick();
	assert.equal(calls.length, 0);
	assert.deepEqual(toasts.at(-1), ['Name ist erforderlich', true]);
	input.value = ' St. Beispiel ';
	await create.attrs.onclick();
	assert.deepEqual(toasts.at(-1), ['Server says no', true]);
	assert.equal(location.hash, '#/kirchorte/neu');
	fail = false;
	await create.attrs.onclick();
	assert.deepEqual(calls.at(-1), ['/locations', 'POST', { name: 'St. Beispiel', address: null }]);
	assert.equal(location.hash, '#/kirchorte');
});

test('the chosen period stays while switching views, and old addresses still work', async () => {
	const { config, h, location } = setup();
	const asked = [];
	const api = async path => {
		asked.push(path);
		if (path === '/services?period_id=3' || path === '/periods/3/invites' || path === '/periods/3/links' || path === '/servers/options' || path === '/locations') return [];
		if (path === '/periods/3') return { id: 3, title: 'December', status: 'open' };
		if (path === '/periods') return [{ id: 2, title: 'November' }, { id: 3, title: 'December' }];
		if (path.startsWith('/stats?')) return { services: 0, slots: 0, filled: 0, invited: 0, responded: 0, per_person: [], per_service: [], by_location: {} };
		if (path.startsWith('/availability?')) return { period: { id: 3, status: 'open' }, persons: [], services: [], cells: {} };
		throw new Error(path);
	};
	location.hash = '#/plan/3';
	await config.routes['#/plan'](h('div'), me, { api });
	assert.ok(asked.includes('/availability?period_id=3'));
	location.hash = '#/plan/statistik';
	await config.routes['#/plan/statistik'](h('div'), me, { api });
	assert.equal(asked.at(-1), '/stats?period_id=3');
	for (const [from, to] of [['#/matrix', '#/plan/antworten'], ['#/verwaltung', '#/plan'], ['#/verwaltung/verfuegbarkeit', '#/plan/antworten'], ['#/verwaltung/orte', '#/kirchorte'], ['#/ort-neu', '#/kirchorte/neu']]) {
		location.hash = from;
		await config.routes[from]();
		assert.equal(location.hash, to);
	}
	// an old address with a period still opens that period
	for (const id of [2, 3]) {
		location.hash = '#/verwaltung/' + id;
		await config.routes['#/verwaltung']();
		assert.equal(location.hash, '#/plan');
		location.hash = '#/plan/statistik';
		await config.routes['#/plan/statistik'](h('div'), me, { api });
		assert.equal(asked.at(-1), '/stats?period_id=' + id);
	}
});

const servers = [
	{ id: 1, first_name: 'Lena', last_name: 'Muster', location_ids: [4, 5], active: true, guardian_name: 'Eva Muster', phone: '01 23', email: null },
	{ id: 2, first_name: 'Tom', last_name: 'Beispiel', location_ids: [4], active: true },
	{ id: 3, first_name: 'Ina', last_name: 'Alt', location_ids: [5], active: false },
];
const listMe = { caps: { ...me.caps, 'messdiener.children': true } };

test('altar servers are listed per Kirchort, without inactive ones', async () => {
	const { config, api, h } = setup();
	const view = h('div');
	await config.routes['#/messdiener'](view, listMe, { api: async p => p === '/servers' ? servers : api(p) });
	const tabs = () => find(view, n => n.attrs?.class === 'lr-tabs').children;
	const names = () => find(view, n => n.tag === 'tbody').children.length;
	assert.deepEqual(tabs().map(t => t.children[0]), ['All (2)', 'Church A (2)', 'Church B (1)']);
	assert.equal(names(), 2);
	tabs()[2].attrs.onclick();
	assert.equal(tabs()[2].attrs.class, 'active');
	assert.equal(names(), 1);
});

test('the list of altar servers needs its own right', async () => {
	const { config, h, location } = setup();
	const api = async () => { throw new Error('must not be called'); };
	for (const route of ['#/messdiener', '#/messdiener/neu', '#/messdiener/bearbeiten']) {
		location.hash = route;
		await config.routes[route](h('div'), me, { api });
		assert.equal(location.hash, '#/plan');
	}
	assert.equal(config.nav.find(n => n.route === '#/messdiener').cap, 'messdiener.children');
});

test('a new altar server needs a name and a Kirchort', async () => {
	const { config, api, h, toasts, location } = setup();
	const calls = [];
	const view = h('div');
	await config.routes['#/messdiener/neu'](view, listMe, { api: async (p, o) => { if (o) { calls.push(JSON.parse(JSON.stringify(o.json))); return {}; } return api(p); } });
	const inputs = [];
	const walk = n => { if (n?.tag === 'input') inputs.push(n); (n?.children || []).forEach(walk); };
	walk(view);
	inputs.forEach(i => { i.value = ''; i.checked = false; });
	const save = button(view, 'Save');
	await save.attrs.onclick();
	assert.deepEqual(toasts.at(-1), ['First and last name are required', true]);
	inputs[0].value = 'Lena'; inputs[1].value = 'Muster';
	await save.attrs.onclick();
	assert.deepEqual(toasts.at(-1), ['Choose at least one location', true]);
	inputs.filter(i => i.attrs.type === 'checkbox')[1].checked = true;
	await save.attrs.onclick();
	assert.deepEqual(calls, [{ first_name: 'Lena', last_name: 'Muster', birthdate: null, guardian_name: null, phone: null, email: null, notes: null, location_ids: [5] }]);
	assert.equal(location.hash, '#/messdiener');
});

test('cards and courses need the right for the list', async () => {
	const { config, h, location } = setup();
	const api = async () => { throw new Error('must not be called'); };
	for (const route of ['#/messdiener/import', '#/messdiener/ausweis', '#/messdiener/kurse', '#/messdiener/kurs']) {
		location.hash = route + '/1';
		await config.routes[route](h('div'), me, { api });
		assert.equal(location.hash, '#/plan');
	}
});

test('import reads the list, leaves leaders out and asks for location and date', async () => {
	const { config, h, location, toasts } = setup();
	const sent = [];
	const api = async (path, opts) => {
		if (opts) { sent.push(JSON.parse(JSON.stringify(opts.json))); return { created: 1, stamps: 2 }; }
		return { '/servers': [{ id: 7, first_name: 'Lena', last_name: 'Muster', birthdate: null, location_ids: [4] }], '/courses': { courses: [], stamps: [] },
			'/locations': [{ id: 4, name: 'Church A', active: true }, { id: 5, name: 'Church B', active: true }] }[path];
	};
	const view = h('div');
	const find = (node, ok, out = []) => { if (node && node.tag) { if (ok(node)) out.push(node); node.children.forEach(c => find(c, ok, out)); } return out; };
	await config.routes['#/messdiener/import'](view, { caps: { 'messdiener.children': true } }, { api });
	const paste = find(view, n => n.tag === 'textarea')[0];
	paste.value = 'Liste 2026\n\nLeitung\tName\tVorname\tGeburtsdatum \tMailadresse\tAn Weihrauchschulung teilgenommen\n'
		+ 'x\tChef\tCleo\t1.1.1999\t\tx\n\tBeispiel\tTom\t3.4.14\ttom@example.org\tJa\n\tMuster\tLena\t2015-04-01\t\t12.05.2024\n'
		+ '\tProbe\tMia\t31.02.2015\tkaputt\tnein\n\tBeispiel\tTom\t03.04.2014\t\t\n\t\t\t\t\t\n';
	paste.attrs.oninput();
	const rows = () => find(view, n => n.tag === 'tr').slice(1);
	assert.equal(rows().length, 5);
	const boxes = rows().map(r => find(r, n => n.tag === 'input')[0].attrs);
	assert.deepEqual(boxes.map(b => [b.checked, !!b.disabled]), [[false, false], [true, false], [true, false], [true, false], [false, true]]);
	assert.match(JSON.stringify(rows()[3]), /not readable: 31.02.2015.*Check email: kaputt/);
	const go = find(view, n => n.tag === 'button').at(-1).attrs.onclick;
	await go();
	assert.match(toasts.at(-1)[0], /location of Tom/);
	find(view, n => n.tag === 'select')[0].attrs.onchange({ target: { value: '5' } });
	await go();
	assert.match(toasts.at(-1)[0], /date of the course “Weihrauchschulung”/);
	find(view, n => n.tag === 'input' && n.attrs.type === 'date')[0].attrs.onchange({ target: { value: '2025-06-07' } });
	await go();
	const empty = { phone: null, guardian_name: null, notes: null, location_ids: [5] };
	assert.deepEqual(sent, [{ courses: [{ name: 'Weihrauchschulung' }], children: [
		{ first_name: 'Tom', last_name: 'Beispiel', birthdate: '2014-04-03', email: 'tom@example.org', ...empty, stamps: [[0, '2025-06-07']] },
		{ id: 7, stamps: [[0, '2024-05-12']] },
		{ first_name: 'Mia', last_name: 'Probe', birthdate: null, email: null, ...empty, stamps: [] },
	] }]);
	assert.equal(location.hash, '#/messdiener');
});

test('links are only sent with a deadline, to children with an email address, ten at a time', async () => {
	const { config, h, toasts, api: base, location, dialogs } = setup();
	const calls = [];
	const period = { id: 2, title: 'November', status: 'open', answer_until: null };
	const kids = Array.from({ length: 13 }, (_, i) => ({ id: -1 - i, first_name: 'Kid' + i, last_name: 'X', location_ids: [4], server: true }));
	const api = async (path, opts) => {
		if (opts) {
			calls.push([path, JSON.parse(JSON.stringify(opts.json || null))]);
			if (path === '/periods/2') return Object.assign({ ...period }, opts.json);
			return { sent: opts.json.invite_ids, failed: [] };
		}
		if (path === '/periods/2') return { ...period };
		if (path === '/servers/options') return kids;
		if (path === '/periods/2/invites') return kids.map(k => ({ id: 100 - k.id, person_id: k.id, person_name: k.first_name }));
		if (path === '/periods/2/links') return kids.map((k, i) => ({ invite_id: 100 - k.id, person_id: k.id, status: i === 1 ? 'blocked' : 'none', sent_at: null, has_email: i !== 0 }));
		return base(path);
	};
	const view = h('div');
	location.hash = '#/plan';
	await config.routes['#/plan'](view, me, { api, coreApi: async () => [] });
	button(view, 'Send links …').attrs.onclick();
	const box = dialogs()[0], send = button(box, 'Send emails');
	assert.match(texts(find(box, n => n.tag === 'option')).join(''), /\(11\)/);
	await send.attrs.onclick();
	assert.equal(calls.length, 0);
	assert.match(texts(find(box, n => n.attrs?.role === 'alert')).join(''), /deadline/);
	find(box, n => n.tag === 'input').value = '2999-01-01';
	await send.attrs.onclick();
	assert.equal(dialogs().length, 0);
	assert.deepEqual(calls.map(c => c[0]), ['/periods/2', '/periods/2/links/send', '/periods/2/links/send']);
	assert.deepEqual(calls.slice(1).map(c => c[1].invite_ids.length), [10, 1]);
	assert.ok(!calls.some(c => c[1].invite_ids?.includes(101) || c[1].invite_ids?.includes(102)), 'neither without address nor blocked');
	assert.equal(toasts.at(-1)[1], false);
});

test('import only takes over valid email addresses, and long nonsense is not slow', async () => {
	const { config, h } = setup();
	const api = async path => ({ '/servers': [], '/courses': { courses: [], stamps: [] }, '/locations': [{ id: 4, name: 'Church A', active: true }] }[path]);
	const view = h('div');
	await config.routes['#/messdiener/import'](view, { caps: { 'messdiener.children': true } }, { api });
	const paste = all(view, n => n.tag === 'textarea')[0];
	const taken = mail => {
		paste.value = 'Name\tVorname\tE-Mail\nMuster\tLena\t' + mail;
		paste.attrs.oninput();
		return !/Check email/.test(texts(view).join(' '));
	};
	for (const ok of ['lena@example.org', 'Lena.Muster+x@mail.example.co', "o'neil@xn--mnchen-3ya.de"]) assert.equal(taken(ok), true, ok);
	for (const bad of ['lena', 'lena@example', '@example.org', 'a@b@example.org', 'a..b@example.org', '.a@example.org', 'a@-x.org', 'a@x-.org', 'a@example.123', 'a@example..org', 'x'.repeat(65) + '@example.org']) assert.equal(taken(bad), false, bad);
	const start = Date.now();
	assert.equal(taken('x@a.' + 'b'.repeat(400000) + '!'), false);
	assert.ok(Date.now() - start < 1000);
});
