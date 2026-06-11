// Live integration test — hits the real USGS feed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchQuakes, parseQuakes, quakeStats } from '../js/data/usgs.js';

test('USGS all_day feed: fetch + parse real data', async () => {
  const { quakes, generated, title } = await fetchQuakes();
  assert.ok(quakes.length > 0, 'at least one earthquake in 24h (always true on Earth)');
  assert.match(title, /Earthquakes/i);
  assert.ok(Math.abs(Date.now() - generated) < 30 * 60 * 1000, 'feed generated within 30 min');

  const now = Date.now();
  for (const q of quakes) {
    assert.ok(q.lat >= -90 && q.lat <= 90, `lat ${q.lat}`);
    assert.ok(q.lon >= -180 && q.lon <= 180, `lon ${q.lon}`);
    assert.ok(q.time > now - 26 * 3600 * 1000 && q.time < now + 600000, `time ${q.time}`);
    if (q.mag != null) assert.ok(q.mag > -3 && q.mag < 10, `mag ${q.mag}`);
    if (q.depthKm != null) assert.ok(q.depthKm > -10 && q.depthKm < 800, `depth ${q.depthKm}`);
    assert.ok(typeof q.place === 'string' && q.place.length > 0);
  }

  // time-ascending guarantee (timeline replay depends on this)
  for (let i = 1; i < quakes.length; i++) {
    assert.ok(quakes[i].time >= quakes[i - 1].time, 'sorted ascending');
  }

  const stats = quakeStats(quakes);
  assert.equal(stats.count, quakes.length);
  assert.ok(stats.maxMag == null || stats.maxMag < 10);

  // stats respect the timeline cutoff
  const mid = quakes[Math.floor(quakes.length / 2)].time;
  const partial = quakeStats(quakes, mid);
  assert.ok(partial.count <= stats.count);
});

test('USGS parser rejects malformed payloads', () => {
  assert.throws(() => parseQuakes(null));
  assert.throws(() => parseQuakes({ features: 'nope' }));
  assert.deepEqual(parseQuakes({ features: [] }), []);
});
