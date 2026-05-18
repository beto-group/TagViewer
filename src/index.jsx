const { useState, useMemo, useEffect, useRef } = dc;

// Consolidate DOM Utilities inside single index.jsx for maximum safety and path independence
const domUtils = {
  findNearestAncestorWithClass(element, className) {
    if (!element) return null;
    return element.closest('.' + className);
  },
  findDirectChildByClass(parent, className) {
    if (!parent) return null;
    return parent.querySelector(':scope > .' + className);
  }
};

// Consolidate useFullTab reparenting hook to achieve Impeccable immersive UI without covering headers
function useFullTab({ isFullTab, containerRef }) {
  const stateRefs = useRef({}).current;
  const componentId = useRef('component-' + Math.random().toString(36).substr(2, 5)).current;
  const { findNearestAncestorWithClass, findDirectChildByClass } = domUtils;

  useEffect(() => {
    if (!isFullTab) return;

    const container = containerRef.current;
    if (!container) return;

    // Grab nearest Obsidian workspace-leaf container
    const leaf = findNearestAncestorWithClass(container, "workspace-leaf-content");
    if (!leaf) return;

    // Target the view-content sibling of the leaf header to avoid covering headers
    const contentWrapper = findDirectChildByClass(leaf, "view-content") || leaf;
    const currentParent = container.parentNode;
    if (!currentParent) return;

    // Create screen mode placeholder inside Obsidian's original layout flow
    stateRefs.originalParent = currentParent;
    const placeholder = document.createElement("div");
    placeholder.className = "screen-mode-placeholder";
    placeholder.style.display = "none";

    if (container.nextSibling) {
      currentParent.insertBefore(placeholder, container.nextSibling);
    } else {
      currentParent.appendChild(placeholder);
    }
    stateRefs.placeholder = placeholder;

    // Inject global "Impeccable Status" stylesheet to suppress Obsidian status bars and footers, preserving headers
    const styleId = `impeccable-status-${componentId}`;
    let styleEl = document.getElementById(styleId);
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = styleId;
      styleEl.innerHTML = `
        /* Hide global status bar and view footers */
        .status-bar, .view-footer, .workspace-leaf-content-footer { 
            display: none !important; 
        }
        
        /* Ensure leaf content fits edge-to-edge under the preserved header */
        .workspace-leaf-content { 
            padding: 0 !important; 
            margin: 0 !important; 
            border-radius: 0 !important; 
        }
      `;
      document.head.appendChild(styleEl);
    }

    stateRefs.parentPositionInfo = {
      element: contentWrapper,
      originalInlinePosition: contentWrapper.style.position,
    };

    if (window.getComputedStyle(contentWrapper).position === 'static') {
      contentWrapper.style.position = "relative";
    }

    contentWrapper.appendChild(container);

    // Dynamic Edge-to-Edge OLED layout expansion
    requestAnimationFrame(() => {
      Object.assign(contentWrapper.style, {
        padding: "0",
        margin: "0",
        height: "100%",
        width: "100%",
        display: "block",
        overflow: "hidden",
        minHeight: "0"
      });
    });

    Object.assign(container.style, {
      position: "absolute",
      top: "0",
      left: "0",
      width: "100%",
      height: "100%",
      zIndex: "9998",
      overflow: "hidden",
      backgroundColor: "hsl(220, 20%, 4%)",
    });

    // Cleanup and gracefully restore native Obsidian views
    return () => {
      console.log("Datacore: Cleaning up Immersive Full Tab Mode");
      if (stateRefs.placeholder?.parentNode) {
        stateRefs.placeholder.parentNode.replaceChild(container, stateRefs.placeholder);
      } else if (stateRefs.originalParent) {
        stateRefs.originalParent.appendChild(container);
      }

      // Remove the Impeccable global stylesheet
      const el = document.getElementById(styleId);
      if (el) el.remove();

      if (stateRefs.parentPositionInfo?.element) {
        const { element, originalInlinePosition } = stateRefs.parentPositionInfo;
        element.style.position = originalInlinePosition || '';
        element.style.padding = '';
        element.style.margin = '';
        element.style.height = '';
        element.style.width = '';
        element.style.overflow = '';
      }

      container.removeAttribute("style");
    };
  }, [isFullTab]);
}

