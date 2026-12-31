// The public URL stays stable when an example moves or its display name changes.
// This list powers the landing page, related links and sidebar order.
const sections = [
  ["Foundations", [
    ["pds-foundations--overview", "Overview"],
    ["pds-foundations--principles", "Principles"],
  ]],
  ["Foundations/Color", [
    ["pds-colors--palette", "Palette"],
    ["pds-colors--semantic", "Semantic"],
    ["pds-colors--curves", "Curves"],
    ["pds-colors--contrast", "Contrast"],
    ["pds-colors--components", "Applied colors"],
  ]],
  ["Foundations", [
    ["pds-foundations--typography", "Typography"],
    ["pds-foundations--spacing", "Spacing"],
    ["pds-foundations--radius", "Radius"],
    ["pds-foundations--icon", "Icon size"],
    ["pds-foundations--size", "Size"],
    ["pds-foundations--density", "Density"],
    ["pds-foundations--motion", "Motion"],
    ["pds-foundations--elevation", "Elevation"],
    ["pds-foundations--interaction", "Interaction"],
  ]],
  ["Components/Layout", [
    ["pds-primitives--text", "Text"],
    ["pds-primitives--icon", "Icon"],
    ["pds-primitives--stack", "Stack"],
    ["pds-primitives--inline", "Inline"],
    ["pds-primitives--surface", "Surface"],
    ["pds-primitives--divider", "Divider"],
    ["pds-primitives--item", "Item"],
    ["pds-primitives--layout", "Layout example"],
  ]],
  ["Components/Actions", [
    ["pds-components--button", "Button"],
    ["pds-components--icon-button", "IconButton"],
    ["pds-patterns--copy-button", "CopyButton"],
    ["pds-patterns--download-button", "DownloadButton"],
  ]],
  ["Components/Inputs and selection", [
    ["pds-components--input", "Input"],
    ["pds-components--search-field", "SearchField"],
    ["pds-components--textarea", "Textarea"],
    ["pds-components--select", "Select"],
    ["pds-components--switch", "Switch"],
    ["pds-components--tabs", "Tabs"],
    ["pds-components--toggle-group", "ToggleGroup"],
  ]],
  ["Components/Dialogs and menus", [
    ["pds-components--dialog", "Dialog"],
    ["pds-components--drawer", "Drawer (Sheet)"],
    ["pds-components--menu", "DropdownMenu"],
  ]],
  ["Components/Content and status", [
    ["pds-components--badge", "Badge"],
    ["pds-components--loading", "Loading indicators"],
    ["pds-patterns--description-list", "DescriptionList"],
    ["pds-patterns--disclosure", "Disclosure"],
    ["pds-components--states", "Control states"],
  ]],
  ["Patterns/Lists and navigation", [
    ["pds-patterns--page-layout", "Page layout"],
    ["pds-patterns--back-button", "BackButton"],
    ["pds-components--list", "List example"],
    ["pds-components--list-item", "ListItem example"],
    ["pds-patterns--list-detail", "ListDetail"],
    ["pds-patterns--navigation-panel", "NavigationPanel"],
    ["pds-patterns--navigation-entry", "NavigationEntry"],
    ["pds-patterns--sidebar", "Session sidebar"],
  ]],
  ["Patterns/Search and selection", [
    ["pds-patterns--floating-controls", "FloatingSearch"],
    ["pds-patterns--option-item", "OptionItem"],
    ["pds-patterns--option-list", "OptionList"],
    ["pds-patterns--picker", "Picker"],
    ["pds-patterns--search-picker", "SearchPicker"],
    ["pds-patterns--search-results", "SearchResults"],
    ["pds-patterns--filter-panel", "FilterPanel"],
  ]],
  ["Patterns/Loading and recovery", [
    ["pds-patterns--view-state", "ViewState"],
    ["pds-patterns--action-feedback", "ActionFeedback"],
    ["pds-patterns--empty-state", "EmptyState"],
    ["pds-patterns--feedback", "Feedback"],
    ["pds-patterns--connection-feedback", "ConnectionFeedback"],
  ]],
  ["Patterns/Editing and saving", [
    ["pds-patterns--form", "Form validation"],
    ["pds-patterns--edit-form", "EditForm"],
    ["pds-patterns--form-actions", "FormActions"],
    ["pds-patterns--form-overlay", "FormOverlay"],
    ["pds-patterns--discard-changes", "DiscardChanges"],
  ]],
  ["Patterns/Overlays and viewers", [
    ["pds-patterns--overlay", "Responsive sheet"],
    ["pds-patterns--overlay-header", "OverlayHeader"],
    ["pds-patterns--content-viewer", "ContentViewer"],
    ["pds-patterns--viewer-header", "ViewerHeader"],
    ["pds-patterns--viewer-controls", "ViewerControls"],
    ["pds-patterns--action-menu", "ActionMenu"],
    ["pds-patterns--confirm-dialog", "ConfirmDialog"],
    ["pds-patterns--focus-return", "FocusReturn"],
    ["pds-patterns--overlay-motion", "OverlayMotion"],
  ]],
  ["Product/Tasks and spaces", [
    ["pds-product--task-row", "TaskRow"],
    ["pds-product--session-entry", "SessionEntry"],
    ["pds-product--routine-row", "RoutineRow"],
    ["pds-product--space-row", "SpaceRow"],
    ["pds-product--task", "Task"],
    ["pds-product--space", "Space"],
    ["pds-product--routine", "Routine"],
  ]],
  ["Product/Conversation", [
    ["pds-product--composer", "Composer"],
    ["pds-product--message", "Message"],
    ["pds-product--conversation-dock", "ConversationDock"],
    ["pds-product--question", "Question"],
    ["pds-product--decision", "Decision"],
    ["pds-product--activity", "Activity"],
    ["pds-product--message-queue", "MessageQueue"],
    ["pds-product--context-indicator", "ContextIndicator"],
    ["pds-product--attachment", "Attachment"],
    ["pds-product--pinky", "Pinky elements"],
  ]],
  ["Product/Screens", [
    ["pds-screens--workspace", "Workspace"],
    ["pds-screens--collection", "Collection"],
    ["pds-screens--detail", "Detail"],
    ["pds-screens--new-task", "NewTask"],
    ["pds-screens--conversation", "Conversation"],
    ["pds-screens--pinky", "Pinky screen"],
    ["pds-patterns--settings", "Settings"],
  ]],
] as const;

