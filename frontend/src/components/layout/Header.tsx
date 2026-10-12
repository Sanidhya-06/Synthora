type HeaderProps = {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
};

export function Header({
  title = 'Synthora',
  subtitle = 'Phase 1',
  actions,
}: HeaderProps) {
  return (
    <header className="forgeai-header">
      <div className="forgeai-header__brand">
        <div className="forgeai-header__logo" aria-hidden="true">
          S
        </div>
        <div>
          <p className="forgeai-header__eyebrow">Synthora</p>
          <h1>{title}</h1>
        </div>
      </div>

      <div className="forgeai-header__meta">
        <span className="forgeai-pill">{subtitle}</span>
      </div>

      {actions ? <div className="forgeai-header__actions">{actions}</div> : null}
    </header>
  );
}
