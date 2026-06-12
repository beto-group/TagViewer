---
layout: tag-tree
pageSize: 100
autoLoad: true
---

```datacorejsx
const activeFile = dc.resolvePath("TAG VIEWER");
const folderPath = activeFile 
    ? activeFile.substring(0, activeFile.lastIndexOf('/')) 
    : "_RESOURCES/DATACORE/_DONE/TagViewer";
const { View } = await dc.require(folderPath + "/src/index.jsx");
return await View({ folderPath, dc });
```