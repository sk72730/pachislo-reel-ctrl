import { SPEC_DENOM, SPEC_CONFIG, getSettingConfig } from "./spec.js";

/* ---------------------------------------------------------
   スペック検証専用 高速シミュレーションエンジン（DOM非依存）
   --------------------------------------------------------- */

function buildSmallCumTable(smallObj) {
  let cum = 0;
  return Object.entries(smallObj).map(([key, info]) => {
    cum += info.weight;
    return {
      key,
      weight: info.weight,
      payout: info.payout,
      label: info.label,
      cum
    };
  });
}

function buildTriggerCumTable(triggerWeights) {
  let cum = 0;
  for (const item of triggerWeights) {
    cum += item.weight;
  }
  const total = cum || 100;
  let acc = 0;
  const list = triggerWeights.map(item => {
    acc += item.weight;
    return {
      id: item.id,
      label: item.label,
      weight: item.weight,
      cum: acc
    };
  });
  return { total, list };
}

const NORMAL_SMALL_CUM = buildSmallCumTable(SPEC_CONFIG.normalSmall);
const BT_SMALL_CUM = buildSmallCumTable(SPEC_CONFIG.btSmall);
const NORMAL_SMALL_TOTAL = NORMAL_SMALL_CUM.length > 0 ? NORMAL_SMALL_CUM[NORMAL_SMALL_CUM.length - 1].cum : 0;
const BT_SMALL_TOTAL = BT_SMALL_CUM.length > 0 ? BT_SMALL_CUM[BT_SMALL_CUM.length - 1].cum : 0;
const TRIGGER_TABLE = buildTriggerCumTable(SPEC_CONFIG.triggerWeights);

function pickTrigger(rng) {
  const roll = rng() * TRIGGER_TABLE.total;
  for (const item of TRIGGER_TABLE.list) {
    if (roll < item.cum) return item;
  }
  return TRIGGER_TABLE.list[0];
}

function getPendingTriggerPayout(triggerId) {
  if (triggerId === "reach") return 1;
  if (triggerId === "bell") return SPEC_CONFIG.normalSmall.bell?.payout ?? 8;
  if (triggerId === "cherry") return SPEC_CONFIG.normalSmall.cherry?.payout ?? 2;
  if (triggerId === "watermelon") return SPEC_CONFIG.normalSmall.watermelon?.payout ?? 5;
  return 0;
}

export function createFastPlaySession(settingLevel = 6) {
  const cfg = getSettingConfig(settingLevel);
  return {
    setting: cfg.level,
    machineState: "NORMAL", // "NORMAL" | "BT"
    pendingBonus: null,     // { kind, award, triggerLabel } | null
    replayCharged: false,
    btChain: 0,
    btSetGames: 0,
    btTotalCoins: 0,
    sinceLastBonusGames: 0,
    stats: {
      totalGames: 0,
      normalGames: 0,
      btGames: 0,
      totalIn: 0,
      totalOut: 0,
      firstHits: 0,
      bigCount: 0,
      regCount: 0,
      btWinCount: 0,
      btFallCount: 0,
      maxBtChain: 0,
      maxBtCoins: 0,
      maxHamari: 0,
      minDiff: 0,
      maxDiff: 0
    },
    logs: []
  };
}

