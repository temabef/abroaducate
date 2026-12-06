// Run: npm run test:fee-waivers
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { FakeDb } from './fake-db.ts';
import { applyChange, revertChange, routeStatusFromDates, sameValue, describeChange } from '../../../src/lib/server/feeWaiverUpdates/apply.ts';
import { Fetcher, htmlToText, relevantText, quoteOnPage, parseRobots, robotsAllows, isEduHost, siteOf, extractLinks } from '../fetcher.ts';
import { cleanValue, dateInQuote, evidenceSupports, riskFor, validDate, slugify } from '../validate.ts';

const HTML = `<html><head><title>x</title><style>.a{}</style><script>var fee=1</script></head><body>
<nav>Home | About</nav>
<h1>Application Fee Waivers</h1>
<p>Duke&rsquo;s Graduate School offers fee waivers to applicants who attend a <a href="/events/info">virtual information session</a> before November&nbsp;15, 2026.</p>
<p>The application fee is $95 for all programs.</p>
<p>Weather today is sunny.</p>
<a href="https://gradschool.duke.edu/fee-waiver-request">Request a fee waiver</a>
</body></html>`;

test('html to text drops scripts and decodes entities', () => {
	const t = htmlToText(HTML);
	assert.ok(!t.includes('var fee'));
	assert.ok(t.includes('Duke’s Graduate School offers fee waivers'));
	assert.ok(t.includes('November 15, 2026'));
});

test('relevant text keeps fee lines, hash input ignores unrelated text far away', () => {
	const r = relevantText(htmlToText(HTML));
	assert.ok(r.includes('$95'));
	assert.ok(r.includes('information session'));
});

test('quotes must really be on the page (tolerant of curly quotes, spacing and case)', () => {
	const t = htmlToText(HTML);
	assert.ok(quoteOnPage("Duke's Graduate School offers fee waivers to applicants who attend", t));
	assert.ok(quoteOnPage('the APPLICATION fee is $95   for all programs', t));
	assert.ok(!quoteOnPage('The application fee is $75 for all programs', t));
	assert.ok(!quoteOnPage('fee', t), 'too short to count');
});

test('robots.txt: User-agent * rules, wildcards, longest match', () => {
	const rules = parseRobots('User-agent: Googlebot\nDisallow: /g\n\nUser-agent: *\nDisallow: /private\nDisallow: /*.pdf$\nDisallow: /*?q=\nAllow: /private/open\n');
	assert.ok(robotsAllows(rules, '/admissions/fee-waivers/'), 'wildcard rules must not block everything');
	assert.ok(robotsAllows(rules, '/g/anything'), 'Googlebot-only rule does not apply');
	assert.ok(!robotsAllows(rules, '/private/x'));
	assert.ok(robotsAllows(rules, '/private/open/page'), 'longer Allow wins');
	assert.ok(!robotsAllows(rules, '/docs/form.pdf'));
	assert.ok(robotsAllows(rules, '/docs/form.pdf.html'));
	assert.ok(!robotsAllows(rules, '/search?q=fee'));
	assert.ok(!robotsAllows(parseRobots('User-agent: *\nDisallow: /\n'), '/anything'));
	assert.ok(robotsAllows(parseRobots('User-agent: *\nDisallow:\n'), '/anything'));
});

test('edu and site helpers', () => {
	assert.ok(isEduHost('https://gradschool.duke.edu/x'));
	assert.ok(!isEduHost('https://duke.edu.example.com/x'));
	assert.equal(siteOf('https://gradschool.duke.edu/x'), 'duke.edu');
	const links = extractLinks(HTML, 'https://gradschool.duke.edu/admissions/');
	assert.ok(links.some((l) => l.href === 'https://gradschool.duke.edu/events/info'));
});

test('date checks', () => {
	assert.ok(validDate('2027-01-15', '2026-12-07'));
	assert.ok(!validDate('2027-02-30', '2026-12-07'));
	assert.ok(!validDate('2031-01-01', '2026-12-07'), 'too far ahead');
	assert.ok(dateInQuote('2026-11-15', 'before November 15, 2026'));
	assert.ok(dateInQuote('2027-01-05', 'apply by Jan. 5th'));
	assert.ok(dateInQuote('2027-01-05', 'deadline 1/5/2027'));
	assert.ok(!dateInQuote('2027-01-15', 'before November 15, 2026'));
});

