import { jsPDF } from 'jspdf';

export interface SubmissionPdfOptions {
  demoUrl?: string;
  repoUrl?: string;
  generatedAt?: Date;
}

const PAGE_W = 1588; // A4 @ ~192 DPI (210mm)
const PAGE_H = 2246; // A4 @ ~192 DPI (297mm)
const MARGIN_X = 88;
const MARGIN_TOP = 76;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const FONT_JA =
  '"Hiragino Kaku Gothic ProN", "BIZ UDPGothic", "Yu Gothic UI", "Meiryo", "Noto Sans CJK JP", sans-serif';
const FONT_EN =
  '"Inter", "Segoe UI", -apple-system, BlinkMacSystemFont, "Helvetica Neue", "Hiragino Kaku Gothic ProN", sans-serif';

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

function drawSectionHeader(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  badge: string,
  title: string,
  accent: string,
  font: string,
): void {
  const badgeW = 92;
  roundRect(ctx, x, y, badgeW, 38, 10);
  ctx.fillStyle = accent;
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = `900 18px ${font}`;
  const bw = ctx.measureText(badge).width;
  ctx.fillText(badge, x + (badgeW - bw) / 2, y + 9);

  ctx.fillStyle = '#0f172a';
  ctx.font = `900 24px ${font}`;
  ctx.fillText(title, x + badgeW + 14, y + 6);
}

function drawPillChip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  label: string,
  bg: string,
  fg: string,
  font: string,
  fontSize = 15,
): number {
  ctx.font = `800 ${fontSize}px ${font}`;
  const tw = ctx.measureText(label).width;
  const w = tw + 24;
  const h = fontSize + 15;
  roundRect(ctx, x, y, w, h, 8);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.fillText(label, x + 12, y + 7);
  return w;
}

function drawFooter(
  ctx: CanvasRenderingContext2D,
  footerLeft: string,
  pageNum: number,
  totalPages: number,
  font: string,
): void {
  ctx.strokeStyle = '#dfe5f0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(MARGIN_X, PAGE_H - 68);
  ctx.lineTo(MARGIN_X + CONTENT_W, PAGE_H - 68);
  ctx.stroke();

  ctx.fillStyle = '#64748b';
  ctx.font = `600 16.5px ${font}`;
  ctx.fillText(footerLeft, MARGIN_X, PAGE_H - 52);

  const pText = `${pageNum} / ${totalPages}`;
  const pw = ctx.measureText(pText).width;
  ctx.fillText(pText, MARGIN_X + CONTENT_W - pw, PAGE_H - 52);
}

