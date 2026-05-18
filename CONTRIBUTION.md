# 🛠️ Contributing to Tag Viewer

Welcome! This document outlines the core developer standards, hierarchical state management, and compilation guidelines required to maintain the advanced implementation of the Tag Viewer.

---

## 🏛️ Core Architecture Pillars

1.  **Virtual Hierarchical Tree Builder**:
    *   The browser parses all note tags dynamically (including nested sub-tags separated by slashes, e.g. `#work/dev/react`) to construct a virtual nested folder directory structure.
    *   Always utilize deep memos (`useMemo`) to reconstruct the tree structure to avoid CPU bottlenecks in large vaults.
2.  **Persistent Custom Reordering**:
    *   Drag-and-drop positions are handled with fluid throttled mouse events to avoid thread locks.
    *   Reordered items are saved directly into `localStorage` under the key `beto-tag-viewer-order` to ensure your layouts survive app unmounts and hot-reloads.
3.  **Anti-Bleed Style Isolation**:
    *   All component styles must be declared using inline CSS tokens or styled scopes to ensure full themes and custom community stylesheets never bleed into active user Obsidian views.
4.  **Zero-Dependency Ecosystem**:
    *   Always utilize native React hooks (`useState`, `useMemo`, `useEffect`, `useRef`) provided dynamically by the `dc` host environment to maintain high performance.

---

## 🚀 Local Compilation & Developer Loop

*   **Logic Entry Point**: All component render pipelines reside in `src/index.jsx`.
*   **Hot Reload Trigger**: During development, press the reload button inside the Obsidian UI or flush the view cache via `dc.app.workspace.activeLeaf.rebuildView()`. This automatically flushes the module tree cache and updates your tag explorer layout instantly without a full system restart.
