import type { PostmanItem } from '../lib/types'

interface Props {
  items: PostmanItem[]
  selectedId: string | null
  onSelectRequest: (id: string) => void
  idForPath: (path: string[]) => string
}

function TreeNode({
  item,
  path,
  selectedId,
  onSelectRequest,
  idForPath,
}: {
  item: PostmanItem
  path: string[]
  selectedId: string | null
  onSelectRequest: (id: string) => void
  idForPath: (path: string[]) => string
}) {
  const fullPath = [...path, item.name]
  const id = idForPath(fullPath)
  const isRequest = Boolean(item.request)
  const isSelected = selectedId === id

  return (
    <div className="tree-node">
      {isRequest ? (
        <button
          type="button"
          className={`tree-leaf ${isSelected ? 'selected' : ''}`}
          onClick={() => onSelectRequest(id)}
        >
          {item.name}
        </button>
      ) : (
        <details className="tree-folder" open>
          <summary>{item.name}</summary>
          <div className="tree-children">
            {(item.item ?? []).map((child) => (
              <TreeNode
                key={[...fullPath, child.name].join('/')}
                item={child}
                path={fullPath}
                selectedId={selectedId}
                onSelectRequest={onSelectRequest}
                idForPath={idForPath}
              />
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

export function CollectionTree({
  items,
  selectedId,
  onSelectRequest,
  idForPath,
}: Props) {
  return (
    <nav className="collection-tree" aria-label="Collection requests">
      {items.map((item) => (
        <TreeNode
          key={item.name}
          item={item}
          path={[]}
          selectedId={selectedId}
          onSelectRequest={onSelectRequest}
          idForPath={idForPath}
        />
      ))}
    </nav>
  )
}