import { jsPDF } from 'jspdf';
import { Language, translator } from './i18n';
import { canvasContext } from './map-export';
import { Group, Street, summarize } from './workspace';

export function groupPdf(group: Group, streets: Street[], map: HTMLCanvasElement, language: Language): Blob {
  const t = translator(language);
  const pdf = new jsPDF({ compress: true });
  pdf.setLanguage(language === 'nl' ? 'nl-BE' : 'en');
  pdf.setProperties({ title: group.name, subject: t('Street Mapper group map and street list') });
  pdf.addImage(map, 'PNG', 14, 18, 182, 123, undefined, 'FAST');

  const total = summarize(streets.map(({ id }) => id), new Map(streets.map((street) => [street.id, street])));
  const font = '"Segoe UI", system-ui, sans-serif';
  let index = 0;
  let page = 1;
  while (index < streets.length) {
    // Draw the print ledger with browser fonts so street names and notes keep their Unicode characters.
    const ctx = canvasContext(1092, page === 1 ? 815 : 1512, t);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.fillStyle = '#202b34';
    ctx.font = `700 46px ${font}`;
    ctx.fillText(page === 1 ? t('Street list') : t('{name} · Street list continued', { name: group.name }), 0, 51, 1092);
    ctx.font = `25px ${font}`;
    ctx.fillStyle = '#465861';
    ctx.fillText(`${streets.length} ${t(streets.length === 1 ? 'street' : 'streets')} · ${total.houses} ${t('known houses')} · ${total.unknown} ${t('missing counts')}`, 0, 96, 1092);
    ctx.font = `700 23px ${font}`;
    ctx.fillText(t('NO.'), 0, 151);
    ctx.fillText(t('STREET'), 74, 151);
    ctx.textAlign = 'right';
    ctx.fillText(t('HOUSES'), 1083, 151);
    let y = 166;
    while (index < streets.length) {
      const street = streets[index];
      ctx.font = `27px ${font}`;
      const name = wrap(ctx, street.name, 800);
      ctx.font = `22px ${font}`;
      const detail = street.note ? wrap(ctx, t(street.note), 800) : [];
      const maxLines = Math.floor((ctx.canvas.height - 183) / 34);
      const printedName = name.slice(0, maxLines - 1);
      const printedDetail = detail.slice(0, maxLines - printedName.length - 1);
      const rowHeight = 24 + 34 * (printedName.length + printedDetail.length);
      if (y !== 166 && y + rowHeight > ctx.canvas.height) break;
      ctx.fillStyle = '#d6dfde';
      ctx.fillRect(0, y, 1092, 2);
      ctx.fillStyle = '#202b34';
      ctx.font = `27px ${font}`;
      ctx.textAlign = 'right';
      ctx.fillText(street.houses === null ? t('Unknown') : String(street.houses), 1083, y + 39);
      ctx.textAlign = 'left';
      ctx.fillText(String(index + 1), 0, y + 39);
      printedName.forEach((line, i) => ctx.fillText(line, 74, y + 39 + i * 34));
      ctx.fillStyle = '#465861';
      ctx.font = `22px ${font}`;
      printedDetail.forEach((line, i) => ctx.fillText(line, 74, y + 39 + (printedName.length + i) * 34));
      y += rowHeight;
      index++;
    }
    if (page > 1) pdf.addPage();
    pdf.addImage(ctx.canvas, 'PNG', 14, page === 1 ? 142 : 17, 182, ctx.canvas.height / 6, undefined, 'FAST');
    pdf.setFontSize(9);
    pdf.text(String(page), 196, 288, { align: 'right' });
    page++;
  }
  return pdf.output('blob');
}

function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines = [];
  let line = '';
  for (const word of text.trim().split(/\s+/)) {
    if (line && ctx.measureText(`${line} ${word}`).width > width) {
      lines.push(line);
      line = '';
    }
    if (ctx.measureText(word).width > width) {
      for (const letter of word) {
        if (ctx.measureText(line + letter).width > width) { lines.push(line); line = ''; }
        line += letter;
      }
    } else {
      line += line ? ` ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}
