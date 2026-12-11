import { createEmptyStopState, createInitialPlayState, PAYLINES } from "../constants.js";
import { state } from "../state.js";
import { getFlagDisplayName, toggleModal } from "../utils.js";
import {
  calculateSlideForReel,
  evaluateHitsOnStopPositions,
  canPullRoleAtStop,
  isPatternMatchedOnLine
} from "../engine.js";
import {
  SPEC_CONFIG,
  UNIFORM_SETTING_ID,
  isUniformSetting,
  drawLeverLottery,
  buildForcedDrawResult,
  getSettingConfig
} from "../spec.js";
import { saveStateToStorage } from "../storage.js";
import {
  populateFlagSelect,
  updateHudDisplay,
  renderReelGrid,
  appendLogsToModal
} from "./hud.js";

/* ---------------------------------------------------------
   レバーON実戦モード UI ＆ 進行管理
   --------------------------------------------------------- */

let handleTapReelFn = null;
let onSpecModeShownFn = null;
let pendingSpinLogs = [];
let activeStatsTab = "stats"; // "stats" | "spec"

export function setPlayModeDependencies({ handleTapReel, onSpecModeShown } = {}) {
  if (handleTapReel) handleTapReelFn = handleTapReel;
  if (onSpecModeShown) onSpecModeShownFn = onSpecModeShown;
}

export function switchAppMode(mode) {
  const nextMode = mode === "play" ? "play" : (mode === "spec" ? "spec" : "verify");
  if (state.appMode === nextMode) {
    updateModeUI();
    return;
  }

  state.appMode = nextMode;

  if (nextMode === "verify") {
    // 検証モードへ戻るとき動的複合フラグが残っていれば安全な初期値へ戻す
    if (typeof state.currentFlag === "string" && state.currentFlag.startsWith("__dyn__:")) {
      state.currentFlag = "replay";
    }
  }

  saveStateToStorage();
  updateModeUI();
  if (nextMode !== "spec") {
    populateFlagSelect();
    updateHudDisplay();
    renderReelGrid();
  }
}

