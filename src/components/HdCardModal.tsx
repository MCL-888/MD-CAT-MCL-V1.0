import React, {useEffect, useState} from 'react';
import {downloadDataUrlPng, shareCardImage} from '../services/exportCardHd';
import {exportImageDataUrlAsPdf} from '../services/exportPdf';

interface HdCardModalProps {
  dataUrl: string;
  filename: string;
  partCode: string;
  heading?: string;
  subtitle?: string;
  shareLabel?: string;
  shareTitle?: string;
  downloadLabel?: string;
  pdfTitle?: string;
  imageAlt?: string;
  shareFallbackMsg?: string;
  shareErrorMsg?: string;
  onClose: () => void;
  notify: (msg: string) => void;
}

export const HdCardModal: React.FC<HdCardModalProps> = ({
  dataUrl,
  filename,
  partCode,
  heading,
  subtitle,
  shareLabel,
  shareTitle,
  downloadLabel,
  pdfTitle,
  imageAlt,
  shareFallbackMsg,
  shareErrorMsg,
  onClose,
  notify,
}) => {
  const [exportingPdf, setExportingPdf] = useState(false);
  const resolvedHeading = heading || `Ficha Técnica HD · ${partCode}`;
  const resolvedSubtitle =
    subtitle || 'Imagen PNG HD (2000 px) y PDF · Comparte por menú nativo o descarga';
  const resolvedShareLabel = shareLabel || 'Compartir imagen HD';
  const resolvedShareTitle = shareTitle || `Ficha Refacción ${partCode}`;
  const resolvedDownloadLabel = downloadLabel || 'Descargar PNG HD';
  const resolvedPdfTitle = pdfTitle || `Ficha Técnica MD · ${partCode}`;
  const resolvedAlt = imageAlt || `Ficha técnica HD de la refacción ${partCode}`;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleExportPdf = async () => {
    if (exportingPdf) return;
    setExportingPdf(true);
    try {
      const isCoarsePointer =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches;
      await exportImageDataUrlAsPdf(
        dataUrl,
        filename,
        resolvedPdfTitle,
        notify,
        {preferNativeShare: isCoarsePointer},
      );
    } catch (err: any) {
      notify(`No se pudo generar el PDF: ${err?.message || 'error'}`);
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Vista previa de ${resolvedHeading}`}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal-card">
        <div className="sec-head">
          <div>
            <h2 className="sec-title">{resolvedHeading}</h2>
            <div style={{fontSize: '12px', color: 'var(--muted)'}}>
              {resolvedSubtitle}
            </div>
          </div>
          <button type="button" className="btn btn-sec btn-sm" onClick={onClose} aria-label="Cerrar vista previa">
            Cerrar
          </button>
        </div>

        <div
          style={{
            background: 'var(--surface-subtle)',
            border: '1px solid var(--border)',
            borderRadius: '14px',
            padding: '10px',
            marginBottom: '12px',
            maxHeight: '69vh',
            overflow: 'auto',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'flex-start',
          }}
        >
          <img
            src={dataUrl}
            alt={resolvedAlt}
            style={{
              maxWidth: '100%',
              maxHeight: '65vh',
              width: 'auto',
              height: 'auto',
              borderRadius: '10px',
              display: 'block',
              objectFit: 'contain',
            }}
          />
        </div>

        <div className="hd-modal-actions">
          <button
            type="button"
            className="btn btn-green"
            onClick={() =>
              void shareCardImage(dataUrl, filename, resolvedShareTitle, notify, {
                errorMsg: shareErrorMsg,
                fallbackMsg: shareFallbackMsg,
              })
            }
          >
            {resolvedShareLabel}
          </button>
          <button
            type="button"
            className="btn btn-pri"
            onClick={() => {
              void downloadDataUrlPng(dataUrl, filename);
              notify(`${filename} descargado`);
            }}
          >
            {resolvedDownloadLabel}
          </button>
          <button
            type="button"
            className="btn btn-sec"
            disabled={exportingPdf}
            onClick={() => void handleExportPdf()}
          >
            {exportingPdf ? 'Generando PDF…' : 'Exportar PDF'}
          </button>
        </div>
      </div>
    </div>
  );
};
