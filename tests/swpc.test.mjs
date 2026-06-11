// Live integration tests — hit real NOAA SWPC endpoints.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchKp, fetchSolarWind, fetchOvation,
  parseSwpcTime, parseKp1m, parseKp3h, mergeKp, parseOvation
} from '../js/data/swpc.js';
import { valueAt } from '../js/data/fetcher.js';

test('SWPC time tags parse as UTC', () => {
  assert.equal(parseSwpcTime('2026-06-10T04:30:00'), Date.parse('2026-06-10T04:30:00Z'));
  assert.equal(parseSwpcTime('2026-06-10 04:29:00.000'), Date.parse('2026-06-10T04:29:00.000Z'));
  assert.ok(Number.isNaN(parseSwpcTime(null)));
});

test('Kp feeds: real 1m + 3h merge covers 24h and is fresh', async () => {
  const { series, kp1m, kp3h } = await fetchKp();
  assert.ok(kp1m.length > 60, `1m points: ${kp1m.length}`);
  assert.ok(kp3h.length > 8, `3h points: ${kp3h.length}`);
  assert.ok(series.length >= kp1m.length);

  const now = Date.now();
  assert.ok(now - series.at(-1).t < 3 * 3600 * 1000, 'latest Kp within 3h');
  assert.ok(series[0].t < now - 24 * 3600 * 1000, 'series reaches back beyond 24h');

  for (const d of series) {
    assert.ok(d.kp >= 0 && d.kp <= 9, `kp ${d.kp}`);
  }
  for (let i = 1; i < series.length; i++) {
    assert.ok(series[i].t >= series[i - 1].t, 'ascending');
  }

  // valueAt: timeline scrub lookup
  const t = now - 12 * 3600 * 1000;
  const v = valueAt(series, t);
  assert.ok(v && v.t <= t);
});

test('solar wind plasma + IMF: real values in physical ranges', async () => {
  const { plasma, mag } = await fetchSolarWind();
  assert.ok(plasma.length > 200, `plasma rows ${plasma.length}`);
  assert.ok(mag.length > 200, `mag rows ${mag.length}`);

  const now = Date.now();
  assert.ok(now - plasma.at(-1).t < 3 * 3600 * 1000, 'plasma fresh');
  assert.ok(now - mag.at(-1).t < 3 * 3600 * 1000, 'mag fresh');

  for (const d of plasma) {
    assert.ok(d.speed > 150 && d.speed < 1500, `speed ${d.speed}`);
    if (d.density != null) assert.ok(d.density >= 0 && d.density < 200, `density ${d.density}`);
  }
  for (const d of mag) {
    assert.ok(Math.abs(d.bz) < 120, `bz ${d.bz}`);
    assert.ok(d.bt >= 0 && d.bt < 150, `bt ${d.bt}`);
  }
});

test('OVATION aurora grid: real forecast, plausible geometry', async () => {
  const ov = await fetchOvation();
  assert.ok(ov.points.length > 100, `aurora cells ${ov.points.length}`);
  assert.ok(ov.obsTime && Date.now() - ov.obsTime < 6 * 3600 * 1000, 'observation within 6h');
  assert.ok(ov.forecastTime, 'has forecast time');

  let high = 0;
  for (const p of ov.points) {
    assert.ok(p.lat >= -90 && p.lat <= 90);
    assert.ok(p.lon >= -180 && p.lon <= 180);
    assert.ok(p.p >= 2 && p.p <= 100);
    if (Math.abs(p.lat) > 50) high++;
  }
  assert.ok(high / ov.points.length > 0.5, 'aurora concentrates at high latitudes');
});

test('parsers reject malformed payloads', () => {
  assert.throws(() => parseKp1m(null));
  assert.throws(() => parseKp3h([['bad']]));
  assert.throws(() => parseOvation({}));
  const merged = mergeKp(
    [{ t: 0, kp: 1 }, { t: 100, kp: 2 }],
    [{ t: 100, kp: 2.5 }, { t: 200, kp: 3 }]
  );
  assert.deepEqual(merged.map((d) => d.kp), [1, 2.5, 3]);
});
