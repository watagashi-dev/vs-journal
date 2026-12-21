# Change Log

## [0.8.0] - 2026-12-xx

### Added
- Add Markdown editing helpers for continuing and managing lists and block quotes with Enter and Tab.
- Add Markdown table cell navigation with Tab and Shift+Tab, including appending a row from the last cell.
- Add a command to insert Markdown tables with a configurable column count.
- Add language completion for code fences.

### Improved
- Insert empty table rows with Enter while preserving the current row and placing the cursor in the corresponding cell.
- Use single spaces in empty cells and delimiter cells when inserting a Markdown table.
- Improve Markdown table cell navigation and ordered list numbering after indentation changes.

### Fixed
- Fix virtual tag members remaining in the tree after their file is removed.
- Fix context menu behavior for the “When Phrase” feature.

## [0.7.4] - 2026-12-14

### Added
- Automatically refresh the preview when journal files are modified, with debounced updates to avoid unnecessary rendering.
- Display unsaved editor content in the preview.
- Add a warning when attempting to preview a Markdown file outside the VS Journal directory.

### Improved
- Improve file path handling for open document detection and cursor position tracking.
- Clear pending auto-save timers when documents are saved or closed.
- Improve preview state management, including preservation of file limit information and messages.
- Update image option syntax to use commas as separators (e.g. `width=400,height=300`).

### Tests
- Add tests for preview rendering, unsaved content updates, file deletion fallback, document detection, and state management.
- Expand Markdown rendering tests for code fence options, local links, and image attributes.

## [0.7.3] - 2026-11-26

### Added
- Added a command to create a new journal entry with a user tag.
- Added support for persistent task list checkboxes in the Markdown preview.
- Added Makefile syntax highlighting, including continued lines.

### Changed
- Improved virtual tag indexing and synchronized preview highlighting and navigation with indexed matches.
- Improved cursor positioning when clicking the Markdown preview.
- Improved preview tab titles to show the selected tag and file name.
- Recognized Markdown file extensions regardless of letter case.

### Fixed
- Fixed virtual tag highlighting and heading navigation to respect case sensitivity consistently.

## [0.7.2] - 2026-11-15

### Added
- Added a diagnostic command to inspect tag metadata, index consistency, and tag tree differences.

### Changed
- Improved virtual tag indexing by storing matched line numbers for each file.
- Updated preview rendering to use the virtual tag index for highlighting.
- Refactored Markdown preview tag processing into smaller components.
- Improved virtual tag highlighting in links, images, code blocks, and HTML content.
- Improved syntax highlighting for assembly branch targets.
- Enhanced Log and Syslog syntax highlighting and consolidated their language definitions.

### Fixed
- Fixed virtual tag highlighting to respect case sensitivity consistently.
- Fixed preview click handling to prevent accidental navigation when selecting text by dragging.

## [0.7.1] - 2026-10-24

### Changed
- Refactored virtual tag rendering and expanded highlighting support to text within tables and image alt text.
- Improved virtual tag navigation and synchronization between jump targets and the current position.
- Added support for displaying headings containing virtual tags in the tag tree.
- Changed heading tag items to be expanded by default.

### Fixed
- Fixed an issue that prevented virtual tags from being deleted.

## [0.7.0] - 2026-09-28

### Changed

- Improved code block syntax highlighting with bundled highlight.js.
- Added syntax highlighting support for Assembly, SuperH Assembly, Verilog, and VHDL.
- Added log and syslog syntax highlighting.
- Improved code block rendering for multiline syntax-highlighted code and consecutive comments.
- Added italic styling for unsupported code block languages.
- Replaced the highlight.js CDN dependency with locally bundled resources.
- Improved Today, Yesterday, and Last Week system tag date handling.

## [0.6.1] - 2026-09-13

### Added

- Added heading tags support.
  - Headings with user tags are displayed under their journal entry in the tag tree.
  - Clicking a heading opens the full preview and scrolls to that heading.
- Added `Yesterday` and `Last Week` system tags.
- Added individual visibility settings for system tags.

### Changed

- Improved the extension build process with esbuild bundling.
- Reduced unnecessary files included in VSIX packages.

## [0.6.0] - 2026-08-30

### Added

