async function View({ dc }) {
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
      const placeholder = activeDocument.createElement("div");
      placeholder.className = "screen-mode-placeholder";
      Object.assign(placeholder.style, { display: "none" });

      if (container.nextSibling) {
        currentParent.insertBefore(placeholder, container.nextSibling);
      } else {
        currentParent.appendChild(placeholder);
      }
      stateRefs.placeholder = placeholder;

      // Inject global "Impeccable Status" stylesheet to suppress Obsidian status bars and footers, preserving headers
      const styleId = `impeccable-status-${componentId}`;
      let styleEl = activeDocument.getElementById(styleId);
      if (!styleEl) {
        styleEl = activeDocument.createElement('style');
        styleEl.id = styleId;
        styleEl.textContent = `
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
        activeDocument.head.appendChild(styleEl);
      }

      stateRefs.parentPositionInfo = {
        element: contentWrapper,
        originalInlinePosition: contentWrapper.style.position,
      };

      if (window.getComputedStyle(contentWrapper).position === 'static') {
        Object.assign(contentWrapper.style, { position: "relative" });
      }

      contentWrapper.appendChild(container);

      // Dynamic Edge-to-Edge OLED layout expansion
      window.requestAnimationFrame(() => {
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
        backgroundColor: "var(--background-primary)",
      });

      // Cleanup and gracefully restore native Obsidian views
      return () => {
        if (stateRefs.placeholder?.parentNode) {
          stateRefs.placeholder.parentNode.replaceChild(container, stateRefs.placeholder);
        } else if (stateRefs.originalParent) {
          stateRefs.originalParent.appendChild(container);
        }

        // Remove the Impeccable global stylesheet
        const el = activeDocument.getElementById(styleId);
        if (el) el.remove();

        if (stateRefs.parentPositionInfo?.element) {
          const { element, originalInlinePosition } = stateRefs.parentPositionInfo;
          Object.assign(element.style, {
            position: originalInlinePosition || '',
            padding: '',
            margin: '',
            height: '',
            width: '',
            overflow: ''
          });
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
        const saved = dc.app.loadLocalStorage("beto-tag-viewer-order");
        return saved ? JSON.parse(saved) : [];
      } catch {
        return [];
      }
    });

    useEffect(() => {
      try {
        dc.app.saveLocalStorage("beto-tag-viewer-order", JSON.stringify(storedOrder));
      } catch {
        // Silently catch serialization or storage errors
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
        if (dc.app) {
          const leaf = dc.app.workspace.getLeaf('tab');
          let linkText = item.label;
          const notePath = item.note?.$path || "";
          if (notePath.includes("PERMANENT")) {
            linkText = `PERMANENT/${item.label}`;
          }
          if (leaf) {
            leaf.openLinkText(linkText, "", false);
          } else {
            dc.app.workspace.openLinkText(linkText, "", false);
          }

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
                      throttleTimerRef.current = window.setTimeout(() => {
                        throttleTimerRef.current = null;
                        reorderItems(dragItem.idx, idx);
                        setDragItem(prev => prev ? { ...prev, idx } : null);
                      }, 80);
                    }}
                    onDragEnd={() => {
                      if (throttleTimerRef.current) {
                        window.clearTimeout(throttleTimerRef.current);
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
                        ? "color-mix(in srgb, var(--interactive-accent) 40%, transparent)" 
                        : isHovered 
                          ? "var(--background-modifier-hover)" 
                          : "color-mix(in srgb, var(--text-normal) 2%, transparent)",
                      borderColor: isDragging 
                        ? "var(--interactive-accent)" 
                        : isHovered 
                          ? "var(--background-modifier-border)" 
                          : "color-mix(in srgb, var(--text-normal) 6%, transparent)",
                      transform: isHovered && !isDragging ? "translateX(4px)" : "none",
                    }}
                  >
                    {/* Left item logo using Lucide Icons exclusively */}
                    <div style={styles.itemIconWrapper}>
                      <dc.Icon 
                        icon={item.type === 'tag' ? "folder" : "file"} 
                        style={{
                          ...styles.itemIcon,
                          color: item.type === 'tag' ? "var(--interactive-accent)" : "var(--text-muted)"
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

  // Custom styling mapping to Obsidian CSS custom variables
  const styles = {
    container: {
      padding: "32px",
      backgroundColor: "var(--background-primary)",
      color: "var(--text-normal)",
      fontFamily: "var(--font-interface), -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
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
      background: "var(--background-secondary)",
      border: "1px solid var(--background-modifier-border)",
      borderRadius: "8px",
      width: "36px",
      height: "36px",
      color: "var(--text-normal)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    syncButton: {
      cursor: "pointer",
      background: "var(--background-secondary)",
      border: "1px solid var(--background-modifier-border)",
      borderRadius: "8px",
      padding: "0 14px",
      height: "36px",
      color: "var(--text-muted)",
      display: "flex",
      alignItems: "center",
      gap: "8px",
      fontSize: "13px",
      fontWeight: "500",
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    syncButtonActive: {
      cursor: "pointer",
      background: "color-mix(in srgb, var(--interactive-accent) 15%, transparent)",
      border: "1px solid var(--interactive-accent)",
      borderRadius: "8px",
      padding: "0 14px",
      height: "36px",
      color: "var(--interactive-accent)",
      display: "flex",
      alignItems: "center",
      gap: "8px",
      fontSize: "13px",
      fontWeight: "600",
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    nestedButton: {
      cursor: "pointer",
      background: "var(--background-secondary)",
      border: "1px solid var(--background-modifier-border)",
      borderRadius: "8px",
      padding: "0 14px",
      height: "36px",
      color: "var(--text-muted)",
      display: "flex",
      alignItems: "center",
      gap: "8px",
      fontSize: "13px",
      fontWeight: "500",
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    nestedButtonActive: {
      cursor: "pointer",
      background: "color-mix(in srgb, var(--interactive-accent) 25%, transparent)",
      border: "1px solid var(--interactive-accent)",
      borderRadius: "8px",
      padding: "0 14px",
      height: "36px",
      color: "var(--interactive-accent)",
      display: "flex",
      alignItems: "center",
      gap: "8px",
      fontSize: "13px",
      fontWeight: "600",
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    untaggedButton: {
      cursor: "pointer",
      background: "var(--background-secondary)",
      border: "1px solid var(--background-modifier-border)",
      borderRadius: "8px",
      padding: "0 14px",
      height: "36px",
      color: "var(--text-error)",
      display: "flex",
      alignItems: "center",
      gap: "8px",
      fontSize: "13px",
      fontWeight: "500",
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    untaggedButtonActive: {
      cursor: "pointer",
      background: "color-mix(in srgb, var(--text-error) 15%, transparent)",
      border: "1px solid var(--text-error)",
      borderRadius: "8px",
      padding: "0 14px",
      height: "36px",
      color: "var(--text-error)",
      display: "flex",
      alignItems: "center",
      gap: "8px",
      fontSize: "13px",
      fontWeight: "600",
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    maximizeButton: {
      cursor: "pointer",
      background: "var(--background-secondary)",
      border: "1px solid var(--background-modifier-border)",
      borderRadius: "8px",
      width: "36px",
      height: "36px",
      color: "var(--text-muted)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    maximizeButtonActive: {
      cursor: "pointer",
      background: "color-mix(in srgb, var(--text-success) 15%, transparent)",
      border: "1px solid var(--text-success)",
      borderRadius: "8px",
      width: "36px",
      height: "36px",
      color: "var(--text-success)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      transition: "all 0.2s cubic-bezier(0.4, 0, 0.2, 1)",
    },
    badgeCount: {
      background: "var(--text-error)",
      color: "var(--text-on-accent, #fff)",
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
      color: "var(--text-muted)",
      pointerEvents: "none",
    },
    searchInput: {
      width: "100%",
      height: "36px",
      padding: "0 36px 0 36px",
      borderRadius: "8px",
      border: "1px solid var(--background-modifier-border)",
      backgroundColor: "var(--background-primary)",
      color: "var(--text-normal)",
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
      color: "var(--text-muted)",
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
      background: "var(--background-secondary)",
      border: "1px solid var(--background-modifier-border)",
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
      color: "var(--interactive-accent)",
    },
    drawerTitle: {
      fontSize: "13px",
      fontWeight: "600",
      color: "var(--interactive-accent)",
    },
    tagsContainer: {
      display: "flex",
      flexWrap: "wrap",
      gap: "8px",
    },
    pillTag: {
      cursor: "pointer",
      background: "color-mix(in srgb, var(--interactive-accent) 10%, transparent)",
      border: "1px solid color-mix(in srgb, var(--interactive-accent) 20%, transparent)",
      borderRadius: "20px",
      padding: "4px 12px",
      fontSize: "12px",
      fontWeight: "500",
      color: "var(--interactive-accent)",
      transition: "all 0.2s ease",
    },
    drawerPlaceholder: {
      fontSize: "12px",
      color: "var(--text-muted)",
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
      background: "var(--background-secondary)",
      border: "1px solid var(--background-modifier-border)",
      borderRadius: "6px",
      padding: "6px 12px",
      color: "var(--text-normal)",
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
      color: "var(--interactive-accent)",
      fontWeight: "500",
      padding: "2px 4px",
      borderRadius: "4px",
      transition: "background 0.2s ease",
    },
    crumbDivider: {
      color: "var(--text-muted)",
      padding: "0 2px",
    },
    currentCrumb: {
      color: "var(--text-normal)",
      fontWeight: "600",
      padding: "2px 4px",
    },
    gridContainer: {
      background: "var(--background-secondary)",
      border: "1px solid var(--background-modifier-border)",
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
      background: "color-mix(in srgb, var(--interactive-accent) 10%, transparent)",
      border: "1px solid color-mix(in srgb, var(--interactive-accent) 20%, transparent)",
      borderRadius: "12px",
      padding: "2px 8px",
      marginRight: "12px",
      height: "20px",
    },
    subTagBadgeIcon: {
      width: "12px",
      height: "12px",
      color: "var(--interactive-accent)",
    },
    subTagBadgeText: {
      fontSize: "11px",
      fontWeight: "500",
      color: "var(--interactive-accent)",
    },
    dragHandle: {
      color: "var(--text-muted)",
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
      color: "var(--text-muted)",
    },
    emptyText: {
      fontSize: "13px",
      color: "var(--text-muted)",
    },
  };

  function TagViewerRoot() {
    const [isFullTab, setIsFullTab] = useState(true); // Immersive full tab by default
    const containerRef = useRef(null);
    
    useFullTab({ isFullTab, containerRef });

    return (
      <div id="datacore-component-root" ref={containerRef} style={{ width: "100%", height: "100%" }}>
        <TagBrowser isFullTab={isFullTab} setIsFullTab={setIsFullTab} />
      </div>
    );
  }

  return <TagViewerRoot />;
}

return { View };
