import { state } from "./state.js";

/* ---------------------------------------------------------
   BT「1/2」スペック定義 ＆ 65536分母レバーON抽選エンジン
   --------------------------------------------------------- */

export const SPEC_DENOM = 65536;

export const SPEC_CONFIG = {
  name: "BT 1/2 (ボーナス100%突入・継続1/2・0枚転落)",
  bonusAwards: {
    BIG: 200,
    REG: 100
  },
  normalSmall: {
    bell: { weight: 8192, payout: 8, label: "ベル" },           // 1/8.00
    watermelon: { weight: 1092, payout: 5, label: "スイカ" },   // 1/60.01
    cherry: { weight: 1638, payout: 2, label: "チェリー" },     // 1/40.01
    replay: { weight: 8978, payout: 3, label: "リプレイ" }      // 1/7.30
  },
  btSmall: {
    bell: { weight: 15914, payout: 8, label: "ベル" },          // 1/4.12
    watermelon: { weight: 2121, payout: 5, label: "スイカ" },   // 1/30.90
    cherry: { weight: 3182, payout: 2, label: "チェリー" },     // 1/20.60
    replay: { weight: 17441, payout: 3, label: "リプレイ" }     // 1/3.76
  },
  bt: {
    continueBonusWeight: 3276, // 1/20.00 (5.00%)
    fallWeight: 3276,          // 1/20.00 (5.00%)
    pureHazureWeight: 20326,   // 31.02%
    avgStayGames: 10.0,
    continueRatePct: 50.0
  },
  triggerWeights: [
    { id: "reach", label: "リーチ目役重複", weight: 60 },
    { id: "solo", label: "単独", weight: 15 },
    { id: "bell", label: "ベル重複", weight: 5 },
    { id: "hazure_overlap", label: "ハズレ目重複", weight: 5 },
    { id: "cherry", label: "チェリー重複", weight: 5 },
    { id: "watermelon", label: "スイカ重複", weight: 5 },
    { id: "replay", label: "リプレイ重複", weight: 5 }
  ],
  settings: [
    { level: 1, bonusWeight: 300, approxCombined: "1/218.5", approxBig: "1/436.9", approxReg: "1/436.9", simRtp: 98.0, realRtp: 98.2 },
    { level: 2, bonusWeight: 320, approxCombined: "1/204.8", approxBig: "1/409.6", approxReg: "1/409.6", simRtp: 100.7, realRtp: 100.6 },
    { level: 3, bonusWeight: 344, approxCombined: "1/190.5", approxBig: "1/381.0", approxReg: "1/381.0", simRtp: 104.1, realRtp: 103.6 },
    { level: 4, bonusWeight: 368, approxCombined: "1/178.1", approxBig: "1/356.2", approxReg: "1/356.2", simRtp: 107.4, realRtp: 106.4 },
    { level: 5, bonusWeight: 396, approxCombined: "1/165.5", approxBig: "1/331.0", approxReg: "1/331.0", simRtp: 111.2, realRtp: 109.6 },
    { level: 6, bonusWeight: 424, approxCombined: "1/154.6", approxBig: "1/309.1", approxReg: "1/309.1", simRtp: 114.9, realRtp: 112.7 }
  ]
};

export const UNIFORM_SETTING_ID = "uniform";

export function isUniformSetting(level) {
  return level === UNIFORM_SETTING_ID;
}

export function getSettingConfig(level) {
  const num = Number(level);
  return SPEC_CONFIG.settings.find(s => s.level === num) || SPEC_CONFIG.settings[5];
}

export function findRoleIdByFallback(preferredId, fallbackType) {
  const exact = state.rolesMaster.find(r => r.id === preferredId);
  if (exact) return exact.id;
  if (fallbackType) {
    const byType = state.rolesMaster.find(r => r.type === fallbackType);
    if (byType) return byType.id;
  }
  return preferredId;
}

