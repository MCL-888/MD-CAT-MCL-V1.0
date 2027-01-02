import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  {children: React.ReactNode},
  ErrorBoundaryState
> {
  constructor(props: {children: React.ReactNode}) {
    super(props);
    this.state = {hasError: false, message: ''};
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const msg = error instanceof Error ? error.message : 'Error inesperado en la interfaz.';
    return {hasError: true, message: msg};
  }

  componentDidCatch(error: unknown): void {
    // Keep silent in production; avoid leaking sensitive data
    if (import.meta.env.DEV) {
      console.error('[MD Catálogos ErrorBoundary]', error);
    }
  }

  handleReload = () => {
    this.setState({hasError: false, message: ''});
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="login-wrap">
          <div className="login-col">
            <div className="hero-navy">
              <div className="md-badge" aria-hidden="true">MD</div>
              <div>
                <div className="head-font" style={{fontSize: '21px', fontWeight: 800}}>
                  MD CATÁLOGOS
                </div>
                <div style={{fontSize: '12.5px', color: '#7DD3FC'}}>
                  Recuperación automática
                </div>
              </div>
            </div>
            <div className="card blue">
              <h1 className="sec-title" style={{marginBottom: '6px'}}>
                Ocurrió un fallo temporal
              </h1>
              <p style={{fontSize: '13px', color: 'var(--muted)', margin: '0 0 12px 0'}}>
                Tus catálogos offline, marcas y seguimientos de clientes siguen intactos en tu dispositivo.
              </p>
              {this.state.message && (
                <div
                  className="mono"
                  style={{
                    fontSize: '11.5px',
                    background: 'var(--surface-subtle)',
                    border: '1px solid var(--border)',
                    borderRadius: '10px',
                    padding: '8px 10px',
                    marginBottom: '12px',
                    color: 'var(--muted)',
                    wordBreak: 'break-word',
                  }}
                >
                  {this.state.message.slice(0, 220)}
                </div>
              )}
              <button type="button" className="btn btn-pri" style={{width: '100%'}} onClick={this.handleReload}>
                Reabrir aplicación
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
