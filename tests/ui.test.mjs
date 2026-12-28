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
		menuButton: (label, items) => h('menu', { label }, ...items.filter(Boolean).map(i => h('mi', {}, i.label))),
		lrFigures: (figs) => h('figures', {}, ...figs.map(f => h('fig', {}, f.label))),
		listView, itemCard: (o) => h('card', {}, o.title),
		leadCell: (title, meta, href) => h('td', {}, title),
		persistForm: () => ({ clear() {} }),
		icon: () => h('ico'),
	};
	vm.runInNewContext(source, { window: { LeiterrundeUI: UI }, document: { getElementById: () => null }, location, confirm: () => true });
	const service = { id: 1, period_id: 2, title: 'Mass', service_date: '2026-11-10', location_id: 4, required: 2, assigned: [] };
	const persons = [
		{ id: 1, first_name: 'A', last_name: 'One', location_ids: [4] },
		{ id: 2, first_name: 'B', last_name: 'Two', location_ids: [4] },
		{ id: 3, first_name: 'C', last_name: 'Three', location_ids: [5] },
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
	return { config, h, api, pickers, service, toasts, location };
}
function find(node, predicate) {
	if (!node || typeof node !== 'object') return null;
	if (predicate(node)) return node;
	for (const child of node.children || []) { const result = find(child, predicate); if (result) return result; }
	return null;
}
const me = { caps: { 'messdiener.manage': true, 'messdiener.read': true } };

test('Kirchort selector is provided through the sidebar, not the page header', async () => {
	const { config, api, h } = setup();
	let refreshed = false;
	const sidebar = await config.navigationHeader(me, { api, refresh: () => { refreshed = true; } });
	const select = find(sidebar, n => n.tag === 'select');
	assert.equal(select.id, 'lr-location-filter');
	select.attrs.onchange({ target: { value: '5' } });
	assert.equal(refreshed, true);
	const view = h('div');
	await config.routes['#/plan'](view, me, { api });
	await new Promise(resolve => setImmediate(resolve));
	const body = find(view, n => n.tag === 'tbody');
	assert.equal(body.children.length, 1);
	assert.equal(view.children[0].attrs.actions.length, 1);
});

/** Rows of a choice list: [name, checked, disabled, texts of the last column] */
const texts = n => typeof n === 'string' ? [n] : (n?.children || []).flatMap(texts);
const choices = view => {
	const tables = [];
	const walk = n => { if (n?.tag === 'tbody' && find(n, x => x.attrs?.type === 'checkbox')) tables.push(n); (n?.children || []).forEach(walk); };
	walk(view);
	return tables.at(-1).children.map(tr => {
		const box = find(tr, n => n.attrs?.type === 'checkbox');
		return [texts(tr.children[0])[0], !!box.attrs.checked, !!box.attrs.disabled, texts(tr.children[2]).join('').trim()];
	});
};
const allowExceptions = view => find(find(view, n => n.tag === 'check' && n.attrs.label === 'Allow exceptions'), n => n.tag === 'input');

test('a service lists everybody, with the reason why someone does not fit', async () => {
	const { config, api, h } = setup();
	const view = h('div');
	await config.routes['#/dienst'](view, me, { api });
	assert.deepEqual(choices(view), [
		['One, A', false, false, 'Yes'],
		['Four, D', false, true, 'Not invited'],
		['Three, C', false, true, 'No answer Wrong church'],
		['Two, B', false, true, 'No time'],
	]);
	const box = allowExceptions(view);
	box.checked = true;
	box.attrs.onchange();
	// exceptions are possible, but only for invited people
	assert.deepEqual(choices(view).map(c => c[2]), [false, true, false, false]);
});

test('the administration lists everybody with invitation and reasons', async () => {
	const { config, api, h, location } = setup();
	location.hash = '#/verwaltung';
	const calls = [];
	const view = h('div');
	const one = async (path, opts) => {
		if (opts) { calls.push([path, opts.method]); return { id: 99, person_id: -9, person_name: 'Four' }; }
		return path.startsWith('/services?') ? [(await api('/services/1'))] : api(path);
	};
	await config.routes['#/verwaltung'](view, me, { api: one, coreApi: async () => [] });
	assert.deepEqual(choices(view), [
		['One, A', true, false, 'Invited Answered 1/1'],
		['Three, C', true, false, 'Invited Answered 0/1Wrong church'],
		['Two, B', true, false, 'Invited Answered 1/1No time'],
		['Four, D', false, false, ''],
	]);
	const row = find(view, n => n.tag === 'tr' && texts(n)[0] === 'Four, D');
	await find(row, n => n.attrs?.type === 'checkbox').attrs.onchange();
	assert.deepEqual(calls, [['/periods/2/invites', 'POST']]);
	assert.deepEqual(choices(view)[0], ['Four, D', true, false, 'Invited Answered 0/1']);
});