- Tags in the sidebar can now be collapsed by group: System Tags, User Tags, and Virtual Tags
- Files under tags can now be sorted by title, creation date, or modification date
- File sorting can now be set to ascending or descending order
- Tag expansion states are now saved and restored when VS Journal is reopened
- Sort settings for each tag are now saved and restored when VS Journal is reopened

### Changed

- The "creation date" used for file sorting now uses the file creation time

## [0.5.1] - 2026-08-01

### Added

- Added new code block display options:
  - `wrap`: Wrap long lines.
  - `linenumber`: Show line numbers.
  - `notab`: Hide the language tab.

### Improved

- Improved the appearance of diff code blocks:
  - Highlight added and removed lines with line-based backgrounds.
  - Use colors that match the active VS Code theme.
- Improved virtual tag navigation for smoother movement between highlighted tags based on their current on-screen position.
- Changed how the journal folder is selected:
  - Removed the selection button from the sidebar.
  - You can now change the journal folder by clicking its path in the status bar.

### Fixed

- Added a fallback option to permanently delete a note if moving it to the trash fails.
- Fixed an issue where notes could not be deleted in some environments.

## [0.5.0] - 2026-07-19

### Added

#### Mathematical Expression Support

- Added support for rendering simple TeX-style mathematical expressions.

#### Code Block Enhancements

- Added support for diff code blocks.
- Improved language label handling for code blocks.

#### Image Display

- Added support for specifying image display options through image ALT text.

#### Tag Completion

- Added persistence for tag completion ranking based on usage frequency.

### Improved

#### File and Folder Links

- Journal-internal file and folder links are now stored as relative paths.
- Improved local file link resolution.
- Added support for UNC network paths.
- Improved handling of file paths containing special characters.

#### Virtual Tags

- Enhanced virtual tag highlighting in previews.
- Matching portions of tag names are now highlighted.
- Links and image paths/titles are now included in virtual tag matching.
- Improved virtual tag navigation behavior.

#### Markdown Preview

- Improved handling of encoded URLs in preview rendering.

### Fixed

#### Virtual Tags

- Fixed cases where virtual tag navigation was not displayed correctly.
- Fixed inconsistencies between highlighted results and navigation targets.

#### File Links

- Fixed incorrect path separator generation when inserting relative file links.

## [0.4.1] - 2026-07-

### Fixed

- Fixed several edge cases in tag parsing and preview rendering involving headings, line structure validation, and mixed Markdown content.
- Improved error handling and user feedback when opening invalid, missing, or inaccessible file and folder links.

### Improved

- Improved Markdown file and folder link handling:
  - Links to files and folders inside the journal are now inserted using relative paths.
  - Relative links are now correctly resolved from the source note when opened from the preview.
  - Better support for local paths, network paths (UNC), and VS Code internal file opening.
- Enhanced virtual tag highlighting in preview:
  - Virtual tag matches are now highlighted inside user tags.
  - Matching links and images can now be highlighted when they match a virtual tag condition.
  - Navigation now tracks all virtual-tag-related highlights consistently.
- Improved hashtag appearance in preview for better readability and visibility.

## [0.4.0] - 2026-06-14

### Fixed

- Can't delete virtual tag

### Added

- Configurable file naming formats for new entries
- Configurable folder structures for journal storage
- Image paste support with automatic image saving and Markdown insertion
- File link insertion from the editor context menu
- Folder link insertion from the editor context menu
- Support for opening local files and folders from preview
- Configurable internal file opening extensions

### Changed

- Journal scanning now supports Markdown files in subdirectories

## [0.3.2] - 2026-06-01

### Fixed

- Fixed numerous user tag highlighting issues in Markdown preview.
- Fixed tags being incorrectly detected inside code blocks, inline code, blockquotes, lists, and tables.
- Fixed heading tag rendering and validation edge cases.
- Fixed inconsistencies between tag extraction and displayed tag highlights.

### Changed

- Reimplemented tag highlighting using markdown-it AST-aware processing.
- Deduplicated extracted tags in file metadata.
- Expanded test coverage for tag parsing and rendering behavior.
- Improved virtual tag highlight visibility.

## [0.3.1] - 2026-05-24

### Added