export function buildBonusInfoByRoleId(preferredRoleId) {
  const roleId = findRoleIdByFallback(preferredRoleId, "bonus");
  const role = state.rolesMaster.find(r => r.id === roleId);

  let kind = "BIG";
  if (preferredRoleId === "reg" || roleId === "reg") {
    kind = "REG";
  } else if (preferredRoleId === "red7" || preferredRoleId === "blue7" || roleId === "red7" || roleId === "blue7") {
    kind = "BIG";
  } else if (role) {
    kind = role.payout >= 15 ? "BIG" : "REG";
  }

  const award = kind === "BIG" ? SPEC_CONFIG.bonusAwards.BIG : SPEC_CONFIG.bonusAwards.REG;
  const fallbackLabel =
    preferredRoleId === "red7" ? "赤7 BIG" :
    preferredRoleId === "blue7" ? "青7 BIG" :
    preferredRoleId === "reg" ? "REG (黒BAR)" : `${kind}ボーナス`;

  return {
    kind,
    roleId,
    label: role ? role.name : fallbackLabel,
    award
  };
}

export function pickBonusTypeAndRole(rng = Math.random) {
  const isBig = rng() < 0.5;
  if (isBig) {
    const isRed = rng() < 0.5;
    return buildBonusInfoByRoleId(isRed ? "red7" : "blue7");
  }
  return buildBonusInfoByRoleId("reg");
}

export function resolveControlFlagId(roleIds, priorityRule = "small") {
  const uniqueIds = [...new Set(roleIds.filter(Boolean))];
  if (uniqueIds.length === 0) return "hazure";
  if (uniqueIds.length === 1) return uniqueIds[0];

  // 登録済み共通フラグに同一ロール集合があれば優先利用（ユーザーの優先順位・特殊制御を反映）
  const targetSet = new Set(uniqueIds);
  const matchedCommon = state.commonFlags.find(cf => {
    if (!Array.isArray(cf.roleIds)) return false;
    const cfSet = new Set(cf.roleIds);
    if (cfSet.size !== targetSet.size) return false;
    return uniqueIds.every(id => cfSet.has(id));
  });
  if (matchedCommon) return matchedCommon.id;

  return `__dyn__:${priorityRule}:${uniqueIds.join("+")}`;
}

function buildBonusDrawResultWithTrigger(bonusInfo, trigger) {
  let controlFlagId = bonusInfo.roleId;
  if (trigger.id === "reach") {
    const preferredReach =
      bonusInfo.roleId === "red7" ? "reach_1" :
      bonusInfo.roleId === "blue7" ? "reach_2" : "reach_3";
    const reachId = findRoleIdByFallback(preferredReach, "special");
    controlFlagId = resolveControlFlagId([bonusInfo.roleId, reachId], "bonus");
  } else if (trigger.id === "bell") {
    const smallId = findRoleIdByFallback("bell", "small");
    controlFlagId = resolveControlFlagId([smallId, bonusInfo.roleId], "small");
  } else if (trigger.id === "hazure_overlap") {
    // 成立ゲームはハズレ目停止（ボーナスは次G持ち越し）
    controlFlagId = "hazure";
  } else if (trigger.id === "cherry") {
    const smallId = findRoleIdByFallback("cherry", "small");
    controlFlagId = resolveControlFlagId([smallId, bonusInfo.roleId], "small");
  } else if (trigger.id === "watermelon") {
    const smallId = findRoleIdByFallback("watermelon", "small");
    controlFlagId = resolveControlFlagId([smallId, bonusInfo.roleId], "small");
  } else if (trigger.id === "replay") {
    const smallId = findRoleIdByFallback("replay", "replay");
    controlFlagId = resolveControlFlagId([smallId, bonusInfo.roleId], "small");
  }

  return {
    category: "bonus",
    subCategory: trigger.id,
    triggerLabel: trigger.label,
    controlFlagId,
    newPendingBonus: {
      kind: bonusInfo.kind,
      roleId: bonusInfo.roleId,
      label: bonusInfo.label,
      award: bonusInfo.award,
      triggerLabel: trigger.label
    },
    isBtFall: false
  };
}

