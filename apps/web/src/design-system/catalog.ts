// The public URL stays stable when an example moves or its display name changes.
// This list powers the landing page, related links and sidebar order.
// Extra names after the title are searchable implementation names and aliases.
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
    ["pds-primitives--divider", "Divider", "Separator"],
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
    ["pds-components--input", "Input", "FormField"],
    ["pds-components--search-field", "SearchField"],
    ["pds-components--textarea", "Textarea", "FormField"],
    ["pds-components--select", "Select", "SelectTrigger", "SelectValue", "SelectContent", "SelectGroup", "SelectItem", "SettingsSelectRow"],
    ["pds-components--switch", "Switch", "SettingsSwitchRow"],
    ["pds-components--tabs", "Tabs", "TabsList", "TabsTrigger", "TabsContent"],
    ["pds-components--toggle-group", "ToggleGroup", "ToggleGroupItem"],
  ]],
  ["Components/Dialogs and menus", [
    ["pds-components--dialog", "Dialog", "DialogTrigger", "DialogContent", "DialogTitle", "DialogDescription", "DialogHeader", "DialogBody", "DialogFooter", "DialogClose"],
    ["pds-components--drawer", "Drawer (Sheet)", "DrawerTrigger", "DrawerContent", "DrawerHeader", "DrawerTitle", "DrawerDescription", "DrawerHeaderRow", "DrawerBody", "DrawerFooter", "DrawerClose"],
    ["pds-components--menu", "DropdownMenu", "DropdownMenuTrigger", "DropdownMenuContent", "DropdownMenuItem", "DropdownMenuGroup", "DropdownMenuSeparator"],
  ]],
  ["Components/Content and status", [
    ["pds-components--badge", "Badge"],
    ["pds-components--loading", "Loading indicators", "Spinner", "Skeleton", "Progress", "Pending"],
    ["pds-patterns--description-list", "DescriptionList"],
    ["pds-patterns--disclosure", "Disclosure", "DisclosureTrigger", "DisclosureContent", "DetailSection", "DetailRows", "CopyableValue"],
    ["pds-components--states", "Control states"],
  ]],
  ["Patterns/Lists and navigation", [
    ["pds-patterns--page-layout", "Page layout", "CenteredHeader", "PageBody", "NavigationHeader"],
    ["pds-patterns--back-button", "BackButton", "NavigationHeader", "HeaderTitle"],
    ["pds-components--list", "List example"],
    ["pds-components--list-item", "ListItem example"],
    ["pds-patterns--list-detail", "ListDetail", "DetailScreen", "AppBar"],
    ["pds-patterns--navigation-panel", "NavigationPanel", "NavigationTarget", "NavigationList"],
    ["pds-patterns--navigation-entry", "NavigationEntry"],
    ["pds-patterns--sidebar", "Session sidebar", "NavigationList", "NavigationSection", "SessionList"],
  ]],
  ["Patterns/Search and selection", [
    ["pds-patterns--floating-controls", "FloatingSearch"],
    ["pds-patterns--option-item", "OptionItem"],
    ["pds-patterns--option-list", "OptionList"],
    ["pds-patterns--picker", "Picker"],
    ["pds-patterns--search-picker", "SearchPicker"],
    ["pds-patterns--search-results", "SearchResults"],
    ["pds-patterns--filter-panel", "FilterPanel", "FilterChips"],
  ]],
  ["Patterns/Loading and recovery", [
    ["pds-patterns--view-state", "ViewState"],
    ["pds-patterns--action-feedback", "ActionFeedback"],
    ["pds-patterns--empty-state", "EmptyState"],
    ["pds-patterns--feedback", "Feedback", "Alert", "ToastRegion", "Progress"],
    ["pds-patterns--connection-feedback", "ConnectionFeedback", "UpdateStatus"],
  ]],
  ["Patterns/Editing and saving", [
    ["pds-patterns--form", "Form validation", "EditField"],
    ["pds-patterns--edit-form", "EditForm", "EditField"],
    ["pds-patterns--form-actions", "FormActions", "EditField"],
    ["pds-patterns--form-overlay", "FormOverlay", "EditSheet", "RenameDialog"],
    ["pds-patterns--discard-changes", "DiscardChanges", "EditSheet"],
  ]],
  ["Patterns/Overlays and viewers", [
    ["pds-patterns--overlay", "Responsive sheet", "Sheet", "SheetTrigger", "SheetContent", "SheetHeader", "SheetTitle", "SheetDescription", "SheetBody", "SheetFooter", "SheetClose"],
    ["pds-patterns--overlay-header", "OverlayHeader", "SheetHeader", "SheetTitle", "SheetDescription", "SheetHeaderRow"],
    ["pds-patterns--content-viewer", "ContentViewer"],
    ["pds-patterns--viewer-header", "ViewerHeader"],
    ["pds-patterns--viewer-controls", "ViewerControls"],
    ["pds-patterns--action-menu", "ActionMenu", "DropdownMenuItem", "OpenOverlayItem", "RenameDialog", "SessionActionsExample"],
    ["pds-patterns--confirm-dialog", "ConfirmDialog"],
    ["pds-patterns--focus-return", "FocusReturn", "SheetContent"],
    ["pds-patterns--overlay-motion", "OverlayMotion", "SheetContent", "DialogContent"],
  ]],
  ["Product/Tasks and spaces", [
    ["pds-product--task-row", "TaskRow"],
    ["pds-product--session-entry", "SessionEntry", "NavigationList"],
    ["pds-product--routine-row", "RoutineRow"],
    ["pds-product--space-row", "SpaceRow"],
    ["pds-product--task", "Task", "StatusBadge", "RepoChip"],
    ["pds-product--space", "Space", "SpaceSelectOptions"],
    ["pds-product--routine", "Routine", "RoutineSchedule"],
  ]],
  ["Product/Conversation", [
    ["pds-product--composer", "Composer", "ComposerField", "ComposerAction", "useComposerLayout"],
    ["pds-product--message", "Message", "Bubble", "MessageContent", "MessageHeader"],
    ["pds-product--conversation-dock", "ConversationDock"],
    ["pds-product--question", "Question", "QuestionCard"],
    ["pds-product--decision", "Decision", "ApprovalCard"],
    ["pds-product--activity", "Activity"],
    ["pds-product--message-queue", "MessageQueue", "MessageDelivery"],
    ["pds-product--context-indicator", "ContextIndicator"],
    ["pds-product--attachment", "Attachment"],
    ["pds-product--pinky", "Pinky elements", "PinkyMessage", "PinkyMessageRow", "PinkyHeader", "pinkyBubbleStyle"],
  ]],
  ["Product/Screens", [
    ["pds-screens--workspace", "Workspace"],
    ["pds-screens--collection", "Collection", "CollectionScreen", "CollectionGroup"],
    ["pds-screens--detail", "Detail", "DetailScreen"],
    ["pds-screens--new-task", "NewTask", "ConversationBody"],
    ["pds-screens--conversation", "Conversation", "ConversationScreen", "ConversationBody"],
    ["pds-screens--pinky", "Pinky screen", "ConversationScreen", "ConversationBody", "PinkyHeader"],
    ["pds-patterns--settings", "Settings", "SettingsIndex", "SettingsSwitchRow", "SettingsSelectRow", "SettingsCard"],
  ]],
] as const;

export type StoryId = (typeof sections)[number][1][number][0];
export const pages = sections.flatMap(([section, entries]) =>
  entries.map(([id, name, ...aliases]) => ({ id, name, section, aliases })));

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
