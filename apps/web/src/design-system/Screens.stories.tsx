import type { Meta, StoryObj } from "@storybook/react-vite";
import { CollectionExample, ConversationExample, DetailExample, NewTaskExample, PinkyScreenExample, WorkspaceExample } from "./ScreenExamples";

const meta = { title: "PDS/Screens", id: "pds-screens", parameters: { layout: "fullscreen" } } satisfies Meta;
export default meta;
type Story = StoryObj;

export const Workspace: Story = { render: () => <WorkspaceExample /> };
export const Collection: Story = { args: { keyboard: false }, render: () => <CollectionExample /> };
export const Detail: Story = { render: () => <DetailExample /> };
export const NewTask: Story = { args: { keyboard: false, sample: false }, render: () => <NewTaskExample /> };
export const Conversation: Story = { args: { keyboard: false, sample: false, side: false, history: "Ready", dock: "Normal" }, render: () => <ConversationExample /> };
export const Pinky: Story = { args: { keyboard: false }, render: () => <PinkyScreenExample /> };
