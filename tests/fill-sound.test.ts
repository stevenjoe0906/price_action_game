import { test } from "node:test";
import assert from "node:assert/strict";
import {
  advance,
  cancelOrder,
  closePosition,
  createGame,
  refreshChart,
  submitOrder,
  type OrderInput,
} from "../lib/engine";
import { createFillSound, hasNewFills } from "../lib/fill-sound";

const order: OrderInput = {
  side: "long",
  type: "market",
  entry: 100,
  sl: 95,
  tp: 105,
  leverage: 10,
  risk: 1,
};
const bar = (low: number, high: number) => ({
  time: 2,
  open: 100,
  low,
  high,
  close: 100,
});

test("fill detection ignores setup, cancellation, replay bars and new charts", () => {
  const initial = createGame(100, 1);
  const pending = submitOrder(initial, { ...order, type: "limit", entry: 99 });
  assert.equal(hasNewFills(null, initial), false);
  assert.equal(hasNewFills(initial, pending), false);
  assert.equal(hasNewFills(pending, advance(pending, bar(99.5, 101))), false);
  const canceled = cancelOrder(pending, pending.orders[0].id);
  assert.equal(hasNewFills(pending, canceled), false);
  const opened = submitOrder(initial, order);
  const closed = closePosition(opened);
  assert.equal(hasNewFills(closed, refreshChart(closed, 100, 5)), false);
  assert.equal(hasNewFills(closed, initial), false);
});

test("fill detection catches market, pending, stop loss, take profit and partial exits", () => {
  const initial = createGame(100, 1);
  const opened = submitOrder(initial, order);
  assert.equal(hasNewFills(initial, opened), true);
  assert.equal(hasNewFills(opened, opened), false);
  assert.equal(hasNewFills(opened, advance(opened, bar(99, 101))), false);
  assert.equal(hasNewFills(opened, advance(opened, bar(94, 101))), true);
  assert.equal(hasNewFills(opened, advance(opened, bar(99, 106))), true);
  const partial = closePosition(opened, 0.25);
  assert.equal(hasNewFills(opened, partial), true);
  assert.equal(hasNewFills(partial, closePosition(partial)), true);
  for (const [type, entry] of [
    ["limit", 99],
    ["stop", 101],
  ] as const) {
    const pending = submitOrder(initial, { ...order, type, entry });
    assert.equal(hasNewFills(initial, pending), false);
    assert.equal(hasNewFills(pending, advance(pending, bar(98, 102))), true);
  }
  const both = advance(
    submitOrder(initial, { ...order, type: "stop", entry: 101 }),
    bar(94, 102),
  );
  assert.equal(both.fills.length, 2);
  assert.equal(hasNewFills(initial, both), true);
});

function fakeAudio() {
  let starts = 0;
  let closes = 0;
  let resumes = 0;
  const audio = {
    currentTime: 0,
    state: "suspended",
    destination: {},
    createOscillator: () => ({
      frequency: { value: 0 },
      connect() {},
      disconnect() {},
      start() {
        starts++;
      },
      stop() {},
    }),
    createGain: () => ({
      gain: {
        setValueAtTime() {},
        linearRampToValueAtTime() {},
      },
      connect() {},
      disconnect() {},
    }),
    async resume() {
      resumes++;
      audio.state = "running";
    },
    async close() {
      closes++;
      audio.state = "closed";
    },
  };
  return {
    audio: audio as unknown as AudioContext,
    counts: () => ({ starts, closes, resumes }),
  };
}

test("audio unlock is silent; each notification plays once and disposal releases audio", () => {
  const fake = fakeAudio();
  const sound = createFillSound(() => fake.audio);
  sound.play();
  assert.equal(fake.counts().starts, 0);
  sound.unlock();
  sound.unlock();
  assert.deepEqual(fake.counts(), { starts: 0, closes: 0, resumes: 1 });
  sound.play();
  sound.play();
  assert.equal(fake.counts().starts, 2);
  sound.dispose();
  sound.play();
  assert.deepEqual(fake.counts(), { starts: 2, closes: 1, resumes: 1 });
});

test("unavailable audio does not interrupt gameplay", () => {
  for (const factory of [
    () => undefined,
    () => {
      throw new Error("Audio blocked");
    },
  ]) {
    const sound = createFillSound(factory);
    assert.doesNotThrow(() => {
      sound.unlock();
      sound.play();
      sound.dispose();
    });
  }
});