export function updateModeUI() {
  const mode = state.appMode;
  const isVerify = mode === "verify";
  const isPlay = mode === "play";
  const isSpec = mode === "spec";
  const play = state.play;

  const tabVerify = document.getElementById("mode-tab-verify");
  const tabPlay = document.getElementById("mode-tab-play");
  const tabSpec = document.getElementById("mode-tab-spec");
  const verifyBar = document.getElementById("verify-controls-bar");
  const playBar = document.getElementById("play-controls-bar");
  const reelWindow = document.getElementById("hud-reel-window");
  const payoutRow = document.getElementById("hud-payout-row");
  const reelMain = document.getElementById("reel-main-area");
  const footer = document.getElementById("app-footer");
  const specArea = document.getElementById("spec-lab-area");

  if (tabVerify) {
    tabVerify.className = isVerify
      ? "py-1 rounded-lg bg-slate-800 text-white font-bold border border-slate-600 shadow-sm transition truncate"
      : "py-1 rounded-lg text-slate-400 hover:text-slate-200 font-semibold transition truncate";
  }
  if (tabPlay) {
    tabPlay.className = isPlay
      ? "py-1 rounded-lg bg-gradient-to-r from-rose-600 to-amber-600 text-white font-bold shadow-sm transition truncate"
      : "py-1 rounded-lg text-slate-400 hover:text-slate-200 font-semibold transition truncate";
  }
  if (tabSpec) {
    tabSpec.className = isSpec
      ? "py-1 rounded-lg bg-gradient-to-r from-sky-600 to-indigo-600 text-white font-bold shadow-sm transition truncate"
      : "py-1 rounded-lg text-slate-400 hover:text-slate-200 font-semibold transition truncate";
  }

  if (verifyBar) verifyBar.classList.toggle("hidden", !isVerify);
  if (playBar) playBar.classList.toggle("hidden", !isPlay);
  if (reelWindow) reelWindow.classList.toggle("hidden", isSpec);
  if (payoutRow) payoutRow.classList.toggle("hidden", isSpec);
  if (reelMain) reelMain.classList.toggle("hidden", isSpec);
  if (footer) footer.classList.toggle("hidden", isSpec);
  if (specArea) specArea.classList.toggle("hidden", !isSpec);

  if (isSpec) {
    if (onSpecModeShownFn) onSpecModeShownFn();
    return;
  }

  if (!isPlay) return;

  // 設定セレクト同期
  const settingSel = document.getElementById("play-setting-select");
  if (settingSel) {
    settingSel.value = isUniformSetting(play.setting) ? UNIFORM_SETTING_ID : String(play.setting || 6);
  }

  // 状態バッジ更新
  const stateBadge = document.getElementById("play-state-badge");
  if (stateBadge) {
    if (play.pendingBonus) {
      const btPrefix = play.machineState === "BT" ? `🔥BT${play.btChain}連 / ` : "";
      stateBadge.innerText = `${btPrefix}🎉 ${play.pendingBonus.kind}成立中`;
      stateBadge.className = "px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-400/60 truncate animate-pulse";
    } else if (play.machineState === "BT") {
      stateBadge.innerText = `🔥 BT中 ${play.btChain}連 ${play.btSetGames}G`;
      stateBadge.className = "px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-rose-600/30 text-rose-200 border border-rose-500/60 truncate";
    } else {
      stateBadge.innerText = `通常時 ${play.stats.sinceLastBonusGames}G`;
      stateBadge.className = "px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-slate-900 text-slate-300 border border-slate-700 truncate";
    }
  }

  // 内部公開トグルボタン
  const revealBtn = document.getElementById("play-reveal-btn");
  if (revealBtn) {
    revealBtn.innerText = play.revealInternal ? "👁️ 内部:ON" : "🙈 内部:OFF";
    revealBtn.className = play.revealInternal
      ? "px-2 py-1 rounded-lg text-[10px] font-bold bg-purple-600/30 text-purple-200 border border-purple-400/60 shrink-0 transition"
      : "px-2 py-1 rounded-lg text-[10px] font-bold bg-slate-900 text-slate-400 border border-slate-700 shrink-0 transition";
  }

  // レバーONボタン
  const leverBtn = document.getElementById("play-lever-btn");
  if (leverBtn) {
    const isSpinning = play.playPhase === "SPINNING";
    leverBtn.disabled = isSpinning;
    if (isSpinning) {
      leverBtn.innerText = "リール停止待ち...";
      leverBtn.className = "flex-1 py-1.5 px-3 rounded-xl text-xs font-bold bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed transition";
    } else {
      leverBtn.innerText = play.replayCharged ? "🎰 レバーON (REPLAY)" : "🎰 レバーON (3枚掛)";
      leverBtn.className = "flex-1 py-1.5 px-3 rounded-xl text-xs font-black bg-gradient-to-r from-rose-600 to-amber-500 active:scale-[0.98] text-white shadow-lg shadow-rose-950/50 transition";
    }
  }

  // 強制フラグボタン ＆ 予約バナー
  const forceBtn = document.getElementById("play-force-btn");
  if (forceBtn) {
    if (play.forcedFlag) {
      forceBtn.innerText = "🎯 強制中";
      forceBtn.className = "py-1.5 px-2 rounded-xl text-[11px] font-bold bg-purple-600/40 active:bg-purple-600/60 text-purple-100 border border-purple-400 ring-1 ring-purple-400/60 shrink-0 transition";
    } else {
      forceBtn.innerText = "🎯 強制";
      forceBtn.className = "py-1.5 px-2 rounded-xl text-[11px] font-bold bg-slate-800 active:bg-slate-700 text-purple-300 border border-purple-500/40 shrink-0 transition";
    }
  }

  const forcedBanner = document.getElementById("play-forced-banner");
  const forcedBannerText = document.getElementById("play-forced-banner-text");
  if (forcedBanner && forcedBannerText) {
    if (play.forcedFlag) {
      const modeTag = play.forcedSticky ? "連続" : "1回";
      forcedBannerText.innerText = `⚡ 強制予約(${modeTag}): ${play.forcedFlag.label}`;
      forcedBanner.classList.remove("hidden");
    } else {
      forcedBanner.classList.add("hidden");
    }
  }

  // 揃えるボタン（成立中 & 回転中のみ）
  const alignBtn = document.getElementById("play-align-btn");
  if (alignBtn) {
    const canAlign = Boolean(play.pendingBonus && play.playPhase === "SPINNING");
    alignBtn.classList.toggle("hidden", !canAlign);
  }

  // ミニ統計バー
  const miniStats = document.getElementById("play-mini-stats");
  if (miniStats) {
    const s = play.stats;
    const diff = s.totalOut - s.totalIn;
    const diffStr = diff >= 0 ? `+${diff}` : `${diff}`;
    const diffColor = diff > 0 ? "text-emerald-300" : diff < 0 ? "text-rose-300" : "text-slate-300";
    const rtp = s.totalIn > 0 ? ((s.totalOut / s.totalIn) * 100).toFixed(1) : "--.-";
    miniStats.innerHTML = `
      <span>総:<b class="text-white">${s.totalGames}G</b></span>
      <span>初:<b class="text-white">${s.firstHits}</b></span>
      <span>BIG:<b class="text-rose-300">${s.bigCount}</b>/REG:<b class="text-sky-300">${s.regCount}</b></span>
      <span>差枚:<b class="${diffColor}">${diffStr}</b>(${rtp}%)</span>
    `;
  }

  // 内部フラグ公開バナー
  const banner = document.getElementById("play-internal-banner");
  if (banner) {
    if (play.revealInternal && play.currentDraw) {
      const flagLabel = getFlagDisplayName(play.currentDraw.controlFlagId);
      const fallNote = play.currentDraw.isBtFall ? " [⚠️BT転落フラグ]" : "";
      const pendNote = play.pendingBonus ? ` / 成立:${play.pendingBonus.label}` : "";
      banner.innerText = `内部: ${play.currentDraw.triggerLabel} → ${flagLabel}${fallNote}${pendNote}`;
      banner.classList.remove("hidden");
    } else {
      banner.classList.add("hidden");
    }
  }
}

