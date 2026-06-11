import React from 'react'

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Rekursif menelusuri ReactNode tree dan membungkus string yang cocok dengan kata kunci
 * ke dalam tag <mark> tanpa merusak atau mendesinkronkan DOM virtual React.
 */
export function highlightReactNode(node: React.ReactNode, keyword: string): React.ReactNode {
  if (!keyword || !keyword.trim()) return node

  if (typeof node === 'string') {
    if (!node.toLowerCase().includes(keyword.toLowerCase())) return node

    const parts = node.split(new RegExp(`(${escapeRegExp(keyword)})`, 'gi'))
    return parts.map((part, i) =>
      part.toLowerCase() === keyword.toLowerCase() ? (
        <mark key={i} className="search-highlight">
          {part}
        </mark>
      ) : (
        part
      )
    )
  }

  if (React.isValidElement(node)) {
    const children = React.Children.toArray((node.props as any).children)
    if (children.length > 0) {
      const highlightedChildren = children.map((child) => highlightReactNode(child, keyword))
      return React.cloneElement(
        node as React.ReactElement<any>,
        node.props as any,
        ...highlightedChildren
      )
    }
  }

  if (Array.isArray(node)) {
    return node.map((child) => highlightReactNode(child, keyword))
  }

  return node
}
