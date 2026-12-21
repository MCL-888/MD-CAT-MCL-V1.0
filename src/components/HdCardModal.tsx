import React from 'react';
import {downloadDataUrlPng, shareCardImage} from '../services/exportCardHd';

interface HdCardModalProps {
  dataUrl: string;
  filename: string;
  partCode: string;
  onClose: () => void;
  notify: (msg: string) => void;
}

export const HdCardModal: React.FC<HdCardModalProps> = ({
  dataUrl,
  filename,
  partCode,
  onClose,
  notify,
}) => {
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Vista previa de ficha técnica ${partCode}`}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal-card">
        <div className="sec-head">
          <div>
            <h2 className="sec-title">Ficha Técnica HD · {partCode}</h2>
            <div style={{fontSize: '12px', color: 'var(--muted)'}}>
              Imagen PNG de 2000 px de ancho · Lista para WhatsApp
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
            alt={`Ficha técnica HD de la refacción ${partCode}`}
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

        <div className="grid-2">
          <button
            type="button"
            className="btn btn-green"
            onClick={() => void shareCardImage(dataUrl, filename, `Ficha Refacción ${partCode}`, notify)}
          >
            Compartir por WhatsApp
          </button>
          <button
            type="button"
            className="btn btn-pri"
            onClick={() => {
              void downloadDataUrlPng(dataUrl, filename);
              notify(`${filename} descargado`);
            }}
          >
            Descargar PNG HD
          </button>
        </div>
      </div>
    </div>
  );
};