export function onPlaySettingChanged() {
  const sel = document.getElementById("play-setting-select");
  if (!sel) return;
  if (sel.value === UNIFORM_SETTING_ID) {
    state.play.setting = UNIFORM_SETTING_ID;
  } else {
    state.play.setting = Math.max(1, Math.min(6, parseInt(sel.value, 10) || 6));
  }
  saveStateToStorage();
  updateModeUI();
}

export function togglePlayReveal() {
  state.play.revealInternal = !state.play.revealInternal;
  saveStateToStorage();
  updateModeUI();
  renderReelGrid();
}

export function triggerLeverOn() {
  if (state.appMode !== "play") return;
  const play = state.play;
  if (play.playPhase === "SPINNING") return;

  // リプレイ再遊技処理（機械割は全G 3IN、リプレイ時は3OUT相当）
  if (play.replayCharged) {
    play.stats.totalIn += 3;
    play.stats.totalOut += 3;
    play.replayCharged = false;
  } else {
    play.stats.totalIn += 3;
  }

  // ゲーム数カウント
  play.stats.totalGames += 1;
  play.stats.sinceLastBonusGames += 1;
  if (play.machineState === "BT") {
    play.stats.btGames += 1;
    play.btSetGames += 1;
  } else {
    play.stats.normalGames += 1;
  }

  // 強制フラグ優先判定、無ければ通常65536分母抽選（設定T時は通常時全役均等）
  let draw;
  if (play.forcedFlag) {
    draw = buildForcedDrawResult(play.forcedFlag, {
      machineState: play.machineState,
      pendingBonus: play.pendingBonus
    });
    if (!play.forcedSticky) {
      play.forcedFlag = null;
    }
  } else {
    draw = drawLeverLottery({
      settingLevel: play.setting,
      machineState: play.machineState,
      pendingBonus: play.pendingBonus
    });
  }

  if (draw.newPendingBonus) {
    play.pendingBonus = draw.newPendingBonus;
  }

  play.currentDraw = draw;
  state.currentFlag = draw.controlFlagId;

  // リールを回転中へ初期化
  state.firstStoppedReel = null;
  state.reelStopState = createEmptyStopState();
  play.playPhase = "SPINNING";
  play.lastGameSummary = null;
  pendingSpinLogs = [];

  const logBox = document.getElementById("sim-log-box");
  if (logBox) {
    logBox.innerHTML = play.revealInternal
      ? `<div class="text-slate-500 italic">レバーON！各リールをタップして停止してください。</div>`
      : `<div class="text-slate-500 italic">回転中... 第3停止完了後に制御ログが表示されます（内部公開OFF）。</div>`;
  }

  saveStateToStorage();
  updateModeUI();
  updateHudDisplay();
  renderReelGrid();
}

export function recordSpinLog(reelIndex, logs) {
  if (state.play.revealInternal) {
    appendLogsToModal(reelIndex, logs);
  } else {
    pendingSpinLogs.push({ reelIndex, logs });
  }
}

