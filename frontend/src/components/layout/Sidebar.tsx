export type SidebarItem = {
  id: string;
  label: string;
  active?: boolean;
  badge?: string;
};

type SidebarProps = {
  title?: string;
  items?: SidebarItem[];
};

const defaultItems: SidebarItem[] = [
  { id: 'project', label: 'Project', active: true },
  { id: 'chat', label: 'Chat', badge: '3' },
  { id: 'files', label: 'Files' },
  { id: 'deployments', label: 'Deployments' },
];

export function Sidebar({
  title = 'Workspace',
  items = defaultItems,
}: SidebarProps) {
  return (
    <aside className="forgeai-sidebar">
      <div className="forgeai-sidebar__header">
        <span className="forgeai-sidebar__label">{title}</span>
      </div>

      <nav className="forgeai-sidebar__nav" aria-label="Sidebar navigation">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className={['forgeai-sidebar__item', item.active ? 'is-active' : ''].join(
              ' '
            )}
          >
            <span>{item.label}</span>
            {item.badge ? <span className="forgeai-sidebar__badge">{item.badge}</span> : null}
          </button>
        ))}
      </nav>
    </aside>
  );
}
