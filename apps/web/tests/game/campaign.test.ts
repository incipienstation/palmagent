import { test } from "node:test";
import assert from "node:assert/strict";
import { baseRig, freshRun, freshProfile, restore, serialize, restoreCampaign, serializeCampaign, settleExpedition, launchExpedition,
  buyUpgrade, selectRobot, selectSector, selectStarter, robotUnlocked, masteryRank, maxHull, moveSpeed, pickupRadius,
  chooseUpgrade, chooseReward, relaysRestored, RELAY_SECONDS, step,
  type Campaign, type Robot, type Sector } from "../../src/games/scrap-survivor/engine";

const campaign = (): Campaign => ({
  run: freshRun(12), profile: freshProfile(), settled: false, hangar: false, report: null,
});
const finish = (c: Campaign) => {
  Object.assign(c.run, { won: true, boss: true, wardenDefeated: true, kills: 100, eliteWave: 2, elitesCleared: 2 });
  c.run.relays.forEach(relay => relay.charge = RELAY_SECONDS);
};

test("victory awards once across repeated callbacks and reload, and unlocks the next sector", () => {
  const c = campaign();
  c.profile.workshop.salvage = 3; // Applies to the next launch only.
  finish(c);
  assert.equal(settleExpedition(c), true);
  assert.equal(c.report?.parts, 67); assert.equal(c.profile.parts, 67); assert.equal(c.profile.mastery.scout, 44);
  assert.equal(c.profile.unlockedSector, 2); assert.equal(c.profile.sector, 2);
  assert.equal(robotUnlocked(c.profile, "bulwark"), true); assert.equal(robotUnlocked(c.profile, "engineer"), false);
  const before = serializeCampaign(c);
  assert.equal(settleExpedition(c), false); assert.equal(serializeCampaign(c), before);
  const loaded = restoreCampaign(before);
  assert.deepEqual(loaded, { ...c, run: { ...c.run, effects: [] } });
  assert.equal(settleExpedition(loaded), false); assert.equal(serializeCampaign(loaded), before);
  assert.equal(launchExpedition(loaded), false);
  loaded.hangar = true; assert.equal(launchExpedition(loaded, 19), true);
  assert.equal(loaded.run.rig.sector, 2); assert.equal(loaded.profile.parts, 67); assert.equal(loaded.settled, false);
  finish(loaded);
  assert.equal(settleExpedition(loaded), true);
  assert.equal(loaded.report?.parts, 132);
  assert.equal(loaded.profile.parts, 199);
});

test("defeat and retreat retain half the earned salvage; opening or abandoning an empty run awards nothing", () => {
  const c = campaign(); assert.equal(settleExpedition(c), false); assert.equal(c.profile.parts, 0);
  c.run.kills = 55; c.run.eliteWave = 1; c.run.elitesCleared = 1;
  assert.equal(settleExpedition(c, true), true);
  assert.equal(c.profile.parts, 8); assert.equal(c.profile.mastery.scout, 9);
  assert.equal(c.profile.unlockedSector, 1); assert.equal(c.run.hull, 0); assert.equal(c.report?.outcome, "retreat");
  c.hangar = true; assert.equal(launchExpedition(c, 20), true);
  c.run.kills = 55; c.run.hull = 0;
  assert.equal(settleExpedition(c), true);
  assert.equal(c.report?.outcome, "defeat"); assert.equal(c.report?.parts, 5);
  assert.equal(c.profile.parts, 13); assert.equal(c.profile.mastery.scout, 14);
  const empty = campaign();
  assert.equal(settleExpedition(empty, true), true);
  assert.equal(empty.report?.parts, 0); assert.equal(empty.profile.parts, 0);
});

