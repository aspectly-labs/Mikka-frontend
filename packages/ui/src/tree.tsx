import { useMemo, type ReactNode } from 'react'
import {
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemIndicator,
  TreeItemLabel,
  type TreeItemData,
} from '@ui-sdk/react/tree'

type TreeNode = {
  id: string
  label: string
  icon?: ReactNode
  badge?: ReactNode
  disabled?: boolean
  children?: TreeNode[]
}

function toTreeData(nodes: readonly TreeNode[]): TreeItemData[] {
  return nodes.map((node) => ({
    value: node.id,
    label: node.label,
    disabled: node.disabled,
    children: node.children ? toTreeData(node.children) : undefined,
  }))
}

function TreeNodes({ items }: { items: readonly TreeNode[] }) {
  return (
    <>
      {items.map((item) => {
        const hasChildren = Boolean(item.children && item.children.length > 0)
        return (
          <TreeItem
            key={item.id}
            value={item.id}
            label={item.label}
            disabled={item.disabled}
            branch={item.children ? true : undefined}
            data-slot="tree-item"
            className="outline-none"
          >
            <TreeItemLabel
              data-slot="tree-label"
              className="flex min-h-7 min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-2 py-1 text-xs text-foreground select-none hover:bg-muted data-selected:bg-accent data-selected:font-medium data-selected:text-accent-foreground data-disabled:cursor-not-allowed data-disabled:opacity-50 pointer-coarse:min-h-11"
            >
              {item.children ? (
                <TreeItemIndicator
                  data-slot="tree-indicator"
                  className="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-3.5"
                  >
                    <path d="M6 4l4 4-4 4" />
                  </svg>
                </TreeItemIndicator>
              ) : (
                <span aria-hidden="true" className="inline-block size-4 shrink-0" />
              )}
              {item.icon && (
                <span
                  aria-hidden="true"
                  data-slot="tree-icon"
                  className="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground"
                >
                  {item.icon}
                </span>
              )}
              <span data-slot="tree-text" className="min-w-0 flex-1 truncate">
                {item.label}
              </span>
              {item.badge !== undefined && (
                <span
                  data-slot="tree-badge"
                  className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-1.5 text-xs tabular-nums text-muted-foreground"
                >
                  {item.badge}
                </span>
              )}
            </TreeItemLabel>
            {hasChildren && item.children && (
              <TreeGroup data-slot="tree-group" className="flex flex-col gap-0.5">
                <TreeNodes items={item.children} />
              </TreeGroup>
            )}
          </TreeItem>
        )
      })}
    </>
  )
}

export function TreeView({
  label,
  items,
  value,
  defaultValue,
  onValueChange,
  expanded,
  defaultExpanded,
  onExpandedChange,
  onAction,
  activation = 'manual',
  expandOnPress = true,
  disabled,
}: {
  label: string
  items: readonly TreeNode[]
  value?: string | null
  defaultValue?: string | null
  onValueChange?: (value: string | null) => void
  expanded?: string[]
  defaultExpanded?: string[]
  onExpandedChange?: (expanded: string[]) => void
  onAction?: (id: string) => void
  activation?: 'automatic' | 'manual'
  expandOnPress?: boolean
  disabled?: boolean
}) {
  const treeData = useMemo(() => toTreeData(items), [items])
  return (
    <Tree
      data-slot="tree"
      aria-label={label}
      items={treeData}
      mode="single"
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange ? (next) => onValueChange(next) : undefined}
      expanded={expanded}
      defaultExpanded={defaultExpanded}
      onExpandedChange={onExpandedChange ? (next) => onExpandedChange(next) : undefined}
      onAction={onAction ? (next) => onAction(next) : undefined}
      activation={activation}
      expandOnPress={expandOnPress}
      disabled={disabled}
      className="flex min-w-0 flex-col gap-0.5 outline-none"
    >
      <TreeNodes items={items} />
    </Tree>
  )
}
