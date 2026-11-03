import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isReleaseDate, selectEntries, toCsv, validateData } from '../leaderboard/model.js';

const published = JSON.parse(readFileSync(new URL('../leaderboard/data.json', import.meta.url), 'utf8'));
const fixture = () => ({ ...structuredClone(published), entries: [structuredClone(published.entries[0])] });

test('release dates require an exact calendar date, including leap-year validation', () => {
  for (const date of ['2025-08-05', '2026-11-17', '2024-02-29']) assert.equal(isReleaseDate(date), true);
  for (const date of [null, '', '2026-2-01', '2026-02-29', '2026-04-31', '2026-13-01', '2026-11-17T00:00:00Z']) {
    assert.equal(isReleaseDate(date), false, String(date));
  }
});

test('published release dates have official sources and match across model configurations', () => {
  assert.equal(validateData(published), published);
  const officialHosts = new Set(['openai.com', 'help.openai.com', 'deploymentsafety.openai.com', 'www.anthropic.com', 'platform.claude.com', 'github.com', 'www.kimi.ai', 'z.ai', 'x.ai', 'thinkingmachines.ai', 'huggingface.co', 'docs.aws.amazon.com']);
  for (const entry of published.entries) {
    assert.ok(isReleaseDate(entry.releaseDate), entry.name);
    const source = new URL(entry.releaseSource.url);
    assert.ok(officialHosts.has(source.hostname), entry.name);
    if (source.hostname === 'github.com') assert.ok(source.pathname.startsWith('/QwenLM/'));
    if (source.hostname === 'huggingface.co') assert.ok(source.pathname.startsWith('/nvidia/'));
  }
  const oss = published.entries.filter(entry => entry.name === 'GPT-OSS-120B');
  assert.ok(oss.some(entry => entry.configuration === 'Arbiter'));
  assert.ok(oss.every(entry => entry.releaseDate === '2025-08-05'));
});

test('release metadata rejects invalid dates, unsafe or absent sources, and conflicting variants', () => {
  for (const change of [
    entry => { entry.releaseDate = '2026-02-30'; },
    entry => { entry.releaseSource = null; },
    entry => { entry.releaseSource.url = 'javascript:alert(1)'; },
    entry => { entry.releaseSource.label = ''; },
    entry => { entry.releaseDate = null; },
  ]) {
    const data = fixture();
    change(data.entries[0]);
    assert.throws(() => validateData(data), /release date or source/);
  }
  const data = fixture();
  data.entries.push({ ...structuredClone(data.entries[0]), id: 'another-configuration', releaseDate: '2026-01-01' });
  assert.throws(() => validateData(data), /Inconsistent model release/);
});

test('unconfirmed and legacy release dates are accepted without inventing a date', () => {
  const data = fixture();
  Object.assign(data.entries[0], { releaseDate: null, releaseSource: null });
  assert.doesNotThrow(() => validateData(data));
  delete data.entries[0].releaseDate;
  delete data.entries[0].releaseSource;
  assert.doesNotThrow(() => validateData(data));
});

test('equivalent release sources remain valid regardless of JSON property order', () => {
  const data = fixture();
  const { label, url } = data.entries[0].releaseSource;
  data.entries.push({ ...structuredClone(data.entries[0]), id: 'another-configuration', releaseSource: { url, label } });
  assert.doesNotThrow(() => validateData(data));
});

test('release-date sorting is chronological and leaves unknown dates last in both directions', () => {
  const entries = [{name:'Unknown',releaseDate:null}, {name:'Newer',releaseDate:'2026-11-17'}, {name:'Older',releaseDate:'2025-08-05'}];
  assert.deepEqual(selectEntries(entries, '', 'releaseDate', 'asc').map(x=>x.name), ['Older','Newer','Unknown']);
  assert.deepEqual(selectEntries(entries, '', 'releaseDate', 'desc').map(x=>x.name), ['Newer','Older','Unknown']);
});

test('CSV includes sourced release dates and empty fields for unconfirmed models', () => {
  const data = fixture();
  const csv = toCsv(data, data.entries);
  assert.ok(csv.split('\r\n')[0].endsWith('"Model release date","Release source"'));
  assert.ok(csv.includes(`"${data.entries[0].releaseDate}","${data.entries[0].releaseSource.url}"`));
  Object.assign(data.entries[0], { releaseDate: null, releaseSource: null });
  assert.ok(toCsv(data, data.entries).split('\r\n')[1].endsWith('"",""'));
});
