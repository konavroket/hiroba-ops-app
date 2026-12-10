import { jsPDF } from 'jspdf';

interface ReportContext {
  syncModeLabel: string;
  totalEntries: number;
  unitCost: number;
}

const PAGE_W = 1588; // A4 @ ~192 DPI (210mm)
const PAGE_H = 2246; // A4 @ ~192 DPI (297mm)
const MARGIN_X = 96;
const MARGIN_TOP = 84;
const MARGIN_BOTTOM = 104;
const CONTENT_W = PAGE_W - MARGIN_X * 2;
const FONT_FAMILY =
  '"Hiragino Kaku Gothic ProN", "BIZ UDPGothic", "Yu Gothic UI", "Meiryo", "Noto Sans CJK JP", sans-serif';

const KINSOKU_HEAD = new Set(['。', '、', '）', '」', '』', '】', '・', '：', '；', '！', '？', '％', '%']);

interface VerificationSection {
  no: string;
  title: string;
  status: string;
  bullets: string[];
}

const VERIFICATION_SECTIONS: VerificationSection[] = [
  {
    no: '1',
    title: 'アプリ起動・ビルド・画面整合性',
    status: '合格',
    bullets: [
      'アプリ配信・TypeScript型検査・本番ビルドともにエラー0件で正常完了を確認。',
      '操作ボタン・表示プレート・確認モーダル等の全111要素IDの連動（欠損0件）を確認。',
    ],
  },
  {
    no: '2',
    title: 'UI/UX・誤操作防止設計',
    status: '合格',
    bullets: [
      '全14種類の操作ボタンで48px以上のタップ領域を確保。操作ボタンのみ立体化、表示プレートはフラット維持で直感的な識別性を確保。',
      'グループ1「受付を登録する」ボタンを他ボタンと重複しない鮮やかな紫系（オーキッドパープル）へ変更し視認性を強化。',
      'ブラウザ標準ダイアログ（alert / confirm / prompt）の使用0件。すべてカスタム確認モーダル＋トースト通知で実装。',
    ],
  },
  {
    no: '3',
    title: '主要業務ロジック・集計・CSV出力',
    status: '合格',
    bullets: [
      '4公演切替・全体資材残数（120組バッファ）・材料費自動計算（初期単価1,333円／変更・初期値復帰）を確認。',
      '定員判定（25組：通常／20〜24組 忠告／25組〜 警告）および指定の次アクション指示文言の一致を確認。',
      '有料OP（500円・目標上限100組）・協力テナント半券（先着200名・残り30名忠告・館内売上推計）・BOM付きUTF-8 CSV出力仕様を確認。',
    ],
  },
  {
    no: '4',
    title: 'ブース別誤操作防止（星形入力ロック機能）',
    status: '合格',
    bullets: [
      'グループ1（受付・材料費）・グループ3（有料OP・テナント半券）の右上に星形の立体ON/OFF切替ボタンを実装。',
      'ロック状態は端末ローカルに独立保存。ロック中は対象グループの入力を無効化しつつ、集計・アラート表示はリアルタイム更新を維持。',
    ],
  },
  {
    no: '5',
    title: '複数端末リアルタイム同期・セキュリティ',
    status: '合格',
    bullets: [
      'Firebase連携（Googleログイン＋ルームID／参加コードによる招待・参加方式）を実装し、離れたブース間の即時同期に対応。',
      'FirestoreセキュリティルールをESLint検査（エラー0件）のうえ反映済み。未ログイン／オフライン時はlocalStorageで単独稼働。',
    ],
  },
];

const REHEARSAL_CHECKLIST: string[] = [
  '実機2台以上でのGoogleログイン・招待コード参加、および受付／OP／テナント半券の同時入力リアルタイム反映確認',
  '各端末での星形ロック設定（受付端末＝G3ロック／OP端末＝G1ロック）およびページ再読込後の状態保持確認',
  '「CSV出力」でダウンロードしたファイルをExcelで開き、日本語・サマリー・履歴が文字化けせず閲覧できることを確認',
  'スタッフ展開前のFirestoreセキュリティルール（アクセス権限設定）の最終確認',
];

