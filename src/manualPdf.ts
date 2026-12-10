import { jsPDF } from 'jspdf';

const PAGE_W = 1588; // A4 @ ~192 DPI (210mm)
const PAGE_H = 2246; // A4 @ ~192 DPI (297mm)
const MARGIN_X = 88;
const MARGIN_TOP = 76;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FONT_FAMILY =
  '"Hiragino Kaku Gothic ProN", "BIZ UDPGothic", "Yu Gothic UI", "Meiryo", "Noto Sans CJK JP", sans-serif';

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fill: string,
  stroke?: string,
): void {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 === 0 ? outerR : innerR;
    const x = cx + Math.cos(angle) * r;
    const y = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}

function drawButtonChip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  bg: string,
  pedestal: string,
  textColor: string,
  label: string,
  fontSize = 18,
): void {
  // 3D pedestal shadow
  roundRect(ctx, x, y + 5, w, h, 10);
  ctx.fillStyle = pedestal;
  ctx.fill();

  // Main face
  roundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = bg;
  ctx.fill();

  ctx.fillStyle = textColor;
  ctx.font = `800 ${fontSize}px ${FONT_FAMILY}`;
  const tw = ctx.measureText(label).width;
  ctx.fillText(label, x + (w - tw) / 2, y + (h - fontSize) / 2 - 1);
}

function drawStepHeader(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  stepLabel: string,
  title: string,
  accentColor: string,
): void {
  roundRect(ctx, x, y, 118, 38, 10);
  ctx.fillStyle = accentColor;
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = `900 19px ${FONT_FAMILY}`;
  const sw = ctx.measureText(stepLabel).width;
  ctx.fillText(stepLabel, x + (118 - sw) / 2, y + 9);

  ctx.fillStyle = '#0f172a';
  ctx.font = `900 25px ${FONT_FAMILY}`;
  ctx.fillText(title, x + 132, y + 6);
}

function createPage(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.textBaseline = 'top';
  return { canvas, ctx };
}

function drawFooter(ctx: CanvasRenderingContext2D, pageNum: number, totalPages: number): void {
  ctx.strokeStyle = '#dfe5f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, PAGE_H - 68);
  ctx.lineTo(MARGIN_X + CONTENT_W, PAGE_H - 68);
  ctx.stroke();

  ctx.fillStyle = '#64748b';
  ctx.font = `600 17px ${FONT_FAMILY}`;
  ctx.fillText('HIROBA Ops. スタッフかんたん操作マニュアル（灯りの音楽祭）', MARGIN_X, PAGE_H - 52);

  const pText = `${pageNum} / ${totalPages}`;
  const pw = ctx.measureText(pText).width;
  ctx.fillText(pText, MARGIN_X + CONTENT_W - pw, PAGE_H - 52);
}