test('availability matrix keeps a horizontal table layout', async () => {
	const { config, api, h } = setup();
	const view = h('div');
	await config.routes['#/verwaltung/verfuegbarkeit'](view, me, { api });
	await new Promise(resolve => setImmediate(resolve));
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

const button = (node, label) => find(node, n => n.tag === 'button' && n.children.includes(label));

test('managers see the Kirchorte with their status and can open the form', async () => {
	const { config, api, h, location } = setup();
	const nav = config.nav.find(n => n.route === '#/verwaltung');
	assert.equal(nav.cap, 'messdiener.manage');
	const view = h('div');
	await config.routes['#/verwaltung/orte'](view, me, { api });
	assert.equal(find(view, n => n.tag === 'tbody').children.length, 2);
	view.children[0].attrs.actions[0].attrs.onclick();
	assert.equal(location.hash, '#/verwaltung/ort-neu');
});

test('Kirchorte pages are closed without the manage right', async () => {
	const { config, h, location } = setup();
	const reader = { caps: { 'messdiener.read': true } };
	const api = async () => { throw new Error('must not be called'); };
	for (const route of ['#/verwaltung/orte', '#/verwaltung/ort-neu', '#/verwaltung/statistik']) {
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
	location.hash = '#/verwaltung/ort-neu';
	const view = h('div');
	await config.routes['#/verwaltung/ort-neu'](view, me, { api });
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
	assert.equal(location.hash, '#/verwaltung/ort-neu');
	fail = false;
	await create.attrs.onclick();
	assert.deepEqual(calls.at(-1), ['/locations', 'POST', { name: 'St. Beispiel', address: null }]);
	assert.equal(location.hash, '#/verwaltung/orte');
});

test('the chosen period stays while switching views, and old addresses still work', async () => {
	const { config, h, location } = setup();
	const asked = [];
	const api = async path => {
		asked.push(path);
		if (path === '/periods') return [{ id: 2, title: 'November' }, { id: 3, title: 'December' }];
		if (path.startsWith('/stats?')) return { services: 0, slots: 0, filled: 0, invited: 0, responded: 0, per_person: [], per_service: [], by_location: {} };
		if (path.startsWith('/availability?')) return { period: { id: 3, status: 'open' }, persons: [], services: [], cells: {} };
		throw new Error(path);
	};
	location.hash = '#/verwaltung/statistik';
	const view = h('div');
	await config.routes['#/verwaltung/statistik'](view, me, { api });
	assert.equal(asked.at(-1), '/stats?period_id=2');
	await view.children[0].attrs.actions[0].attrs.onchange({ target: { value: '3' } });
	assert.equal(asked.at(-1), '/stats?period_id=3');
	location.hash = '#/verwaltung/verfuegbarkeit';
	await config.routes['#/verwaltung/verfuegbarkeit'](h('div'), me, { api });
	assert.equal(asked.at(-1), '/availability?period_id=3');
	await config.routes['#/matrix']();
	assert.equal(location.hash, '#/verwaltung/verfuegbarkeit');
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
	const { config, h, toasts, api: base } = setup();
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
	const find = (node, ok, out = []) => { if (node && node.tag) { if (ok(node)) out.push(node); node.children.forEach(c => find(c, ok, out)); } return out; };
	await config.routes['#/verwaltung'](view, me, { api, coreApi: async () => [] });
	await new Promise(r => setTimeout(r, 10));
	const button = () => find(view, n => n.tag === 'button' && /Send links/.test(n.children[0]))[0];
	assert.match(button().children[0], /\(11\)|\{n\}/);
	assert.equal(button().attrs.disabled, true);
	const until = find(view, n => n.tag === 'input' && n.attrs.type === 'date')[0];
	until.value = '2999-01-01';
	await until.attrs.onchange();
	assert.equal(button().attrs.disabled, false);
	await button().attrs.onclick();
	assert.deepEqual(calls.map(c => c[0]), ['/periods/2', '/periods/2/links/send', '/periods/2/links/send']);
	assert.deepEqual(calls.slice(1).map(c => c[1].invite_ids.length), [10, 1]);
	assert.ok(!calls.some(c => c[1].invite_ids?.includes(101) || c[1].invite_ids?.includes(102)), 'neither without address nor blocked');
	assert.equal(toasts.at(-1)[1], false);
});
