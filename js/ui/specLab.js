import { getSettingConfig } from "../spec.js";
import {
  createFastPlaySession,
  runFastPlayUntil,
  simulateOneDay,
  simulateSettingBatch
} from "../specSim.js";

/* ---------------------------------------------------------
   📈 スペック検証専用画面 UIコントローラ
   --------------------------------------------------------- */

let activeSubTab = "fast"; // "fast" | "day" | "batch"
let selectedSetting = 6;
let fastSession = createFastPlaySession(selectedSetting);
let lastDayResult = null;
let batchResults = [];
let isBatchRunning = false;

function formatSigned(num) {
  const rounded = Math.round(num);
  return rounded >= 0 ? `+${rounded.toLocaleString()}` : rounded.toLocaleString();
}

export function initSpecLabUI() {
  const sel = document.getElementById("spec-lab-setting");
  if (sel) sel.value = String(selectedSetting);
  updateSpecSummaryCard();
  updateSubTabButtons();
  renderSpecLab();
}

export function switchSpecLabSubTab(subTab) {
  if (subTab === "day" || subTab === "batch" || subTab === "fast") {
    activeSubTab = subTab;
  }
  updateSubTabButtons();
  renderSpecLab();
}

function updateSubTabButtons() {
  const tabs = [
    { key: "fast", id: "spec-subtab-fast" },
    { key: "day", id: "spec-subtab-day" },
    { key: "batch", id: "spec-subtab-batch" }
  ];
  tabs.forEach(t => {
    const btn = document.getElementById(t.id);
    if (!btn) return;
    btn.className = activeSubTab === t.key
      ? "py-1.5 rounded-lg bg-rose-600 text-white font-bold shadow-sm transition"
      : "py-1.5 rounded-lg bg-slate-900 text-slate-400 border border-slate-800 font-semibold transition";
  });

  const viewFast = document.getElementById("spec-view-fast");
  const viewDay = document.getElementById("spec-view-day");
  const viewBatch = document.getElementById("spec-view-batch");
  if (viewFast) viewFast.classList.toggle("hidden", activeSubTab !== "fast");
  if (viewDay) viewDay.classList.toggle("hidden", activeSubTab !== "day");
  if (viewBatch) viewBatch.classList.toggle("hidden", activeSubTab !== "batch");
}

function updateSpecSummaryCard() {
  const card = document.getElementById("spec-lab-spec-summary");
  if (!card) return;
  const cfg = getSettingConfig(selectedSetting);
  card.innerHTML = `
    <div class="flex items-center justify-between gap-2 text-[10px] font-mono">
      <span class="text-amber-300 font-bold">設定${cfg.level}: 合算 ${cfg.approxCombined} (BIG/REG ${cfg.approxBig})</span>
      <span class="text-emerald-300 font-bold">理論割 ${cfg.simRtp.toFixed(1)}%</span>
    </div>
    <div class="text-[9px] font-mono text-slate-400 mt-0.5 truncate">
      BIG200/REG100(1:1) ・ BT100%突入/継続1/2 ・ 滞在10G(0枚転落) ・ リーチ目60%
    </div>
  `;
}

export function onSpecLabSettingChanged() {
  const sel = document.getElementById("spec-lab-setting");
  if (!sel) return;
  selectedSetting = Math.max(1, Math.min(6, parseInt(sel.value, 10) || 6));
  fastSession.setting = selectedSetting;
  updateSpecSummaryCard();
  renderSpecLab();
}

export function renderSpecLab() {
  updateSpecSummaryCard();
  updateSubTabButtons();
  if (activeSubTab === "fast") {
    renderFastPlayView();
  } else if (activeSubTab === "day") {
    renderOneDayView();
  } else {
    renderBatchView();
  }
}

/* ---------------------------------------------------------
   1. ⚡ 結果だけ高速プレイ
   --------------------------------------------------------- */
export function runSpecFastAction(action) {
  runFastPlayUntil(fastSession, action);
  renderFastPlayView();
}

export function resetSpecFastSession() {
  fastSession = createFastPlaySession(selectedSetting);
  renderFastPlayView();
}