test("purchases spend exact costs, stop at the cap, preserve unlock progress and apply only on next launch", () => {
  const c = campaign(); c.profile.parts = c.profile.earned = 200;
  const before = serialize(c.run);
  assert.equal(buyUpgrade(c.profile, "hull"), true); assert.equal(c.profile.parts, 180);
  assert.equal(buyUpgrade(c.profile, "hull"), true); assert.equal(buyUpgrade(c.profile, "hull"), true);
  assert.equal(buyUpgrade(c.profile, "hull"), false); assert.equal(c.profile.parts, 80); assert.equal(c.profile.earned, 200);
  assert.equal(serialize(c.run), before); assert.equal(robotUnlocked(c.profile, "engineer"), true);
  assert.equal(selectRobot(c.profile, "bulwark"), true); settleExpedition(c, true); c.hangar = true; launchExpedition(c, 5);
  assert.equal(c.run.hull, 14); assert.equal(maxHull(c.run), 14); assert.equal(c.run.upgrades.blade, 1); assert.equal(c.run.upgrades.bolt, 0);
  c.profile.workshop.hull = 0; assert.equal(maxHull(c.run), 14);
  const p = freshProfile(); assert.equal(buyUpgrade(p, "power"), false); assert.equal(p.parts, 0);
});

test("locked robots, sectors and alternate starters cannot be selected; mastery unlocks new choices and traits", () => {
  const c = campaign(), p = c.profile;
  assert.equal(selectRobot(p, "engineer"), false); assert.equal(selectSector(p, 2), false); assert.equal(selectStarter(p, "arc"), false);
  p.mastery.scout = 30; assert.equal(masteryRank(p.mastery.scout), 1); assert.equal(selectStarter(p, "arc"), true);
  settleExpedition(c, true); c.hangar = true; launchExpedition(c, 4);
  assert.equal(c.run.upgrades.arc, 1); assert.equal(c.run.upgrades.bolt, 0);
  assert.ok(moveSpeed(c.run) > moveSpeed(freshRun(1, { ...baseRig(), robot: "bulwark" })));
  const scout = freshRun(1, { ...baseRig(), mastery: 2 }); assert.equal(pickupRadius(scout) - pickupRadius(c.run), 25);
  const heavy = freshRun(1, { ...baseRig(), robot: "bulwark", mastery: 2 }); heavy.hull = 3; heavy.choices = ["blade"];
  chooseUpgrade(heavy, "blade"); assert.equal(heavy.hull, 5);
  heavy.rewards = [{ kind: "repair" }]; chooseReward(heavy, 0); assert.equal(heavy.hull, 11);
});

test("sector relays require time in range, pause with choices, reward once, and gate victory", () => {
  const r = freshRun(7, { ...baseRig(), sector: 2 }); r.enemies = []; r.spawn = 10; r.hazardClock = 12;
  r.wardenDefeated = true; r.boss = true; r.hull = 4;
  step(r, { x: 0, y: 0 }); assert.equal(r.won, false); assert.equal(relaysRestored(r), 0);
  r.player = { x: r.relays[0].x, y: r.relays[0].y };
  for (let i = 0; i < 60; i++) step(r, { x: 0, y: 0 });
  assert.ok(r.relays[0].charge > 1.9 && r.relays[0].charge < 2.1);
  r.choices = ["bolt"]; const paused = serialize(r); step(r, { x: 1, y: 0 }); assert.equal(serialize(r), paused);
  r.choices = []; const loaded = restore(serialize(r));
  for (let i = 0; i < 89; i++) step(loaded, { x: 0, y: 0 });
  assert.equal(loaded.won, false); assert.equal(loaded.xp, 0);
  // Allow one simulation tick for accumulated floating-point time at five seconds.
  for (let i = 0; i < 2; i++) step(loaded, { x: 0, y: 0 });
  assert.equal(loaded.won, true); assert.equal(loaded.xp, 20); assert.equal(loaded.hull, 5);
  assert.equal(relaysRestored(loaded), 1); const done = serialize(loaded); step(loaded, { x: 0, y: 0 }); assert.equal(serialize(loaded), done);
});

test("hazards telegraph before damage, are avoidable, and resume deterministically", () => {
  const r = freshRun(1, { ...baseRig(), sector: 2 }); r.enemies = []; r.spawn = 10; r.hazardClock = 0; r.invulnerable = 0;
  const safe = freshRun(1); safe.hazardClock = 0;
  step(safe, { x: 0, y: 0 }); assert.equal(safe.hazards.length, 0);
  step(r, { x: 0, y: 0 }); assert.equal(r.hazards.length, 1); assert.equal(r.hull, maxHull(r));
  const saved = serialize(r), escaped = restore(saved), still = restore(saved);
  for (let i = 0; i < 46; i++) { step(escaped, { x: 1, y: 0 }); step(still, { x: 0, y: 0 }); }
  assert.equal(escaped.hull, maxHull(escaped)); assert.ok(still.hull < maxHull(still));
  const resumed = restore(serialize(still)); still.effects = [];
  for (let i = 0; i < 60; i++) { step(still, { x: 0, y: 1 }); step(resumed, { x: 0, y: 1 }); }
  assert.deepEqual(resumed, still);
});