export function settlePlayGame() {
  const play = state.play;
  if (play.playPhase === "RESULT") return;
  play.playPhase = "RESULT";

  // 保留していた制御ログをまとめて出力
  if (pendingSpinLogs.length > 0) {
    pendingSpinLogs.forEach(item => appendLogsToModal(item.reelIndex, item.logs));
    pendingSpinLogs = [];
  }

  const stopPositions = state.reelStopState.map(s => s.stopPos);
  const hits = evaluateHitsOnStopPositions(stopPositions, state.firstStoppedReel);

  // 1. ボーナス入賞判定（成立中かつボーナス役が入賞）
  const bonusHit = play.pendingBonus
    ? (hits.find(h => h.role.id === play.pendingBonus.roleId) || hits.find(h => h.role.type === "bonus"))
    : null;

  if (play.pendingBonus && bonusHit) {
    const kind = bonusHit.role.id === play.pendingBonus.roleId
      ? play.pendingBonus.kind
      : (bonusHit.role.payout >= 15 ? "BIG" : "REG");
    const award = kind === "BIG" ? SPEC_CONFIG.bonusAwards.BIG : SPEC_CONFIG.bonusAwards.REG;
    const roleName = bonusHit.role.name || play.pendingBonus.label;
    const wasBt = play.machineState === "BT";

    play.stats.totalOut += award;
    if (kind === "BIG") play.stats.bigCount += 1;
    else play.stats.regCount += 1;

    if (wasBt) {
      play.stats.btWinCount += 1;
      play.btChain += 1;
      play.btSetGames = 0;
      play.btTotalCoins += award;
    } else {
      play.stats.firstHits += 1;
      play.machineState = "BT";
      play.btChain = 1;
      play.btSetGames = 0;
      play.btTotalCoins = award;
    }

    if (play.btChain > play.stats.maxBtChain) {
      play.stats.maxBtChain = play.btChain;
    }

    play.stats.history.unshift({
      type: wasBt ? "bt_cont" : "bt_start",
      label: roleName,
      kind,
      award,
      games: play.stats.sinceLastBonusGames,
      btChain: play.btChain,
      trigger: play.pendingBonus.triggerLabel,
      gameNo: play.stats.totalGames
    });
    if (play.stats.history.length > 30) play.stats.history.length = 30;

    play.lastGameSummary = {
      kind: wasBt ? "bt_cont" : "bt_start",
      badgeText: wasBt
        ? `🔥 BT継続(${play.btChain}連) ${roleName} +${award}枚`
        : `🎉 ${roleName} +${award}枚 → BT突入！`,
      coinsText: `+${award} 枚`
    };

    play.pendingBonus = null;
    play.stats.sinceLastBonusGames = 0;
    updateModeUI();
    return;
  }

  // 2. BT転落判定（BT中・転落フラグ成立・ボーナス持ち越しなし）
  if (play.machineState === "BT" && play.currentDraw?.isBtFall && !play.pendingBonus) {
    play.stats.btFallCount += 1;
    const endedChain = play.btChain;
    const endedCoins = play.btTotalCoins;
    const endedGames = play.btSetGames;

    play.stats.history.unshift({
      type: "bt_end",
      label: "BT終了 (0枚転落)",
      btChain: endedChain,
      totalCoins: endedCoins,
      games: endedGames,
      gameNo: play.stats.totalGames
    });
    if (play.stats.history.length > 30) play.stats.history.length = 30;

    play.machineState = "NORMAL";
    play.btChain = 0;
    play.btSetGames = 0;
    play.btTotalCoins = 0;

    play.lastGameSummary = {
      kind: "bt_end",
      badgeText: `💨 BT終了 (0枚転落) — ${endedChain}連 / +${endedCoins}枚`,
      coinsText: "0 枚"
    };
    updateModeUI();
    return;
  }

  // 3. 小役・リプレイ・ハズレ・ボーナス持ち越し
  const nonBonusHits = hits.filter(h => h.role.type !== "bonus");
  const hasReplay = nonBonusHits.some(h => h.role.type === "replay");
  const payout = Math.min(15, nonBonusHits.reduce((sum, h) => sum + (h.role.type === "replay" ? 0 : h.role.payout), 0));

  if (payout > 0) {
    play.stats.totalOut += payout;
  }
  if (hasReplay) {
    play.replayCharged = true;
  }

  const bestHit = [...nonBonusHits].sort((a, b) => b.role.payout - a.role.payout)[0];

  if (play.pendingBonus) {
    const hitNote = bestHit ? `${bestHit.role.name} / ` : "";
    play.lastGameSummary = {
      kind: "bonus",
      badgeText: `🔥 ${hitNote}ボーナス成立中！(次G狙おう)`,
      coinsText: hasReplay ? "REPLAY" : `${payout} 枚`
    };
  } else if (bestHit) {
    const subTag = bestHit.isSub ? "(代用)" : "";
    play.lastGameSummary = {
      kind: "hit",
      badgeText: `${bestHit.role.name}${subTag} [${bestHit.line.name}]`,
      coinsText: hasReplay ? "REPLAY" : `${payout} 枚`
    };
  } else {
    play.lastGameSummary = {
      kind: "normal",
      badgeText: "ハズレ (入賞なし)",
      coinsText: "0 枚"
    };
  }

  updateModeUI();
}

function searchSequenceByOrder(targetRole, orderedReels, currentStops, firstReel, missPolicy) {
  if (orderedReels.length === 0) {
    const posArr = currentStops.map(s => s.stopPos);
    return PAYLINES.some(line => isPatternMatchedOnLine(targetRole.pattern, posArr, line)) ? [] : null;
  }

  const [r, ...restReels] = orderedReels;
  const isAllUnstopped = currentStops.every(s => !s.stopped);
  const effFirst = isAllUnstopped ? r : firstReel;
  const seenStopPos = new Set();

  for (let pushPos = 0; pushPos < 21; pushPos++) {
    const res = calculateSlideForReel(r, pushPos, state.currentFlag, currentStops, missPolicy);
    if (seenStopPos.has(res.stopPos)) continue;
    seenStopPos.add(res.stopPos);

    if (!canPullRoleAtStop(targetRole, r, res.stopPos, currentStops, effFirst, false, null)) {
      continue;
    }

    const nextStops = currentStops.map((s, idx) =>
      idx === r ? { stopped: true, pushPos, stopPos: res.stopPos, slide: res.slide } : s
    );

    if (restReels.length === 0) {
      const posArr = nextStops.map(s => s.stopPos);
      if (PAYLINES.some(line => isPatternMatchedOnLine(targetRole.pattern, posArr, line))) {
        return [{ reelIndex: r, pushPos }];
      }
    } else {
      const rest = searchSequenceByOrder(targetRole, restReels, nextStops, effFirst, missPolicy);
      if (rest !== null) {
        return [{ reelIndex: r, pushPos }, ...rest];
      }
    }
  }

  return null;
}

