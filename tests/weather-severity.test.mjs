import test from "node:test";
import assert from "node:assert/strict";
import { WEATHERS, WEATHER_ORDER, conditionFactors } from "../src/weather.js";
import { TYRES, TYRE_ORDER } from "../src/weather.js";

test("conditionFactors without severity or with severity 1 keeps the exact legacy output", () => {
  for (const weatherId of WEATHER_ORDER) {
    for (const tyreId of TYRE_ORDER) {
      for (const wear of [0, 0.25, 0.5, 1]) {
        const legacy = conditionFactors(weatherId, tyreId, wear);
        const explicit = conditionFactors(weatherId, tyreId, wear, 1);
        assert.deepEqual(Object.keys(legacy), [
          "grip",
          "power",
          "brakes",
          "steering",
          "tyreGrip",
          "gripRatio",
          "wearPerLap",
        ]);
        assert.deepEqual(Object.keys(explicit), Object.keys(legacy));
        assert.deepEqual(explicit, legacy);
        assert.equal(JSON.stringify(explicit), JSON.stringify(legacy));
      }
    }
  }
});

test("conditionFactors treats invalid severity values as the default forecast", () => {
  const legacy = conditionFactors("light_rain", "medium", 0.2);
  for (const severity of [null, undefined, NaN, Infinity, -Infinity, "0.5", true, false, {}, []]) {
    const factors = conditionFactors("light_rain", "medium", 0.2, severity);
    assert.equal(JSON.stringify(factors), JSON.stringify(legacy), `severity ${String(severity)}`);
    assert.deepEqual(factors, legacy);
  }
});

test("conditionFactors severity scales only grip, power, brakes and steering", () => {
  const base = conditionFactors("light_rain", "medium", 0.2, 1);
  assert.ok(base.grip < 1 && base.power < 1 && base.brakes < 1 && base.steering < 1);

  for (const severity of [0.7, 1.2]) {
    const scaled = conditionFactors("light_rain", "medium", 0.2, severity);
    assert.deepEqual(Object.keys(scaled), Object.keys(base));
    assert.equal(scaled.tyreGrip, base.tyreGrip);
    assert.equal(scaled.gripRatio, base.gripRatio);
    assert.equal(scaled.wearPerLap, base.wearPerLap);
    for (const key of ["grip", "power", "brakes", "steering"]) {
      const expected = 1 - (1 - base[key]) * severity;
      assert.ok(Math.abs(scaled[key] - expected) < 1e-15, `${key} at severity ${severity}`);
    }
  }

  const casual = conditionFactors("light_rain", "medium", 0.2, 0.7);
  const full = conditionFactors("light_rain", "medium", 0.2, 1.2);
  for (const key of ["grip", "power", "brakes", "steering"]) {
    assert.ok(casual[key] > base[key] && base[key] > full[key], `${key} ordering`);
  }
});

test("conditionFactors clamps severity to 0..2", () => {
  const zero = conditionFactors("heavy_rain", "slickless", 0, 0);
  const below = conditionFactors("heavy_rain", "slickless", 0, -5);
  const two = conditionFactors("heavy_rain", "slickless", 0, 2);
  const above = conditionFactors("heavy_rain", "slickless", 0, 9);
  assert.deepEqual(Object.keys(below), Object.keys(zero));
  assert.deepEqual(Object.keys(above), Object.keys(two));
  for (const key of ["grip", "power", "brakes", "steering"]) {
    assert.equal(zero[key], 1, `${key} at severity 0`);
    assert.equal(below[key], 1, `${key} at clamped -5`);
    assert.equal(above[key], two[key], `${key} at clamped 9`);
    assert.ok(two[key] < conditionFactors("heavy_rain", "slickless", 0, 1)[key]);
  }
});

test("conditionFactors severity leaves weather and tyre selection validation intact", () => {
  // Unknown weather/tyre ids fall back through weatherFor/tyreFor and still
  // produce finite, positive factors at any severity.
  for (const severity of [0, 0.7, 1, 1.2, 2]) {
    const factors = conditionFactors("unknown", "unknown", 0.3, severity);
    for (const key of ["grip", "power", "brakes", "steering", "tyreGrip", "gripRatio", "wearPerLap"]) {
      assert.ok(Number.isFinite(factors[key]) && factors[key] > 0, `${key}@${severity}`);
    }
  }
  assert.equal(WEATHERS.light_rain.steerScale < 1, true);
  assert.equal(TYRES.medium.wearLaps > 0, true);
});
