import {Capacitor} from '@capacitor/core';
import {Directory, Filesystem} from '@capacitor/filesystem';
import {Share} from '@capacitor/share';

function toPdfFilename(imageFilename: string): string {
  const base = String(imageFilename || 'MD_Catalogos').replace(/\.(png|jpg|jpeg|webp)$/i, '');
  return `${base}.pdf`;
}

function loadImageDimensions(src: string): Promise<{width: number; height: number}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({width: img.naturalWidth || 1000, height: img.naturalHeight || 1000});
    img.onerror = () => reject(new Error('No se pudo leer la imagen para generar el PDF.'));
    img.src = src;
  });
}

/**
 * Convierte una imagen PNG de alta resolución (Ficha Técnica HD o Lámina marcada)
 * en un documento PDF nítido usando jsPDF con carga diferida.
 * En móvil (Android APK o PWA compatible con Web Share API) puede abrir el menú nativo.
 */
export async function exportImageDataUrlAsPdf(
  dataUrl: string,
  sourceFilename: string,
  title: string,
  notify?: (msg: string) => void,
  options?: {preferNativeShare?: boolean},
): Promise<string> {
  const [{jsPDF}, dims] = await Promise.all([
    import('jspdf'),
    loadImageDimensions(dataUrl),
  ]);

  const isLandscape = dims.width > dims.height * 1.15;
  const pdf = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'letter',
    compress: true,
  });

  const pageW = pdf.internal.pageSize.getWidth();
  const pageH = pdf.internal.pageSize.getHeight();
  const margin = 8;
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2;
  const ratio = Math.min(availW / dims.width, availH / dims.height);
  const drawW = dims.width * ratio;
  const drawH = dims.height * ratio;
  const drawX = (pageW - drawW) / 2;
  const drawY = (pageH - drawH) / 2;

  pdf.setProperties({title});
  pdf.addImage(dataUrl, 'PNG', drawX, drawY, drawW, drawH, undefined, 'FAST');

  const pdfFilename = toPdfFilename(sourceFilename);

  if (Capacitor.isNativePlatform()) {
    try {
      const pdfDataUri = pdf.output('datauristring');
      const b64 = pdfDataUri.split(',')[1] || '';
      const written = await Filesystem.writeFile({
        path: pdfFilename,
        data: b64,
        directory: Directory.Cache,
        recursive: true,
      });
      await Share.share({title, dialogTitle: `Compartir ${pdfFilename}`, files: [written.uri]});
      return pdfFilename;
    } catch (e: any) {
      if (e?.name === 'AbortError' || /cancel/i.test(String(e?.message || ''))) return pdfFilename;
      notify?.('No se pudo compartir el PDF en este dispositivo.');
      return pdfFilename;
    }
  }

  // On mobile PWA / iOS Safari, try native Web Share API for PDF files when requested
  if (options?.preferNativeShare) {
    try {
      const pdfBlob = pdf.output('blob');
      const pdfFile = new File([pdfBlob], pdfFilename, {type: 'application/pdf'});
      const nav = navigator as Navigator & {canShare?: (d: ShareData) => boolean};
      if (nav.share && (!nav.canShare || nav.canShare({files: [pdfFile]}))) {
        await nav.share({title, files: [pdfFile]});
        return pdfFilename;
      }
    } catch (e: any) {
      if (e?.name === 'AbortError' || /cancel/i.test(String(e?.message || ''))) return pdfFilename;
      // Fall through to standard download
    }
  }

  pdf.save(pdfFilename);
  notify?.(`${pdfFilename} descargado`);
  return pdfFilename;
}