export function findWinningPushSequence(targetRole, currentStops, firstReel, missPolicy) {
  const unstoppedReels = [0, 1, 2].filter(r => !currentStops[r].stopped);
  if (unstoppedReels.length === 0) return null;

  // 順押し（昇順）を最優先で探索
  const direct = searchSequenceByOrder(targetRole, unstoppedReels, currentStops, firstReel, missPolicy);
  if (direct) return direct;

  // 2〜3リール未停止で順押しに解が無い場合は他の押し順も探索
  if (unstoppedReels.length === 2) {
    return searchSequenceByOrder(targetRole, [unstoppedReels[1], unstoppedReels[0]], currentStops, firstReel, missPolicy);
  }
  if (unstoppedReels.length === 3) {
    const altOrders = [
      [0, 2, 1],
      [1, 0, 2],
      [1, 2, 0],
      [2, 0, 1],
      [2, 1, 0]
    ];
    for (const order of altOrders) {
      const seq = searchSequenceByOrder(targetRole, order, currentStops, firstReel, missPolicy);
      if (seq) return seq;
    }
  }

  return null;
}

export function autoAlignPendingBonus() {
  if (state.appMode !== "play") return;
  const play = state.play;
  if (play.playPhase !== "SPINNING" || !play.pendingBonus || !handleTapReelFn) return;

  const targetRole = state.rolesMaster.find(r => r.id === play.pendingBonus.roleId);
  const missPolicy = document.getElementById("sim-miss-policy")?.value || "min";

  if (targetRole) {
    const sequence = findWinningPushSequence(targetRole, state.reelStopState, state.firstStoppedReel, missPolicy);
    if (sequence && sequence.length > 0) {
      sequence.forEach(step => handleTapReelFn(step.reelIndex, step.pushPos));
      return;
    }
  }

  // 揃えられる手順が見つからない場合（例：小役優先Gや既停止位置で取りこぼし確定時）は未停止リールを自動停止
  for (let r = 0; r < 3; r++) {
    if (!state.reelStopState[r].stopped) {
      handleTapReelFn(r, Math.floor(Math.random() * 21));
    }
  }
}

export function openPlayStatsModal() {
  renderPlayStatsModal();
  switchPlayStatsTab(activeStatsTab);
  toggleModal("modal-play-stats");
}

export function switchPlayStatsTab(tab) {
  activeStatsTab = tab === "spec" ? "spec" : "stats";
  const tabStats = document.getElementById("play-modal-tab-stats");
  const tabSpec = document.getElementById("play-modal-tab-spec");
  const viewStats = document.getElementById("play-modal-view-stats");
  const viewSpec = document.getElementById("play-modal-view-spec");

  if (activeStatsTab === "spec") {
    if (tabStats) tabStats.className = "py-1.5 rounded-lg bg-slate-900 text-slate-400 border border-slate-800 transition";
    if (tabSpec) tabSpec.className = "py-1.5 rounded-lg bg-rose-600 text-white transition";
    if (viewStats) viewStats.classList.add("hidden");
    if (viewSpec) viewSpec.classList.remove("hidden");
  } else {
    if (tabStats) tabStats.className = "py-1.5 rounded-lg bg-rose-600 text-white transition";
    if (tabSpec) tabSpec.className = "py-1.5 rounded-lg bg-slate-900 text-slate-400 border border-slate-800 transition";
    if (viewStats) viewStats.classList.remove("hidden");
    if (viewSpec) viewSpec.classList.add("hidden");
  }
}