function renderFastPlayView() {
  const stateCard = document.getElementById("spec-fast-status");
  const statsGrid = document.getElementById("spec-fast-stats");
  const logBox = document.getElementById("spec-fast-logs");
  if (!stateCard || !statsGrid || !logBox) return;

  const s = fastSession.stats;
  const diff = s.totalOut - s.totalIn;
  const diffColor = diff > 0 ? "text-emerald-300" : diff < 0 ? "text-rose-300" : "text-slate-200";
  const rtp = s.totalIn > 0 ? `${((s.totalOut / s.totalIn) * 100).toFixed(1)}%` : "--.-%";

  let stateBadgeText = `通常時 ${fastSession.sinceLastBonusGames}G`;
  let stateBadgeCls = "bg-slate-800 text-slate-200 border-slate-700";
  if (fastSession.pendingBonus) {
    const prefix = fastSession.machineState === "BT" ? `🔥BT${fastSession.btChain}連 / ` : "";
    stateBadgeText = `${prefix}⚡${fastSession.pendingBonus.kind}成立中`;
    stateBadgeCls = "bg-amber-500/20 text-amber-300 border-amber-400/60";
  } else if (fastSession.machineState === "BT") {
    stateBadgeText = `🔥 BT中 ${fastSession.btChain}連 / ${fastSession.btSetGames}G (+${fastSession.btTotalCoins}枚)`;
    stateBadgeCls = "bg-rose-600/30 text-rose-200 border-rose-500/60";
  }

  const latest = fastSession.logs[0];
  const latestHtml = latest
    ? `<div class="text-xs font-bold text-white truncate">${latest.title}</div><div class="text-[10px] text-slate-400 font-mono truncate">#${latest.gameNo}G: ${latest.detail}</div>`
    : `<div class="text-xs text-slate-400">下のボタンで高速シミュレーションを開始</div><div class="text-[10px] text-slate-500 font-mono">設定${selectedSetting} / リール省略・即時精算</div>`;

  stateCard.innerHTML = `
    <div class="flex items-center justify-between gap-2 mb-1.5">
      <span class="px-2 py-0.5 rounded-md text-[10px] font-mono font-bold border truncate ${stateBadgeCls}">${stateBadgeText}</span>
      <span class="text-xs font-mono font-bold ${diffColor} shrink-0">${formatSigned(diff)}枚 <span class="text-[10px] text-slate-400">(${rtp})</span></span>
    </div>
    <div class="p-2 rounded-lg bg-slate-950 border border-slate-800/80">${latestHtml}</div>
  `;

  const totalBonuses = s.bigCount + s.regCount;
  const firstProb = s.firstHits > 0 ? `1/${(s.normalGames / s.firstHits).toFixed(1)}` : "---";
  const allProb = totalBonuses > 0 ? `1/${(s.totalGames / totalBonuses).toFixed(1)}` : "---";
  const btResolved = s.btWinCount + s.btFallCount;
  const btContRate = btResolved > 0 ? `${((s.btWinCount / btResolved) * 100).toFixed(1)}%` : "--.-%";

  statsGrid.innerHTML = `
    <div class="p-2 rounded-xl bg-slate-900 border border-slate-800">
      <div class="text-[9px] text-slate-400">総G (通常/BT)</div>
      <div class="font-mono font-bold text-[11px] text-white">${s.totalGames}G <span class="text-[9px] text-slate-400">(${s.normalGames}/${s.btGames})</span></div>
    </div>
    <div class="p-2 rounded-xl bg-slate-900 border border-slate-800">
      <div class="text-[9px] text-slate-400">初当り / 合算</div>
      <div class="font-mono font-bold text-[11px] text-white">${s.firstHits}回(${firstProb}) <span class="text-[9px] text-slate-400">${allProb}</span></div>
    </div>
    <div class="p-2 rounded-xl bg-slate-900 border border-slate-800">
      <div class="text-[9px] text-slate-400">BIG / REG</div>
      <div class="font-mono font-bold text-[11px]"><span class="text-rose-300">${s.bigCount}</span> / <span class="text-sky-300">${s.regCount}</span> <span class="text-[9px] text-slate-400">最大${s.maxHamari}G</span></div>
    </div>
    <div class="p-2 rounded-xl bg-slate-900 border border-slate-800">
      <div class="text-[9px] text-slate-400">BT継続 / 最大連(一撃)</div>
      <div class="font-mono font-bold text-[11px] text-amber-300">${btContRate} / ${s.maxBtChain}連(${s.maxBtCoins}枚)</div>
    </div>
  `;

  if (fastSession.logs.length === 0) {
    logBox.innerHTML = `<div class="text-[11px] text-slate-500 italic text-center py-6">まだゲーム履歴はありません</div>`;
    return;
  }

  logBox.innerHTML = fastSession.logs.map(item => {
    const rowCls =
      item.eventType === "bonus_start" ? "bg-rose-950/50 border-rose-500/50 text-rose-200" :
      item.eventType === "bt_cont" ? "bg-amber-950/40 border-amber-500/50 text-amber-200" :
      item.eventType === "bt_end" ? "bg-slate-900 border-cyan-500/40 text-cyan-200" :
      item.eventType === "bonus_pending" ? "bg-purple-950/40 border-purple-500/40 text-purple-200" :
      item.eventType === "small" || item.eventType === "small_pending" ? "bg-slate-900/70 border-slate-800 text-slate-200" :
      "bg-slate-950 border-slate-800/60 text-slate-400";
    const diffStr = formatSigned(item.diff);
    return `
      <div class="px-2.5 py-1.5 rounded-lg border text-[11px] font-mono flex items-center justify-between gap-2 ${rowCls}">
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <span class="text-[9px] text-slate-400 shrink-0">#${item.gameNo}</span>
            <span class="font-bold truncate">${item.title}</span>
          </div>
          <div class="text-[9px] text-slate-400 truncate">${item.detail}</div>
        </div>
        <span class="text-[10px] font-bold shrink-0 text-slate-300">${diffStr}</span>
      </div>
    `;
  }).join("");
}