- Added virtual tag deletion from the tag tree context menu.
- Added optional confirmation dialog for virtual tag deletion (`vsJournal.confirmDeleteVirtualTag`).
- Added virtual tag keyword highlighting inside code blocks.
- Added navigation UI for virtual tag matches in preview.
- Added keyboard navigation for virtual tag matches (`Ctrl + ↑ / ↓`).
- Added scroll synchronization for virtual tag navigation.
- Added user tag color highlighting in preview.
- Added support for consistent preview context propagation between tree view and preview panel.

### Changed

- Refactored preview highlighting into a unified rules-based pipeline.
- Unified virtual tag session state management.
- Unified preview context handling between file preview and tag preview.
- Unified tag source model and removed duplicated node source handling.
- Improved virtual tag match synchronization between webview and extension host.
- Improved DOM-based scrolling accuracy for virtual tag navigation.
- Improved preview rendering architecture for future extensibility.

### Fixed

- Fixed duplicate `fileMetaMap` entries caused by Windows file path case mismatches.
- Fixed virtual tag match collection inside code blocks.
- Fixed highlight consistency across normal text and code blocks.
- Fixed webview dataset handling for highlight rules.

## [0.3.0] - 2026-04-26

### Added

- **Virtual Tags**: Introduced a dynamic tagging system. You can now add "Virtual Tags" that automatically group files containing specific keywords without manually adding hash tags to the file content.
- **File Deletion**: Added a "Delete File" command to the tag tree context menu.
- **Scroll Synchronization**: The preview now automatically scrolls to the line corresponding to your cursor position in the editor.
- **Configuration Options**:
    - `vsJournal.confirmDeleteFile`: Toggle the confirmation dialog when deleting files.
    - `vsJournal.virtualTags.caseSensitive`: Control whether virtual tag keyword matching is case-sensitive.

### Changed

- **Webview Refactoring**: The preview panel has been completely refactored. It now uses an external HTML template and separate TypeScript/CSS files, improving maintainability and performance.
- **UI Enhancements**: 
    - Updated command icons (`new-file`, `preview`, `tag`) for a more native VS Code look.
    - Activity Bar title changed from "vsJournal" to "VS Journal".
    - The "Edit Hint" in the preview now automatically hides during scrolling/inactivity and adapts based on the number of files being previewed.
- **State Management**: Internal logic for tag indexing and metadata extraction has been optimized to reduce redundant file system access.
- **Localization**: Expanded Japanese localization coverage for new commands, settings, and UI strings.

### Removed

- Removed the "Focus Tag View" keyboard shortcut (`Ctrl+Alt+J`) to avoid potential conflicts and simplify the default keybinding set.

### Fixed

- Improved file watcher logic to correctly trigger a tree rebuild when files are deleted externally.
- Fixed tag extraction consistency across code blocks and inline code.
- Fixed duplicate rendering of inline code in task list items.

---

## [0.2.0] - 2026-04-12

### New Features

- **Tag-based combined preview**
  - Clicking a tag now shows all related notes merged into a single preview
  - Useful for reviewing entries across multiple files

### Improvements

- **Preview UI enhancements**
  - Improved table rendering (header emphasis, border adjustments)
  - Better checklist visibility
  - Reduced excessive margins and improved readability
  - Syntax highlighting for code blocks
  - Inline display of external images

- **Tag view improvements**
  - Tags are now sorted alphabetically
  - Files within tags are sorted by title for stable ordering

- **Tag input experience**
  - Autocompletion suggestions are now sorted
  - Improved consistency in tag handling

### Safety

- Added confirmation dialog when opening external links from preview

### Fixes

- Fixed tag extraction issues in edge cases (e.g. inline/code block contexts)
- Fixed inconsistent behavior in list rendering and indentation
- Fixed issues where file order changed unexpectedly after edits

---

## [0.1.3] - 2026-03-28

### Fixed

- Fixed an issue where external CSS could not be loaded in the webview

### Improved

- Improved heading spacing and visual hierarchy
- Fixed list wrapping for long content
- Adjusted table layout to better fit content width

## [0.1.2] - 2026-03-25

### Changed

- Disable tag detection and completion inside code blocks

### Fixed

- Tag completion appearing in non-VS Journal files
- Webview not updating in real time when editing Markdown
- Local images not loading in Webview

## [0.1.1] - 2026-03-22

### Fixed

- Rename extension to avoid name conflict

## [0.1.0 - 2026-03-22]

Initial release