function buildBonusDrawResult(bonusInfo, rng, forcedTrigger = null) {
  let trigger = forcedTrigger;
  if (!trigger) {
    const roll = rng() * 100;
    trigger = SPEC_CONFIG.triggerWeights[0];
    let acc = 0;
    for (const item of SPEC_CONFIG.triggerWeights) {
      acc += item.weight;
      if (roll < acc) {
        trigger = item;
        break;
      }
    }
  }
  return buildBonusDrawResultWithTrigger(bonusInfo, trigger);
}

function resolveSmallRoleId(smallKey) {
  if (smallKey === "replay") return findRoleIdByFallback("replay", "replay");
  return findRoleIdByFallback(smallKey, "small");
}

function drawUniformNormalLottery(pendingBonus, rng) {
  const smallKeys = ["bell", "watermelon", "cherry", "replay"];

  // 持ち越し中は5種（4小役 + 成立中ボーナス単体）を完全均等 (各20%)
  if (pendingBonus) {
    const idx = Math.floor(rng() * 5);
    if (idx < 4) {
      const smallKey = smallKeys[idx];
      const info = SPEC_CONFIG.normalSmall[smallKey];
      const smallId = resolveSmallRoleId(smallKey);
      return {
        category: "small",
        subCategory: smallKey,
        triggerLabel: `[均等] ${info.label} (成立中)`,
        controlFlagId: resolveControlFlagId([smallId, pendingBonus.roleId], "small"),
        newPendingBonus: null,
        isBtFall: false
      };
    }
    return {
      category: "hazure",
      subCategory: "pending_bonus",
      triggerLabel: `[均等] ボーナス成立中 (${pendingBonus.label})`,
      controlFlagId: pendingBonus.roleId,
      newPendingBonus: null,
      isBtFall: false
    };
  }

  // 非持ち越し時は8種（ハズレ, ベル, スイカ, チェリー, リプレイ, 赤7, 青7, REG）を完全均等 (各12.5%)
  const outcomes = ["hazure", "bell", "watermelon", "cherry", "replay", "red7", "blue7", "reg"];
  const picked = outcomes[Math.floor(rng() * outcomes.length)];

  if (picked === "hazure") {
    return {
      category: "hazure",
      subCategory: "pure_hazure",
      triggerLabel: "[均等] ハズレ",
      controlFlagId: "hazure",
      newPendingBonus: null,
      isBtFall: false
    };
  }

  if (smallKeys.includes(picked)) {
    const info = SPEC_CONFIG.normalSmall[picked];
    return {
      category: "small",
      subCategory: picked,
      triggerLabel: `[均等] ${info.label}`,
      controlFlagId: resolveSmallRoleId(picked),
      newPendingBonus: null,
      isBtFall: false
    };
  }

  // ボーナス3種: 当選契機も7種完全均等 (各1/7)
  const bonusInfo = buildBonusInfoByRoleId(picked);
  const trigList = SPEC_CONFIG.triggerWeights;
  const trigger = trigList[Math.floor(rng() * trigList.length)];
  const res = buildBonusDrawResult(bonusInfo, rng, trigger);
  res.triggerLabel = `[均等] ${res.triggerLabel}`;
  res.newPendingBonus.triggerLabel = res.triggerLabel;
  return res;
}

