import React, { useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, PanelLeftClose } from 'lucide-react';
import type { HeadingLevel, OutlineNode } from '../types/editor';

interface OutlinePaneContentProps {
  nodes: OutlineNode[];
  activeHeadingId: string | null;
  compactHeader?: boolean;
  isDetachedView?: boolean;
  onJumpToHeading: (pos: number, id: string) => void;
  onInsertHeading: (level: HeadingLevel) => void;
  onDetach?: () => void;
  onRedock?: () => void;
}

interface OutlineTreeItemProps {
  node: OutlineNode;
  depth: number;
  activeHeadingId: string | null;
  collapsedMap: Record<string, boolean>;
  onToggleCollapse: (id: string) => void;
  onJumpToHeading: (pos: number, id: string) => void;
}

const OutlineTreeItem: React.FC<OutlineTreeItemProps> = ({
  node,
  depth,
  activeHeadingId,
  collapsedMap,
  onToggleCollapse,
  onJumpToHeading,
}) => {
  const hasChildren = node.children.length > 0;
  const isCollapsed = Boolean(collapsedMap[node.id]);
  const isActive = node.id === activeHeadingId;

  return (
    <li className="list-none">
      <div
        className="flex items-center gap-1 rounded transition-colors pr-1.5"
        style={{
          paddingLeft: `${Math.min(depth, 6) * 10 + 6}px`,
          backgroundColor: isActive ? 'var(--accent-soft)' : 'transparent',
        }}
      >
        {hasChildren ? (
          <button
            type="button"
            onClick={() => onToggleCollapse(node.id)}
            aria-expanded={!isCollapsed}
            aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${node.text}`}
            className="inline-flex items-center justify-center w-6 h-6 rounded shrink-0 cursor-pointer focus-visible:outline-2"
            style={{ color: 'var(--text-muted)', outlineColor: 'var(--accent)' }}
          >
            {isCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        ) : (
          <span className="w-6 h-6 inline-flex items-center justify-center shrink-0">
            <span
              className="w-1 h-1 rounded-full"
              style={{
                backgroundColor: isActive ? 'var(--accent)' : 'var(--border-strong)',
              }}
            />
          </span>
        )}

        <button
          type="button"
          onClick={() => onJumpToHeading(node.pos, node.id)}
          aria-current={isActive ? 'location' : undefined}
          className="flex-1 text-left py-1.5 text-xs truncate cursor-pointer focus-visible:outline-2"
          style={{
            color: isActive ? 'var(--accent)' : 'var(--text-primary)',
            fontWeight: node.level <= 1 ? 600 : node.level <= 3 ? 500 : 400,
            opacity: isActive ? 1 : node.level >= 6 ? 0.78 : node.level >= 4 ? 0.85 : 0.95,
            outlineColor: 'var(--accent)',
          }}
          title={node.text}
        >
          {node.text}
        </button>

        <span
          className="text-[10px] font-mono shrink-0 select-none"
          style={{ color: 'var(--text-muted)' }}
        >
          H{node.level}
        </span>
      </div>

      {hasChildren && !isCollapsed && (
        <ul className="m-0 p-0">
          {node.children.map((child) => (
            <OutlineTreeItem
              key={child.id}
              node={child}
              depth={depth + 1}
              activeHeadingId={activeHeadingId}
              collapsedMap={collapsedMap}
              onToggleCollapse={onToggleCollapse}
              onJumpToHeading={onJumpToHeading}
            />
          ))}
        </ul>
      )}
    </li>
  );
};

export const OutlinePaneContent: React.FC<OutlinePaneContentProps> = ({
  nodes,
  activeHeadingId,
  compactHeader = false,
  isDetachedView = false,
  onJumpToHeading,
  onInsertHeading,
  onDetach,
  onRedock,
}) => {
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({});

  const toggleCollapse = (id: string) => {
    setCollapsedMap((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <section
      aria-label="Document outline"
      className="flex flex-col h-full min-h-0 select-none"
      style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-primary)' }}
    >
      <div
        className={`flex items-center justify-between gap-2 px-3 border-b shrink-0 ${
          compactHeader ? 'py-2' : 'py-2.5'
        }`}
        style={{ borderColor: 'var(--border-subtle)' }}
      >
        <h2
          className="text-xs font-semibold tracking-wide truncate"
          style={{ color: 'var(--text-primary)' }}
        >
          Document Outline
        </h2>
        <div className="flex items-center gap-1 shrink-0">
          {onDetach && !isDetachedView && (
            <button
              type="button"
              onClick={onDetach}
              aria-label="Detach document outline to separate window"
              title="Pull out into a separate window (drag to a second monitor on desktop)"
              className="inline-flex items-center justify-center w-6 h-6 rounded border cursor-pointer focus-visible:outline-2"
              style={{
                borderColor: 'var(--border-subtle)',
                color: 'var(--text-secondary)',
                backgroundColor: 'var(--bg-elevated)',
                outlineColor: 'var(--accent)',
              }}
            >
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
          {onRedock && isDetachedView && (
            <button
              type="button"
              onClick={onRedock}
              aria-label="Re-dock document outline into main window"
              className="inline-flex items-center gap-1 px-2 h-6 text-[11px] rounded border cursor-pointer focus-visible:outline-2"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-secondary)',
                backgroundColor: 'var(--bg-elevated)',
                outlineColor: 'var(--accent)',
              }}
            >
              <PanelLeftClose className="w-3 h-3" />
              <span>Re-dock</span>
            </button>
          )}
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-2 py-2.5" aria-label="Headings structure">
        {nodes.length === 0 ? (
          <div className="px-2 py-3 space-y-3">
            <p className="text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
              Add Heading 1–8 elements to build a collapsible document structure.
            </p>
            <div className="flex items-center gap-1.5">
              {([1, 2, 3] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => onInsertHeading(lvl)}
                  className="px-2 py-1 text-xs font-medium rounded border cursor-pointer"
                  style={{
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-secondary)',
                    backgroundColor: 'var(--bg-elevated)',
                  }}
                >
                  + H{lvl}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <ul className="m-0 p-0 space-y-0.5">
            {nodes.map((node) => (
              <OutlineTreeItem
                key={node.id}
                node={node}
                depth={0}
                activeHeadingId={activeHeadingId}
                collapsedMap={collapsedMap}
                onToggleCollapse={toggleCollapse}
                onJumpToHeading={onJumpToHeading}
              />
            ))}
          </ul>
        )}
      </nav>
    </section>
  );
};