export function renderPlayStatsModal() {
  const statsContainer = document.getElementById("play-stats-content");
  const specContainer = document.getElementById("play-spec-content");
  const s = state.play.stats;

  if (statsContainer) {
    const diff = s.totalOut - s.totalIn;
    const diffStr = diff >= 0 ? `+${diff}` : `${diff}`;
    const diffColor = diff > 0 ? "text-emerald-300" : diff < 0 ? "text-rose-300" : "text-slate-200";
    const rtp = s.totalIn > 0 ? `${((s.totalOut / s.totalIn) * 100).toFixed(1)}%` : "--.-%";
    const totalBonuses = s.bigCount + s.regCount;
    const combinedProb = totalBonuses > 0 ? `1/${(s.totalGames / totalBonuses).toFixed(1)}` : "---";
    const firstHitProb = s.firstHits > 0 ? `1/${(s.normalGames / s.firstHits).toFixed(1)}` : "---";
    const btResolved = s.btWinCount + s.btFallCount;
    const btContRate = btResolved > 0 ? `${((s.btWinCount / btResolved) * 100).toFixed(1)}%` : "--.-%";
    const avgBtStay = btResolved > 0 ? `${(s.btGames / btResolved).toFixed(1)}G` : "--.-G";
    const isUniform = isUniformSetting(state.play.setting);
    const cfg = isUniform ? null : getSettingConfig(state.play.setting);
    const settingLabelHtml = isUniform
      ? `設定T(均等) <span class="text-purple-300">(テスト用)</span>`
      : `設定${cfg.level} <span class="text-amber-300">(${cfg.simRtp}%)</span>`;

    const historyHtml = s.history.length === 0
      ? `<div class="text-slate-500 italic text-center py-4">まだ当選・BT履歴はありません</div>`
      : s.history.map(item => {
          if (item.type === "bt_end") {
            return `
              <div class="flex items-center justify-between p-2 rounded-lg bg-slate-900/70 border border-slate-800 text-[11px]">
                <span class="text-slate-300 font-bold">💨 BT終了 (${item.btChain}連)</span>
                <span class="text-slate-400 font-mono">計+${item.totalCoins}枚 (${item.gameNo}G)</span>
              </div>
            `;
          }
          const badgeCls = item.type === "bt_cont"
            ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
            : "bg-rose-500/20 text-rose-300 border-rose-500/40";
          const tag = item.type === "bt_cont" ? `BT${item.btChain}連` : "初当り";
          return `
            <div class="flex items-center justify-between p-2 rounded-lg bg-slate-900 border border-slate-800 text-[11px] gap-2">
              <div class="flex items-center gap-1.5 min-w-0">
                <span class="px-1.5 py-0.5 rounded border text-[9px] font-bold shrink-0 ${badgeCls}">${tag}</span>
                <span class="text-white font-bold truncate">${item.label}</span>
                <span class="text-[10px] text-slate-400 shrink-0">(${item.trigger})</span>
              </div>
              <span class="text-amber-300 font-mono font-bold shrink-0">+${item.award}枚 (${item.games}G)</span>
            </div>
          `;
        }).join("");

    statsContainer.innerHTML = `
      <div class="grid grid-cols-2 gap-2 text-xs">
        <div class="p-2.5 bg-slate-900 rounded-xl border border-slate-800">
          <div class="text-[10px] text-slate-400">設定 / 理論機械割</div>
          <div class="font-mono font-bold text-white mt-0.5">${settingLabelHtml}</div>
        </div>
        <div class="p-2.5 bg-slate-900 rounded-xl border border-slate-800">
          <div class="text-[10px] text-slate-400">実測差枚 / 機械割</div>
          <div class="font-mono font-bold ${diffColor} mt-0.5">${diffStr}枚 <span class="text-slate-300">(${rtp})</span></div>
        </div>
        <div class="p-2.5 bg-slate-900 rounded-xl border border-slate-800">
          <div class="text-[10px] text-slate-400">総G数 (通常 / BT)</div>
          <div class="font-mono font-bold text-white mt-0.5">${s.totalGames}G <span class="text-[10px] text-slate-400">(${s.normalGames} / ${s.btGames})</span></div>
        </div>
        <div class="p-2.5 bg-slate-900 rounded-xl border border-slate-800">
          <div class="text-[10px] text-slate-400">初当たり / 総合算</div>
          <div class="font-mono font-bold text-white mt-0.5">${s.firstHits}回 (${firstHitProb}) / ${combinedProb}</div>
        </div>
        <div class="p-2.5 bg-slate-900 rounded-xl border border-slate-800">
          <div class="text-[10px] text-slate-400">BIG (200枚) / REG (100枚)</div>
          <div class="font-mono font-bold mt-0.5"><span class="text-rose-300">${s.bigCount}</span> / <span class="text-sky-300">${s.regCount}</span></div>
        </div>
        <div class="p-2.5 bg-slate-900 rounded-xl border border-slate-800">
          <div class="text-[10px] text-slate-400">BT継続率 / 平均滞在 / 最大連</div>
          <div class="font-mono font-bold text-amber-300 mt-0.5">${btContRate} / ${avgBtStay} / ${s.maxBtChain}連</div>
        </div>
      </div>

      <div class="pt-2">
        <div class="flex items-center justify-between mb-1.5">
          <h4 class="text-[11px] font-bold text-slate-300">当選・BT履歴 (最新30件)</h4>
          <button onclick="resetPlayStats()" class="px-2 py-0.5 rounded bg-slate-800 active:bg-slate-700 text-[10px] text-rose-300 font-bold border border-rose-500/30">
            実戦データ初期化
          </button>
        </div>
        <div class="space-y-1.5">${historyHtml}</div>
      </div>
    `;
  }

  if (specContainer) {
    const settingRows = SPEC_CONFIG.settings.map(row => {
      const isCur = !isUniformSetting(state.play.setting) && row.level === state.play.setting;
      return `
        <tr class="${isCur ? "bg-rose-950/40 text-white font-bold" : "text-slate-300"}">
          <td class="py-1.5 px-2 text-center">設定${row.level}</td>
          <td class="py-1.5 px-1.5 text-center">${row.approxCombined}</td>
          <td class="py-1.5 px-1.5 text-center text-rose-300">${row.approxBig}</td>
          <td class="py-1.5 px-1.5 text-center text-sky-300">${row.approxReg}</td>
          <td class="py-1.5 px-2 text-right text-amber-300">${row.simRtp.toFixed(1)}%</td>
        </tr>
      `;
    }).join("");

    specContainer.innerHTML = `
      <div class="p-2.5 bg-slate-900 rounded-xl border border-slate-800 space-y-1 text-[11px]">
        <div class="font-bold text-rose-300">🎰 ${SPEC_CONFIG.name}</div>
        <div class="text-slate-300 leading-relaxed">
          ・BIG <b>200枚</b> / REG <b>100枚</b>（比率 <b>1:1</b>）<br>
          ・全ボーナスで <b>100% BT突入</b> / 継続率 <b>50.0% (1/2)</b><br>
          ・BT中: 継続 <b>1/20</b> ＋ 0枚転落(ハズレ目一部) <b>1/20</b> ＝ 平均滞在 <b>10.0G</b><br>
          ・BT中は全小役が約 <b>1.94倍</b> にアップし <b>現状維持 (±0枚/G)</b>
        </div>
      </div>

      <div>
        <h4 class="text-[11px] font-bold text-slate-300 mb-1.5">設定1〜6 確率・機械割 (65536分母)</h4>
        <div class="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
          <table class="w-full text-[10px] font-mono border-collapse">
            <thead>
              <tr class="text-slate-400 border-b border-slate-800 bg-slate-950/60">
                <th class="py-1.5 px-2">設定</th>
                <th class="py-1.5 px-1.5">初当合算</th>
                <th class="py-1.5 px-1.5">BIG</th>
                <th class="py-1.5 px-1.5">REG</th>
                <th class="py-1.5 px-2 text-right">機械割</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800/60">${settingRows}</tbody>
          </table>
        </div>
      </div>

      <div>
        <h4 class="text-[11px] font-bold text-slate-300 mb-1.5">小役確率比較 (通常時 vs BT中)</h4>
        <div class="overflow-x-auto rounded-xl border border-slate-800 bg-slate-900">
          <table class="w-full text-[10px] font-mono border-collapse">
            <thead>
              <tr class="text-slate-400 border-b border-slate-800 bg-slate-950/60">
                <th class="py-1.5 px-2 text-left">役</th>
                <th class="py-1.5 px-2 text-center">通常時</th>
                <th class="py-1.5 px-2 text-center">BT中 (現状維持)</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-800/60 text-slate-300">
              <tr><td class="py-1 px-2">ベル (8枚)</td><td class="py-1 px-2 text-center">1/8.00</td><td class="py-1 px-2 text-center text-amber-300">1/4.12</td></tr>
              <tr><td class="py-1 px-2">スイカ (5枚)</td><td class="py-1 px-2 text-center">1/60.01</td><td class="py-1 px-2 text-center text-emerald-300">1/30.90</td></tr>
              <tr><td class="py-1 px-2">チェリー (2枚)</td><td class="py-1 px-2 text-center">1/40.01</td><td class="py-1 px-2 text-center text-pink-300">1/20.60</td></tr>
              <tr><td class="py-1 px-2">リプレイ</td><td class="py-1 px-2 text-center">1/7.30</td><td class="py-1 px-2 text-center text-cyan-300">1/3.76</td></tr>
              <tr><td class="py-1 px-2">ベース</td><td class="py-1 px-2 text-center">34.4G/50枚</td><td class="py-1 px-2 text-center text-white font-bold">±0.00枚/G</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="p-2.5 bg-slate-900 rounded-xl border border-slate-800 text-[10px] font-mono text-slate-300">
        <div class="font-bold text-slate-200 mb-1">ボーナス当選契機内訳（通常・BT共通）</div>
        <div>リーチ目1枚役 <b>60%</b> / 単独 <b>15%</b> / ベル・ハズレ目・チェリー・スイカ・リプレイ 各 <b>5%</b></div>
      </div>
    `;
  }
}

