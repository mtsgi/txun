---
id: guide/text-editor
title: Text Editor
description: Edit documents, use previews, manage file formats and recover a Text Editor session.
section: guide
order: 9
keywords:
  - CodeMirror
  - Markdown
  - recovery
  - Windows-31J
---

<a id="editing"></a>
## Editing and settings

Open Text Editor from the launcher. Use File to open one or more files on an internal or external drive. Select All Files for an unknown format. HTML opens in Text Editor by default and your Intent preferences still apply.

Modes include Plain Text, Markdown, JavaScript, TypeScript, JSX, TSX, Vue, HTML, CSS, SCSS, JSON, Python, C, C++, C#, Java, Rust, Go, PHP, Ruby, XML, YAML, TOML, SQL, Shell and Dockerfile. The extension or filename selects a default mode. Menus cover search and regular expression replacement, line jumps, folding, multiple cursors, comments, indentation and line operations.

Settings apply across Text Editor windows and include font, size, tab width, spaces or tabs, line numbers, wrapping, automatic indentation, bracket completion, code completion, syntax highlighting and whitespace. The status bar can override settings per tab for language, indentation and wrapping. Customize and reset shortcuts from Settings. Use the menus for actions whose shortcuts, such as Ctrl/Cmd+N, are intercepted by the platform.

<a id="saving"></a>
## Saving and conflicts

Save writes the captured revision manually. Save As moves the current view to the destination. Other views stay on the original file. Views on the same drive and path share text, Undo/Redo and save results, with individual selection and scroll positions. A clean file reloads when changed externally. With local edits, choose Reload, Overwrite or Save As. Closing the last dirty view asks whether to save or discard.

Choose UTF-8 with or without BOM, UTF-16 LE/BE or Shift_JIS (Windows-31J) in the status bar. The editor distinguishes reopening with an encoding from changing the save encoding. BOM-less inputs can require manual selection. Characters that cannot be represented stop the save. LF, CRLF and CR are supported. Unchanged mixed endings stay in place. Newlines use the most common original ending, with ties following the first original ending. Select a single ending explicitly to normalize it.

<a id="recovery"></a>
## Recovery and large files

Recovery data lives separately from files in IndexedDB. On normal launch, choose Restore Session or Start Fresh. Skipped sessions remain available from File → Restore Session. Browser tabs, including duplicate tabs, keep separate checkpoints. Each view’s horizontal and vertical scroll positions are checkpointed even when you only scroll. Recovery after a crash uses the last completed checkpoint. An explicit discard removes the draft. The editor reports when storage cannot save a backup.

Large files or unusually long lines limit completion, highlighting and previews. Very large files ask for confirmation. The editor shows progress and a cancel action while reading.

Editing extensions are limited at **1 MiB** or **100,000 characters on one line**. The editor asks before reading a file of **16 MiB** or more. In headless Chromium 156 on the review machine, with generated JavaScript and Markdown and 25 paced text inserts, the 95th-percentile input-to-frame time was 17–31 ms. Warm editor activation took 96–147 ms for the 128 KiB to 4 MiB cases and 663 ms for 16 MiB after accepting the confirmation. Performance varies by hardware and document structure.

<a id="preview"></a>
## Preview and offline use

Markdown and HTML have split and preview-only modes. Narrow windows switch between editor and preview. Markdown supports GFM tables, tasks, strikethrough, highlighted code and alerts. Relative images come from the same drive. Section links scroll within the preview. File and URL links use Intent, including custom URLs such as Developer Docs links. The editor displays a notice when no app can open a URL. HTML uses an isolated frame. To run inline JavaScript, enable it and use Refresh Preview for each snapshot. External requests, storage and access to the parent are blocked. Open Saved File In sends a saved file to an available compatible app.

Offline use depends on the TxunOS service-worker cache. Open the editor, language mode and preview online before using those modules offline.