function executeFastStep(session, rng, { recordLog = true, onFirstHit = null, onBtEnd = null, normalBonusWeight = null } = {}) {
  const s = session.stats;

  // IN 処理（リプレイ入賞の次ゲームは 3IN / 3OUT で実質メダル消費なし）
  if (session.replayCharged) {
    s.totalIn += 3;
    s.totalOut += 3;
    session.replayCharged = false;
  } else {
    s.totalIn += 3;
  }

  const wasBt = session.machineState === "BT";
  s.totalGames += 1;
  session.sinceLastBonusGames += 1;
  if (wasBt) {
    s.btGames += 1;
    session.btSetGames += 1;
  } else {
    s.normalGames += 1;
  }

  const r = Math.floor(rng() * SPEC_DENOM);
  const smallList = wasBt ? BT_SMALL_CUM : NORMAL_SMALL_CUM;
  const smallTotal = wasBt ? BT_SMALL_TOTAL : NORMAL_SMALL_TOTAL;

  let eventType = "hazure";
  let title = "";
  let detail = "";
  let deltaCoins = 0;
  let isReplay = false;

  if (session.pendingBonus !== null) {
    // 持ち越し中: 現在状態の小役テーブルのみ抽選
    let hitSmall = null;
    if (r < smallTotal) {
      for (let i = 0; i < smallList.length; i++) {
        if (r < smallList[i].cum) {
          hitSmall = smallList[i];
          break;
        }
      }
    }

    if (hitSmall) {
      eventType = "small_pending";
      if (hitSmall.key === "replay") {
        session.replayCharged = true;
        isReplay = true;
        if (recordLog) {
          title = `${hitSmall.label} (成立中)`;
          detail = `${session.pendingBonus.kind}持ち越し継続`;
        }
      } else {
        s.totalOut += hitSmall.payout;
        deltaCoins = hitSmall.payout;
        if (recordLog) {
          title = `${hitSmall.label} +${hitSmall.payout}枚`;
          detail = `${session.pendingBonus.kind}持ち越し継続`;
        }
      }
    } else {
      // 持ち越しボーナス入賞
      const { kind, award, triggerLabel } = session.pendingBonus;
      const hamariGames = session.sinceLastBonusGames;
      s.totalOut += award;
      deltaCoins = award;
      if (kind === "BIG") s.bigCount += 1;
      else s.regCount += 1;

      if (wasBt) {
        s.btWinCount += 1;
        session.btChain += 1;
        session.btSetGames = 0;
        session.btTotalCoins += award;
        eventType = "bt_cont";
        if (recordLog) {
          title = `🔥 BT継続(${session.btChain}連) ${kind} +${award}枚`;
          detail = `契機: ${triggerLabel}`;
        }
      } else {
        if (hamariGames > s.maxHamari) s.maxHamari = hamariGames;
        if (onFirstHit) onFirstHit(hamariGames);
        s.firstHits += 1;
        session.machineState = "BT";
        session.btChain = 1;
        session.btSetGames = 0;
        session.btTotalCoins = award;
        eventType = "bonus_start";
        if (recordLog) {
          title = `🎉 ${kind}入賞 +${award}枚 → BT突入`;
          detail = `${hamariGames}G / 契機: ${triggerLabel}`;
        }
      }

      if (session.btChain > s.maxBtChain) s.maxBtChain = session.btChain;
      if (session.btTotalCoins > s.maxBtCoins) s.maxBtCoins = session.btTotalCoins;
      session.pendingBonus = null;
      session.sinceLastBonusGames = 0;
    }
  } else if (r < smallTotal) {
    // 非持ち越し: 小役当選
    let hitSmall = smallList[smallList.length - 1];
    for (let i = 0; i < smallList.length; i++) {
      if (r < smallList[i].cum) {
        hitSmall = smallList[i];
        break;
      }
    }
    eventType = "small";
    if (hitSmall.key === "replay") {
      session.replayCharged = true;
      isReplay = true;
      if (recordLog) {
        title = hitSmall.label;
        detail = wasBt ? "BT中 (次G再遊技)" : "通常時 (次G再遊技)";
      }
    } else {
      s.totalOut += hitSmall.payout;
      deltaCoins = hitSmall.payout;
      if (recordLog) {
        title = `${hitSmall.label} +${hitSmall.payout}枚`;
        detail = wasBt ? "BT中" : "通常時";
      }
    }
  } else {
    // 非持ち越し: ボーナス / BT転落 / 純ハズレ
    const bonusWeight = wasBt
      ? SPEC_CONFIG.bt.continueBonusWeight
      : (normalBonusWeight !== null ? normalBonusWeight : getSettingConfig(session.setting).bonusWeight);

    if (r < smallTotal + bonusWeight) {
      const kind = rng() < 0.5 ? "BIG" : "REG";
      const award = SPEC_CONFIG.bonusAwards[kind];
      const trigger = pickTrigger(rng);

      const immediate =
        trigger.id === "solo" ||
        (trigger.id === "reach" && rng() < 0.5);

      if (immediate) {
        const hamariGames = session.sinceLastBonusGames;
        s.totalOut += award;
        deltaCoins = award;
        if (kind === "BIG") s.bigCount += 1;
        else s.regCount += 1;

        if (wasBt) {
          s.btWinCount += 1;
          session.btChain += 1;
          session.btSetGames = 0;
          session.btTotalCoins += award;
          eventType = "bt_cont";
          if (recordLog) {
            title = `🔥 BT継続(${session.btChain}連) ${kind} +${award}枚`;
            detail = `即揃い (${trigger.label})`;
          }
        } else {
          if (hamariGames > s.maxHamari) s.maxHamari = hamariGames;
          if (onFirstHit) onFirstHit(hamariGames);
          s.firstHits += 1;
          session.machineState = "BT";
          session.btChain = 1;
          session.btSetGames = 0;
          session.btTotalCoins = award;
          eventType = "bonus_start";
          if (recordLog) {
            title = `🎉 ${kind}入賞 +${award}枚 → BT突入`;
            detail = `${hamariGames}G / 即揃い (${trigger.label})`;
          }
        }

        if (session.btChain > s.maxBtChain) s.maxBtChain = session.btChain;
        if (session.btTotalCoins > s.maxBtCoins) s.maxBtCoins = session.btTotalCoins;
        session.sinceLastBonusGames = 0;
      } else {
        // 小役/リーチ目役/ハズレ目を経由して次G持ち越し
        if (trigger.id === "replay") {
          session.replayCharged = true;
          isReplay = true;
        } else {
          const pay = getPendingTriggerPayout(trigger.id);
          if (pay > 0) {
            s.totalOut += pay;
            deltaCoins = pay;
          }
        }
        session.pendingBonus = {
          kind,
          award,
          triggerLabel: trigger.label
        };
        eventType = "bonus_pending";
        if (recordLog) {
          title = `⚡ ${kind}成立 (${trigger.label})`;
          detail = deltaCoins > 0 ? `+${deltaCoins}枚 / 次G持ち越し` : (isReplay ? "REPLAY / 次G持ち越し" : "次G持ち越し");
        }
      }
    } else if (wasBt && r < smallTotal + bonusWeight + SPEC_CONFIG.bt.fallWeight) {
      const endedChain = session.btChain;
      const endedCoins = session.btTotalCoins;
      const endedGames = session.btSetGames;

      s.btFallCount += 1;
      if (onBtEnd) onBtEnd(endedChain);

      session.machineState = "NORMAL";
      session.btChain = 0;
      session.btSetGames = 0;
      session.btTotalCoins = 0;
      session.sinceLastBonusGames = 0;

      eventType = "bt_end";
      if (recordLog) {
        title = `💨 BT終了 (0枚転落)`;
        detail = `${endedChain}連 / 計+${endedCoins}枚 (${endedGames}Gで転落)`;
      }
    } else {
      if (!wasBt && session.sinceLastBonusGames > s.maxHamari) {
        s.maxHamari = session.sinceLastBonusGames;
      }
      eventType = "hazure";
      if (recordLog) {
        title = "ハズレ";
        detail = wasBt ? `BT中 ${session.btSetGames}G` : `通常時 ${session.sinceLastBonusGames}G`;
      }
    }
  }

  const diff = s.totalOut - s.totalIn;
  if (diff < s.minDiff) s.minDiff = diff;
  if (diff > s.maxDiff) s.maxDiff = diff;

  if (!recordLog) {
    return diff;
  }

  const eventObj = {
    gameNo: s.totalGames,
    eventType,
    title,
    detail,
    deltaCoins,
    isReplay,
    diff,
    machineState: session.machineState,
    btChain: session.btChain
  };
  session.logs.unshift(eventObj);
  if (session.logs.length > 40) {
    session.logs.length = 40;
  }
  return eventObj;
}