export function buildForcedDrawResult(forcedFlag, { machineState = "NORMAL", pendingBonus = null } = {}) {
  if (!forcedFlag || typeof forcedFlag !== "object") {
    return drawLeverLottery({ machineState, pendingBonus });
  }

  if (forcedFlag.mode === "basic") {
    const key = forcedFlag.key;
    if (key === "bt_fall") {
      if (machineState === "BT" && !pendingBonus) {
        return {
          category: "bt_fall",
          subCategory: "bt_fall",
          triggerLabel: "強制: BT転落(ハズレ目)",
          controlFlagId: "hazure",
          newPendingBonus: null,
          isBtFall: true
        };
      }
      if (pendingBonus) {
        return {
          category: "hazure",
          subCategory: "pending_bonus",
          triggerLabel: `強制: ボーナス成立中 (${pendingBonus.label})`,
          controlFlagId: pendingBonus.roleId,
          newPendingBonus: null,
          isBtFall: false
        };
      }
      return {
        category: "hazure",
        subCategory: "pure_hazure",
        triggerLabel: "強制: ハズレ (通常時のため非転落)",
        controlFlagId: "hazure",
        newPendingBonus: null,
        isBtFall: false
      };
    }

    if (key === "hazure") {
      if (pendingBonus) {
        return {
          category: "hazure",
          subCategory: "pending_bonus",
          triggerLabel: `強制: ボーナス成立中 (${pendingBonus.label})`,
          controlFlagId: pendingBonus.roleId,
          newPendingBonus: null,
          isBtFall: false
        };
      }
      return {
        category: "hazure",
        subCategory: "pure_hazure",
        triggerLabel: "強制: ハズレ",
        controlFlagId: "hazure",
        newPendingBonus: null,
        isBtFall: false
      };
    }

    const info = SPEC_CONFIG.normalSmall[key];
    const smallId = resolveSmallRoleId(key);
    const label = info ? info.label : key;
    if (pendingBonus) {
      return {
        category: "small",
        subCategory: key,
        triggerLabel: `強制: ${label} (成立中)`,
        controlFlagId: resolveControlFlagId([smallId, pendingBonus.roleId], "small"),
        newPendingBonus: null,
        isBtFall: false
      };
    }
    return {
      category: "small",
      subCategory: key,
      triggerLabel: `強制: ${label}`,
      controlFlagId: smallId,
      newPendingBonus: null,
      isBtFall: false
    };
  }

  if (forcedFlag.mode === "bonus_trigger") {
    const bonusInfo = buildBonusInfoByRoleId(forcedFlag.bonusRoleId || "red7");
    const trigger = SPEC_CONFIG.triggerWeights.find(t => t.id === forcedFlag.triggerId) || SPEC_CONFIG.triggerWeights[0];
    const res = buildBonusDrawResultWithTrigger(bonusInfo, trigger);
    res.triggerLabel = `強制: ${res.triggerLabel}`;
    res.newPendingBonus.triggerLabel = res.triggerLabel;
    return res;
  }

  if (forcedFlag.mode === "custom") {
    const flagId = forcedFlag.flagId || "hazure";
    const singleRole = state.rolesMaster.find(r => r.id === flagId);
    const commonFlag = state.commonFlags.find(c => c.id === flagId);
    const roles = singleRole
      ? [singleRole]
      : (commonFlag ? commonFlag.roleIds.map(id => state.rolesMaster.find(r => r.id === id)).filter(Boolean) : []);

    const labelName = singleRole ? singleRole.name : (commonFlag ? commonFlag.name : flagId);
    const bonusRole = roles.find(r => r.type === "bonus");

    if (bonusRole) {
      const bonusInfo = buildBonusInfoByRoleId(bonusRole.id);
      return {
        category: "bonus",
        subCategory: "custom",
        triggerLabel: `強制: ${labelName}`,
        controlFlagId: flagId,
        newPendingBonus: {
          kind: bonusInfo.kind,
          roleId: bonusInfo.roleId,
          label: bonusInfo.label,
          award: bonusInfo.award,
          triggerLabel: `強制: ${labelName}`
        },
        isBtFall: false
      };
    }

    if (roles.some(r => r.type === "small" || r.type === "replay")) {
      const primarySmall = roles.find(r => r.type === "small" || r.type === "replay");
      return {
        category: "small",
        subCategory: primarySmall ? primarySmall.id : "custom",
        triggerLabel: `強制: ${labelName}`,
        controlFlagId: flagId,
        newPendingBonus: null,
        isBtFall: false
      };
    }

    return {
      category: flagId === "hazure" ? "hazure" : "custom",
      subCategory: "custom",
      triggerLabel: `強制: ${labelName}`,
      controlFlagId: flagId,
      newPendingBonus: null,
      isBtFall: false
    };
  }

  return drawLeverLottery({ machineState, pendingBonus });
}