/* ---------------------------------------------------------
   2. 📉 1日実戦（スランプグラフ）
   --------------------------------------------------------- */
export function runSpecOneDaySim(games = 8000) {
  lastDayResult = simulateOneDay(selectedSetting, games);
  renderOneDayView();
}

function buildSlumpGraphSvg(res) {
  const W = 360;
  const H = 170;
  const pad = { top: 18, right: 12, bottom: 22, left: 44 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  const rawMin = Math.min(0, res.minDiff, -200);
  const rawMax = Math.max(0, res.maxDiff, 200);
  const span = Math.max(400, rawMax - rawMin);
  const minY = rawMin - span * 0.1;
  const maxY = rawMax + span * 0.1;
  const yRange = maxY - minY;

  const toX = g => pad.left + (g / Math.max(1, res.totalGames)) * plotW;
  const toY = d => pad.top + ((maxY - d) / yRange) * plotH;

  const zeroY = toY(0);
  const pts = res.graphPoints;
  const polyCoords = pts.map(p => `${toX(p.g).toFixed(1)},${toY(p.diff).toFixed(1)}`).join(" ");
  const areaPath = `M ${toX(0).toFixed(1)},${zeroY.toFixed(1)} ` +
    pts.map(p => `L ${toX(p.g).toFixed(1)},${toY(p.diff).toFixed(1)}`).join(" ") +
    ` L ${toX(res.totalGames).toFixed(1)},${zeroY.toFixed(1)} Z`;

  let peakPt = pts[0];
  let troughPt = pts[0];
  for (const p of pts) {
    if (p.diff > peakPt.diff) peakPt = p;
    if (p.diff < troughPt.diff) troughPt = p;
  }
  const lastPt = pts[pts.length - 1];
  const isPositive = res.diff >= 0;
  const lineColor = isPositive ? "#34d399" : "#fb7185";
  const areaColor = isPositive ? "rgba(52, 211, 153, 0.16)" : "rgba(251, 113, 133, 0.16)";

  return `
    <svg viewBox="0 0 ${W} ${H}" class="w-full h-auto block select-none">
      <rect x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="#020617" rx="4" stroke="#1e293b" stroke-width="1"/>
      <line x1="${pad.left}" y1="${zeroY.toFixed(1)}" x2="${W - pad.right}" y2="${zeroY.toFixed(1)}" stroke="#64748b" stroke-width="1" stroke-dasharray="4 3"/>
      <text x="${pad.left - 4}" y="${(zeroY + 3).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="9" font-family="monospace">0</text>
      <text x="${pad.left - 4}" y="${pad.top + 8}" text-anchor="end" fill="#34d399" font-size="8.5" font-family="monospace">${formatSigned(res.maxDiff)}</text>
      <text x="${pad.left - 4}" y="${H - pad.bottom - 2}" text-anchor="end" fill="#fb7185" font-size="8.5" font-family="monospace">${formatSigned(res.minDiff)}</text>

      <path d="${areaPath}" fill="${areaColor}" />
      <polyline fill="none" stroke="${lineColor}" stroke-width="1.8" stroke-linejoin="round" points="${polyCoords}" />

      <circle cx="${toX(peakPt.g).toFixed(1)}" cy="${toY(peakPt.diff).toFixed(1)}" r="2.5" fill="#34d399" />
      <circle cx="${toX(troughPt.g).toFixed(1)}" cy="${toY(troughPt.diff).toFixed(1)}" r="2.5" fill="#fb7185" />
      <circle cx="${toX(lastPt.g).toFixed(1)}" cy="${toY(lastPt.diff).toFixed(1)}" r="3.2" fill="#fbbf24" stroke="#020617" stroke-width="1" />

      <text x="${pad.left}" y="${H - 6}" fill="#64748b" font-size="8.5" font-family="monospace">0G</text>
      <text x="${(pad.left + plotW / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle" fill="#64748b" font-size="8.5" font-family="monospace">${Math.round(res.totalGames / 2)}G</text>
      <text x="${W - pad.right}" y="${H - 6}" text-anchor="end" fill="#cbd5e1" font-size="8.5" font-family="monospace">${res.totalGames}G (終:${formatSigned(res.diff)})</text>
    </svg>
  `;
}

function renderBarGroup(title, entries, colorClass) {
  const total = entries.reduce((sum, [, val]) => sum + val, 0);
  const rows = entries.map(([label, val]) => {
    const pct = total > 0 ? (val / total) * 100 : 0;
    return `
      <div class="flex items-center gap-2 text-[10px] font-mono">
        <span class="w-14 text-slate-300 shrink-0">${label}</span>
        <div class="flex-1 h-2.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800">
          <div class="h-full ${colorClass}" style="width: ${pct.toFixed(1)}%"></div>
        </div>
        <span class="w-16 text-right text-slate-300 shrink-0">${val} (${pct.toFixed(0)}%)</span>
      </div>
    `;
  }).join("");

  return `
    <div class="p-2.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
      <div class="text-[11px] font-bold text-slate-200">${title} <span class="text-[10px] font-mono text-slate-400">(計${total}件)</span></div>
      ${rows}
    </div>
  `;
}

function renderOneDayView() {
  const container = document.getElementById("spec-day-content");
  if (!container) return;

  if (!lastDayResult) {
    container.innerHTML = `
      <div class="p-6 rounded-xl bg-slate-900/70 border border-slate-800 text-center space-y-2">
        <div class="text-xs font-bold text-slate-200">1日実戦シミュレータ</div>
        <div class="text-[11px] text-slate-400">「3,000G」または「8,000G」を押すと、設定${selectedSetting}でのスランプグラフと出玉分布を即生成します。</div>
      </div>
    `;
    return;
  }

  const r = lastDayResult;
  const diffColor = r.diff >= 0 ? "text-emerald-300" : "text-rose-300";
  const totalBonuses = r.bigCount + r.regCount;
  const firstProb = r.firstHits > 0 ? `1/${(r.normalGames / r.firstHits).toFixed(1)}` : "---";
  const allProb = totalBonuses > 0 ? `1/${(r.totalGames / totalBonuses).toFixed(1)}` : "---";
  const btResolved = r.btWinCount + r.btFallCount;
  const btCont = btResolved > 0 ? `${((r.btWinCount / btResolved) * 100).toFixed(1)}%` : "--.-%";

  const btEntries = [
    ["1連(単)", r.btChainBuckets["1"]],
    ["2連", r.btChainBuckets["2"]],
    ["3連", r.btChainBuckets["3"]],
    ["4連", r.btChainBuckets["4"]],
    ["5連+", r.btChainBuckets["5+"]]
  ];
  const hamariEntries = [
    ["~100G", r.firstHitBuckets["~100"]],
    ["101-200", r.firstHitBuckets["101-200"]],
    ["201-300", r.firstHitBuckets["201-300"]],
    ["301-500", r.firstHitBuckets["301-500"]],
    ["501G+", r.firstHitBuckets["501+"]]
  ];

  container.innerHTML = `
    <div class="p-2 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5">
      <div class="flex items-center justify-between text-[11px] font-mono px-1">
        <span class="text-slate-300 font-bold">設定${r.settingLevel} / ${r.totalGames.toLocaleString()}G</span>
        <span class="font-bold ${diffColor}">${formatSigned(r.diff)}枚 (${r.rtp.toFixed(1)}%)</span>
      </div>
      ${buildSlumpGraphSvg(r)}
    </div>

    <div class="grid grid-cols-2 gap-1.5 text-xs">
      <div class="p-2 rounded-xl bg-slate-900 border border-slate-800">
        <div class="text-[9px] text-slate-400">初当り / 総合算</div>
        <div class="font-mono font-bold text-[11px] text-white">${r.firstHits}回(${firstProb}) <span class="text-[9px] text-slate-400">${allProb}</span></div>
      </div>
      <div class="p-2 rounded-xl bg-slate-900 border border-slate-800">
        <div class="text-[9px] text-slate-400">BIG / REG (BT継続率)</div>
        <div class="font-mono font-bold text-[11px]"><span class="text-rose-300">${r.bigCount}</span> / <span class="text-sky-300">${r.regCount}</span> <span class="text-amber-300">(${btCont})</span></div>
      </div>
      <div class="p-2 rounded-xl bg-slate-900 border border-slate-800">
        <div class="text-[9px] text-slate-400">最大凹み / 最大到達</div>
        <div class="font-mono font-bold text-[11px]"><span class="text-rose-300">${formatSigned(r.minDiff)}</span> / <span class="text-emerald-300">${formatSigned(r.maxDiff)}</span></div>
      </div>
      <div class="p-2 rounded-xl bg-slate-900 border border-slate-800">
        <div class="text-[9px] text-slate-400">最大一撃 / 最大ハマり</div>
        <div class="font-mono font-bold text-[11px] text-amber-300">+${r.maxBtCoins}枚 (${r.maxBtChain}連) <span class="text-slate-300">${r.maxHamari}G</span></div>
      </div>
    </div>

    ${renderBarGroup("🔥 BT連チャン分布", btEntries, "bg-gradient-to-r from-rose-500 to-amber-400")}
    ${renderBarGroup("🎯 初当たりG数分布", hamariEntries, "bg-sky-500")}
  `;
}

/* ---------------------------------------------------------
   3. 🏆 複数日診断（設定1〜6 × 100日一括テスト）
   --------------------------------------------------------- */
export function runSpecBatchDiagnosis(days = 100, gamesPerDay = 8000) {
  if (isBatchRunning) return;
  isBatchRunning = true;
  batchResults = [];

  const progressEl = document.getElementById("spec-batch-progress");
  const btnEl = document.getElementById("spec-batch-run-btn");
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.className = "w-full py-2 rounded-xl text-xs font-bold bg-slate-800 text-slate-400 border border-slate-700 cursor-not-allowed";
    btnEl.innerText = "⏳ シミュレーション中...";
  }

  let level = 1;
  const stepBatch = () => {
    if (progressEl) {
      progressEl.classList.remove("hidden");
      progressEl.innerText = `集計中... 設定${level} / 6 (${(level - 1) * days * gamesPerDay / 10000}万G完了)`;
    }

    batchResults.push(simulateSettingBatch(level, days, gamesPerDay));
    level += 1;

    if (level <= 6) {
      setTimeout(stepBatch, 0);
    } else {
      isBatchRunning = false;
      if (progressEl) progressEl.classList.add("hidden");
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.className = "w-full py-2 rounded-xl text-xs font-black bg-gradient-to-r from-rose-600 to-amber-500 active:scale-[0.98] text-white shadow-lg transition";
        btnEl.innerText = `🏆 設定1〜6 × ${days}日 (${gamesPerDay.toLocaleString()}G/日) 診断を実行`;
      }
      renderBatchView();
    }
  };

  setTimeout(stepBatch, 0);
}

