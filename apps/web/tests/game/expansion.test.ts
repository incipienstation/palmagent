import { test } from "node:test";
import assert from "node:assert/strict";
import { baseRig, freshRun, step, chooseUpgrade, chooseReward, openChest, restore, serialize, weaponCount,
  type Enemy, type Run, type Robot } from "../../src/games/scrap-survivor/engine";

function arena() {
  const r = freshRun(42); r.enemies = []; r.spawn = 10; r.bolt = 10;
  return r;
}
function enemy(r: Run, x: number, y: number, kind: Enemy["kind"] = "drone", hp = 100) {
  const e: Enemy = { x: r.player.x + x, y: r.player.y + y, kind, hp, max: hp, id: ++r.id, clock: 4, dash: 0, dx: 0, dy: 0 };
  r.enemies.push(e); return e;
}

test("three weapon slots constrain offers and claims, while supports remain available", () => {
  const r = arena(); r.upgrades.bolt = r.upgrades.mine = r.upgrades.drone = 5;
  r.choices = ["blade"]; assert.equal(chooseUpgrade(r, "blade"), false);
  r.choices = []; r.xp = r.nextXp; step(r, { x: 0, y: 0 });
  assert.deepEqual(r.choices.slice().sort(), ["boots", "magnet", "reactor"]);
  assert.equal(chooseUpgrade(r, "reactor"), true);
  assert.equal(r.upgrades.reactor, 1);
  assert.equal(weaponCount(r), 3);
});

test("upgraded bolts pierce a line, lightning chains and blades finish nearby targets", () => {
  const r = arena(); r.upgrades.bolt = 5; r.bolt = 0;
  // Only the central bolt of the five can hit this line of stationary enemies.
  const line = [125, 135, 145, 155, 165].map(x => enemy(r, x, 0, "sentry"));
  step(r, { x: 0, y: 0 });
  assert.equal(r.bullets.length, 5);
  r.bolt = 10;
  for (let i = 0; i < 12; i++) step(r, { x: 0, y: 0 });
  assert.deepEqual(line.map(e => e.hp), [94, 94, 94, 94, 100]);

  r.rig.workshop.power = 3; r.upgrades.arc = 2;
  step(r, { x: 0, y: 0 });
  assert.ok(r.effects.some(f => f.kind === "arc"));
  assert.deepEqual(line.map(e => Number(e.hp.toFixed(2))), [89.04, 89.04, 89.04, 94, 100]);
  line[0].hp = 2; line[0].x = r.player.x + 30; r.upgrades.blade = 2;
  step(r, { x: 0, y: 0 });
  assert.equal(r.kills, 1);
});

test("mines arm before detonating, damage a group, and expire once", () => {
  const r = arena(); r.upgrades.mine = 1;
  const a = enemy(r, 25, 0), b = enemy(r, 50, 0), far = enemy(r, 150, 0);
  step(r, { x: 0, y: 0 }); assert.equal(a.hp, 100); assert.equal(r.mines.length, 1);
  for (let i = 0; i < 10; i++) step(r, { x: 0, y: 0 });
  assert.equal(a.hp, 90); assert.equal(b.hp, 90); assert.equal(far.hp, 100); assert.equal(r.mines.length, 0);
  step(r, { x: 0, y: 0 }); assert.equal(a.hp, 90);
});

test("support drone volleys gain shots with levels and mastery and apply damage bonuses on impact", () => {
  const volley = (level: number, robot: Robot = "scout", mastery = 0, power = 0) => {
    const r = freshRun(42, { ...baseRig(), robot, mastery, workshop: { hull: 0, power, salvage: 0 } }, "drone");
    r.enemies = []; r.spawn = 10; r.upgrades.drone = level;
    const target = enemy(r, 120, 0, "sentry");
    step(r, { x: 0, y: 0 });
    const shots = r.bullets.filter(b => b.kind === "drone").length;
    // A stationary target is within one volley's reach before the next shot.
    for (let i = 0; i < 13; i++) step(r, { x: 0, y: 0 });
    return { shots, damage: 100 - target.hp };
  };
  assert.deepEqual(volley(1), { shots: 1, damage: 2.5 });
  assert.deepEqual(volley(3), { shots: 2, damage: 9 });
  assert.deepEqual(volley(5), { shots: 3, damage: 19.5 });
  assert.deepEqual(volley(1, "engineer"), { shots: 1, damage: 3.125 });
  assert.deepEqual(volley(1, "engineer", 2), { shots: 2, damage: 6.25 });
  assert.ok(Math.abs(volley(1, "scout", 0, 3).damage - 3.1) < 1e-10);
});