test("sector encounters and Warden volleys survive reload with a fully upgraded rig", () => {
  // Cover each starter, the largest hull and the strongest Warden. Full runs exercise every pairing.
  const encounter = (sector: Sector, robot: Robot) => {
    const r = freshRun(3, { robot, sector, mastery: 2, workshop: { hull: 3, power: 3, salvage: 3 } });
    r.enemies = []; r.spawn = 0; r.spawned = 8; r.time = 30;
    r.bolt = r.blade = r.drone = 10;
    for (let i = 0; i < 90; i++) step(r, { x: 0, y: 0 });
    const patrol = r.enemies.map(e => e.kind);

    r.enemies = []; r.bullets = []; r.spawn = 10; r.time = 150; r.eliteWave = 2;
    step(r, { x: 0, y: 0 });
    const saved = restore(serialize(r));
    assert.deepEqual(saved, { ...r, effects: [] });
    const boss = saved.enemies.find(e => e.kind === "boss")!;
    // Face the Warden east of the player so the spread is measured around due west.
    boss.x = saved.player.x + 150; boss.y = saved.player.y; boss.clock = 0;
    step(saved, { x: 0, y: 0 });
    const angles = saved.bullets.filter(b => b.hostile).map(b => Math.atan2(b.vy, -b.vx));
    assert.ok(angles.length > 1);
    saved.bullets = [];
    let interval = 0;
    while (!saved.bullets.some(b => b.hostile) && interval < 90) {
      step(saved, { x: 0, y: 0 });
      interval++;
    }
    assert.ok(interval < 90, "Warden fires a second volley within three seconds");
    return { patrol, hull: r.hull, relays: saved.relays.length, health: boss.max,
      spread: Math.max(...angles) - Math.min(...angles), interval };
  };
  const first = encounter(1, "scout"), second = encounter(2, "engineer"), last = encounter(3, "bulwark");
  assert.deepEqual([first.relays, second.relays, last.relays], [1, 2, 3]);
  assert.equal(first.patrol[0], "charger"); assert.equal(last.patrol[0], "sentry");
  assert.ok(last.patrol.length > first.patrol.length);
  assert.ok(last.health > first.health);
  assert.equal(last.hull, 14);
  assert.ok(last.spread > first.spread);
  assert.ok(last.interval < first.interval);
});

test("v3 saves migrate without interrupting the run; malformed new progression is rejected", () => {
  const old = freshRun(4); old.time = 90; old.upgrades.bolt = 3; old.choices = ["blade", "mine"];
  const data = { ...old, version: 3 }; const loaded = restoreCampaign(JSON.stringify(data));
  assert.equal(loaded.run.time, 90); assert.equal(loaded.run.upgrades.bolt, 3); assert.deepEqual(loaded.run.choices, old.choices);
  assert.equal(loaded.profile.parts, 0); assert.equal(loaded.run.rig.sector, 1);
  assert.deepEqual(loaded.run.relays, []);
  const c = campaign(); c.run.time = 45;
  for (const patch of [{ rig: { ...c.run.rig, sector: 4 } }, { rig: { ...c.run.rig, robot: "bad" } },
    { rig: { ...c.run.rig, workshop: { hull: 100, power: 0, salvage: 0 } } }, { hazards: [{ x: 0, y: 0, ttl: 99 }] },
    { relays: [{ x: 0, y: 0, charge: 99 }] }, { won: true }]) assert.equal(restore(JSON.stringify({ ...c.run, ...patch })).time, 0);
  const raw = JSON.parse(serializeCampaign(c)); raw.campaign.profile.parts = -20;
  assert.equal(restoreCampaign(JSON.stringify(raw)).profile.parts, 0);
});