export type StoryId = (typeof sections)[number][1][number][0];
export const pages = sections.flatMap(([section, entries]) =>
  entries.map(([id, name]) => ({ id, name, section })));

export const guides = [
  ["Choose an option", [
    ["pds-components--select", "A short list"],
    ["pds-patterns--picker", "Rows with details"],
    ["pds-patterns--search-picker", "A long, searchable list"],
  ]],
  ["Show progress or an error", [
    ["pds-patterns--view-state", "Loading or refreshing a view"],
    ["pds-patterns--action-feedback", "Saving a change"],
    ["pds-patterns--feedback", "A notice or confirmation"],
  ]],
  ["Open a surface", [
    ["pds-components--menu", "Actions near a trigger"],
    ["pds-components--drawer", "A responsive panel"],
    ["pds-patterns--confirm-dialog", "A consequential decision"],
  ]],
  ["Build a conversation", [
    ["pds-product--composer", "Text, files and actions"],
    ["pds-product--conversation-dock", "Questions and the queue"],
    ["pds-screens--conversation", "A full thread and side chat"],
  ]],
] as const satisfies readonly [string, readonly [StoryId, string][]][];

export const reviews = [
  ["pds-components--button", "Pending button", "pending:!true"],
  ["pds-product--composer", "Side chat", "mode:Side+chat"],
  ["pds-patterns--view-state", "Failed refresh", "state:Refresh+failed"],
  ["pds-screens--conversation", "Long draft with keyboard", "sample:!true;keyboard:!true"],
  ["pds-colors--contrast", "Contrast checks", ""],
] as const satisfies readonly [StoryId, string, string][];