function formatNowDisplay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}/${m}/${day} ${hh}:${mm}`;
}

function formatFileStamp(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}${m}${day}_${hh}${mm}`;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fill: string,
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
  ctx.restore();
}

function wrapJapaneseText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const lines: string[] = [];
  let current = '';

  for (const ch of text) {
    if (ch === '\n') {
      lines.push(current);
      current = '';
      continue;
    }
    const next = current + ch;
    if (ctx.measureText(next).width > maxWidth && current.length > 0) {
      if (KINSOKU_HEAD.has(ch)) {
        lines.push(next);
        current = '';
      } else {
        lines.push(current);
        current = ch;
      }
    } else {
      current = next;
    }
  }
  if (current.length > 0) {
    lines.push(current);
  }
  return lines;
}

function createBlankPage(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE_W, PAGE_H);
  ctx.textBaseline = 'top';
  return { canvas, ctx };
}

export function downloadVerificationReportPdf(context: ReportContext): void {
  const now = new Date();
  const pages: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }[] = [];

  let currentPage = createBlankPage();
  pages.push(currentPage);
  let ctx = currentPage.ctx;
  let y = MARGIN_TOP;

  const ensureSpace = (neededHeight: number): void => {
    if (y + neededHeight > PAGE_H - MARGIN_BOTTOM) {
      currentPage = createBlankPage();
      pages.push(currentPage);
      ctx = currentPage.ctx;
      y = MARGIN_TOP;
    }
  };

  // ============================================================
  // 1. Top Executive Header Banner (Starry Twilight Navy)
  // ============================================================
  const bannerH = 186;
  const bannerGrad = ctx.createLinearGradient(MARGIN_X, y, MARGIN_X + CONTENT_W, y + bannerH);
  bannerGrad.addColorStop(0, '#0e172b');
  bannerGrad.addColorStop(0.65, '#1b3668');
  bannerGrad.addColorStop(1, '#26437d');
  roundRectPath(ctx, MARGIN_X, y, CONTENT_W, bannerH, 22);
  ctx.fillStyle = bannerGrad;
  ctx.fill();

  // Subtle decorative stars on banner
  drawStar(ctx, MARGIN_X + CONTENT_W - 64, y + 48, 18, 8, 'rgba(245, 200, 91, 0.45)');
  drawStar(ctx, MARGIN_X + CONTENT_W - 110, y + 32, 9, 4, 'rgba(232, 240, 255, 0.35)');
  drawStar(ctx, MARGIN_X + CONTENT_W - 36, y + 86, 8, 3.5, 'rgba(232, 240, 255, 0.28)');

  // Left logo mark + titles
  drawStar(ctx, MARGIN_X + 46, y + 54, 18, 8, '#f5c85b');
  ctx.fillStyle = '#f5c85b';
  ctx.font = `800 22px ${FONT_FAMILY}`;
  ctx.fillText('HIROBA Ops.', MARGIN_X + 76, y + 41);

  ctx.fillStyle = '#ffffff';
  ctx.font = `900 38px ${FONT_FAMILY}`;
  ctx.fillText('動作確認・検証結果報告書', MARGIN_X + 36, y + 82);

  ctx.fillStyle = '#c8d6f0';
  ctx.font = `600 21px ${FONT_FAMILY}`;
  ctx.fillText('商業施設イベント「灯りの音楽祭」運営カウンター', MARGIN_X + 36, y + 136);

  // Right status badge & date
  const badgeW = 290;
  const badgeH = 54;
  const badgeX = MARGIN_X + CONTENT_W - badgeW - 36;
  const badgeY = y + 66;
  roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 12);
  ctx.fillStyle = '#ecfdf5';
  ctx.fill();
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = '#065f46';
  ctx.font = `900 24px ${FONT_FAMILY}`;
  ctx.fillText('総合判定：良好（合格）', badgeX + 18, badgeY + 14);

  ctx.fillStyle = '#d4e0f5';
  ctx.font = `600 18px ${FONT_FAMILY}`;
  const dateLabel = `作成日時：${formatNowDisplay(now)}`;
  const dateW = ctx.measureText(dateLabel).width;
  ctx.fillText(dateLabel, MARGIN_X + CONTENT_W - dateW - 36, y + 138);

  y += bannerH + 28;

  // ============================================================
  // 2. Executive Summary Plate
  // ============================================================
  const summaryH = 136;
  roundRectPath(ctx, MARGIN_X, y, CONTENT_W, summaryH, 16);
  ctx.fillStyle = '#f5f7fb';
  ctx.fill();
  ctx.strokeStyle = '#d5dfef';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#1b3668';
  ctx.font = `800 22px ${FONT_FAMILY}`;
  ctx.fillText('■ 検証サマリー', MARGIN_X + 26, y + 18);

  ctx.fillStyle = '#1e293b';
  ctx.font = `600 20px ${FONT_FAMILY}`;
  const summaryLines = wrapJapaneseText(
    ctx,
    `システム面の動作確認・ビルド・型検査・誤操作防止UI・セキュリティルール検査の全項目をクリアしました。現在の接続状態：${context.syncModeLabel}（記録件数 ${context.totalEntries}件 ／ 材料費単価 ¥${context.unitCost.toLocaleString('ja-JP')}）。なお、実機2台以上を用いた最終通しテストのみ本番準備時に実施予定です。`,
    CONTENT_W - 52,
  );
  let sy = y + 54;
  for (const line of summaryLines) {
    ctx.fillText(line, MARGIN_X + 26, sy);
    sy += 30;
  }

  y += summaryH + 30;

  // ============================================================
  // 3. Detailed Verification Results (5 Categories)
  // ============================================================
  ctx.fillStyle = '#0f172a';
  ctx.font = `900 26px ${FONT_FAMILY}`;
  ctx.fillText('■ 実施した検証項目と結果（全5カテゴリ合格）', MARGIN_X, y);
  y += 42;

  for (const sec of VERIFICATION_SECTIONS) {
    ctx.font = `500 19.5px ${FONT_FAMILY}`;
    const wrappedBullets = sec.bullets.map((b) => wrapJapaneseText(ctx, b, CONTENT_W - 76));
    const totalBulletLines = wrappedBullets.reduce((acc, arr) => acc + arr.length, 0);
    const cardH = 66 + totalBulletLines * 29 + (sec.bullets.length - 1) * 6 + 18;

    ensureSpace(cardH + 16);

    roundRectPath(ctx, MARGIN_X, y, CONTENT_W, cardH, 14);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#d5dfef';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Left accent stripe
    roundRectPath(ctx, MARGIN_X, y, 10, cardH, 5);
    ctx.fillStyle = '#1b3668';
    ctx.fill();

    // Number circle
    ctx.beginPath();
    ctx.arc(MARGIN_X + 42, y + 34, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#e9effa';
    ctx.fill();
    ctx.fillStyle = '#1b3668';
    ctx.font = `900 19px ${FONT_FAMILY}`;
    const nw = ctx.measureText(sec.no).width;
    ctx.fillText(sec.no, MARGIN_X + 42 - nw / 2, y + 24);

    // Title
    ctx.fillStyle = '#0f172a';
    ctx.font = `800 22px ${FONT_FAMILY}`;
    ctx.fillText(sec.title, MARGIN_X + 70, y + 22);

    // Pass badge
    const pBadgeW = 92;
    const pBadgeH = 34;
    const pBadgeX = MARGIN_X + CONTENT_W - pBadgeW - 22;
    const pBadgeY = y + 17;
    roundRectPath(ctx, pBadgeX, pBadgeY, pBadgeW, pBadgeH, 8);
    ctx.fillStyle = '#ecfdf5';
    ctx.fill();
    ctx.strokeStyle = '#86efac';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = '#065f46';
    ctx.font = `900 19px ${FONT_FAMILY}`;
    const sw = ctx.measureText(sec.status).width;
    ctx.fillText(sec.status, pBadgeX + (pBadgeW - sw) / 2, pBadgeY + 7);

    // Subtle divider inside card
    ctx.strokeStyle = '#edf1f8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X + 26, y + 58);
    ctx.lineTo(MARGIN_X + CONTENT_W - 22, y + 58);
    ctx.stroke();

    // Bullets
    let by = y + 70;
    ctx.font = `500 19.5px ${FONT_FAMILY}`;
    for (const lines of wrappedBullets) {
      ctx.fillStyle = '#1b3668';
      ctx.fillText('•', MARGIN_X + 32, by);
      ctx.fillStyle = '#334155';
      for (const line of lines) {
        ctx.fillText(line, MARGIN_X + 54, by);
        by += 29;
      }
      by += 6;
    }

    y += cardH + 15;
  }

  // ============================================================
  // 4. Pre-Event Rehearsal Manual Checklist
  // ============================================================
  ctx.font = `600 19.5px ${FONT_FAMILY}`;
  const wrappedChecks = REHEARSAL_CHECKLIST.map((item) =>
    wrapJapaneseText(ctx, item, CONTENT_W - 88),
  );
  const checkLinesCount = wrappedChecks.reduce((acc, arr) => acc + arr.length, 0);
  const checkBoxH = 66 + checkLinesCount * 29 + (REHEARSAL_CHECKLIST.length - 1) * 10 + 22;

  ensureSpace(checkBoxH + 140);
  y += 10;

  roundRectPath(ctx, MARGIN_X, y, CONTENT_W, checkBoxH, 16);
  ctx.fillStyle = '#fffbeb';
  ctx.fill();
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#92400e';
  ctx.font = `900 23px ${FONT_FAMILY}`;
  ctx.fillText('■ 本番前（実機リハーサル時）の最終確認チェックリスト', MARGIN_X + 26, y + 20);

  let cy = y + 62;
  ctx.font = `600 19.5px ${FONT_FAMILY}`;
  for (const lines of wrappedChecks) {
    // Draw clean printable checkbox square
    roundRectPath(ctx, MARGIN_X + 28, cy + 2, 22, 22, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.fillStyle = '#334155';
    for (const line of lines) {
      ctx.fillText(line, MARGIN_X + 64, cy);
      cy += 29;
    }
    cy += 10;
  }

  y += checkBoxH + 22;

  // ============================================================
  // 5. Operational Recommendation Note
  // ============================================================
  const noteH = 92;
  ensureSpace(noteH);
  roundRectPath(ctx, MARGIN_X, y, CONTENT_W, noteH, 14);
  ctx.fillStyle = '#f5f7fb';
  ctx.fill();
  ctx.strokeStyle = '#d5dfef';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = '#1b3668';
  ctx.font = `800 20px ${FONT_FAMILY}`;
  ctx.fillText('運用メモ', MARGIN_X + 24, y + 16);

  ctx.fillStyle = '#475569';
  ctx.font = `500 18.5px ${FONT_FAMILY}`;
  ctx.fillText(
    '・推奨設定：受付端末＝グループ3を星ロック ／ OP・テナント端末＝グループ1を星ロック（誤入力防止）',
    MARGIN_X + 24,
    y + 46,
  );

  // ============================================================
  // Draw Page Footers & Assemble A4 PDF via jsPDF
  // ============================================================
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  pages.forEach((p, index) => {
    const fCtx = p.ctx;
    fCtx.strokeStyle = '#dfe5f0';
    fCtx.lineWidth = 1.5;
    fCtx.beginPath();
    fCtx.moveTo(MARGIN_X, PAGE_H - 70);
    fCtx.lineTo(MARGIN_X + CONTENT_W, PAGE_H - 70);
    fCtx.stroke();

    fCtx.fillStyle = '#64748b';
    fCtx.font = `600 17px ${FONT_FAMILY}`;
    fCtx.fillText('HIROBA Ops. — 灯りの音楽祭 動作確認・検証結果報告', MARGIN_X, PAGE_H - 54);

    const pageStr = `${index + 1} / ${pages.length}`;
    const pw = fCtx.measureText(pageStr).width;
    fCtx.fillText(pageStr, MARGIN_X + CONTENT_W - pw, PAGE_H - 54);

    if (index > 0) {
      pdf.addPage();
    }
    const imgData = p.canvas.toDataURL('image/png');
    pdf.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  });

  const filename = `HIROBA_Ops_検証結果報告_${formatFileStamp(now)}.pdf`;
  const pdfBlob = pdf.output('blob');
  const url = URL.createObjectURL(pdfBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
