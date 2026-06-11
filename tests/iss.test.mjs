// Live integration test — wheretheiss.at. Also cross-validates our own
// astronomical subsolar-point computation against the API's solar_lat/solar_lon.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchIssNow, fetchIssTrack, parseIssNow } from '../js/data/iss.js';
import { subsolarPoint, normLon, haversineKm } from '../js/util/geo.js';

test('ISS current position: real telemetry in physical ranges', async () => {
  const iss = await fetchIssNow();
  assert.ok(iss.lat >= -52 && iss.lat <= 52, `lat ${iss.lat} (51.6° inclination)`);
  assert.ok(iss.lon >= -180 && iss.lon <= 180, `lon ${iss.lon}`);
  assert.ok(iss.altKm > 350 && iss.altKm < 470, `alt ${iss.altKm}`);
  assert.ok(iss.velKmh > 26000 && iss.velKmh < 29000, `vel ${iss.velKmh}`);
  assert.ok(Math.abs(Date.now() - iss.t) < 60_000, 'timestamp is current');
  assert.ok(['daylight', 'eclipsed', 'visible', 'unknown'].includes(iss.visibility));

  // Our solar ephemeris vs the API's (independent implementation): < 1° agreement
  const sp = subsolarPoint(iss.t);
  assert.ok(Math.abs(sp.lat - iss.solarLat) < 1, `solar lat ours ${sp.lat} vs api ${iss.solarLat}`);
  const dLon = Math.abs(normLon(sp.lon - normLon(iss.solarLon)));
  assert.ok(dLon < 1, `solar lon ours ${sp.lon} vs api ${iss.solarLon}`);
});

test('ISS orbit track sampling: continuous path at orbital speed', { timeout: 30_000 }, async () => {
  const track = await fetchIssTrack(Date.now(), 5700, 20);
  assert.equal(track.length, 20);
  for (let i = 1; i < track.length; i++) {
    const dt = (track[i].t - track[i - 1].t) / 1000;
    assert.ok(dt > 200 && dt < 400, `sample spacing ${dt}s`);
    const d = haversineKm(track[i - 1].lat, track[i - 1].lon, track[i].lat, track[i].lon);
    const speedKms = d / dt;
    assert.ok(speedKms > 5 && speedKms < 9, `ground speed ${speedKms} km/s`);
    assert.ok(track[i].altKm > 350 && track[i].altKm < 470);
  }
});

test('ISS parser rejects malformed payloads', () => {
  assert.throws(() => parseIssNow({}));
  assert.throws(() => parseIssNow({ latitude: 'x' }));
});
