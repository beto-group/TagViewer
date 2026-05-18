---
layout: tag-tree
pageSize: 100
autoLoad: true
---

```datacorejsx
////////////////////////////////////////////////////
///             Viewer Entry Point               ///
////////////////////////////////////////////////////
const activeFile = dc.resolvePath("TAG VIEWER");
const folderPath = activeFile.substring(0, activeFile.lastIndexOf('/'));
const { View } = await dc.require(folderPath + "/src/index.jsx");

return <View />;
```