test('value cleaning and evidence', () => {
	assert.deepEqual(cleanValue('fee_amount', '$1,00'), { ok: true, value: 100 });
	assert.equal(cleanValue('headline_type', 'free').ok, false);
	assert.equal(cleanValue('intl_eligible', 'yes').ok, true);
	assert.equal(cleanValue('title', null).ok, false);
	assert.ok(evidenceSupports('fee_amount', 95, 'The application fee is $95'));
	assert.ok(!evidenceSupports('fee_amount', 90, 'The application fee is $95'));
	assert.ok(evidenceSupports('code', 'GRAD26', 'use code grad26 at checkout'));
	assert.equal(riskFor('intl_eligible', 'no'), 'medium');
	assert.equal(riskFor('waiver_type', 'none'), 'high');
	assert.equal(riskFor('closes_on', '2027-01-01'), 'medium');
	assert.equal(slugify('University of Wisconsin–Milwaukee'), 'university-of-wisconsin-milwaukee');
});

test('route status from dates', () => {
	assert.equal(routeStatusFromDates({ closes_on: '2026-11-15' }, '2026-12-07'), 'closed');
	assert.equal(routeStatusFromDates({ apply_by: '2027-01-01' }, '2026-12-07'), 'active');
	assert.equal(routeStatusFromDates({ opens_on: '2027-09-01', closes_on: '2027-10-01' }, '2026-12-07'), 'active');
	assert.ok(sameValue(95, '95.00'));
	assert.ok(sameValue(null, ''));
});

function seed() {
	const db = new FakeDb();
	db.tables.fee_waiver_entries = [{ id: 'e1', fee_amount: 95, entry_cycle: 'Fall 2027', cycle_year: 2027, last_verified_on: '2026-12-01', verification_status: 'verified' }];
	db.tables.fee_waiver_routes = [
		{ id: 'r1', entry_id: 'e1', title: 'Info session', status: 'active', opens_on: null, closes_on: '2026-11-15', apply_by: null, sort_order: 0 }
	];
	return db;
}

test('update_route applies, reopens a closed route with new dates, and undoes', async () => {
	const db = seed();
	db.tables.fee_waiver_routes[0].status = 'closed';
	const change: any = { action: 'update_route', route_id: 'r1', entry_id: 'e1', changes: { closes_on: { old: '2026-11-15', new: '2027-11-15' } }, risk: 'medium', status: 'pending', fingerprint: 'x' };
	const res = await applyChange(db as any, change, '2026-12-07');
	assert.ok(res.ok);
	assert.equal(db.tables.fee_waiver_routes[0].closes_on, '2027-11-15');
	assert.equal(db.tables.fee_waiver_routes[0].status, 'active');
	assert.equal(db.tables.fee_waiver_routes[0].last_verified_on, '2026-12-07');
	// idempotent
	assert.ok((await applyChange(db as any, change, '2026-12-07')).ok);
	const undo = await revertChange(db as any, change);
	assert.ok(undo.ok);
	assert.equal(db.tables.fee_waiver_routes[0].closes_on, '2026-11-15');
	assert.equal(db.tables.fee_waiver_routes[0].status, 'closed');
});

test('update_entry refuses to overwrite a value someone changed since', async () => {
	const db = seed();
	db.tables.fee_waiver_entries[0].fee_amount = 100; // edited by hand
	const change: any = { action: 'update_entry', entry_id: 'e1', changes: { fee_amount: { old: 95, new: 90 } }, risk: 'medium', status: 'pending', fingerprint: 'y' };
	const res: any = await applyChange(db as any, change, '2026-12-07');
	assert.equal(res.ok, false);
	assert.match(res.reason, /superseded/);
	assert.equal(db.tables.fee_waiver_entries[0].fee_amount, 100);
});