function renderBatchView() {
  const container = document.getElementById("spec-batch-content");
  if (!container) return;

  if (batchResults.length === 0) {
    container.innerHTML = `
      <div class="p-5 rounded-xl bg-slate-900/70 border border-slate-800 text-center space-y-2">
        <div class="text-xs font-bold text-slate-200">設定1〜6 100日バランス診断</div>
        <div class="text-[11px] text-slate-400">設定1〜6を各100日×8,000G（計480万G）回し、実測機械割・勝率・+2,000/+5,000枚突破率・平均凹み・最大一撃を一括比較します。</div>
      </div>
    `;
    return;
  }

  const rowsHtml = batchResults.map(r => {
    const isCur = r.level === selectedSetting;
    const avgColor = r.avgDiff >= 0 ? "text-emerald-300" : "text-rose-300";
    return `
      <tr class="${isCur ? "bg-rose-950/30 text-white" : "text-slate-300"}">
        <td class="py-1.5 px-1.5 font-bold text-center">設${r.level}</td>
        <td class="py-1.5 px-1 text-right">
          <div class="font-bold text-amber-300">${r.simRtp.toFixed(1)}%</div>
          <div class="text-[8px] text-slate-500">(${r.theoreticalRtp.toFixed(1)}%)</div>
        </td>
        <td class="py-1.5 px-1 text-right font-bold">${r.winRate.toFixed(0)}%</td>
        <td class="py-1.5 px-1 text-right font-bold ${avgColor}">${formatSigned(r.avgDiff)}</td>
        <td class="py-1.5 px-1 text-right">
          <div>${r.over2kRate.toFixed(0)}%</div>
          <div class="text-[8px] text-amber-300">${r.over5kRate.toFixed(0)}%</div>
        </td>
        <td class="py-1.5 px-1.5 text-right">
          <div class="text-rose-300">${formatSigned(r.avgMinDiff)}</div>
          <div class="text-[8px] text-emerald-300">+${r.maxBurstCoins}</div>
        </td>
      </tr>
    `;
  }).join("");

  container.innerHTML = `
    <div class="rounded-xl border border-slate-800 bg-slate-900 overflow-x-auto">
      <table class="w-full text-[10px] font-mono border-collapse">
        <thead>
          <tr class="text-slate-400 border-b border-slate-800 bg-slate-950/70">
            <th class="py-1.5 px-1.5 text-center">設定</th>
            <th class="py-1.5 px-1 text-right">実測割<br><span class="text-[8px] font-normal">(理論)</span></th>
            <th class="py-1.5 px-1 text-right">勝率</th>
            <th class="py-1.5 px-1 text-right">平均差枚</th>
            <th class="py-1.5 px-1 text-right">+2千<br><span class="text-[8px] font-normal">+5千</span></th>
            <th class="py-1.5 px-1.5 text-right">平均凹み<br><span class="text-[8px] font-normal">最大一撃</span></th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-800/60">${rowsHtml}</tbody>
      </table>
    </div>
    <div class="text-[9px] font-mono text-slate-400 px-1">
      ※ 各設定 ${batchResults[0].days}日 × ${batchResults[0].gamesPerDay.toLocaleString()}G（計 ${(batchResults.length * batchResults[0].days * batchResults[0].gamesPerDay / 10000).toFixed(0)}万G）シミュレーション結果
    </div>
  `;
}