export function drawLeverLottery({ settingLevel = 6, machineState = "NORMAL", pendingBonus = null, rng = Math.random } = {}) {
  // テスト用特殊設定「設定T(均等)」かつ通常時は全役・ボーナス・契機を完全均等抽選
  if (isUniformSetting(settingLevel) && machineState === "NORMAL") {
    return drawUniformNormalLottery(pendingBonus, rng);
  }

  const smallTable = machineState === "BT" ? SPEC_CONFIG.btSmall : SPEC_CONFIG.normalSmall;
  const r = Math.floor(rng() * SPEC_DENOM);

  // 1. ボーナス持ち越し中は小役 or ボーナス単体のみ抽選（新規ボーナス・BT転落は発生しない）
  if (pendingBonus) {
    let cursor = 0;
    for (const [smallKey, info] of Object.entries(smallTable)) {
      cursor += info.weight;
      if (r < cursor) {
        const smallId = resolveSmallRoleId(smallKey);
        return {
          category: "small",
          subCategory: smallKey,
          triggerLabel: `${info.label} (成立中)`,
          controlFlagId: resolveControlFlagId([smallId, pendingBonus.roleId], "small"),
          newPendingBonus: null,
          isBtFall: false
        };
      }
    }
    return {
      category: "hazure",
      subCategory: "pending_bonus",
      triggerLabel: `ボーナス成立中 (${pendingBonus.label})`,
      controlFlagId: pendingBonus.roleId,
      newPendingBonus: null,
      isBtFall: false
    };
  }

  // 2. 小役抽選（通常時・BT中それぞれ）
  let cursor = 0;
  for (const [smallKey, info] of Object.entries(smallTable)) {
    cursor += info.weight;
    if (r < cursor) {
      return {
        category: "small",
        subCategory: smallKey,
        triggerLabel: info.label,
        controlFlagId: resolveSmallRoleId(smallKey),
        newPendingBonus: null,
        isBtFall: false
      };
    }
  }

  // 3. BT中の 1/2 抽選（継続ボーナス 3276 vs 0枚転落 3276）
  if (machineState === "BT") {
    cursor += SPEC_CONFIG.bt.continueBonusWeight;
    if (r < cursor) {
      const bonusInfo = pickBonusTypeAndRole(rng);
      return buildBonusDrawResult(bonusInfo, rng);
    }

    cursor += SPEC_CONFIG.bt.fallWeight;
    if (r < cursor) {
      return {
        category: "bt_fall",
        subCategory: "bt_fall",
        triggerLabel: "BT転落(ハズレ目)",
        controlFlagId: "hazure",
        newPendingBonus: null,
        isBtFall: true
      };
    }

    return {
      category: "hazure",
      subCategory: "pure_hazure",
      triggerLabel: "ハズレ",
      controlFlagId: "hazure",
      newPendingBonus: null,
      isBtFall: false
    };
  }

  // 4. 通常時の設定別ボーナス抽選
  const settingCfg = getSettingConfig(settingLevel);
  cursor += settingCfg.bonusWeight;
  if (r < cursor) {
    const bonusInfo = pickBonusTypeAndRole(rng);
    return buildBonusDrawResult(bonusInfo, rng);
  }

  return {
    category: "hazure",
    subCategory: "pure_hazure",
    triggerLabel: "ハズレ",
    controlFlagId: "hazure",
    newPendingBonus: null,
    isBtFall: false
  };
}