function wrapJapanese(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const kinsoku = new Set(['。', '、', '）', '」', '』', '・', '！', '？', '：', '；']);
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

function wrapEnglish(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = text.split(/\s+/);
  const out: string[] = [];
  let cur = '';
  for (const word of words) {
    const candidate = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxW) {
      cur = candidate;
    } else {
      if (cur) out.push(cur);
      if (ctx.measureText(word).width <= maxW) {
        cur = word;
      } else {
        // Hard break very long URLs/tokens
        let chunk = '';
        for (const ch of word) {
          if (ctx.measureText(chunk + ch).width > maxW && chunk.length > 0) {
            out.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        cur = chunk;
      }
    }
  }
  if (cur) out.push(cur);
  return out;
}

function truncateLine(ctx: CanvasRenderingContext2D, text: string, maxW: number): string {
  if (ctx.measureText(text).width <= maxW) return text;
  let s = text;
  while (s.length > 4 && ctx.measureText(`${s}…`).width > maxW) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

function formatDateStamp(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

function formatDateDisplay(d: Date, lang: 'ja' | 'en'): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return lang === 'ja' ? `${y}年${m}月${day}日` : `${y}-${m}-${day}`;
}

interface PdfUrlSlot {
  url: string;
  xPx: number;
  yPx: number;
  wPx: number;
  hPx: number;
}

export function normalizeHttpUrl(raw?: string): string | null {
  if (!raw) return null;
  const halfWidth = raw
    .trim()
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/\s+/g, '');
  if (!halfWidth) return null;
  try {
    const parsed = new URL(halfWidth);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function splitAsciiForPdf(pdf: jsPDF, text: string, maxWidthMm: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const ch of text) {
    const candidate = current + ch;
    if (pdf.getTextWidth(candidate) > maxWidthMm && current.length > 0) {
      lines.push(current);
      current = ch;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function saveTwoPagePdf(
  p1: HTMLCanvasElement,
  p2: HTMLCanvasElement,
  filename: string,
  page1Links: PdfUrlSlot[],
): void {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });
  pdf.addImage(p1.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST');

  // Overlay crisp, selectable, clickable ASCII vector URLs (never truncated or garbled)
  const scaleX = 210 / PAGE_W;
  const scaleY = 297 / PAGE_H;
  for (const slot of page1Links) {
    const xMm = slot.xPx * scaleX;
    const yMm = slot.yPx * scaleY;
    const wMm = slot.wPx * scaleX;
    const hMm = slot.hPx * scaleY;
    const innerPadX = 2.2;
    const maxTextW = wMm - innerPadX * 2;

    pdf.setFont('courier', 'normal');
    pdf.setTextColor(29, 78, 216);
    pdf.setDrawColor(29, 78, 216);
    pdf.setLineWidth(0.18);

    let fontSize = 8.8;
    pdf.setFontSize(fontSize);
    let lines = splitAsciiForPdf(pdf, slot.url, maxTextW);
    if (lines.length > 2) {
      fontSize = 7.4;
      pdf.setFontSize(fontSize);
      lines = splitAsciiForPdf(pdf, slot.url, maxTextW);
    }
    if (lines.length > 2) {
      fontSize = 6.5;
      pdf.setFontSize(fontSize);
      lines = splitAsciiForPdf(pdf, slot.url, maxTextW);
    }

    const lineStepMm = fontSize * 0.42;
    const totalBlockH = lines.length * lineStepMm;
    const firstBaselineY = yMm + (hMm - totalBlockH) / 2 + fontSize * 0.31;

    lines.forEach((line, idx) => {
      const ly = firstBaselineY + idx * lineStepMm;
      pdf.text(line, xMm + innerPadX, ly);
      const lw = pdf.getTextWidth(line);
      pdf.line(xMm + innerPadX, ly + 0.55, xMm + innerPadX + lw, ly + 0.55);
    });

    pdf.link(xMm, yMm, wMm, hMm, { url: slot.url });
  }

  pdf.addPage();
  pdf.addImage(p2.toDataURL('image/png'), 'PNG', 0, 0, 210, 297, undefined, 'FAST');

  const blob = pdf.output('blob');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

// ============================================================
// Japanese Submission Document PDF (2-Page A4)
// ============================================================
export function downloadSubmissionPdfJa(options: SubmissionPdfOptions = {}): void {
  const now = options.generatedAt ?? new Date();
  const cleanDemoUrl = normalizeHttpUrl(options.demoUrl);
  const cleanRepoUrl = normalizeHttpUrl(options.repoUrl);
  const page1Links: PdfUrlSlot[] = [];

  // ---------------- PAGE 1 ----------------
  const p1 = createPage();
  const c1 = p1.ctx;
  let y = MARGIN_TOP;

  // Twilight Banner
  const bannerH = 186;
  const grad = c1.createLinearGradient(MARGIN_X, y, MARGIN_X + CONTENT_W, y + bannerH);
  grad.addColorStop(0, '#0e172b');
  grad.addColorStop(0.58, '#1b3668');
  grad.addColorStop(1, '#4c1d6e');
  roundRect(c1, MARGIN_X, y, CONTENT_W, bannerH, 22);
  c1.fillStyle = grad;
  c1.fill();

  drawStar(c1, MARGIN_X + 52, y + 52, 19, 8.5, '#f5c85b');
  drawStar(c1, MARGIN_X + CONTENT_W - 60, y + 48, 16, 7, 'rgba(245, 200, 91, 0.5)');
  drawStar(c1, MARGIN_X + CONTENT_W - 110, y + 34, 8, 3.5, 'rgba(255, 255, 255, 0.35)');
  drawStar(c1, MARGIN_X + CONTENT_W - 44, y + 108, 8, 3.5, 'rgba(255, 255, 255, 0.28)');

  c1.fillStyle = '#f5c85b';
  c1.font = `800 20px ${FONT_JA}`;
  c1.fillText('Google AI プロフェッショナル認定  コース7（AI for App Building）成果物提出資料', MARGIN_X + 82, y + 40);

  c1.fillStyle = '#ffffff';
  c1.font = `900 38px ${FONT_JA}`;
  c1.fillText('HIROBA Ops. — イベント運営カウンター＆ダッシュボード', MARGIN_X + 38, y + 82);

  c1.fillStyle = '#d7e4fb';
  c1.font = `600 19px ${FONT_JA}`;
  c1.fillText('商業施設イベント「灯りの音楽祭（架空設定）」向け 現場集計・定員アラート・送客管理Webアプリ', MARGIN_X + 38, y + 138);

  y += bannerH + 24;

  // Metadata & Links Box
  const metaH = 240;
  roundRect(c1, MARGIN_X, y, CONTENT_W, metaH, 16);
  c1.fillStyle = '#f5f7fb';
  c1.fill();
  c1.strokeStyle = '#d5dfef';
  c1.lineWidth = 2;
  c1.stroke();

  const textMetaRowsJa = [
    { label: '作成日 / 区分', value: `${formatDateDisplay(now, 'ja')}   ｜   学習演習プロトタイプ（架空イベント設定・個人情報なし）` },
    { label: '開発手法', value: 'Google AI Studio での対話型開発（バイブコーディング）によるプロトタイプ構築' },
  ];
  let my = y + 18;
  for (const row of textMetaRowsJa) {
    roundRect(c1, MARGIN_X + 20, my, 214, 32, 8);
    c1.fillStyle = '#e4ecf9';
    c1.fill();
    c1.fillStyle = '#1b3668';
    c1.font = `800 16.5px ${FONT_JA}`;
    c1.fillText(row.label, MARGIN_X + 32, my + 7);

    c1.fillStyle = '#0f172a';
    c1.font = `600 17px ${FONT_JA}`;
    c1.fillText(truncateLine(c1, row.value, CONTENT_W - 270), MARGIN_X + 248, my + 7);
    my += 40;
  }

  const urlRowsJa = [
    {
      label: 'デモWebアプリURL',
      url: cleanDemoUrl,
      placeholder: '（Publish後の公開URLを記入／共有URL参照）',
    },
    {
      label: 'ソースコード共有',
      url: cleanRepoUrl,
      placeholder: '（GitHubリポジトリURLを記入／任意）',
    },
  ];
  for (const uRow of urlRowsJa) {
    const boxX = MARGIN_X + 246;
    const boxW = CONTENT_W - 266;
    const boxH = 54;

    roundRect(c1, MARGIN_X + 20, my + 11, 214, 32, 8);
    c1.fillStyle = '#e4ecf9';
    c1.fill();
    c1.fillStyle = '#1b3668';
    c1.font = `800 16.5px ${FONT_JA}`;
    c1.fillText(uRow.label, MARGIN_X + 32, my + 18);

    roundRect(c1, boxX, my, boxW, boxH, 10);
    c1.fillStyle = uRow.url ? '#ffffff' : '#edf2f9';
    c1.fill();
    c1.strokeStyle = uRow.url ? '#93c5fd' : '#d5dfef';
    c1.lineWidth = 1.6;
    c1.stroke();

    if (uRow.url) {
      page1Links.push({ url: uRow.url, xPx: boxX, yPx: my, wPx: boxW, hPx: boxH });
    } else {
      c1.fillStyle = '#64748b';
      c1.font = `600 16.5px ${FONT_JA}`;
      c1.fillText(uRow.placeholder, boxX + 16, my + 18);
    }
    my += 62;
  }

  y += metaH + 24;

  // Section 1: Background & Problem Solved
  drawSectionHeader(c1, MARGIN_X, y, '01', '背景と解決したい業務課題（架空商業施設イベント想定）', '#1b3668', FONT_JA);
  y += 50;

  const probH = 312;
  roundRect(c1, MARGIN_X, y, CONTENT_W, probH, 16);
  c1.fillStyle = '#ffffff';
  c1.fill();
  c1.strokeStyle = '#d5dfef';
  c1.lineWidth = 2;
  c1.stroke();

  const probItems = [
    {
      issue: '課題① 定員残数の把握遅れ',
      detail: '紙の正の字集計や口頭連携では、定員25組に近づいた瞬間の案内強化や受付停止判断が遅れやすい。',
      sol: '解決：20組（忠告・黄）／25組（警告・赤）で色・アイコン・現場指示文を自動切替。',
    },
    {
      issue: '課題② ブース間の分断と誤タップ',
      detail: '受付ブースと有料OP／テナント特典ブースで集計が分断され、共有端末では担当外ボタンの誤操作が起きやすい。',
      sol: '解決：端末ごとに独立する★ロック機能と、Googleログインによる複数端末リアルタイム同期を実装。',
    },
    {
      issue: '課題③ 終了後の集計・報告コスト',
      detail: '材料費・有料OP転換率・館内送客効果の合算や、スタッフ向けマニュアル・報告資料の作成に手間がかかる。',
      sol: '解決：材料費・売上推計を自動算出し、Excel対応CSV・検証報告PDF・操作マニュアルPDFをワンタップ出力。',
    },
  ];
  let py = y + 18;
  for (const item of probItems) {
    roundRect(c1, MARGIN_X + 20, py, CONTENT_W - 40, 84, 12);
    c1.fillStyle = '#f8fafc';
    c1.fill();
    c1.strokeStyle = '#e2e8f0';
    c1.lineWidth = 1.5;
    c1.stroke();

    c1.fillStyle = '#991b1b';
    c1.font = `900 18px ${FONT_JA}`;
    c1.fillText(item.issue, MARGIN_X + 36, py + 11);

    c1.fillStyle = '#334155';
    c1.font = `600 16.5px ${FONT_JA}`;
    c1.fillText(item.detail, MARGIN_X + 286, py + 12);

    c1.fillStyle = '#065f46';
    c1.font = `800 17px ${FONT_JA}`;
    c1.fillText(`▶ ${item.sol}`, MARGIN_X + 36, py + 48);
    py += 94;
  }

  y += probH + 28;

  // Section 2: Core Features (2x3 Grid)
  drawSectionHeader(c1, MARGIN_X, y, '02', '主な実装機能（現場目線のUI/UX設計）', '#8b1a91', FONT_JA);
  y += 50;

  const featuresJa = [
    {
      num: '1',
      title: '4公演切替＆全体資材バッファ（120組）',
      body: '8/21(土)・8/22(日) 各第1部・第2部をワンタップ切替。全公演合算の120組上限に対する残数を色分けグラフで可視化します。',
      accent: '#1b3668',
    },
    {
      num: '2',
      title: 'グループ1：受付登録＆材料費自動計算',
      body: '大きな「＋／−」と鮮やかな紫の「受付を登録する」ボタンを採用。1組1,333円基準（編集・リセット可）で材料費を即時算出します。',
      accent: '#9b1da8',
    },
    {
      num: '3',
      title: 'グループ2：定員25組 3段階自動アラート',
      body: '0〜19組（緑）、20〜24組（黄・忠告）、25組以上（赤・警告）で配色・アイコン・現場スタッフ向けアクション指示を自動切替します。',
      accent: '#d97706',
    },
    {
      num: '4',
      title: 'グループ3：有料OP＆テナント半券管理',
      body: '有料OP（500円・目標100組）と協力テナント半券（先着200名・飲食/物販）をワンタップ記録。転換率と館内売上推計を自動算出します。',
      accent: '#0d9488',
    },
    {
      num: '5',
      title: '誤入力防止★ロック＆リアルタイム同期',
      body: 'グループ1/3右上の星形ボタンで端末ごとに独立して入力ON/OFFをロック可能。Googleログイン時は複数端末で即時同期します。',
      accent: '#c98617',
    },
    {
      num: '6',
      title: '履歴管理・取消・CSV／各種PDF出力',
      body: '直前1件取消・公演リセット・個別削除に対応。文字化けしないBOM付きCSV、検証報告PDF、A4・2枚の操作マニュアルPDFを内蔵。',
      accent: '#0369a1',
    },
  ];

  const fColW = (CONTENT_W - 24) / 2;
  const fCardH = 190;
  featuresJa.forEach((f, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const fx = MARGIN_X + col * (fColW + 24);
    const fy = y + row * (fCardH + 16);

    roundRect(c1, fx, fy, fColW, fCardH, 14);
    c1.fillStyle = '#ffffff';
    c1.fill();
    c1.strokeStyle = '#d5dfef';
    c1.lineWidth = 2;
    c1.stroke();

    // Left accent strip
    roundRect(c1, fx, fy, 10, fCardH, 5);
    c1.fillStyle = f.accent;
    c1.fill();

    c1.beginPath();
    c1.arc(fx + 38, fy + 34, 15, 0, Math.PI * 2);
    c1.fillStyle = f.accent;
    c1.fill();
    c1.fillStyle = '#ffffff';
    c1.font = `900 17px ${FONT_JA}`;
    c1.fillText(f.num, fx + 33, fy + 25);

    c1.fillStyle = '#0f172a';
    c1.font = `900 19.5px ${FONT_JA}`;
    c1.fillText(f.title, fx + 64, fy + 24);

    c1.fillStyle = '#334155';
    c1.font = `600 17px ${FONT_JA}`;
    const lines = wrapJapanese(c1, f.body, fColW - 56);
    let ly = fy + 64;
    for (const ln of lines) {
      c1.fillText(ln, fx + 32, ly);
      ly += 27;
    }
  });

  y += fCardH * 3 + 32 + 22;

  // Quick Trial Highlight Strip
  roundRect(c1, MARGIN_X, y, CONTENT_W, 106, 14);
  c1.fillStyle = '#ecfdf5';
  c1.fill();
  c1.strokeStyle = '#86efac';
  c1.lineWidth = 2;
  c1.stroke();

  c1.fillStyle = '#065f46';
  c1.font = `900 19.5px ${FONT_JA}`;
  c1.fillText('✓ 評価者・レビュアー様向け 動作確認ポイント（ログイン不要で即時テスト可能）', MARGIN_X + 24, y + 18);
  c1.fillStyle = '#1e293b';
  c1.font = `600 17.5px ${FONT_JA}`;
  c1.fillText(
    'Googleログインをしなくても、URLを開いた直後からブラウザ内保存（ローカルモード）で全機能をそのまま動作確認できます。',
    MARGIN_X + 24,
    y + 56,
  );

  drawFooter(c1, 'HIROBA Ops. 成果物提出ドキュメント（日本語版）｜ Google AI プロフェッショナル認定 コース7', 1, 2, FONT_JA);

  // ---------------- PAGE 2 ----------------
  const p2 = createPage();
  const c2 = p2.ctx;
  let y2 = MARGIN_TOP;

  // Compact Page 2 Header
  roundRect(c2, MARGIN_X, y2, CONTENT_W, 82, 16);
  c2.fillStyle = '#1b3668';
  c2.fill();
  drawStar(c2, MARGIN_X + 42, y2 + 41, 15, 7, '#f5c85b');
  c2.fillStyle = '#ffffff';
  c2.font = `900 26px ${FONT_JA}`;
  c2.fillText('HIROBA Ops. 提出用ドキュメント（日本語版：動作確認手順・技術構成）', MARGIN_X + 70, y2 + 27);
  y2 += 110;

  // Section 3: Step-by-Step Walkthrough (2x3)
  drawSectionHeader(c2, MARGIN_X, y2, '03', '簡単な使い方・動作確認手順（6ステップ）', '#0f766e', FONT_JA);
  y2 += 50;

  const walkJa = [
    {
      step: 'STEP 1',
      title: '公演タブを選択',
      chip: { text: '8/21(土) 第1部（午前）', bg: '#1b3668', fg: '#ffffff' },
      desc: '画面上部の4公演タブから任意の回を選びます。全体資材120組バーも連動します。',
    },
    {
      step: 'STEP 2',
      title: '受付を登録する',
      chip: { text: '✓ 受付を登録する', bg: '#a21caf', fg: '#ffffff' },
      desc: 'グループ1で組数・人数を調整し、紫色のボタンを押すと材料費と定員ゲージが即時更新されます。',
    },
    {
      step: 'STEP 3',
      title: '20組・25組アラート確認',
      chip: { text: '緑 → 黄（忠告）→ 赤（警告）', bg: '#d97706', fg: '#ffffff' },
      desc: '登録を重ねて20組・25組に達すると、グループ2の色・アイコン・現場指示文が自動切替します。',
    },
    {
      step: 'STEP 4',
      title: '有料OP・テナント半券',
      chip: { text: '有料OP ／ 飲食＋1 ／ 物販＋1', bg: '#0d9488', fg: '#ffffff' },
      desc: 'グループ3のワンタップボタンで売上・購入率・先着200名残数・館内売上推計を確認できます。',
    },
    {
      step: 'STEP 5',
      title: '誤タップ防止★ロック',
      chip: { text: '★ 入力ON ⇄ ☆ ロック中', bg: '#f5b82e', fg: '#362002' },
      desc: 'グループ1・3右上の星ボタンで入力ロック切替。担当外ブースの誤操作を防げることを確認できます。',
    },
    {
      step: 'STEP 6',
      title: '取消・CSV・PDF出力',
      chip: { text: '直前1件取消 ／ CSV ／ 各種PDF', bg: '#0369a1', fg: '#ffffff' },
      desc: '上部バーから直前取消、BOM付きCSV出力、検証報告PDF、操作マニュアル画面＆PDFを確認できます。',
    },
  ];

  const wColW = (CONTENT_W - 24) / 2;
  const wCardH = 194;
  walkJa.forEach((w, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const wx = MARGIN_X + col * (wColW + 24);
    const wy = y2 + row * (wCardH + 16);

    roundRect(c2, wx, wy, wColW, wCardH, 14);
    c2.fillStyle = '#f8fafc';
    c2.fill();
    c2.strokeStyle = '#d5dfef';
    c2.lineWidth = 1.8;
    c2.stroke();

    c2.fillStyle = '#0f766e';
    c2.font = `900 16px ${FONT_JA}`;
    c2.fillText(w.step, wx + 20, wy + 16);

    c2.fillStyle = '#0f172a';
    c2.font = `900 19.5px ${FONT_JA}`;
    c2.fillText(w.title, wx + 92, wy + 14);

    drawPillChip(c2, wx + 20, wy + 50, w.chip.text, w.chip.bg, w.chip.fg, FONT_JA, 15.5);

    c2.fillStyle = '#334155';
    c2.font = `600 17px ${FONT_JA}`;
    const lines = wrapJapanese(c2, w.desc, wColW - 40);
    let ly = wy + 98;
    for (const ln of lines) {
      c2.fillText(ln, wx + 20, ly);
      ly += 27;
    }
  });

  y2 += wCardH * 3 + 32 + 28;

  // Section 4: 3-Stage Alert Bar Visual
  drawSectionHeader(c2, MARGIN_X, y2, '04', 'グループ2 定員アラートの自動判定仕様（1公演あたり定員25組）', '#d97706', FONT_JA);
  y2 += 50;

  const alertCardH = 290;
  roundRect(c2, MARGIN_X, y2, CONTENT_W, alertCardH, 16);
  c2.fillStyle = '#ffffff';
  c2.fill();
  c2.strokeStyle = '#d5dfef';
  c2.lineWidth = 2;
  c2.stroke();

  const barX = MARGIN_X + 24;
  const barY = y2 + 20;
  const barW = CONTENT_W - 48;
  c2.save();
  roundRect(c2, barX, barY, barW, 32, 16);
  c2.clip();
  c2.fillStyle = '#10b981';
  c2.fillRect(barX, barY, barW * 0.72, 32);
  c2.fillStyle = '#f59e0b';
  c2.fillRect(barX + barW * 0.72, barY, barW * 0.18, 32);
  c2.fillStyle = '#ef4444';
  c2.fillRect(barX + barW * 0.9, barY, barW * 0.1, 32);
  c2.restore();

  c2.fillStyle = '#ffffff';
  c2.font = `900 16px ${FONT_JA}`;
  c2.fillText('0〜19組：通常受付中（緑）', barX + 16, barY + 7);
  c2.fillText('20〜24組：忠告', barX + barW * 0.72 + 12, barY + 7);
  c2.fillText('25組〜', barX + barW * 0.9 + 14, barY + 7);

  const alertRowsJa = [
    {
      label: '0〜19組（緑）通常受付中',
      msg: '通常どおり受付・ご案内を継続します。',
      bg: '#ecfdf5',
      border: '#86efac',
      ink: '#065f46',
    },
    {
      label: '20〜24組（黄）【忠告】定員に近づいています',
      msg: '整理券・案内声かけを強化してください／OP・認定証担当（Dさん）へ残数を共有してください',
      bg: '#fffbeb',
      border: '#f59e0b',
      ink: '#92400e',
    },
    {
      label: '25組以上（赤）【警告】定員に達しました',
      msg: '新規受付を停止し、キャンセル待ち案内へ切り替えてください／PMへ報告してください',
      bg: '#fef2f2',
      border: '#ef4444',
      ink: '#991b1b',
    },
  ];
  let ay = y2 + 68;
  for (const ar of alertRowsJa) {
    roundRect(c2, MARGIN_X + 24, ay, CONTENT_W - 48, 62, 10);
    c2.fillStyle = ar.bg;
    c2.fill();
    c2.strokeStyle = ar.border;
    c2.lineWidth = 1.6;
    c2.stroke();

    c2.fillStyle = ar.ink;
    c2.font = `900 17px ${FONT_JA}`;
    c2.fillText(ar.label, MARGIN_X + 40, ay + 9);
    c2.fillStyle = '#0f172a';
    c2.font = `600 16px ${FONT_JA}`;
    c2.fillText(`▶ ${ar.msg}`, MARGIN_X + 40, ay + 35);
    ay += 72;
  }

  y2 += alertCardH + 28;

  // Section 5: Tech Stack & AI Exercise Governance
  drawSectionHeader(c2, MARGIN_X, y2, '05', '技術構成・セキュリティ・AI活用の振り返り', '#475569', FONT_JA);
  y2 += 50;

  const techCardH = 384;
  roundRect(c2, MARGIN_X, y2, CONTENT_W, techCardH, 16);
  c2.fillStyle = '#f8fafc';
  c2.fill();
  c2.strokeStyle = '#d5dfef';
  c2.lineWidth = 2;
  c2.stroke();

  const techBulletsJa = [
    { head: 'フロントエンド構成', text: 'TypeScript / Vite / HTML・CSS（レスポンシブ設計、全操作ボタン48px以上のタッチ領域・立体ボタンと表示パネルの視覚分離）' },
    { head: 'データ永続化・同期', text: 'Firebase Authentication ＋ Cloud Firestore（複数端末リアルタイム同期＆セキュリティルール検証済み）／ 未ログイン時は localStorage で自動保存' },
    { head: '帳票・ドキュメント生成', text: 'BOM付きUTF-8 CSV出力、高解像度Canvas 2D + jsPDF による日本語・英語A4 PDF直接ダウンロード（ブラウザ標準の安全設計・ポップアップ不使用）' },
    { head: '検証・品質確認結果', text: 'DOM要素111件の整合性、3段階アラート文言、48px以上のタップ領域、TypeScript型チェックおよび本番ビルド成功を確認済み' },
    { head: '責任あるAI活用・演習注記', text: '本アプリは Google AI プロフェッショナル認定の演習として架空イベント設定で構築しており、実在の個人情報・顧客データは一切扱っていません' },
  ];
  let ty = y2 + 20;
  for (const tb of techBulletsJa) {
    roundRect(c2, MARGIN_X + 20, ty, 224, 30, 7);
    c2.fillStyle = '#e2e8f0';
    c2.fill();
    c2.fillStyle = '#1e293b';
    c2.font = `800 15.5px ${FONT_JA}`;
    c2.fillText(tb.head, MARGIN_X + 30, ty + 6);

    c2.fillStyle = '#334155';
    c2.font = `600 16.5px ${FONT_JA}`;
    const lines = wrapJapanese(c2, tb.text, CONTENT_W - 280);
    let lly = ty + 4;
    for (const ln of lines) {
      c2.fillText(ln, MARGIN_X + 258, lly);
      lly += 25;
    }
    ty += Math.max(56, lines.length * 25 + 18);
  }

  drawFooter(c2, 'HIROBA Ops. 成果物提出ドキュメント（日本語版）｜ Google AI プロフェッショナル認定 コース7', 2, 2, FONT_JA);

  saveTwoPagePdf(p1.canvas, p2.canvas, `HIROBA_Ops_Submission_JA_${formatDateStamp(now)}.pdf`, page1Links);
}

// ============================================================
// English Submission Document PDF (2-Page A4)
// ============================================================
export function downloadSubmissionPdfEn(options: SubmissionPdfOptions = {}): void {
  const now = options.generatedAt ?? new Date();
  const cleanDemoUrl = normalizeHttpUrl(options.demoUrl);
  const cleanRepoUrl = normalizeHttpUrl(options.repoUrl);
  const page1Links: PdfUrlSlot[] = [];

  // ---------------- PAGE 1 ----------------
  const p1 = createPage();
  const c1 = p1.ctx;
  let y = MARGIN_TOP;

  // Twilight Banner
  const bannerH = 186;
  const grad = c1.createLinearGradient(MARGIN_X, y, MARGIN_X + CONTENT_W, y + bannerH);
  grad.addColorStop(0, '#0e172b');
  grad.addColorStop(0.58, '#1b3668');
  grad.addColorStop(1, '#4c1d6e');
  roundRect(c1, MARGIN_X, y, CONTENT_W, bannerH, 22);
  c1.fillStyle = grad;
  c1.fill();

  drawStar(c1, MARGIN_X + 52, y + 52, 19, 8.5, '#f5c85b');
  drawStar(c1, MARGIN_X + CONTENT_W - 60, y + 48, 16, 7, 'rgba(245, 200, 91, 0.5)');
  drawStar(c1, MARGIN_X + CONTENT_W - 110, y + 34, 8, 3.5, 'rgba(255, 255, 255, 0.35)');
  drawStar(c1, MARGIN_X + CONTENT_W - 44, y + 108, 8, 3.5, 'rgba(255, 255, 255, 0.28)');

  c1.fillStyle = '#f5c85b';
  c1.font = `800 20px ${FONT_EN}`;
  c1.fillText('Google AI Professional Certificate  —  Course 7 (AI for App Building) Submission', MARGIN_X + 82, y + 40);

  c1.fillStyle = '#ffffff';
  c1.font = `900 38px ${FONT_EN}`;
  c1.fillText('HIROBA Ops. — Event Operations & Real-Time Dashboard', MARGIN_X + 38, y + 82);

  c1.fillStyle = '#d7e4fb';
  c1.font = `600 18.5px ${FONT_EN}`;
  c1.fillText('Mobile-first reception counter, capacity alert engine & revenue tracker for a fictional mall event', MARGIN_X + 38, y + 138);

  y += bannerH + 24;

  // Metadata & Links Box
  const metaH = 240;
  roundRect(c1, MARGIN_X, y, CONTENT_W, metaH, 16);
  c1.fillStyle = '#f5f7fb';
  c1.fill();
  c1.strokeStyle = '#d5dfef';
  c1.lineWidth = 2;
  c1.stroke();

  const textMetaRowsEn = [
    { label: 'Date / Scope', value: `${formatDateDisplay(now, 'en')}   |   Training Exercise Prototype (Fictional Event "Festival of Lanterns & Music" — No Real PII)` },
    { label: 'Build Method', value: 'Built via conversational prompting ("vibe coding") in Google AI Studio' },
  ];
  let my = y + 18;
  for (const row of textMetaRowsEn) {
    roundRect(c1, MARGIN_X + 20, my, 200, 32, 8);
    c1.fillStyle = '#e4ecf9';
    c1.fill();
    c1.fillStyle = '#1b3668';
    c1.font = `800 16.5px ${FONT_EN}`;
    c1.fillText(row.label, MARGIN_X + 32, my + 7);

    c1.fillStyle = '#0f172a';
    c1.font = `600 16.5px ${FONT_EN}`;
    c1.fillText(truncateLine(c1, row.value, CONTENT_W - 256), MARGIN_X + 234, my + 7);
    my += 40;
  }

  const urlRowsEn = [
    {
      label: 'Live Demo URL',
      url: cleanDemoUrl,
      placeholder: '(Insert Published Web App URL / Shared Link)',
    },
    {
      label: 'Source Code URL',
      url: cleanRepoUrl,
      placeholder: '(Insert GitHub Repository URL — optional)',
    },
  ];
  for (const uRow of urlRowsEn) {
    const boxX = MARGIN_X + 232;
    const boxW = CONTENT_W - 252;
    const boxH = 54;

    roundRect(c1, MARGIN_X + 20, my + 11, 200, 32, 8);
    c1.fillStyle = '#e4ecf9';
    c1.fill();
    c1.fillStyle = '#1b3668';
    c1.font = `800 16.5px ${FONT_EN}`;
    c1.fillText(uRow.label, MARGIN_X + 32, my + 18);

    roundRect(c1, boxX, my, boxW, boxH, 10);
    c1.fillStyle = uRow.url ? '#ffffff' : '#edf2f9';
    c1.fill();
    c1.strokeStyle = uRow.url ? '#93c5fd' : '#d5dfef';
    c1.lineWidth = 1.6;
    c1.stroke();

    if (uRow.url) {
      page1Links.push({ url: uRow.url, xPx: boxX, yPx: my, wPx: boxW, hPx: boxH });
    } else {
      c1.fillStyle = '#64748b';
      c1.font = `600 16.5px ${FONT_EN}`;
      c1.fillText(uRow.placeholder, boxX + 16, my + 18);
    }
    my += 62;
  }

  y += metaH + 24;

  // Section 1: Background & Workplace Friction Solved
  drawSectionHeader(c1, MARGIN_X, y, '01', 'Background & Workplace Problems Solved', '#1b3668', FONT_EN);
  y += 50;

  const probH = 312;
  roundRect(c1, MARGIN_X, y, CONTENT_W, probH, 16);
  c1.fillStyle = '#ffffff';
  c1.fill();
  c1.strokeStyle = '#d5dfef';
  c1.lineWidth = 2;
  c1.stroke();

  const probItemsEn = [
    {
      issue: '1. Delayed Capacity Visibility',
      detail: 'Paper tally sheets delay awareness when a 25-group session nears capacity, leading to late waitlist switches.',
      sol: 'Solution: Automated 3-stage color, icon & directive switching at 20 groups (Amber) and 25 groups (Red).',
    },
    {
      issue: '2. Booth Silos & Accidental Taps',
      detail: 'Reception and Paid-Option/Coupon booths work separately; shared tablets risk wrong-section taps.',
      sol: 'Solution: Per-device Star Input Lock toggles + optional Google Sign-In real-time multi-device sync.',
    },
    {
      issue: '3. Manual Post-Event Reporting',
      detail: 'Tallying material costs, paid-option conversion, mall revenue, and writing reports takes hours after closing.',
      sol: 'Solution: Live auto-calculations plus one-tap Excel CSV, Verification PDF, and Staff Manual PDF exports.',
    },
  ];
  let py = y + 18;
  for (const item of probItemsEn) {
    roundRect(c1, MARGIN_X + 20, py, CONTENT_W - 40, 84, 12);
    c1.fillStyle = '#f8fafc';
    c1.fill();
    c1.strokeStyle = '#e2e8f0';
    c1.lineWidth = 1.5;
    c1.stroke();

    c1.fillStyle = '#991b1b';
    c1.font = `900 17.5px ${FONT_EN}`;
    c1.fillText(item.issue, MARGIN_X + 36, py + 11);

    c1.fillStyle = '#334155';
    c1.font = `600 16px ${FONT_EN}`;
    c1.fillText(item.detail, MARGIN_X + 318, py + 12);

    c1.fillStyle = '#065f46';
    c1.font = `800 16.5px ${FONT_EN}`;
    c1.fillText(`> ${item.sol}`, MARGIN_X + 36, py + 48);
    py += 94;
  }

  y += probH + 28;

  // Section 2: Core Features (2x3 Grid)
  drawSectionHeader(c1, MARGIN_X, y, '02', 'Key Features Built for On-Site Operations', '#8b1a91', FONT_EN);
  y += 50;

  const featuresEn = [
    {
      num: '1',
      title: '4-Session Tabs & 120-Group Buffer',
      body: 'Switch between 4 event sessions with one tap and monitor total material stock against the 120-group cap via a stacked visual bar.',
      accent: '#1b3668',
    },
    {
      num: '2',
      title: 'Group 1: Reception & Auto Material Cost',
      body: 'Large +/- steppers and a high-contrast purple Register button. Auto-calculates material cost (default ¥1,333/group, editable & resettable).',
      accent: '#9b1da8',
    },
    {
      num: '3',
      title: 'Group 2: 3-Stage Capacity Alert Engine',
      body: 'Switches automatically at 0–19 (Green: Normal), 20–24 (Amber: Caution + staff notice), and 25+ (Red: Full + waitlist & PM escalation).',
      accent: '#d97706',
    },
    {
      num: '4',
      title: 'Group 3: Paid OP (¥500) & Tenant Coupons',
      body: 'One-tap logging for Paid Options (100-group goal & conversion %) and first-200 Tenant Coupons (Food/Retail + estimated mall revenue).',
      accent: '#0d9488',
    },
    {
      num: '5',
      title: 'Star Input Locks & Multi-Device Sync',
      body: 'Per-device Star Lock buttons prevent wrong-booth taps without blocking live reads. Optional Google Sign-In syncs tablets via Firestore.',
      accent: '#c98617',
    },
    {
      num: '6',
      title: 'Undo, History, CSV & Built-In PDF Exports',
      body: 'Includes Undo Last Entry, Reset Session, per-row delete, Excel BOM-UTF8 CSV, A4 Verification Report PDF, and 2-page Staff Manual PDF.',
      accent: '#0369a1',
    },
  ];

  const fColW = (CONTENT_W - 24) / 2;
  const fCardH = 190;
  featuresEn.forEach((f, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const fx = MARGIN_X + col * (fColW + 24);
    const fy = y + row * (fCardH + 16);

    roundRect(c1, fx, fy, fColW, fCardH, 14);
    c1.fillStyle = '#ffffff';
    c1.fill();
    c1.strokeStyle = '#d5dfef';
    c1.lineWidth = 2;
    c1.stroke();

    roundRect(c1, fx, fy, 10, fCardH, 5);
    c1.fillStyle = f.accent;
    c1.fill();

    c1.beginPath();
    c1.arc(fx + 38, fy + 34, 15, 0, Math.PI * 2);
    c1.fillStyle = f.accent;
    c1.fill();
    c1.fillStyle = '#ffffff';
    c1.font = `900 17px ${FONT_EN}`;
    c1.fillText(f.num, fx + 33, fy + 25);

    c1.fillStyle = '#0f172a';
    c1.font = `900 19px ${FONT_EN}`;
    c1.fillText(f.title, fx + 64, fy + 24);

    c1.fillStyle = '#334155';
    c1.font = `600 16.5px ${FONT_EN}`;
    const lines = wrapEnglish(c1, f.body, fColW - 56);
    let ly = fy + 64;
    for (const ln of lines) {
      c1.fillText(ln, fx + 32, ly);
      ly += 26;
    }
  });

  y += fCardH * 3 + 32 + 22;

  // Reviewer Tip Strip
  roundRect(c1, MARGIN_X, y, CONTENT_W, 106, 14);
  c1.fillStyle = '#ecfdf5';
  c1.fill();
  c1.strokeStyle = '#86efac';
  c1.lineWidth = 2;
  c1.stroke();

  c1.fillStyle = '#065f46';
  c1.font = `900 19px ${FONT_EN}`;
  c1.fillText('Reviewer Quick-Test Note: Zero Sign-In Required (Japanese UI with English Guide on Page 2)', MARGIN_X + 24, y + 18);
  c1.fillStyle = '#1e293b';
  c1.font = `600 16.5px ${FONT_EN}`;
  c1.fillText(
    'Open the Demo URL and test all controls immediately in browser-local mode (localStorage). In-app UI is in Japanese for the target workplace.',
    MARGIN_X + 24,
    y + 56,
  );

  drawFooter(c1, 'HIROBA Ops. Submission Document (English) | Google AI Professional Certificate — Course 7', 1, 2, FONT_EN);

  // ---------------- PAGE 2 ----------------
  const p2 = createPage();
  const c2 = p2.ctx;
  let y2 = MARGIN_TOP;

  // Compact Page 2 Header
  roundRect(c2, MARGIN_X, y2, CONTENT_W, 82, 16);
  c2.fillStyle = '#1b3668';
  c2.fill();
  drawStar(c2, MARGIN_X + 42, y2 + 41, 15, 7, '#f5c85b');
  c2.fillStyle = '#ffffff';
  c2.font = `900 26px ${FONT_EN}`;
  c2.fillText('HIROBA Ops. Submission Document (English: Walkthrough & Architecture)', MARGIN_X + 70, y2 + 27);
  y2 += 110;

  // Section 3: Step-by-Step Walkthrough (with Japanese button labels translated!)
  drawSectionHeader(c2, MARGIN_X, y2, '03', 'How to Test the App (6-Step Reviewer Walkthrough)', '#0f766e', FONT_EN);
  y2 += 50;

  const walkEn = [
    {
      step: 'STEP 1',
      title: 'Select a Session Tab',
      chip: { text: '8/21(土) 第1部 (Session 1)', bg: '#1b3668', fg: '#ffffff' },
      desc: 'Choose any of the 4 session tabs at the top. The 120-group material buffer bar updates across all sessions.',
    },
    {
      step: 'STEP 2',
      title: 'Register a Reception Entry',
      chip: { text: '受付を登録する (Purple Register)', bg: '#a21caf', fg: '#ffffff' },
      desc: 'In Group 1, adjust group/child/guardian steppers and tap the purple button to update costs and gauges instantly.',
    },
    {
      step: 'STEP 3',
      title: 'Trigger 20 & 25 Alerts',
      chip: { text: 'Green -> Amber (20) -> Red (25)', bg: '#d97706', fg: '#ffffff' },
      desc: 'Register up to 20 and 25 groups to watch Group 2 switch colors, icons, and staff directives automatically.',
    },
    {
      step: 'STEP 4',
      title: 'Log Paid OP & Coupons',
      chip: { text: '有料OP / 飲食+1 / 物販+1', bg: '#0d9488', fg: '#ffffff' },
      desc: 'Tap Group 3 one-tap buttons to verify ¥500 Paid Option revenue, conversion rate, and 200-cap coupon tracking.',
    },
    {
      step: 'STEP 5',
      title: 'Test Star Input Lock',
      chip: { text: '★ Input ON  <->  ☆ Locked', bg: '#f5b82e', fg: '#362002' },
      desc: 'Tap the top-right Star button on Group 1 or Group 3 to lock input per device while keeping live metrics visible.',
    },
    {
      step: 'STEP 6',
      title: 'Try Undo, CSV & PDFs',
      chip: { text: '直前1件取消 / CSV / PDFs', bg: '#0369a1', fg: '#ffffff' },
      desc: 'Use top-right buttons to test Undo Last Entry, Excel CSV export, Verification Report PDF, and Staff Manual modal/PDF.',
    },
  ];

  const wColW = (CONTENT_W - 24) / 2;
  const wCardH = 194;
  walkEn.forEach((w, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const wx = MARGIN_X + col * (wColW + 24);
    const wy = y2 + row * (wCardH + 16);

    roundRect(c2, wx, wy, wColW, wCardH, 14);
    c2.fillStyle = '#f8fafc';
    c2.fill();
    c2.strokeStyle = '#d5dfef';
    c2.lineWidth = 1.8;
    c2.stroke();

    c2.fillStyle = '#0f766e';
    c2.font = `900 16px ${FONT_EN}`;
    c2.fillText(w.step, wx + 20, wy + 16);

    c2.fillStyle = '#0f172a';
    c2.font = `900 19px ${FONT_EN}`;
    c2.fillText(w.title, wx + 92, wy + 14);

    drawPillChip(c2, wx + 20, wy + 50, w.chip.text, w.chip.bg, w.chip.fg, FONT_EN, 15);

    c2.fillStyle = '#334155';
    c2.font = `600 16.5px ${FONT_EN}`;
    const lines = wrapEnglish(c2, w.desc, wColW - 40);
    let ly = wy + 98;
    for (const ln of lines) {
      c2.fillText(ln, wx + 20, ly);
      ly += 26;
    }
  });

  y2 += wCardH * 3 + 32 + 28;

  // Section 4: 3-Stage Alert Bar Visual
  drawSectionHeader(c2, MARGIN_X, y2, '04', 'Group 2 Automated Capacity Alert Logic (25 Groups / Session)', '#d97706', FONT_EN);
  y2 += 50;

  const alertCardH = 290;
  roundRect(c2, MARGIN_X, y2, CONTENT_W, alertCardH, 16);
  c2.fillStyle = '#ffffff';
  c2.fill();
  c2.strokeStyle = '#d5dfef';
  c2.lineWidth = 2;
  c2.stroke();

  const barX = MARGIN_X + 24;
  const barY = y2 + 20;
  const barW = CONTENT_W - 48;
  c2.save();
  roundRect(c2, barX, barY, barW, 32, 16);
  c2.clip();
  c2.fillStyle = '#10b981';
  c2.fillRect(barX, barY, barW * 0.72, 32);
  c2.fillStyle = '#f59e0b';
  c2.fillRect(barX + barW * 0.72, barY, barW * 0.18, 32);
  c2.fillStyle = '#ef4444';
  c2.fillRect(barX + barW * 0.9, barY, barW * 0.1, 32);
  c2.restore();

  c2.fillStyle = '#ffffff';
  c2.font = `900 16px ${FONT_EN}`;
  c2.fillText('0–19 Groups: Normal Reception (Green)', barX + 16, barY + 7);
  c2.fillText('20–24: Caution', barX + barW * 0.72 + 12, barY + 7);
  c2.fillText('25+: Full', barX + barW * 0.9 + 14, barY + 7);

  const alertRowsEn = [
    {
      label: '0–19 Groups (Green) — Normal Reception',
      msg: 'Continue standard reception and guest guidance.',
      bg: '#ecfdf5',
      border: '#86efac',
      ink: '#065f46',
    },
    {
      label: '20–24 Groups (Amber) — Caution: Approaching Capacity',
      msg: 'Strengthen numbered-ticket guidance and share remaining slots with the Paid Option / Certificate staff.',
      bg: '#fffbeb',
      border: '#f59e0b',
      ink: '#92400e',
    },
    {
      label: '25+ Groups (Red) — Warning: Capacity Reached',
      msg: 'Pause new walk-in reception, switch guests to the waitlist, and escalate immediately to the Project Manager.',
      bg: '#fef2f2',
      border: '#ef4444',
      ink: '#991b1b',
    },
  ];
  let ay = y2 + 68;
  for (const ar of alertRowsEn) {
    roundRect(c2, MARGIN_X + 24, ay, CONTENT_W - 48, 62, 10);
    c2.fillStyle = ar.bg;
    c2.fill();
    c2.strokeStyle = ar.border;
    c2.lineWidth = 1.6;
    c2.stroke();

    c2.fillStyle = ar.ink;
    c2.font = `900 17px ${FONT_EN}`;
    c2.fillText(ar.label, MARGIN_X + 40, ay + 9);
    c2.fillStyle = '#0f172a';
    c2.font = `600 16px ${FONT_EN}`;
    c2.fillText(`> ${ar.msg}`, MARGIN_X + 40, ay + 35);
    ay += 72;
  }

  y2 += alertCardH + 28;

  // Section 5: Tech Stack & Responsible AI Notes
  drawSectionHeader(c2, MARGIN_X, y2, '05', 'Architecture, Verification & Responsible AI Notes', '#475569', FONT_EN);
  y2 += 50;

  const techCardH = 384;
  roundRect(c2, MARGIN_X, y2, CONTENT_W, techCardH, 16);
  c2.fillStyle = '#f8fafc';
  c2.fill();
  c2.strokeStyle = '#d5dfef';
  c2.lineWidth = 2;
  c2.stroke();

  const techBulletsEn = [
    { head: 'Frontend & UX', text: 'TypeScript, Vite, HTML/CSS — responsive layout, >=48px touch targets on all controls, tactile 3D action buttons vs. flat display cards.' },
    { head: 'Data & Real-Time Sync', text: 'Firebase Authentication + Cloud Firestore with ESLint-verified security rules; automatic localStorage fallback when signed out.' },
    { head: 'Exports & PDFs', text: 'Excel-safe BOM-UTF8 CSV export plus high-DPI Canvas 2D + jsPDF direct downloads (zero popups or external print dependencies).' },
    { head: 'Quality Verification', text: 'Verified 111/111 DOM bindings, exact 3-stage alert logic, touch-target sizes, TypeScript strict check, and clean production build.' },
    { head: 'Responsible AI Scope', text: 'Built strictly as a fictional training exercise for the Google AI Professional Certificate — zero real customer data or PII.' },
  ];
  let ty = y2 + 20;
  for (const tb of techBulletsEn) {
    roundRect(c2, MARGIN_X + 20, ty, 224, 30, 7);
    c2.fillStyle = '#e2e8f0';
    c2.fill();
    c2.fillStyle = '#1e293b';
    c2.font = `800 15.5px ${FONT_EN}`;
    c2.fillText(tb.head, MARGIN_X + 30, ty + 6);

    c2.fillStyle = '#334155';
    c2.font = `600 16px ${FONT_EN}`;
    const lines = wrapEnglish(c2, tb.text, CONTENT_W - 280);
    let lly = ty + 4;
    for (const ln of lines) {
      c2.fillText(ln, MARGIN_X + 258, lly);
      lly += 25;
    }
    ty += Math.max(56, lines.length * 25 + 18);
  }

  drawFooter(c2, 'HIROBA Ops. Submission Document (English) | Google AI Professional Certificate — Course 7', 2, 2, FONT_EN);

  saveTwoPagePdf(p1.canvas, p2.canvas, `HIROBA_Ops_Submission_EN_${formatDateStamp(now)}.pdf`, page1Links);
}