export function resetPlayStats() {
  const prevSetting = state.play.setting;
  const prevReveal = state.play.revealInternal;
  const prevSticky = state.play.forcedSticky;
  const prevAutoLever = state.play.forcedAutoLever;
  state.play = createInitialPlayState();
  state.play.setting = prevSetting;
  state.play.revealInternal = prevReveal;
  state.play.forcedSticky = prevSticky;
  state.play.forcedAutoLever = prevAutoLever;
  state.firstStoppedReel = null;
  state.reelStopState = createEmptyStopState();
  pendingSpinLogs = [];

  saveStateToStorage();
  updateModeUI();
  updateHudDisplay();
  renderReelGrid();
  renderPlayStatsModal();
}

/* ---------------------------------------------------------
   強制フラグ選択モーダル (実戦テスト用)
   --------------------------------------------------------- */

let selectedForceBonusRoleId = "red7";

export function openForceFlagModal() {
  renderForceFlagModal();
  toggleModal("modal-force-flag");
}

export function renderForceFlagModal() {
  const play = state.play;

  const stickyBtn = document.getElementById("force-sticky-btn");
  if (stickyBtn) {
    stickyBtn.innerText = play.forcedSticky ? "🔁 連続固定: ON" : "🔁 連続固定: OFF";
    stickyBtn.className = play.forcedSticky
      ? "py-1.5 px-2 rounded-lg bg-purple-600/40 text-purple-100 border border-purple-400 transition"
      : "py-1.5 px-2 rounded-lg bg-slate-900 text-slate-300 border border-slate-700 transition";
  }

  const autoBtn = document.getElementById("force-autolever-btn");
  if (autoBtn) {
    autoBtn.innerText = play.forcedAutoLever ? "⚡ 選択でレバーON" : "⏸ 次レバー予約のみ";
    autoBtn.className = play.forcedAutoLever
      ? "py-1.5 px-2 rounded-lg bg-emerald-600/30 text-emerald-200 border border-emerald-500/50 transition"
      : "py-1.5 px-2 rounded-lg bg-slate-900 text-slate-300 border border-slate-700 transition";
  }

  const statusEl = document.getElementById("force-current-status");
  if (statusEl) {
    if (play.forcedFlag) {
      const modeTag = play.forcedSticky ? "連続固定" : "次の1回のみ";
      statusEl.innerHTML = `<span class="text-purple-200 font-bold">予約中 (${modeTag}): ${play.forcedFlag.label}</span>`;
      statusEl.className = "p-2 rounded-lg bg-purple-950/60 border border-purple-500/50 text-[10px] font-mono";
    } else {
      statusEl.innerText = "現在の強制設定: なし（通常抽選）";
      statusEl.className = "p-2 rounded-lg bg-slate-900 border border-slate-800 text-[10px] font-mono text-slate-400";
    }
  }

  [
    { id: "red7", elId: "force-bonus-red7", activeCls: "py-1.5 rounded-lg bg-rose-600 text-white border border-rose-400 transition", idleCls: "py-1.5 rounded-lg bg-slate-900 text-rose-300 border border-slate-700 transition" },
    { id: "blue7", elId: "force-bonus-blue7", activeCls: "py-1.5 rounded-lg bg-sky-600 text-white border border-sky-400 transition", idleCls: "py-1.5 rounded-lg bg-slate-900 text-sky-300 border border-slate-700 transition" },
    { id: "reg", elId: "force-bonus-reg", activeCls: "py-1.5 rounded-lg bg-zinc-700 text-white border border-zinc-400 transition", idleCls: "py-1.5 rounded-lg bg-slate-900 text-zinc-200 border border-slate-700 transition" }
  ].forEach(item => {
    const el = document.getElementById(item.elId);
    if (!el) return;
    el.className = selectedForceBonusRoleId === item.id ? item.activeCls : item.idleCls;
  });

  const customList = document.getElementById("force-custom-list");
  if (customList) {
    const roleBtns = state.rolesMaster.map(r => {
      const escaped = r.id.replace(/'/g, "\\'");
      return `
        <button onclick="applyForceCustomFlag('${escaped}')" class="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-900 active:bg-slate-800 border border-slate-800 flex items-center justify-between gap-2">
          <span class="font-bold text-slate-200 truncate">${r.name}</span>
          <span class="text-[10px] font-mono text-slate-400 shrink-0">${r.pattern.join("-")}</span>
        </button>
      `;
    }).join("");

    const commonBtns = state.commonFlags.map(cf => {
      const escaped = cf.id.replace(/'/g, "\\'");
      return `
        <button onclick="applyForceCustomFlag('${escaped}')" class="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-900 active:bg-slate-800 border border-purple-500/30 flex items-center justify-between gap-2">
          <span class="font-bold text-purple-200 truncate">🔀 ${cf.name}</span>
          <span class="text-[10px] font-mono text-purple-300 shrink-0">重複</span>
        </button>
      `;
    }).join("");

    customList.innerHTML = roleBtns + commonBtns;
  }
}

export function selectForceBonusTarget(roleId) {
  selectedForceBonusRoleId = roleId;
  renderForceFlagModal();
}

export function toggleForceSticky() {
  state.play.forcedSticky = !state.play.forcedSticky;
  saveStateToStorage();
  updateModeUI();
  renderForceFlagModal();
}

export function toggleForceAutoLever() {
  state.play.forcedAutoLever = !state.play.forcedAutoLever;
  saveStateToStorage();
  renderForceFlagModal();
}

function commitForcedFlag(forcedObj) {
  state.play.forcedFlag = forcedObj;
  saveStateToStorage();

  const modalEl = document.getElementById("modal-force-flag");
  if (modalEl) modalEl.classList.add("hidden");

  if (state.play.forcedAutoLever && state.play.playPhase !== "SPINNING") {
    triggerLeverOn();
  } else {
    updateModeUI();
  }
}

export function applyForceBasicFlag(key) {
  const labels = {
    hazure: "ハズレ",
    bell: "ベル",
    watermelon: "スイカ",
    cherry: "チェリー",
    replay: "リプレイ",
    bt_fall: "BT転落(0枚)"
  };
  commitForcedFlag({
    mode: "basic",
    key,
    label: labels[key] || key
  });
}

export function applyForceBonusTrigger(triggerId) {
  const bonusLabels = {
    red7: "赤7 BIG",
    blue7: "青7 BIG",
    reg: "黒BAR REG"
  };
  const trig = SPEC_CONFIG.triggerWeights.find(t => t.id === triggerId);
  const bonusName = bonusLabels[selectedForceBonusRoleId] || selectedForceBonusRoleId;
  const trigName = trig ? trig.label : triggerId;
  commitForcedFlag({
    mode: "bonus_trigger",
    bonusRoleId: selectedForceBonusRoleId,
    triggerId,
    label: `${bonusName} (${trigName})`
  });
}

export function applyForceCustomFlag(flagId) {
  const label = getFlagDisplayName(flagId);
  commitForcedFlag({
    mode: "custom",
    flagId,
    label
  });
}

export function clearForcedFlag() {
  state.play.forcedFlag = null;
  saveStateToStorage();
  updateModeUI();
  renderForceFlagModal();
}
