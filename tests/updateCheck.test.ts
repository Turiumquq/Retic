import assert from 'node:assert/strict';
import test from 'node:test';
import { checkForUpdate, compareVersions } from '../electron/updateCheck.js';

const RELEASES = 'https://github.com/Turiumquq/Retic/releases';
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

/** Answers the requests in order and records which host each one went to. */
function fakeFetch(...answers: Array<Response | Error>) {
  const hosts: string[] = [];
  const fetchFn = async (url: string) => {
    hosts.push(new URL(url).host);
    const next = answers.shift();
    if (!next) throw new Error('unexpected request');
    if (next instanceof Error) throw next;
    return next;
  };
  return { fetchFn, hosts };
}

test('reads the latest version off the release page without touching the API', async () => {
  const { fetchFn, hosts } = fakeFetch(redirect(`${RELEASES}/tag/v1.2.0`));
  assert.deepEqual(await checkForUpdate('1.1.0', undefined, fetchFn), {
    status: 'available',
    current: '1.1.0',
    latest: '1.2.0',
    url: `${RELEASES}/tag/v1.2.0`,
  });
  assert.deepEqual(hosts, ['github.com']);
});

test('the running version being the newest is "latest"', async () => {
  const { fetchFn } = fakeFetch(redirect(`${RELEASES}/tag/v1.1.0`));
  assert.equal((await checkForUpdate('1.1.0', undefined, fetchFn)).status, 'latest');
});

test('a project without releases is "none"', async () => {
  const { fetchFn } = fakeFetch(redirect(RELEASES));
  assert.equal((await checkForUpdate('1.1.0', undefined, fetchFn)).status, 'none');
});

test('falls back to the API when the page cannot be read', async () => {
  const { fetchFn, hosts } = fakeFetch(
    new TypeError('fetch failed'),
    Response.json({ tag_name: 'v1.2.0', html_url: `${RELEASES}/tag/v1.2.0` }),
  );
  assert.equal((await checkForUpdate('1.1.0', undefined, fetchFn)).status, 'available');
  assert.deepEqual(hosts, ['github.com', 'api.github.com']);
});

test('one dropped connection plus a rate-limited API still succeeds', async () => {
  const { fetchFn } = fakeFetch(
    new TypeError('fetch failed'),
    new Response('{}', { status: 403 }),
    redirect(`${RELEASES}/tag/v1.1.0`),
  );
  assert.equal((await checkForUpdate('1.1.0', undefined, fetchFn)).status, 'latest');
});

test('reports an error only after every attempt failed', async () => {
  const offline = () => new TypeError('fetch failed');
  const { fetchFn, hosts } = fakeFetch(offline(), offline(), offline());
  assert.equal((await checkForUpdate('1.1.0', undefined, fetchFn)).status, 'error');
  assert.equal(hosts.length, 3);
});

test('an override feed is the only one asked', async () => {
  const { fetchFn, hosts } = fakeFetch(Response.json({ tag_name: 'v9.0.0' }));
  const result = await checkForUpdate('1.1.0', 'http://localhost:1234/latest', fetchFn);
  assert.equal(result.status, 'available');
  assert.deepEqual(hosts, ['localhost:1234']);
});

test('compares versions by number, not by text', () => {
  assert.equal(compareVersions('1.10.0', '1.9.0'), 1);
  assert.equal(compareVersions('v1.2', '1.2.0'), 0);
  assert.equal(compareVersions('1.0.9', '1.1.0'), -1);
});