export function stepFastPlayGame(session, rng = Math.random) {
  return executeFastStep(session, rng, { recordLog: true });
}

export function runFastPlayUntil(session, action, rng = Math.random) {
  let executedGames = 0;
  let lastEvent = null;

  if (action === "1g") {
    lastEvent = stepFastPlayGame(session, rng);
    return { executedGames: 1, lastEvent };
  }

  if (action === "10g") {
    for (let i = 0; i < 10; i++) {
      lastEvent = stepFastPlayGame(session, rng);
      executedGames += 1;
    }
    return { executedGames, lastEvent };
  }

  if (action === "next_bonus") {
    const maxLoop = 3000;
    for (let i = 0; i < maxLoop; i++) {
      lastEvent = stepFastPlayGame(session, rng);
      executedGames += 1;
      if (lastEvent.eventType === "bonus_start" || lastEvent.eventType === "bt_cont") {
        break;
      }
    }
    return { executedGames, lastEvent };
  }

  if (action === "bt_end") {
    const maxLoop = 4000;
    for (let i = 0; i < maxLoop; i++) {
      lastEvent = stepFastPlayGame(session, rng);
      executedGames += 1;
      if (lastEvent.eventType === "bt_end") {
        break;
      }
    }
    return { executedGames, lastEvent };
  }

  return { executedGames: 0, lastEvent: null };
}

