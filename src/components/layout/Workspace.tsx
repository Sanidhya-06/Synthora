import type { ReactNode } from 'react';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

type WorkspaceProps = {
  header?: ReactNode;
  sidebar?: ReactNode;
  children?: ReactNode;
};

export function Workspace({
  header = <Header />,
  sidebar = <Sidebar />,
  children,
}: WorkspaceProps) {
  return (
    <div className="forgeai-workspace">
      <div className="forgeai-workspace__header">{header}</div>

      <div className="forgeai-workspace__body">
        <div className="forgeai-workspace__sidebar">{sidebar}</div>
        <main className="forgeai-workspace__main">{children}</main>
      </div>
    </div>
  );
}
