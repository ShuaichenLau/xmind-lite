; 卸载时清理掉 .xmind 的悬空关联（electron-builder 默认只删 ProgID，不删扩展名指向）
!macro customUnInstall
  DeleteRegValue HKCU "Software\Classes\.xmind" ""
  DeleteRegValue HKCU "Software\Classes\.xmind\OpenWithProgids" "XMindLite.xmind"
  DeleteRegKey HKCU "Software\Classes\Applications\XMind Lite.exe"
!macroend
