import { createEmptyStopState } from "../constants.js";
import { state } from "../state.js";
import { calculateSlideForReel } from "../engine.js";
import { saveStateToStorage } from "../storage.js";
import { updateHudDisplay, renderReelGrid, appendLogsToModal } from "./hud.js";

/* ---------------------------------------------------------
   インタラクション制御（タップ停止・リセット・フラグ切替）
   --------------------------------------------------------- */

let playModeHooks = {
  onGameSettled: null,
  onSpinLog: null,
  triggerLeverOn: null
};

export function setPlayModeHooks(hooks) {
  playModeHooks = { ...playModeHooks, ...hooks };
}

export function handleTapReel(reelIndex, pushPos) {
  const isPlay = state.appMode === "play";
  if (isPlay) {
    if (state.play.playPhase !== "SPINNING") return;
    if (state.reelStopState[reelIndex].stopped) return;
  }

  const missPolicy = document.getElementById("sim-miss-policy").value;

  // すでにそのリールが停止済みの場合は、再押下として一度解除して判定（検証モード時）
  const tempStops = state.reelStopState.map((st, idx) =>
    idx === reelIndex ? { stopped: false, pushPos: null, stopPos: null, slide: 0 } : st
  );

  // 全リール未停止状態からの押下であれば第1停止リールとして記録
  if (tempStops.every(s => !s.stopped)) {
    state.firstStoppedReel = reelIndex;
  }

  const result = calculateSlideForReel(reelIndex, pushPos, state.currentFlag, tempStops, missPolicy);

  state.reelStopState[reelIndex] = {
    stopped: true,
    pushPos: pushPos,
    stopPos: result.stopPos,
    slide: result.slide
  };

  if (isPlay) {
    if (playModeHooks.onSpinLog) {
      playModeHooks.onSpinLog(reelIndex, result.logs);
    }
    if (state.reelStopState.every(s => s.stopped) && playModeHooks.onGameSettled) {
      playModeHooks.onGameSettled();
    }
  } else {
    appendLogsToModal(reelIndex, result.logs);
  }

  saveStateToStorage();
  updateHudDisplay();
  renderReelGrid();
}

export function clearSingleReel(reelIndex) {
  if (state.appMode === "play") return;
  state.reelStopState[reelIndex] = { stopped: false, pushPos: null, stopPos: null, slide: 0 };
  if (state.reelStopState.every(s => !s.stopped)) {
    state.firstStoppedReel = null;
  }
  saveStateToStorage();
  updateHudDisplay();
  renderReelGrid();
}

export function resetReelTest() {
  state.firstStoppedReel = null;
  state.reelStopState = createEmptyStopState();
  const box = document.getElementById("sim-log-box");
  if (box) {
    box.innerHTML = `<div class="text-slate-500 italic">リセットしました。任意のコマをタップしてください。</div>`;
  }
  saveStateToStorage();
  updateHudDisplay();
  renderReelGrid();
}

export function autoStopAll() {
  if (state.appMode === "play" && state.play.playPhase !== "SPINNING") {
    if (playModeHooks.triggerLeverOn) {
      playModeHooks.triggerLeverOn();
    }
  }
  for (let r = 0; r < 3; r++) {
    if (!state.reelStopState[r].stopped) {
      const randPos = Math.floor(Math.random() * 21);
      handleTapReel(r, randPos);
    }
  }
}

export function onFlagChanged() {
  state.currentFlag = document.getElementById("sim-flag-select").value;
  resetReelTest();
}

export function onPolicyChanged() {
  saveStateToStorage();
  renderReelGrid();
}