export function simulateOneDay(settingLevel, totalGames = 8000, rng = Math.random) {
  const session = createFastPlaySession(settingLevel);
  const normalBonusWeight = getSettingConfig(session.setting).bonusWeight;
  const btChainBuckets = { "1": 0, "2": 0, "3": 0, "4": 0, "5+": 0 };
  const firstHitBuckets = { "~100": 0, "101-200": 0, "201-300": 0, "301-500": 0, "501+": 0 };

  const sampleStep = Math.max(1, Math.floor(totalGames / 160));
  const graphPoints = [{ g: 0, diff: 0 }];

  const onFirstHit = (games) => {
    if (games <= 100) firstHitBuckets["~100"] += 1;
    else if (games <= 200) firstHitBuckets["101-200"] += 1;
    else if (games <= 300) firstHitBuckets["201-300"] += 1;
    else if (games <= 500) firstHitBuckets["301-500"] += 1;
    else firstHitBuckets["501+"] += 1;
  };

  const onBtEnd = (chain) => {
    if (chain >= 5) btChainBuckets["5+"] += 1;
    else if (chain >= 1) btChainBuckets[String(chain)] += 1;
  };

  const stepOpts = {
    recordLog: false,
    onFirstHit,
    onBtEnd,
    normalBonusWeight
  };

  for (let g = 1; g <= totalGames; g++) {
    const diff = executeFastStep(session, rng, stepOpts);
    if (g % sampleStep === 0 || g === totalGames) {
      graphPoints.push({ g, diff });
    }
  }

  // 営業終了時点でBT滞在中の連チャンも集計に含める
  if (session.machineState === "BT" && session.btChain >= 1) {
    onBtEnd(session.btChain);
  }

  const s = session.stats;
  const diff = s.totalOut - s.totalIn;
  const rtp = s.totalIn > 0 ? (s.totalOut / s.totalIn) * 100 : 0;

  return {
    settingLevel: session.setting,
    totalGames: s.totalGames,
    totalIn: s.totalIn,
    totalOut: s.totalOut,
    diff,
    rtp,
    normalGames: s.normalGames,
    btGames: s.btGames,
    firstHits: s.firstHits,
    bigCount: s.bigCount,
    regCount: s.regCount,
    btWinCount: s.btWinCount,
    btFallCount: s.btFallCount,
    minDiff: s.minDiff,
    maxDiff: s.maxDiff,
    maxHamari: s.maxHamari,
    maxBtChain: s.maxBtChain,
    maxBtCoins: s.maxBtCoins,
    btChainBuckets,
    firstHitBuckets,
    graphPoints
  };
}

export function simulateSettingBatch(settingLevel, days = 100, gamesPerDay = 8000, rng = Math.random) {
  const cfg = getSettingConfig(settingLevel);
  let sumIn = 0;
  let sumOut = 0;
  let sumDiff = 0;
  let sumMinDiff = 0;
  let wins = 0;
  let over2k = 0;
  let over5k = 0;
  let maxBurstCoins = 0;
  let maxDayDiff = -Infinity;
  let minDayDiff = Infinity;

  for (let d = 0; d < days; d++) {
    const day = simulateOneDay(cfg.level, gamesPerDay, rng);
    sumIn += day.totalIn;
    sumOut += day.totalOut;
    sumDiff += day.diff;
    sumMinDiff += day.minDiff;
    if (day.diff > 0) wins += 1;
    if (day.diff >= 2000) over2k += 1;
    if (day.diff >= 5000) over5k += 1;
    if (day.maxBtCoins > maxBurstCoins) maxBurstCoins = day.maxBtCoins;
    if (day.diff > maxDayDiff) maxDayDiff = day.diff;
    if (day.diff < minDayDiff) minDayDiff = day.diff;
  }

  return {
    level: cfg.level,
    days,
    gamesPerDay,
    simRtp: sumIn > 0 ? (sumOut / sumIn) * 100 : 0,
    theoreticalRtp: cfg.simRtp,
    winRate: (wins / days) * 100,
    avgDiff: sumDiff / days,
    over2kRate: (over2k / days) * 100,
    over5kRate: (over5k / days) * 100,
    avgMinDiff: sumMinDiff / days,
    maxBurstCoins,
    maxDayDiff,
    minDayDiff
  };
}