test("elite thresholds spawn once, kills drop chests, and rewards pause and survive reload", () => {
  let r = arena(); r.upgrades.bolt = 5; r.upgrades.reactor = 1;
  for (const [index, time] of [55, 105].entries()) {
    r.time = time - 0.05;
    step(r, { x: 0, y: 0 });
    assert.ok(!r.enemies.some(e => e.kind === "elite"));
    step(r, { x: 0, y: 0 });
    assert.equal(r.eliteWave, index + 1);
    const elite = r.enemies.find(e => e.kind === "elite")!;
    assert.ok(elite); step(r, { x: 0, y: 0 }); assert.equal(r.enemies.filter(e => e.kind === "elite").length, 1);
    elite.x = r.player.x + 60; elite.y = r.player.y; elite.hp = 1;
    r.upgrades.blade = 5; r.blade = 0; step(r, { x: 0, y: 0 });
    assert.equal(r.elitesCleared, index + 1); assert.equal(r.chests.length, 1);
    const c = r.chests[0]; assert.equal(openChest(r, c.id), false);
    r.player = { x: c.x, y: c.y }; assert.equal(openChest(r, c.id), true);
    assert.equal(openChest(r, c.id), false);
    const before = serialize(r); step(r, { x: 1, y: 1 }); assert.equal(serialize(r), before);
    const resumed = restore(before);
    assert.deepEqual(resumed, { ...r, effects: [] });
    r = resumed;
    assert.equal(chooseReward(r, 0), true); assert.equal(chooseReward(r, 0), false);
  }
  assert.equal(r.evolutions.bolt, true);
});

test("railgun pierces a line, grinder extends its reach, and storm shocks adjacent enemies", () => {
  const rail = arena(); rail.upgrades.bolt = 5; rail.upgrades.reactor = 1; rail.evolutions.bolt = true; rail.bolt = 0;
  const near = enemy(rail, 100, 0), behind = enemy(rail, 300, 0), outside = enemy(rail, 100, 100);
  step(rail, { x: 0, y: 0 }); assert.ok(near.hp < 50); assert.equal(near.hp, behind.hp); assert.equal(outside.hp, 100);
  const grinder = arena(); grinder.upgrades.blade = 5; grinder.upgrades.magnet = 1; grinder.evolutions.blade = true;
  const edge = enemy(grinder, 110, 0); step(grinder, { x: 0, y: 0 }); assert.ok(edge.hp < 100);
  const storm = arena(); storm.upgrades.arc = 5; storm.upgrades.boots = 1; storm.evolutions.arc = true;
  const one = enemy(storm, 100, 0), two = enemy(storm, 110, 0);
  step(storm, { x: 0, y: 0 }); assert.equal(one.hp, 89); assert.equal(two.hp, 89);
});

test("active new weapons resume deterministically and invalid new save fields are rejected", () => {
  const a = arena(); a.upgrades.mine = 5; a.upgrades.drone = 5; enemy(a, 120, 0);
  for (let i = 0; i < 12; i++) step(a, { x: 0, y: 0 });
  const b = restore(serialize(a)); a.effects = [];
  for (let i = 0; i < 40; i++) { step(a, { x: 0.5, y: 1 }); step(b, { x: 0.5, y: 1 }); }
  assert.deepEqual(b, a);
  const invalid = [ { mines: [{ id: 1, x: 0, y: 0, ttl: 50, arm: 0 }] }, { eliteWave: 3 },
    { evolutions: { bolt: true, blade: false, arc: false } }, { rewards: [{ kind: "evolve", weapon: "mine" }] },
    { rewards: [{ kind: "upgrade", upgrade: "blade" }] }, { upgrades: { ...a.upgrades, blade: 1 } },
    { chests: [{ ...a.player, id: 1 }, { ...a.player, id: 1 }] } ];
  for (const patch of invalid) assert.equal(restore(JSON.stringify({ ...a, ...patch })).time, 0);
});

test("version two retains equipment and pending choices without retroactive elites", () => {
  const r = arena(); r.time = 120; r.upgrades.blade = 3; r.upgrades.arc = 2; r.choices = ["bolt", "blade", "magnet"];
  const raw = JSON.parse(serialize(r)); raw.version = 2; delete raw.upgrades.mine; delete raw.upgrades.drone;
  const loaded = restore(JSON.stringify(raw)); assert.equal(loaded.time, 120); assert.equal(loaded.eliteWave, 2);
  assert.equal(loaded.upgrades.blade, 3); assert.deepEqual(loaded.choices, r.choices);
  chooseUpgrade(loaded, "bolt"); step(loaded, { x: 0, y: 0 }); assert.ok(!loaded.enemies.some(e => e.kind === "elite"));
});