function TagBrowser({ isFullTab, setIsFullTab }) {
  // State definitions
  const [currentPath, setCurrentPath] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [showingUntaggedNotes, setShowingUntaggedNotes] = useState(false);
  const [showNestedOnly, setShowNestedOnly] = useState(false); // Quick search/filter inner sub-tags
  const [hoveredItem, setHoveredItem] = useState(null);
  const [showingNoteTags, setShowingNoteTags] = useState(false);
  const [currentNoteTags, setCurrentNoteTags] = useState([]);
  const [currentNoteName, setCurrentNoteName] = useState("");
  const [dragItem, setDragItem] = useState(null);
  const throttleTimerRef = useRef(null);
  
  // Custom sorting persistence
  const [storedOrder, setStoredOrder] = useState(() => {
    try {
      const saved = localStorage.getItem("beto-tag-viewer-order");
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("beto-tag-viewer-order", JSON.stringify(storedOrder));
    } catch (e) {
      console.warn("Could not save sort order to localStorage", e);
    }
  }, [storedOrder]);

  // Fetch all notes inside workspace
  const data = dc.useQuery("@page");

  // Untagged notes in permanent directory
  const untaggedNotes = useMemo(() => {
    if (!data || !Array.isArray(data)) return [];
    return data.filter(note => {
      const path = note.$path || "";
      const isInPermanentFolder = path.includes("PERMANENT");
      const hasFrontmatterTags = note.$tags && Array.isArray(note.$tags) && note.$tags.length > 0;
      const hasTagsProperty = note.tags && (
        (Array.isArray(note.tags) && note.tags.length > 0) ||
        (typeof note.tags === 'string' && note.tags.trim() !== '')
      );
      return isInPermanentFolder && !hasFrontmatterTags && !hasTagsProperty;
    });
  }, [data]);

  // Map raw tags into lists
  const tagMap = useMemo(() => {
    const map = new Map();
    if (!data || !Array.isArray(data)) return map;
    for (const note of data) {
      for (const rawTag of note.$tags || []) {
        const cleanTag = rawTag.replace(/^#/, "");
        if (!map.has(cleanTag)) map.set(cleanTag, new Set());
        map.get(cleanTag).add(note);
      }
    }
    return map;
  }, [data]);

  // Hierarchical virtual tag tree builder
  const rootNode = useMemo(() => {
    function insertPath(node, parts, notesArray, fullPath) {
      if (parts.length === 0) {
        node.notes = notesArray;
        node.fullPath = fullPath;
        return;
      }
      const [head, ...rest] = parts;
      if (!node.children[head]) {
        node.children[head] = { name: head, children: {}, notes: [], fullPath: "" };
      }
      insertPath(node.children[head], rest, notesArray, fullPath);
    }
    const root = { name: "", children: {}, notes: [], fullPath: "" };
    for (const [path, notesSet] of tagMap.entries()) {
      const parts = path.split("/");
      insertPath(root, parts, Array.from(notesSet), path);
    }
    return root;
  }, [tagMap]);

  function getNodeByPath(node, pathParts) {
    if (pathParts.length === 0) return node;
    const [head, ...rest] = pathParts;
    if (!node.children[head]) return null;
    return getNodeByPath(node.children[head], rest);
  }
  
  const currentNode = useMemo(() => getNodeByPath(rootNode, currentPath) || rootNode, [rootNode, currentPath]);

  // Compute items list
  const unsortedItems = useMemo(() => {
    if (showingUntaggedNotes) {
      return untaggedNotes.map(note => ({
        type: 'note',
        id: note.$id || note.id,
        label: note.$name || note.name?.obsidian || "Untitled Note",
        displayText: note.$name || note.name?.obsidian || "Untitled Note",
        note: note
      }));
    }
    if (!currentNode) return [];
    
    let tagItems = Object.entries(currentNode.children || {}).map(([tagKey, childNode]) => {
      const subTagsCount = Object.keys(childNode.children || {}).length;
      return {
        type: 'tag',
        id: tagKey,
        tagKey: tagKey,
        label: `#${[...currentPath, tagKey].join("/")}`,
        displayText: tagKey,
        hasSubTags: subTagsCount > 0,
        subTagsCount: subTagsCount
      };
    });

    // Quick filter tags that have further inner sub-tags
    if (showNestedOnly) {
      tagItems = tagItems.filter(item => item.hasSubTags);
    }
    
    // In "Nested Only" mode, we hide direct notes to focus purely on tag hierarchies
    const noteItems = showNestedOnly ? [] : (currentNode.notes || []).map(note => ({
      type: 'note',
      id: note.$id || note.id,
      label: note.$name || note.name?.obsidian || "Untitled Note",
      displayText: note.$name || note.name?.obsidian || "Untitled Note",
      note: note
    }));
    
    const combined = [...tagItems, ...noteItems];
    return searchTerm
      ? combined.filter(item =>
          item.displayText.toLowerCase().includes(searchTerm.toLowerCase()) ||
          item.label.toLowerCase().includes(searchTerm.toLowerCase())
        )
      : combined;
  }, [showingUntaggedNotes, untaggedNotes, currentNode, currentPath, searchTerm, showNestedOnly]);

  // Sync state on items list modification
  useEffect(() => {
    const currentKeys = unsortedItems.map(item => `${item.type}-${item.id}`);
    setStoredOrder(prev => {
      const cleaned = prev.filter(key => currentKeys.includes(key));
      currentKeys.forEach(key => {
        if (!cleaned.includes(key)) cleaned.push(key);
      });
      return cleaned;
    });
  }, [unsortedItems]);

  const sortedItems = useMemo(() => {
    return [...unsortedItems].sort((a, b) => {
      const aKey = `${a.type}-${a.id}`;
      const bKey = `${b.type}-${b.id}`;
      return storedOrder.indexOf(aKey) - storedOrder.indexOf(bKey);
    });
  }, [unsortedItems, storedOrder]);

  // Reorder sorting lists on drop
  const reorderItems = (dragIdx, hoverIdx) => {
    const nextOrder = [...storedOrder];
    const dragKey = `${sortedItems[dragIdx].type}-${sortedItems[dragIdx].id}`;
    const targetKey = `${sortedItems[hoverIdx].type}-${sortedItems[hoverIdx].id}`;
    
    const dragActualIdx = nextOrder.indexOf(dragKey);
    const targetActualIdx = nextOrder.indexOf(targetKey);
    
    if (dragActualIdx !== -1 && targetActualIdx !== -1) {
      nextOrder.splice(dragActualIdx, 1);
      nextOrder.splice(targetActualIdx, 0, dragKey);
      setStoredOrder(nextOrder);
    }
  };

  const handleItemClick = (item) => {
    if (item.type === 'tag') {
      setCurrentPath(prev => [...prev, item.tagKey]);
      setShowingUntaggedNotes(false);
    } else {
      if (window.app) {
        const leaf = app.workspace.getLeaf('tab');
        let linkText = item.label;
        const notePath = item.note?.$path || "";
        if (notePath.includes("PERMANENT")) {
          linkText = `PERMANENT/${item.label}`;
        }
        leaf
          ? leaf.openLinkText(linkText, "", false)
          : app.workspace.openLinkText(linkText, "", false);

        // Auto-extract tags for clicked note in sync mode
        if (showingNoteTags) {
          setCurrentNoteName(item.displayText);
          const rawNoteTags = item.note?.$tags || item.note?.tags || [];
          setCurrentNoteTags(Array.isArray(rawNoteTags) ? rawNoteTags : [rawNoteTags]);
        }
      }
    }
  };

  const handleTagClick = (tag) => {
    const cleanTag = tag.replace(/^#/, "");
    setCurrentPath(cleanTag.split("/"));
    setShowingUntaggedNotes(false);
  };

  return (
    <div style={styles.container}>
      {/* Dashboard Top Navigation Control Panel */}
      <div style={styles.header}>
        <div style={styles.headerLeft}>
          <button onClick={() => { setCurrentPath([]); setShowingUntaggedNotes(false); setShowNestedOnly(false); }} style={styles.iconButton} title="Home Folder">
            <dc.Icon icon="home" style={styles.buttonIcon} />
          </button>
          
          <button 
            onClick={() => setShowingNoteTags(s => !s)} 
            style={showingNoteTags ? styles.syncButtonActive : styles.syncButton}
            title="Toggle tag sync on clicked files"
          >
            <dc.Icon icon="refresh-cw" style={showingNoteTags ? styles.buttonIconActive : styles.buttonIcon} />
            <span style={styles.buttonText}>{showingNoteTags ? "Sync Active" : "Sync Mode"}</span>
          </button>

          {/* Quick Find Inner Tags Filter Button */}
          <button 
            onClick={() => {
              setShowNestedOnly(s => !s);
              setShowingUntaggedNotes(false);
            }} 
            style={showNestedOnly ? styles.nestedButtonActive : styles.nestedButton}
            title="Show only tags containing nested inner tags"
          >
            <dc.Icon icon="folder-tree" style={showNestedOnly ? styles.buttonIconActive : styles.buttonIcon} />
            <span style={styles.buttonText}>Inner Tags Only</span>
          </button>

          {untaggedNotes.length > 0 && (
            <button 
              onClick={() => {
                setShowingUntaggedNotes(s => !s);
                setShowNestedOnly(false);
              }} 
              style={showingUntaggedNotes ? styles.untaggedButtonActive : styles.untaggedButton}
              title="View untagged files in PERMANENT folder"
            >
              <span style={styles.badgeCount}>{untaggedNotes.length}</span>
              <dc.Icon icon="tag" style={showingUntaggedNotes ? styles.buttonIconActive : styles.buttonIcon} />
              <span style={styles.buttonText}>Untagged</span>
            </button>
          )}

          {/* Immersive Screen Maximizer Controls */}
          <button 
            onClick={() => setIsFullTab(s => !s)} 
            style={isFullTab ? styles.maximizeButtonActive : styles.maximizeButton}
            title="Toggle Full Tab Immersive View"
          >
            <dc.Icon icon={isFullTab ? "minimize-2" : "maximize-2"} style={styles.buttonIcon} />
          </button>
        </div>

        {/* Real-time search panel */}
        <div style={styles.searchWrapper}>
          <dc.Icon icon="search" style={styles.searchBarIcon} />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search tags & titles..."
            style={styles.searchInput}
          />
          {searchTerm && (
            <button onClick={() => setSearchTerm("")} style={styles.clearButton}>
              <dc.Icon icon="x" style={styles.clearIcon} />
            </button>
          )}
        </div>
      </div>

      {/* Note Tag Sync Side-Drawer */}
      {showingNoteTags && (
        <div style={styles.syncDrawer}>
          <div style={styles.drawerHeader}>
            <dc.Icon icon="link-2" style={styles.drawerHeaderIcon} />
            <span style={styles.drawerTitle}>Sync Context: {currentNoteName || "None Selected"}</span>
          </div>
          {currentNoteTags.length > 0 ? (
            <div style={styles.tagsContainer}>
              {currentNoteTags.map((tag, idx) => (
                <button key={idx} onClick={() => handleTagClick(tag)} style={styles.pillTag}>
                  #{tag.replace(/^#/, "")}
                </button>
              ))}
            </div>
          ) : (
            <span style={styles.drawerPlaceholder}>Click a note to load its tags</span>
          )}
        </div>
      )}

      {/* Interactive Breadcrumbs Navigation */}
      <div style={styles.navigationRow}>
        {!showingUntaggedNotes && currentPath.length > 0 && (
          <button onClick={() => setCurrentPath(p => p.slice(0, -1))} style={styles.backButton}>
            <dc.Icon icon="arrow-left" style={styles.backIcon} />
            <span>Back</span>
          </button>
        )}
        {showingUntaggedNotes && (
          <button onClick={() => setShowingUntaggedNotes(false)} style={styles.backButton}>
            <dc.Icon icon="arrow-left" style={styles.backIcon} />
            <span>Back to Tree</span>
          </button>
        )}

        <div style={styles.breadcrumbPath}>
          {showingUntaggedNotes ? (
            <span style={styles.currentCrumb}>Untagged files in PERMANENT</span>
          ) : (
            <>
              <span onClick={() => { setCurrentPath([]); setShowNestedOnly(false); }} style={styles.crumbLink}>root</span>
              {currentPath.map((part, idx) => (
                <span key={idx} style={{ display: 'inline-flex', alignItems: 'center' }}>
                  <span style={styles.crumbDivider}>/</span>
                  {idx === currentPath.length - 1 ? (
                    <span style={styles.currentCrumb}>{part}</span>
                  ) : (
                    <span onClick={() => setCurrentPath(currentPath.slice(0, idx + 1))} style={styles.crumbLink}>
                      {part}
                    </span>
                  )}
                </span>
              ))}
            </>
          )}
        </div>
      </div>

      {/* Virtual Hierarchy Folder Grid List */}
      <div style={styles.gridContainer}>
        {sortedItems.length > 0 ? (
          <div style={styles.itemWrapper}>
            {sortedItems.map((item, idx) => {
              const itemKey = `${item.type}-${item.id}`;
              const isHovered = hoveredItem === itemKey;
              const isDragging = dragItem && dragItem.id === item.id && dragItem.type === item.type;
              
              return (
                <div
                  key={itemKey}
                  draggable={!showingUntaggedNotes}
                  onDragStart={(e) => {
                    setDragItem({ ...item, idx });
                    e.dataTransfer.effectAllowed = "move";
                    
                    if (item.type === 'tag') {
                      e.dataTransfer.setData("text/plain", `#${[...currentPath, item.tagKey].join("/")}`);
                    } else {
                      const notePath = item.note?.$path || "";
                      e.dataTransfer.setData("text/plain", notePath.includes("PERMANENT") 
                        ? `[[PERMANENT/${item.label}]]` 
                        : `[[${item.label}]]`
                      );
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!dragItem || dragItem.idx === idx) return;
                    
                    if (throttleTimerRef.current) return;
                    throttleTimerRef.current = setTimeout(() => {
                      throttleTimerRef.current = null;
                      reorderItems(dragItem.idx, idx);
                      setDragItem(prev => prev ? { ...prev, idx } : null);
                    }, 80);
                  }}
                  onDragEnd={() => {
                    if (throttleTimerRef.current) {
                      clearTimeout(throttleTimerRef.current);
                      throttleTimerRef.current = null;
                    }
                    setDragItem(null);
                  }}
                  onMouseEnter={() => setHoveredItem(itemKey)}
                  onMouseLeave={() => setHoveredItem(null)}
                  onClick={() => handleItemClick(item)}
                  style={{
                    ...styles.listItem,
                    backgroundColor: isDragging 
                      ? "hsla(250, 84%, 66%, 0.4)" 
                      : isHovered 
                        ? "hsla(0, 0%, 100%, 0.05)" 
                        : "hsla(0, 0%, 100%, 0.02)",
                    borderColor: isDragging 
                      ? "hsl(250, 84%, 66%)" 
                      : isHovered 
                        ? "hsla(0, 0%, 100%, 0.15)" 
                        : "hsla(0, 0%, 100%, 0.06)",
                    transform: isHovered && !isDragging ? "translateX(4px)" : "none",
                  }}
                >
                  {/* Left item logo using Lucide Icons exclusively */}
                  <div style={styles.itemIconWrapper}>
                    <dc.Icon 
                      icon={item.type === 'tag' ? "folder" : "file"} 
                      style={{
                        ...styles.itemIcon,
                        color: item.type === 'tag' ? "hsl(250, 84%, 66%)" : "hsl(210, 20%, 65%)"
                      }}
                    />
                  </div>

                  {/* Note / Tag display title */}
                  <span style={styles.itemTitle}>{item.displayText}</span>

                  {/* Right sub-tags visual badge indicator */}
                  {item.type === 'tag' && item.hasSubTags && (
                    <div style={styles.subTagBadge} title={`${item.subTagsCount} inner nested sub-tags available`}>
                      <dc.Icon icon="network" style={styles.subTagBadgeIcon} />
                      <span style={styles.subTagBadgeText}>{item.subTagsCount} sub-paths</span>
                    </div>
                  )}

                  {/* Drag Handle display on hover */}
                  {isHovered && !showingUntaggedNotes && (
                    <dc.Icon icon="grip-vertical" style={styles.dragHandle} title="Drag to reorder" />
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div style={styles.emptyContainer}>
            <dc.Icon icon="folder-open" style={styles.emptyIcon} />
            <span style={styles.emptyText}>
              {showingUntaggedNotes 
                ? "No untagged notes inside PERMANENT folder" 
                : searchTerm 
                  ? `No matching results found for "${searchTerm}"` 
                  : "No child folders or notes inside this folder"}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// Custom Immersive Elite HSL Theme Styling System (OLED Contact)
const styles = {
  container: {
    padding: "32px",
    backgroundColor: "hsl(220, 20%, 4%)",
    color: "hsl(220, 10%, 90%)",
    fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
    height: "100%",
    width: "100%",
    overflowY: "auto",
    boxSizing: "border-box",
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: "24px",
    gap: "16px",
    flexWrap: "wrap",
  },
  headerLeft: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
  },
  iconButton: {
    cursor: "pointer",
    background: "hsla(0, 0%, 100%, 0.05)",
    border: "1px solid hsla(0, 0%, 100%, 0.1)",
    borderRadius: "8px",
    width: "36px",
    height: "36px",
    color: "hsl(220, 10%, 85%)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
  },
  syncButton: {
    cursor: "pointer",
    background: "hsla(0, 0%, 100%, 0.04)",
    border: "1px solid hsla(0, 0%, 100%, 0.08)",
    borderRadius: "8px",
    padding: "0 14px",
    height: "36px",
    color: "hsl(220, 10%, 80%)",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "13px",
    fontWeight: "500",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
  },
  syncButtonActive: {
    cursor: "pointer",
    background: "hsla(250, 84%, 66%, 0.15)",
    border: "1px solid hsl(250, 84%, 66%)",
    borderRadius: "8px",
    padding: "0 14px",
    height: "36px",
    color: "hsl(250, 84%, 85%)",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "13px",
    fontWeight: "600",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
  },
  nestedButton: {
    cursor: "pointer",
    background: "hsla(0, 0%, 100%, 0.04)",
    border: "1px solid hsla(0, 0%, 100%, 0.08)",
    borderRadius: "8px",
    padding: "0 14px",
    height: "36px",
    color: "hsl(220, 10%, 80%)",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "13px",
    fontWeight: "500",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
  },
  nestedButtonActive: {
    cursor: "pointer",
    background: "hsla(250, 84%, 66%, 0.25)",
    border: "1px solid hsl(250, 84%, 66%)",
    borderRadius: "8px",
    padding: "0 14px",
    height: "36px",
    color: "hsl(250, 84%, 85%)",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "13px",
    fontWeight: "600",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
  },
  untaggedButton: {
    cursor: "pointer",
    background: "hsla(0, 0%, 100%, 0.04)",
    border: "1px solid hsla(0, 0%, 100%, 0.08)",
    borderRadius: "8px",
    padding: "0 14px",
    height: "36px",
    color: "hsl(0, 80%, 75%)",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "13px",
    fontWeight: "500",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
  },
  untaggedButtonActive: {
    cursor: "pointer",
    background: "hsla(0, 80%, 60%, 0.15)",
    border: "1px solid hsl(0, 80%, 60%)",
    borderRadius: "8px",
    padding: "0 14px",
    height: "36px",
    color: "hsl(0, 80%, 85%)",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    fontSize: "13px",
    fontWeight: "600",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
  },
  maximizeButton: {
    cursor: "pointer",
    background: "hsla(0, 0%, 100%, 0.04)",
    border: "1px solid hsla(0, 0%, 100%, 0.08)",
    borderRadius: "8px",
    width: "36px",
    height: "36px",
    color: "hsl(220, 10%, 80%)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
  },
  maximizeButtonActive: {
    cursor: "pointer",
    background: "hsla(150, 80%, 60%, 0.15)",
    border: "1px solid hsl(150, 80%, 60%)",
    borderRadius: "8px",
    width: "36px",
    height: "36px",
    color: "hsl(150, 80%, 85%)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
  },
  badgeCount: {
    background: "hsl(0, 80%, 60%)",
    color: "#fff",
    fontSize: "11px",
    fontWeight: "bold",
    borderRadius: "10px",
    padding: "2px 6px",
    minWidth: "14px",
    textAlign: "center",
    display: "inline-block",
  },
  buttonIcon: {
    width: "16px",
    height: "16px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  buttonIconActive: {
    width: "16px",
    height: "16px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "currentColor",
  },
  buttonText: {
    fontSize: "13px",
  },
  searchWrapper: {
    position: "relative",
    width: "280px",
    display: "flex",
    alignItems: "center",
  },
  searchBarIcon: {
    position: "absolute",
    left: "12px",
    width: "15px",
    height: "15px",
    color: "hsl(220, 10%, 50%)",
    pointerEvents: "none",
  },
  searchInput: {
    width: "100%",
    height: "36px",
    padding: "0 36px 0 36px",
    borderRadius: "8px",
    border: "1px solid hsla(0, 0%, 100%, 0.08)",
    backgroundColor: "hsl(220, 15%, 2%)",
    color: "hsl(220, 10%, 90%)",
    fontSize: "13px",
    outline: "none",
    boxSizing: "border-box",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
  },
  clearButton: {
    position: "absolute",
    right: "10px",
    background: "none",
    border: "none",
    color: "hsl(220, 10%, 50%)",
    cursor: "pointer",
    display: "flex",
    alignItems: "center",
    padding: 0,
  },
  clearIcon: {
    width: "14px",
    height: "14px",
  },
  syncDrawer: {
    background: "hsl(220, 15%, 7%)",
    border: "1px solid hsla(0, 0%, 100%, 0.06)",
    borderRadius: "12px",
    padding: "16px",
    marginBottom: "20px",
    boxShadow: "0 8px 32px rgba(0, 0, 0, 0.3)",
  },
  drawerHeader: {
    display: "flex",
    alignItems: "center",
    gap: "8px",
    marginBottom: "12px",
  },
  drawerHeaderIcon: {
    width: "16px",
    height: "16px",
    color: "hsl(250, 84%, 78%)",
  },
  drawerTitle: {
    fontSize: "13px",
    fontWeight: "600",
    color: "hsl(250, 84%, 80%)",
  },
  tagsContainer: {
    display: "flex",
    flexWrap: "wrap",
    gap: "8px",
  },
  pillTag: {
    cursor: "pointer",
    background: "hsla(250, 84%, 66%, 0.1)",
    border: "1px solid hsla(250, 84%, 66%, 0.2)",
    borderRadius: "20px",
    padding: "4px 12px",
    fontSize: "12px",
    fontWeight: "500",
    color: "hsl(250, 84%, 78%)",
    transition: "all 0.2s ease",
  },
  drawerPlaceholder: {
    fontSize: "12px",
    color: "hsl(220, 10%, 55%)",
    fontStyle: "italic",
  },
  navigationRow: {
    display: "flex",
    alignItems: "center",
    gap: "12px",
    marginBottom: "20px",
  },
  backButton: {
    cursor: "pointer",
    background: "hsla(0, 0%, 100%, 0.04)",
    border: "1px solid hsla(0, 0%, 100%, 0.08)",
    borderRadius: "6px",
    padding: "6px 12px",
    color: "hsl(220, 10%, 80%)",
    fontSize: "12px",
    fontWeight: "500",
    display: "flex",
    alignItems: "center",
    gap: "6px",
    transition: "all 0.2s ease",
  },
  backIcon: {
    width: "14px",
    height: "14px",
  },
  breadcrumbPath: {
    display: "flex",
    alignItems: "center",
    gap: "4px",
    fontSize: "13px",
    flexWrap: "wrap",
  },
  crumbLink: {
    cursor: "pointer",
    color: "hsl(250, 84%, 78%)",
    fontWeight: "500",
    padding: "2px 4px",
    borderRadius: "4px",
    transition: "background 0.2s ease",
  },
  crumbDivider: {
    color: "hsl(220, 10%, 40%)",
    padding: "0 2px",
  },
  currentCrumb: {
    color: "hsl(220, 10%, 85%)",
    fontWeight: "600",
    padding: "2px 4px",
  },
  gridContainer: {
    background: "hsl(220, 15%, 2%)",
    border: "1px solid hsla(0, 0%, 100%, 0.04)",
    borderRadius: "12px",
    padding: "20px",
  },
  itemWrapper: {
    display: "flex",
    flexDirection: "column",
    gap: "8px",
  },
  listItem: {
    display: "flex",
    alignItems: "center",
    padding: "12px 16px",
    borderRadius: "8px",
    border: "1px solid transparent",
    cursor: "pointer",
    transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    position: "relative",
    boxSizing: "border-box",
  },
  itemIconWrapper: {
    marginRight: "14px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
  },
  itemIcon: {
    width: "18px",
    height: "18px",
  },
  itemTitle: {
    flexGrow: 1,
    fontSize: "14px",
    fontWeight: "500",
  },
  subTagBadge: {
    display: "flex",
    alignItems: "center",
    gap: "6px",
    background: "hsla(250, 84%, 66%, 0.1)",
    border: "1px solid hsla(250, 84%, 66%, 0.2)",
    borderRadius: "12px",
    padding: "2px 8px",
    marginRight: "12px",
    height: "20px",
  },
  subTagBadgeIcon: {
    width: "12px",
    height: "12px",
    color: "hsl(250, 84%, 78%)",
  },
  subTagBadgeText: {
    fontSize: "11px",
    fontWeight: "500",
    color: "hsl(250, 84%, 78%)",
  },
  dragHandle: {
    color: "hsl(220, 10%, 45%)",
    width: "16px",
    height: "16px",
    cursor: "grab",
    padding: "0 4px",
  },
  emptyContainer: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    padding: "64px 24px",
    textAlign: "center",
    gap: "16px",
  },
  emptyIcon: {
    width: "36px",
    height: "36px",
    opacity: 0.6,
    color: "hsl(220, 10%, 50%)",
  },
  emptyText: {
    fontSize: "13px",
    color: "hsl(220, 10%, 60%)",
  },
};

function View({ app }) {
  const [isFullTab, setIsFullTab] = useState(true); // Immersive full tab by default
  const containerRef = useRef(null);
  
  useFullTab({ isFullTab, containerRef });

  return (
    <div id="datacore-component-root" ref={containerRef} style={{ width: "100%", height: "100%" }}>
      <TagBrowser isFullTab={isFullTab} setIsFullTab={setIsFullTab} />
    </div>
  );
}

return { View };