function formatStamp(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

export function downloadStaffManualPdf(): void {
  // ============================================================
  // PAGE 1: 準備・星ロック運用・受付入力・定員アラートの見方
  // ============================================================
  const p1 = createPage();
  const c1 = p1.ctx;
  let y = MARGIN_TOP;

  // Banner
  const bannerH = 174;
  const bGrad = c1.createLinearGradient(MARGIN_X, y, MARGIN_X + CONTENT_W, y + bannerH);
  bGrad.addColorStop(0, '#0e172b');
  bGrad.addColorStop(0.6, '#1b3668');
  bGrad.addColorStop(1, '#284a8a');
  roundRect(c1, MARGIN_X, y, CONTENT_W, bannerH, 22);
  c1.fillStyle = bGrad;
  c1.fill();

  drawStar(c1, MARGIN_X + 54, y + 54, 20, 9, '#f5c85b');
  drawStar(c1, MARGIN_X + CONTENT_W - 60, y + 48, 17, 7, 'rgba(245, 200, 91, 0.5)');
  drawStar(c1, MARGIN_X + CONTENT_W - 108, y + 32, 9, 4, 'rgba(255, 255, 255, 0.35)');
  drawStar(c1, MARGIN_X + CONTENT_W - 42, y + 102, 8, 3.5, 'rgba(255, 255, 255, 0.3)');

  c1.fillStyle = '#f5c85b';
  c1.font = `800 22px ${FONT_FAMILY}`;
  c1.fillText('HIROBA Ops.  灯りの音楽祭 スタッフガイド', MARGIN_X + 86, y + 41);

  c1.fillStyle = '#ffffff';
  c1.font = `900 40px ${FONT_FAMILY}`;
  c1.fillText('かんたん操作マニュアル', MARGIN_X + 38, y + 80);

  c1.fillStyle = '#cfe0fa';
  c1.font = `600 20px ${FONT_FAMILY}`;
  c1.fillText('タブレット・スマホで迷わず正確に！3分でわかる現場オペレーション', MARGIN_X + 38, y + 132);

  y += bannerH + 30;

  // --- STEP 1: 開始前の準備（同期＋星ロック） ---
  drawStepHeader(c1, MARGIN_X, y, 'STEP 1', 'はじめる前の準備（複数端末の同期 ＆ 誤入力防止ロック）', '#1b3668');
  y += 50;

  // 3-step horizontal flow diagram for Sync
  const syncCardH = 152;
  roundRect(c1, MARGIN_X, y, CONTENT_W, syncCardH, 16);
  c1.fillStyle = '#f5f7fb';
  c1.fill();
  c1.strokeStyle = '#d5dfef';
  c1.lineWidth = 2;
  c1.stroke();

  c1.fillStyle = '#1b3668';
  c1.font = `800 20px ${FONT_FAMILY}`;
  c1.fillText('① 複数端末でリアルタイム同期する（受付とOPブースを連動）', MARGIN_X + 24, y + 16);

  const flowSteps = [
    { num: '1', label: 'Googleログイン', desc: '上部バーの黄色いボタンをタップ', color: '#d97706' },
    { num: '2', label: '別端末を招待／参加', desc: 'ルームIDと参加コードを入力', color: '#059669' },
    { num: '3', label: 'リアルタイム同期ON', desc: '全端末の残数・履歴が即連動！', color: '#2563eb' },
  ];
  const boxW = 412;
  const boxGap = 52;
  flowSteps.forEach((fs, idx) => {
    const bx = MARGIN_X + 24 + idx * (boxW + boxGap);
    const by = y + 52;
    roundRect(c1, bx, by, boxW, 82, 12);
    c1.fillStyle = '#ffffff';
    c1.fill();
    c1.strokeStyle = '#cbd5e1';
    c1.lineWidth = 1.8;
    c1.stroke();

    c1.beginPath();
    c1.arc(bx + 32, by + 41, 18, 0, Math.PI * 2);
    c1.fillStyle = fs.color;
    c1.fill();
    c1.fillStyle = '#ffffff';
    c1.font = `900 19px ${FONT_FAMILY}`;
    c1.fillText(fs.num, bx + 26, by + 31);

    c1.fillStyle = '#0f172a';
    c1.font = `800 20px ${FONT_FAMILY}`;
    c1.fillText(fs.label, bx + 62, by + 16);
    c1.fillStyle = '#475569';
    c1.font = `500 17px ${FONT_FAMILY}`;
    c1.fillText(fs.desc, bx + 62, by + 48);

    if (idx < 2) {
      c1.fillStyle = '#64748b';
      c1.font = `900 26px ${FONT_FAMILY}`;
      c1.fillText('▶', bx + boxW + 14, by + 27);
    }
  });

  y += syncCardH + 18;

  // Two-Booth Star Lock Infographic
  const lockCardH = 224;
  roundRect(c1, MARGIN_X, y, CONTENT_W, lockCardH, 16);
  c1.fillStyle = '#fffbeb';
  c1.fill();
  c1.strokeStyle = '#f59e0b';
  c1.lineWidth = 2;
  c1.stroke();

  drawStar(c1, MARGIN_X + 36, y + 30, 14, 6.5, '#f59e0b', '#92400e');
  c1.fillStyle = '#92400e';
  c1.font = `900 20px ${FONT_FAMILY}`;
  c1.fillText('② 星形ボタンで「担当外の入力」をロック！（誤入力を防ぐおすすめ設定）', MARGIN_X + 58, y + 20);

  const halfW = (CONTENT_W - 72) / 2;
  const booths = [
    {
      title: '【受付ブース用タブレット】',
      g1On: true,
      g3On: false,
      note: 'グループ1だけ入力OK。グループ3は集計を見るだけ！',
    },
    {
      title: '【OP・テナント担当タブレット】',
      g1On: false,
      g3On: true,
      note: 'グループ3だけ入力OK。受付の残数・アラートは常に確認OK！',
    },
  ];
  booths.forEach((b, idx) => {
    const bx = MARGIN_X + 24 + idx * (halfW + 24);
    const by = y + 58;
    roundRect(c1, bx, by, halfW, 146, 13);
    c1.fillStyle = '#ffffff';
    c1.fill();
    c1.strokeStyle = '#fcd34d';
    c1.lineWidth = 1.8;
    c1.stroke();

    c1.fillStyle = '#0f172a';
    c1.font = `900 19px ${FONT_FAMILY}`;
    c1.fillText(b.title, bx + 18, by + 14);

    // G1 badge
    drawButtonChip(
      c1,
      bx + 18,
      by + 50,
      halfW / 2 - 26,
      44,
      b.g1On ? '#f5b82e' : '#dbe3ef',
      b.g1On ? '#976307' : '#7b8eaa',
      b.g1On ? '#362002' : '#475569',
      b.g1On ? '★ G1：入力 ON' : '☆ G1：ロック中',
      17,
    );
    // G3 badge
    drawButtonChip(
      c1,
      bx + halfW / 2 + 8,
      by + 50,
      halfW / 2 - 26,
      44,
      b.g3On ? '#f5b82e' : '#dbe3ef',
      b.g3On ? '#976307' : '#7b8eaa',
      b.g3On ? '#362002' : '#475569',
      b.g3On ? '★ G3：入力 ON' : '☆ G3：ロック中',
      17,
    );

    c1.fillStyle = '#475569';
    c1.font = `600 16.5px ${FONT_FAMILY}`;
    c1.fillText(b.note, bx + 18, by + 112);
  });

  y += lockCardH + 34;

  // --- STEP 2: 公演枠と受付入力（グループ1） ---
  drawStepHeader(c1, MARGIN_X, y, 'STEP 2', '受付の入力方法（グループ1：受付担当）', '#8b1a91');
  y += 50;

  const g1H = 264;
  roundRect(c1, MARGIN_X, y, CONTENT_W, g1H, 16);
  c1.fillStyle = '#ffffff';
  c1.fill();
  c1.strokeStyle = '#d5dfef';
  c1.lineWidth = 2;
  c1.stroke();

  const g1Steps = [
    {
      tag: '1. 公演を選ぶ',
      desc1: '画面上部の4つの公演タブから',
      desc2: 'いま受付中の回をタップします。',
      chip: { bg: '#1b3668', ped: '#091530', fg: '#ffffff', text: '8/21(土) 第1部（午前）' },
    },
    {
      tag: '2. 人数を合わせる',
      desc1: '組数・子ども・保護者の人数を',
      desc2: '「＋」「−」ボタンで調整します。',
      chip: { bg: '#2563eb', ped: '#091530', fg: '#ffffff', text: '−   [ 1 ]   ＋' },
    },
    {
      tag: '3. 登録ボタンを押す',
      desc1: '紫色の大きなボタンを1回タップ！',
      desc2: '登録後、数値は自動で「1」に戻ります。',
      chip: { bg: '#a21caf', ped: '#4a0a4e', fg: '#ffffff', text: '✓ 受付を登録する' },
    },
  ];
  const col3W = (CONTENT_W - 80) / 3;
  g1Steps.forEach((st, idx) => {
    const sx = MARGIN_X + 20 + idx * (col3W + 20);
    const sy = y + 20;
    roundRect(c1, sx, sy, col3W, 186, 13);
    c1.fillStyle = '#f8fafc';
    c1.fill();
    c1.strokeStyle = '#e2e8f0';
    c1.lineWidth = 1.6;
    c1.stroke();

    c1.fillStyle = '#0f172a';
    c1.font = `900 20px ${FONT_FAMILY}`;
    c1.fillText(st.tag, sx + 18, sy + 16);

    drawButtonChip(c1, sx + 18, sy + 54, col3W - 36, 48, st.chip.bg, st.chip.ped, st.chip.fg, st.chip.text, 18);

    c1.fillStyle = '#334155';
    c1.font = `600 17.5px ${FONT_FAMILY}`;
    c1.fillText(st.desc1, sx + 18, sy + 118);
    c1.fillText(st.desc2, sx + 18, sy + 144);
  });

  c1.fillStyle = '#475569';
  c1.font = `600 17.5px ${FONT_FAMILY}`;
  c1.fillText(
    '💡 材料費（初期単価 1,333円／組）と全体資材残数（全4公演で120組分）は自動で計算・更新されます。',
    MARGIN_X + 22,
    y + 222,
  );

  y += g1H + 34;

  // --- STEP 3: 定員アラートの見方（グループ2） ---
  drawStepHeader(c1, MARGIN_X, y, 'STEP 3', '定員アラートの色と「次の行動」（グループ2：25組定員）', '#d97706');
  y += 50;

  // Visual Gauge Bar (0 -> 20 -> 25)
  const g2H = 384;
  roundRect(c1, MARGIN_X, y, CONTENT_W, g2H, 16);
  c1.fillStyle = '#ffffff';
  c1.fill();
  c1.strokeStyle = '#d5dfef';
  c1.lineWidth = 2;
  c1.stroke();

  // Horizontal segmented infographic bar
  const barX = MARGIN_X + 26;
  const barY = y + 24;
  const barW = CONTENT_W - 52;
  const seg1W = barW * 0.72;
  const seg2W = barW * 0.18;
  const seg3W = barW * 0.10;

  roundRect(c1, barX, barY, barW, 34, 17);
  c1.fillStyle = '#e2e8f0';
  c1.fill();
  c1.save();
  roundRect(c1, barX, barY, barW, 34, 17);
  c1.clip();
  c1.fillStyle = '#10b981';
  c1.fillRect(barX, barY, seg1W, 34);
  c1.fillStyle = '#f59e0b';
  c1.fillRect(barX + seg1W, barY, seg2W, 34);
  c1.fillStyle = '#ef4444';
  c1.fillRect(barX + seg1W + seg2W, barY, seg3W, 34);
  c1.restore();

  c1.fillStyle = '#ffffff';
  c1.font = `900 17px ${FONT_FAMILY}`;
  c1.fillText('0〜19組：通常（緑）', barX + 18, barY + 8);
  c1.fillText('20〜24組：忠告', barX + seg1W + 14, barY + 8);
  c1.fillText('25組〜', barX + seg1W + seg2W + 14, barY + 8);

  // 3 Stage Action Cards
  const stages = [
    {
      range: '0〜19組（緑）',
      status: '通常受付中',
      action: '通常どおり受付・ご案内を続けてください。',
      bg: '#ecfdf5',
      border: '#86efac',
      ink: '#065f46',
      dot: '#059669',
    },
    {
      range: '20〜24組（黄・残り5組以下）',
      status: '【忠告】定員に近づいています',
      action: '整理券・案内声かけを強化 ／ OP・認定証担当（Dさん）へ残数を共有してください。',
      bg: '#fffbeb',
      border: '#f59e0b',
      ink: '#92400e',
      dot: '#d97706',
    },
    {
      range: '25組以上（赤・定員到達）',
      status: '【警告】定員に達しました',
      action: '新規受付を停止し、キャンセル待ち案内へ切替 ／ PMへ報告してください。',
      bg: '#fef2f2',
      border: '#ef4444',
      ink: '#991b1b',
      dot: '#dc2626',
    },
  ];
  let sy2 = y + 78;
  for (const st of stages) {
    roundRect(c1, MARGIN_X + 26, sy2, CONTENT_W - 52, 86, 12);
    c1.fillStyle = st.bg;
    c1.fill();
    c1.strokeStyle = st.border;
    c1.lineWidth = 2;
    c1.stroke();

    c1.beginPath();
    c1.arc(MARGIN_X + 54, sy2 + 43, 12, 0, Math.PI * 2);
    c1.fillStyle = st.dot;
    c1.fill();

    c1.fillStyle = st.ink;
    c1.font = `900 20px ${FONT_FAMILY}`;
    c1.fillText(`${st.range}   ${st.status}`, MARGIN_X + 78, sy2 + 14);

    c1.fillStyle = '#0f172a';
    c1.font = `800 18.5px ${FONT_FAMILY}`;
    c1.fillText(`▶ 次アクション：${st.action}`, MARGIN_X + 78, sy2 + 48);

    sy2 += 98;
  }

  drawFooter(c1, 1, 2);

  // ============================================================
  // PAGE 2: グループ3（有料OP・テナント半券）＆ 困ったときガイド
  // ============================================================
  const p2 = createPage();
  const c2 = p2.ctx;
  let y2 = MARGIN_TOP;

  // Compact Page 2 Header
  roundRect(c2, MARGIN_X, y2, CONTENT_W, 86, 16);
  c2.fillStyle = '#1b3668';
  c2.fill();
  drawStar(c2, MARGIN_X + 42, y2 + 43, 15, 7, '#f5c85b');
  c2.fillStyle = '#ffffff';
  c2.font = `900 28px ${FONT_FAMILY}`;
  c2.fillText('HIROBA Ops. スタッフ操作マニュアル（続き）', MARGIN_X + 70, y2 + 27);
  y2 += 118;

  // --- STEP 4: 有料OP・協力テナント半券（グループ3） ---
  drawStepHeader(c2, MARGIN_X, y2, 'STEP 4', '有料OP・協力テナント半券の記録（グループ3：ワンタップ）', '#0f766e');
  y2 += 54;

  const g3SplitW = (CONTENT_W - 28) / 2;
  const g3BoxH = 446;

  // Left: Paid OP
  roundRect(c2, MARGIN_X, y2, g3SplitW, g3BoxH, 16);
  c2.fillStyle = '#ffffff';
  c2.fill();
  c2.strokeStyle = '#d5dfef';
  c2.lineWidth = 2;
  c2.stroke();

  c2.fillStyle = '#92400e';
  c2.font = `900 23px ${FONT_FAMILY}`;
  c2.fillText('★ 有料OP（1組 500円）', MARGIN_X + 24, y2 + 22);

  drawButtonChip(c2, MARGIN_X + 24, y2 + 68, g3SplitW / 2 - 34, 58, '#d97706', '#5e2703', '#ffffff', '＋ 有料OP あり', 19);
  drawButtonChip(c2, MARGIN_X + g3SplitW / 2 + 10, y2 + 68, g3SplitW / 2 - 34, 58, '#edf1f8', '#8c9eb9', '#0f172a', '− 有料OP なし', 19);

  const opPoints = [
    '• 500円の有料OPを購入されたらオレンジの「あり」をタップ。',
    '• 購入されない組も「なし」を押すと、正確な購入率が計算されます。',
    '• 目標上限は全4公演で100組（50,000円）。上限を超えると確認画面が出ます。',
    '• 押し間違えたら下の「−1 取消」ボタンで1件戻せます。',
  ];
  let oy = y2 + 154;
  c2.fillStyle = '#334155';
  c2.font = `600 18.5px ${FONT_FAMILY}`;
  for (const line of opPoints) {
    // Simple 2-line split at ~28 chars for narrow half-column
    const parts = splitJapanese(c2, line, g3SplitW - 48);
    for (const part of parts) {
      c2.fillText(part, MARGIN_X + 24, oy);
      oy += 29;
    }
    oy += 10;
  }

  // Right: Tenant Coupons
  const rx = MARGIN_X + g3SplitW + 28;
  roundRect(c2, rx, y2, g3SplitW, g3BoxH, 16);
  c2.fillStyle = '#ffffff';
  c2.fill();
  c2.strokeStyle = '#d5dfef';
  c2.lineWidth = 2;
  c2.stroke();

  c2.fillStyle = '#0f766e';
  c2.font = `900 23px ${FONT_FAMILY}`;
  c2.fillText('🛍 協力テナント半券（先着200名）', rx + 24, y2 + 22);

  drawButtonChip(c2, rx + 24, y2 + 68, g3SplitW / 2 - 34, 58, '#0d9488', '#053532', '#ffffff', '飲食 ＋1', 20);
  drawButtonChip(c2, rx + g3SplitW / 2 + 10, y2 + 68, g3SplitW / 2 - 34, 58, '#4f46e5', '#1d1666', '#ffffff', '物販 ＋1', 20);

  const tenantPoints = [
    '• 50円引き半券を回収したら、店舗区分に合わせて「飲食」か「物販」をタップ。',
    '• 全4公演合算で先着200名枠。残り30名以下で黄色（忠告）、200名到達で赤（警告）に自動切替。',
    '• 館内売上推計（飲食500円〜／物販1,000円〜）も自動で集計されます。',
    '• 押し間違えたら下の「−1 取消」ボタンで1件戻せます。',
  ];
  let ty = y2 + 154;
  c2.fillStyle = '#334155';
  c2.font = `600 18.5px ${FONT_FAMILY}`;
  for (const line of tenantPoints) {
    const parts = splitJapanese(c2, line, g3SplitW - 48);
    for (const part of parts) {
      c2.fillText(part, rx + 24, ty);
      ty += 29;
    }
    ty += 10;
  }

  y2 += g3BoxH + 38;

  // --- STEP 5: 困ったとき・終了時の操作 ---
  drawStepHeader(c2, MARGIN_X, y2, 'STEP 5', '間違えたときの直し方 ＆ イベント終了後のデータ保存', '#dc2626');
  y2 += 54;

  const troubleCards = [
    {
      title: 'いま押した入力をすぐ取り消したい',
      chip: { bg: '#2b406b', ped: '#091124', fg: '#ffffff', text: '↶ 直前1件取消' },
      desc: '画面いちばん右上の「直前1件取消」を押すと、直前の1件をすぐ元に戻せます。',
    },
    {
      title: '少し前の履歴だけ選んで消したい',
      chip: { bg: '#fee2e2', ped: '#c97d7d', fg: '#991b1b', text: '🗑 削除' },
      desc: '画面下部の「入力履歴一覧」から対象行の「削除」ボタンを押します（確認画面が出るので安心）。',
    },
    {
      title: 'テスト入力をまとめて消したい',
      chip: { bg: '#dc2626', ped: '#4c0909', fg: '#ffffff', text: '↻ 公演リセット' },
      desc: '選択中の1公演分だけをリセットします。※同期中は全端末から消えるため本番中は注意！',
    },
    {
      title: 'イベント終了後に集計結果を提出したい',
      chip: { bg: '#f5be3b', ped: '#93640a', fg: '#1c1303', text: '⬇ CSV出力' },
      desc: '右上の「CSV出力」を押すとExcelでそのまま開ける集計表＋履歴ファイルが保存されます。',
    },
  ];

  const tColW = (CONTENT_W - 24) / 2;
  const tCardH = 188;
  troubleCards.forEach((tc, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const tx = MARGIN_X + col * (tColW + 24);
    const tyCard = y2 + row * (tCardH + 20);

    roundRect(c2, tx, tyCard, tColW, tCardH, 14);
    c2.fillStyle = '#f8fafc';
    c2.fill();
    c2.strokeStyle = '#d5dfef';
    c2.lineWidth = 2;
    c2.stroke();

    c2.fillStyle = '#0f172a';
    c2.font = `900 20px ${FONT_FAMILY}`;
    c2.fillText(tc.title, tx + 20, tyCard + 18);

    drawButtonChip(c2, tx + 20, tyCard + 54, 210, 44, tc.chip.bg, tc.chip.ped, tc.chip.fg, tc.chip.text, 17);

    c2.fillStyle = '#334155';
    c2.font = `600 17.5px ${FONT_FAMILY}`;
    const dLines = splitJapanese(c2, tc.desc, tColW - 40);
    let dy = tyCard + 114;
    for (const dl of dLines) {
      c2.fillText(dl, tx + 20, dy);
      dy += 27;
    }
  });

  y2 += tCardH * 2 + 56;

  // Quick reassurance strip at bottom
  roundRect(c2, MARGIN_X, y2, CONTENT_W, 118, 16);
  c2.fillStyle = '#ecfdf5';
  c2.fill();
  c2.strokeStyle = '#86efac';
  c2.lineWidth = 2;
  c2.stroke();

  c2.fillStyle = '#065f46';
  c2.font = `900 21px ${FONT_FAMILY}`;
  c2.fillText('✓ 安心ポイント（もし通信が不安定になっても大丈夫）', MARGIN_X + 26, y2 + 18);
  c2.fillStyle = '#1e293b';
  c2.font = `600 18.5px ${FONT_FAMILY}`;
  c2.fillText('・ログインなしでもブラウザ内に自動保存されるため、画面を閉じてもデータは消えません。', MARGIN_X + 26, y2 + 52);
  c2.fillText('・確認が必要な操作（上限超過・削除・リセット）は必ず確認画面が出るので誤操作を防げます。', MARGIN_X + 26, y2 + 80);

  drawFooter(c2, 2, 2);

  // Build 2-page A4 PDF
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  pdf.addImage(p1.canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  pdf.addPage();
  pdf.addImage(p2.canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST');

  const blob = pdf.output('blob');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `HIROBA_Ops_スタッフ操作マニュアル_${formatStamp(new Date())}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function splitJapanese(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const kinsoku = new Set(['。', '、', '）', '」', '』', '・', '！', '？']);
  const out: string[] = [];
  let cur = '';
  for (const ch of text) {
    const next = cur + ch;
    if (ctx.measureText(next).width > maxW && cur.length > 0) {
      if (kinsoku.has(ch)) {
        out.push(next);
        cur = '';
      } else {
        out.push(cur);
        cur = ch;
      }
    } else {
      cur = next;
    }
  }
  if (cur) out.push(cur);
  return out;
}