test('add_route, close_route, end_route and their undo', async () => {
	const db = seed();
	const add: any = { action: 'add_route', entry_id: 'e1', changes: {}, payload: { route: { waiver_type: 'request', title: 'Hardship waiver', intl_eligible: 'yes' } }, risk: 'medium', status: 'pending', fingerprint: 'a' };
	const r: any = await applyChange(db as any, add, '2026-12-07');
	assert.ok(r.ok && r.route_id);
	assert.equal(db.tables.fee_waiver_routes.length, 2);
	assert.equal((await applyChange(db as any, add, '2026-12-07') as any).route_id, r.route_id, 'no duplicate route');

	const close: any = { action: 'close_route', route_id: 'r1', changes: {}, risk: 'low', status: 'pending', fingerprint: 'c' };
	await applyChange(db as any, close, '2026-12-07');
	assert.equal(db.tables.fee_waiver_routes[0].status, 'closed');

	const end: any = { action: 'end_route', route_id: 'r1', changes: {}, risk: 'high', status: 'pending', fingerprint: 'e' };
	const er: any = await applyChange(db as any, end, '2026-12-07');
	assert.equal(db.tables.fee_waiver_routes[0].status, 'ended');
	await revertChange(db as any, { ...end, payload: er.payload });
	assert.equal(db.tables.fee_waiver_routes[0].status, 'closed');

	await revertChange(db as any, { ...add, route_id: r.route_id });
	assert.equal(db.tables.fee_waiver_routes[1].status, 'ended');
});

test('add_school creates school, published entry and routes once', async () => {
	const db = new FakeDb();
	const change: any = {
		action: 'add_school', changes: {}, risk: 'medium', status: 'pending', fingerprint: 's',
		payload: {
			school: { slug: 'test-u', name: 'Test U', aliases: [], country_code: 'US' },
			entry: { unit_name: 'Graduate School', unit_slug: 'graduate-school', degree_levels: ['masters'], entry_cycle: 'Fall 2027', cycle_year: 2027, fee_amount: 0, fee_currency: 'USD', headline_type: 'no_fee', intl_eligible: 'yes', summary: 'No fee.', official_source_url: 'https://test.edu/fee' },
			routes: [{ waiver_type: 'no_fee', title: 'No application fee', intl_eligible: 'yes' }]
		}
	};
	const r: any = await applyChange(db as any, change, '2026-12-07');
	assert.ok(r.ok);
	assert.equal(db.tables.fee_waiver_entries[0].status, 'published');
	const again: any = await applyChange(db as any, change, '2026-12-07');
	assert.equal(again.entry_id, r.entry_id);
	assert.equal(db.tables.fee_waiver_entries.length, 1);
	await revertChange(db as any, { ...change, entry_id: r.entry_id });
	assert.equal(db.tables.fee_waiver_entries[0].status, 'archived');
	assert.match(describeChange(change), /new school Test U/);
});

test('fetcher: robots.txt, errors, caching and per-host spacing', async () => {
	let hits = 0;
	const server = createServer((req, res) => {
		hits++;
		if (req.url === '/robots.txt') return res.end('User-agent: *\nDisallow: /secret\n');
		if (req.url === '/missing') { res.statusCode = 404; return res.end('nope'); }
		res.setHeader('content-type', 'text/html');
		res.end(HTML);
	});
	await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
	const port = (server.address() as any).port;
	const f = new Fetcher({ minHostIntervalMs: 300, maxFetches: 10, log: () => {} });
	const t0 = Date.now();
	const ok = await f.get(`http://127.0.0.1:${port}/page`);
	assert.ok(ok.ok && ok.hash.length === 64);
	const blocked = await f.get(`http://127.0.0.1:${port}/secret/x`);
	assert.equal(blocked.error, 'blocked by robots.txt');
	const missing = await f.get(`http://127.0.0.1:${port}/missing`);
	assert.equal(missing.status, 404);
	const cached = await f.get(`http://127.0.0.1:${port}/page#frag`);
	assert.equal(cached, ok);
	assert.equal(hits, 3, 'robots + page + missing');
	assert.ok(Date.now() - t0 >= 600, 'requests to one host are spaced out');
	server.close();
});
