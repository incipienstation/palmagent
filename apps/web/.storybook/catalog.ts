// Public navigation is a contract. The same paths sort the sidebar and validate the production index.
const sections = {
  "Foundations/Color": ["Palette", "Semantic", "Curves", "Contrast", "Applied colors"],
  Foundations: ["Overview", "Principles", "Typography", "Spacing", "Radius", "Icon", "Size", "Density", "Motion", "Elevation", "Interaction"],
  Primitives: ["Text", "Icon", "Stack", "Inline", "Surface", "Divider", "Item", "Layout"],
  Components: ["Button", "IconButton", "Input", "Textarea", "Select", "Switch", "Badge", "List", "ListItem",
    "Tabs", "ToggleGroup", "Dialog", "Drawer", "Menu", "Loading", "States"],
  Patterns: ["PageLayout", "BackButton", "ListDetail", "NavigationPanel", "NavigationEntry", "ViewState", "ActionFeedback", "FloatingControls",
    "OptionItem", "OptionList", "Picker", "SearchPicker", "SearchResults", "FilterPanel", "Overlay",
    "ResponsiveOverlay", "OverlayHeader",
    "ContentViewer", "ViewerHeader", "ViewerControls", "ActionMenu", "CopyButton", "DownloadButton", "DescriptionList", "Disclosure",
    "ConfirmDialog", "EditForm", "FormActions", "FormOverlay", "DiscardChanges", "FocusReturn", "OverlayMotion", "Settings", "Navigation", "EmptyState", "Form", "Feedback", "ConnectionFeedback"],
  Product: ["TaskRow", "SessionEntry", "Composer", "Message", "ConversationDock",
    "Question", "Decision", "Activity", "MessageQueue", "ContextIndicator", "Attachment", "RoutineRow", "SpaceRow",
    "Task", "Space", "Pinky", "Routine"],
  Screens: ["Workspace", "Collection", "Detail", "NewTask", "Conversation", "Pinky"],
};

const paths = Object.entries(sections).flatMap(([section, pages]) => pages.map(page => `PDS/${section}/${page}`));
type Page = { title: string; name: string };
const pathOf = (page: Page) => page.title + "/" + page.name;
const rank = new Map(paths.map((path, index) => [path, index]));

export function sortCatalog(a: Page, b: Page) {
  return (rank.get(pathOf(a)) ?? paths.length) - (rank.get(pathOf(b)) ?? paths.length);
}

export function checkCatalog(entries: Record<string, Page & { type: string }>) {
  const published = new Set(Object.values(entries).filter(entry => entry.type === "story").map(pathOf));
  const missing = paths.filter(path => !published.has(path));
  if (missing.length) throw new Error("Missing PDS pages\n" + missing.join("\n"));
}
